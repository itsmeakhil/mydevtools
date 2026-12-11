import { apiFetch } from "@/lib/desktop/api-fetch";
/**
 * Collection runner — sequential, single-iteration-or-data-driven, with the
 * same pre-request + test script lifecycle as a normal send. Intentionally
 * NOT calling the React `handleSend` so it can run headlessly (no toasts,
 * no UI updates) and so a long run doesn't keep refs onto a single tab.
 *
 * Concurrency is deliberately one-at-a-time — Postman's Newman behaves the
 * same way and chaining via env mutations only works in series.
 */

import type {
    Collection,
    CollectionFolder,
    CollectionRequest,
} from "@/components/api-client/types"
import type { ScriptContext, ScriptResult } from "@/lib/api-client/script-run"
import { digestCredentials } from "@/lib/auth/digest"
import { applyHeaderAuth, applyPayloadAuth } from "@/lib/api-client/apply-auth"
import { cookieHeaderForUrl, storeCookiesFromResponse } from "@/lib/cookie-jar"
import { substituteVariables, variablesToRecord } from "@/lib/api-client/variables"
import { ensureFreshToken } from "@/lib/oauth2"
import { ensureHttpScheme } from "@/lib/url-normalize"
import { applyFolderInheritance, findRequestAncestors } from "@/lib/folder-inheritance"
import { evaluateAssertions } from "@/lib/api-client/assertions"
import { collectionNet, type NetworkSettings } from "@/lib/api-client/network-settings"
import type { ApiResponse } from "@/components/api-client/types"
import type { RequestRunResult, RunnerProgressEvent } from "./types"

interface RunnerInput {
    collection: Collection
    /** Optional: limit run to one folder within the collection. */
    folderId?: string
    iterations: number
    /** When present, runs `dataRows.length` iterations; each row's keys become the highest-priority vars. */
    dataRows?: Record<string, string>[]
    environmentVariables: Record<string, string>
    /** Lowest-precedence variables (below collection variables). */
    globalVariables?: Record<string, string>
    runScript: (script: string, ctx: ScriptContext) => Promise<ScriptResult>
    onProgress?: (event: RunnerProgressEvent) => void
    abortSignal?: AbortSignal
    /** Stop after the first request that fails (network error, script error or failed test). */
    bail?: boolean
    /** Pause between requests. */
    delayMs?: number
    /** Run only these request ids (default: every request). */
    only?: ReadonlySet<string>
    /**
     * Each response as it arrives, body and headers included — `RequestRunResult`
     * carries only the status line. The UI runner does not need it; the agent
     * tool does, and it masks the secrets out before anything leaves the app.
     */
    onResponse?: (response: ApiResponse, request: CollectionRequest) => void
}

/** A request counts as failed on a network error, a script error or any failed test/assertion. */
export function requestFailed(r: RequestRunResult): boolean {
    return !!r.networkError || r.errors.length > 0 || r.tests.some((t) => !t.pass)
}

/** Flatten a (possibly nested) collection into request order, optionally rooted at a folder. */
export function walkRequests(items: Array<CollectionFolder | CollectionRequest>, out: CollectionRequest[]): void {
    for (const item of items) {
        if ("type" in item && item.type === "folder") {
            walkRequests(item.items, out)
        } else {
            out.push(item as CollectionRequest)
        }
    }
}

function findFolderItems(
    items: Array<CollectionFolder | CollectionRequest>,
    folderId: string,
): Array<CollectionFolder | CollectionRequest> | null {
    for (const item of items) {
        if (item.id === folderId && "type" in item && item.type === "folder") return item.items
        if ("type" in item && item.type === "folder") {
            const inner = findFolderItems(item.items, folderId)
            if (inner) return inner
        }
    }
    return null
}

function buildRequestUrlSafe(raw: string): URL {
    try { return new URL(raw) } catch { return new URL(ensureHttpScheme(raw)) }
}

/** Same precedence as `handleSend` (lib/api-client/variables.ts), plus the data row. */
function makeSubstitute(args: {
    env: Record<string, string>
    globals: Record<string, string>
    collectionVars: Record<string, string>
    sessionVars: Record<string, string>
    envOverlay: Record<string, string>
    envUnsets: Set<string>
    row: Record<string, string>
    previousResponse: ApiResponse | null
}) {
    return (text: string): string => substituteVariables(text, {
        globals: args.globals,
        collection: args.collectionVars,
        environment: args.env,
        session: args.sessionVars,
        overlay: args.envOverlay,
        unsets: args.envUnsets,
        row: args.row,
        previousResponse: args.previousResponse,
    })
}

async function executeRequest(args: {
    req: CollectionRequest
    iteration: number
    row: Record<string, string>
    env: Record<string, string>
    globals: Record<string, string>
    collectionVars: Record<string, string>
    /** Collection client certificates / CA files (global ones are merged in api-fetch). */
    net?: Pick<NetworkSettings, "certs" | "caPaths">
    sessionVars: Record<string, string>
    envOverlay: Record<string, string>
    envUnsets: Set<string>
    runScript: RunnerInput["runScript"]
    previousResponse: ApiResponse | null
    /** Mutated to carry the live proxy response back to the caller for `{{response.*}}` chaining. */
    responseSink: { response: ApiResponse | null }
    signal?: AbortSignal
}): Promise<RequestRunResult> {
    const { req, iteration } = args
    const result: RequestRunResult = {
        iteration,
        requestId: req.id,
        requestName: req.name,
        method: req.method,
        url: req.url,
        tests: [],
        logs: [],
        errors: [],
    }

    const substitute = makeSubstitute({
        env: args.env,
        globals: args.globals,
        collectionVars: args.collectionVars,
        sessionVars: args.sessionVars,
        envOverlay: args.envOverlay,
        envUnsets: args.envUnsets,
        row: args.row,
        previousResponse: args.previousResponse,
    })

    let workMethod: string = req.method
    let workUrl: string = req.url
    let workHeaders: Record<string, string> = {}
    req.headers.forEach((h) => { if (h.active && h.key) workHeaders[h.key] = h.value })

    // Pre-request script.
    if (req.preRequestScript && req.preRequestScript.trim()) {
        const ctx: ScriptContext = {
            request: {
                url: workUrl,
                method: workMethod,
                headers: workHeaders,
                body: req.body.type === "json" || req.body.type === "text" || req.body.type === "graphql"
                    ? req.body.content
                    : undefined,
            },
            environment: { ...args.env, ...args.envOverlay },
            variables: { ...args.sessionVars, ...args.row },
            collectionVariables: args.collectionVars,
            globals: args.globals,
        }
        const r = await args.runScript(req.preRequestScript, ctx)
        result.tests.push(...r.tests)
        result.logs.push(...r.logs)
        if (!r.ok && r.error) result.errors.push(`pre-request: ${r.error}`)
        // Diff env: anything new/changed goes into overlay; anything dropped goes into unsets.
        for (const k of Object.keys(r.environment)) {
            if (r.environment[k] !== args.env[k]) args.envOverlay[k] = r.environment[k]
        }
        for (const k of Object.keys(args.env)) {
            if (!(k in r.environment)) args.envUnsets.add(k)
        }
        Object.assign(args.sessionVars, r.variables)
        workUrl = r.request.url
        workMethod = (r.request.method || workMethod).toUpperCase()
        workHeaders = r.request.headers
    }

    let urlObj: URL
    try { urlObj = buildRequestUrlSafe(substitute(workUrl)) } catch (e) {
        result.networkError = `Invalid URL: ${(e as Error).message}`
        return result
    }
    req.params.forEach((p) => {
        if (p.active && p.key) urlObj.searchParams.append(substitute(p.key), substitute(p.value))
    })

    const headersObj: Record<string, string> = {}
    for (const [k, v] of Object.entries(workHeaders)) {
        headersObj[substitute(k)] = substitute(v)
    }

    // Auth (header/URL); body-hashing signers run after the body is built.
    if (req.auth.type === "ntlm" || req.auth.type === "spnego") {
        result.networkError = `${req.auth.type === "ntlm" ? "NTLM" : "SPNEGO"} auth is not supported in the collection runner`
        return result
    }
    try {
        await applyHeaderAuth(req.auth, { headers: headersObj, url: urlObj }, substitute)
    } catch (e) {
        result.networkError = `JWT signing failed: ${(e as Error).message}`
        return result
    }
    if (req.auth.type === "oauth2" && req.auth.oauth2) {
        try {
            const fresh = await ensureFreshToken(req.auth.oauth2)
            if (fresh.accessToken) {
                headersObj["Authorization"] = `${fresh.tokenType || "Bearer"} ${fresh.accessToken}`
            }
        } catch (e) {
            result.networkError = `OAuth refresh failed: ${(e as Error).message}`
            return result
        }
    }

    // Cookie jar.
    const jarHeader = req.useCookieJar !== false ? cookieHeaderForUrl(urlObj.toString()) : ""
    if (jarHeader) {
        const existingKey = Object.keys(headersObj).find((k) => k.toLowerCase() === "cookie")
        headersObj[existingKey ?? "Cookie"] = existingKey
            ? `${jarHeader}; ${headersObj[existingKey]}`
            : jarHeader
    }

    // Body.
    let bodyContent: string | null = null
    let bodyPayload: unknown = null
    const noBody = workMethod === "GET" || workMethod === "HEAD" || req.body.type === "none"
    if (!noBody) {
        if (req.body.type === "json") {
            const sub = substitute(req.body.content)
            try { JSON.parse(sub) } catch (e) {
                result.networkError = `Invalid JSON body: ${(e as Error).message}`
                return result
            }
            bodyContent = sub
            bodyPayload = sub
            headersObj["Content-Type"] = "application/json"
        } else if (req.body.type === "x-www-form-urlencoded") {
            const sp = new URLSearchParams()
            ;(req.body.urlEncoded ?? []).forEach((it) => {
                if (it.active && it.key) sp.append(substitute(it.key), substitute(it.value))
            })
            bodyContent = sp.toString()
            bodyPayload = bodyContent
            if (!Object.keys(headersObj).some((k) => k.toLowerCase() === "content-type")) {
                headersObj["Content-Type"] = "application/x-www-form-urlencoded"
            }
        } else if (req.body.type === "form-data") {
            const entries = (req.body.formData ?? [])
                .filter((it) => it.active && it.key)
                .map((it) => it.valueType === "file"
                    ? {
                        key: substitute(it.key),
                        type: "file" as const,
                        fileName: it.fileName || "upload.bin",
                        fileType: it.fileType || "application/octet-stream",
                        fileContentBase64: it.fileContentBase64 || "",
                    }
                    : { key: substitute(it.key), type: "text" as const, value: substitute(it.value) })
            bodyPayload = { mode: "form-data", entries }
            delete headersObj["Content-Type"]
        } else if (req.body.type === "binary") {
            bodyPayload = { mode: "base64", data: req.body.binaryFile?.fileContentBase64 ?? "" }
            if (!Object.keys(headersObj).some((k) => k.toLowerCase() === "content-type")) {
                headersObj["Content-Type"] = req.body.binaryFile?.fileType || "application/octet-stream"
            }
        } else if (req.body.type === "graphql") {
            const query = substitute(req.body.content)
            let variables: unknown = undefined
            const rawVars = (req.body.graphqlVariables ?? "").trim()
            if (rawVars) {
                try { variables = JSON.parse(substitute(rawVars)) } catch (e) {
                    result.networkError = `Invalid GraphQL variables JSON: ${(e as Error).message}`
                    return result
                }
            }
            bodyContent = JSON.stringify(variables !== undefined ? { query, variables } : { query })
            bodyPayload = bodyContent
            headersObj["Content-Type"] = "application/json"
        } else {
            bodyContent = substitute(req.body.content)
            bodyPayload = bodyContent
            if (!Object.keys(headersObj).some((k) => k.toLowerCase() === "content-type")) {
                headersObj["Content-Type"] = req.body.type === "xml" ? "application/xml" : "text/plain"
            }
        }
    }

    try {
        await applyPayloadAuth(req.auth, {
            method: workMethod,
            url: urlObj,
            headers: headersObj,
            body: typeof bodyPayload === "string" ? bodyPayload : (bodyContent ?? ""),
        })
    } catch (e) {
        result.networkError = `Auth signing failed: ${(e as Error).message}`
        return result
    }

    // Send.
    let proxyData: {
        status: number
        statusText: string
        headers: Record<string, string>
        body: string
        time: number
        size: number
        setCookies?: string[]
        error?: string
    }
    try {
        const res = await apiFetch("/api/proxy", {
            method: "POST",
            credentials: "include",
            signal: args.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                url: urlObj.toString(),
                method: workMethod,
                headers: headersObj,
                body: bodyPayload ?? bodyContent,
                timeoutMs: req.timeoutMs,
                followRedirects: req.followRedirects,
                maxRedirects: req.maxRedirects,
                verifySsl: req.verifySsl,
                // The proxy answers the server's Digest challenge (realm/nonce come from the 401).
                digestAuth: req.auth.type === "digest" ? digestCredentials(req.auth.digest, substitute) : undefined,
                net: collectionNet(args.net, substitute),
            }),
        })
        proxyData = await res.json()
    } catch (e) {
        result.networkError = (e as Error).message
        return result
    }
    // The proxy reports connection/DNS/TLS/timeout/blocked-host failures in the
    // envelope (status 0 or 403) — not a response, so no test script or
    // assertions run against the error text.
    if (proxyData.error) {
        result.networkError = proxyData.error
        return result
    }

    result.status = proxyData.status
    result.statusText = proxyData.statusText
    result.time = proxyData.time
    result.size = proxyData.size

    args.responseSink.response = {
        status: proxyData.status,
        statusText: proxyData.statusText,
        headers: proxyData.headers ?? {},
        body: proxyData.body ?? "",
        time: proxyData.time,
        size: proxyData.size,
    }

    if (req.useCookieJar !== false && Array.isArray(proxyData.setCookies)) {
        storeCookiesFromResponse(urlObj.toString(), proxyData.setCookies)
    }

    // Test script.
    if (req.testScript && req.testScript.trim()) {
        const ctx: ScriptContext = {
            request: { url: urlObj.toString(), method: workMethod, headers: { ...headersObj }, body: bodyContent ?? undefined },
            response: {
                status: proxyData.status,
                statusText: proxyData.statusText,
                headers: proxyData.headers,
                body: proxyData.body,
                time: proxyData.time,
            },
            environment: { ...args.env, ...args.envOverlay },
            variables: { ...args.sessionVars, ...args.row },
            collectionVariables: args.collectionVars,
            globals: args.globals,
        }
        const r = await args.runScript(req.testScript, ctx)
        result.tests.push(...r.tests)
        result.logs.push(...r.logs)
        if (!r.ok && r.error) result.errors.push(`test: ${r.error}`)
        for (const k of Object.keys(r.environment)) {
            if (r.environment[k] !== args.env[k]) args.envOverlay[k] = r.environment[k]
        }
        Object.assign(args.sessionVars, r.variables)
    }

    result.tests.push(...evaluateAssertions(req.assertions, {
        status: proxyData.status,
        headers: proxyData.headers ?? {},
        body: proxyData.body ?? "",
        time: proxyData.time ?? 0,
    }))

    return result
}

export async function runCollection(opts: RunnerInput): Promise<RequestRunResult[]> {
    const rootItems = opts.folderId
        ? findFolderItems(opts.collection.items, opts.folderId)
        : opts.collection.items
    if (!rootItems) return []

    const all: CollectionRequest[] = []
    walkRequests(rootItems, all)
    const requests = opts.only ? all.filter((r) => opts.only!.has(r.id)) : all
    const iterations = opts.dataRows && opts.dataRows.length > 0
        ? opts.dataRows.length
        : Math.max(1, opts.iterations || 1)

    const total = requests.length * iterations
    opts.onProgress?.({ kind: "started", total })

    const collectionVars = variablesToRecord(opts.collection.variables)
    const sessionVars: Record<string, string> = {}
    const envOverlay: Record<string, string> = {}
    const envUnsets = new Set<string>()
    const out: RequestRunResult[] = []

    let idx = 0
    let previousResponse: ApiResponse | null = null
    for (let it = 0; it < iterations; it++) {
        const row = opts.dataRows?.[it] ?? {}
        for (const req of requests) {
            if (opts.abortSignal?.aborted) {
                opts.onProgress?.({ kind: "aborted" })
                return out
            }
            // Collection + folder defaults (headers / auth / scripts) for this request.
            // Ancestors come from the whole collection, so a folder-scoped run still
            // gets the defaults of the folders above it.
            const ancestors = findRequestAncestors(opts.collection.items, req.id) ?? []
            const inherited = applyFolderInheritance(req, [opts.collection, ...ancestors])

            const sink: { response: ApiResponse | null } = { response: null }
            const result = await executeRequest({
                req: inherited,
                iteration: it,
                row,
                env: opts.environmentVariables,
                globals: opts.globalVariables ?? {},
                collectionVars,
                net: { certs: opts.collection.clientCerts, caPaths: opts.collection.caPaths },
                sessionVars,
                envOverlay,
                envUnsets,
                runScript: opts.runScript,
                previousResponse,
                responseSink: sink,
                signal: opts.abortSignal,
            })
            out.push(result)
            // Chain via `{{response.body.x}}` for the next request.
            if (sink.response) {
                previousResponse = sink.response
                opts.onResponse?.(sink.response, inherited)
            }
            opts.onProgress?.({ kind: "request-done", result, index: idx })
            idx++
            if (opts.bail && requestFailed(result)) {
                opts.onProgress?.({ kind: "finished", results: out })
                return out
            }
            if (opts.delayMs && idx < total) await new Promise((r) => setTimeout(r, opts.delayMs))
        }
    }

    opts.onProgress?.({ kind: "finished", results: out })
    return out
}
