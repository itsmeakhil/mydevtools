/**
 * An agent's view of the API client: list saved requests, run one, read what a
 * request last returned, save a new one.
 *
 * Two rules carry the security of this group, and both are enforced here rather
 * than by asking the agent nicely:
 *
 * 1. **A request an agent wrote cannot resolve secrets.** Otherwise an agent
 *    could save a request that posts `{{vault.stripe}}` to a host it picked and
 *    then run it. Such a request is tagged `createdBy: "agent"`; while the tag is
 *    set, a run that references `{{vault.*}}` or `{{env.*}}` or names an
 *    environment is refused, and the request runs alone — no collection
 *    variables, no collection or folder headers, auth, scripts or client
 *    certificates. The tag clears the first time a person saves the request in
 *    the API client.
 * 2. **The response is masked.** Every secret value resolved for the run is
 *    replaced with `‹NAME›` in the status line, the headers and the body, the way
 *    `mask.rs` does it for a terminal pane. A secret echoed back by a server does
 *    not reach the agent.
 */

import { apiRequest } from "@/lib/backend-api"
import { collectSecretTokens, resolveSecretVariables } from "@/lib/secret-variables"
import { runCollection } from "@/lib/runner/runner"
import { walkRequests } from "@/lib/runner/runner"
import { createScriptsRunner } from "@/components/api-client/workers/scripts-runner-host"
import { useMasterKeyStore } from "@/store/master-key-store"
import type { Collection, CollectionRequest, ApiResponse } from "@/components/api-client/types"
import type { Environment } from "@/components/api-client/use-environments"
import { Refused, type ToolRequest } from "@/lib/agent-tools/tools"

/** A response body past this is not something an agent can use anyway. */
export const BODY_MAX = 64 * 1024
const COLLECTIONS = "/api/v1/api-client/collections"

export interface RequestView {
  id: string
  name: string
  method: string
  /** As saved, variables unresolved: `{{base}}/users`, never the real host. */
  url: string
  collection: string
  /** Set while this request is still the agent's own and cannot use secrets. */
  fromAgent?: true
}

const args = (req: ToolRequest) => (req.args ?? {}) as Record<string, unknown>
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

const collections = () => apiRequest<Collection[]>("GET", COLLECTIONS)

function requests(cols: Collection[]): { request: CollectionRequest; collection: Collection }[] {
  return cols.flatMap((c) => {
    const out: CollectionRequest[] = []
    walkRequests(c.items, out)
    return out.map((request) => ({ request, collection: c }))
  })
}

const view = (request: CollectionRequest, collection: Collection): RequestView => ({
  id: request.id,
  name: request.name,
  method: request.method,
  url: request.url,
  collection: collection.name,
  ...(request.createdBy === "agent" ? { fromAgent: true as const } : {}),
})

/**
 * The part of `bytes`' base64 that does not depend on what surrounds them, when they
 * start `lead` bytes into a group of three: an echo service hands a secret back inside
 * a larger base64 blob (`Basic user:pass`), never on its own.
 */
function base64Core(bytes: Uint8Array, lead: number): string {
  const padded = new Uint8Array(lead + bytes.length)
  padded.set(bytes, lead)
  const b64 = btoa(String.fromCharCode(...padded))
  const total = padded.length
  // Whole groups are exact; a trailing partial group's last character mixes in the next byte.
  const exact = Math.floor(total / 3) * 4 + (total % 3)
  // The lead bytes' characters, and the one that mixes them with the secret, are not its.
  const head = [0, 2, 3][lead]
  return b64.slice(head, exact)
}

/** A secret as it can appear in a response: raw, URL- or form-encoded, JSON-escaped, base64. */
function secretForms(value: string): string[] {
  const forms = [value, encodeURIComponent(value), encodeURIComponent(value).replace(/%20/g, "+"), JSON.stringify(value).slice(1, -1)]
  const bytes = new TextEncoder().encode(value)
  for (const lead of [0, 1, 2]) {
    const core = base64Core(bytes, lead)
    forms.push(core, core.replace(/\+/g, "-").replace(/\//g, "_"))
  }
  // A short fragment of base64 is too likely to be part of something else to mask.
  return [...new Set(forms)].filter((f) => f === value || f.length >= 8)
}

/** Secret values in every form, longest first so a value containing another is masked whole. */
export function maskSecrets(text: string, secrets: Record<string, string>): string {
  const pairs = Object.entries(secrets)
    .filter(([, v]) => v && v.length >= 4)
    .flatMap(([name, v]) => secretForms(v).map((form) => [name, form] as const))
    .sort((a, b) => b[1].length - a[1].length)
  let out = text
  for (const [name, form] of pairs) out = out.split(form).join(`‹${name}›`)
  return out
}

function maskResponse(res: ApiResponse, secrets: Record<string, string>) {
  const mask = (s: string) => maskSecrets(s, secrets)
  const body = res.body ?? ""
  return {
    status: res.status,
    statusText: mask(res.statusText ?? ""),
    headers: Object.fromEntries(Object.entries(res.headers ?? {}).map(([k, v]) => [k, mask(v)])),
    // Masked before the cut: a secret straddling it would otherwise keep its first half.
    body: mask(body).slice(0, BODY_MAX),
    truncated: body.length > BODY_MAX || undefined,
    ms: res.time,
    size: res.size,
  }
}

async function environment(name: string): Promise<Record<string, string>> {
  if (!name) return {}
  const envs = await apiRequest<Environment[]>("GET", "/api/v1/api-client/environments")
  const env = envs.find((e) => e.name === name || e.id === name)
  if (!env) throw new Refused(`no environment: ${name}`)
  return Object.fromEntries(
    (env.variables ?? []).filter((v) => v.enabled && v.key).map((v) => [v.key, v.value]),
  )
}

/**
 * The text of a request, for the secret scan. Mirrors the API client's own scan:
 * url, params, headers, auth and body, and nothing a previous response left behind.
 */
const requestText = (r: CollectionRequest) => [
  r.url,
  JSON.stringify({ params: r.params, headers: r.headers, auth: r.auth, body: r.body }),
]

export const API_TOOLS = {
  api_list: {
    group: "api",
    run: async (req: ToolRequest) => {
      const wanted = str(args(req).collection)
      const cols = await collections()
      const all = requests(cols).filter(
        ({ collection }) => !wanted || collection.name === wanted || collection.id === wanted,
      )
      return { requests: all.map(({ request, collection }) => view(request, collection)) }
    },
  },
  api_run: {
    group: "api",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const wanted = str(a.request)
      if (!wanted) throw new Refused("no request named")
      const cols = await collections()
      const hit = requests(cols).find(({ request }) => request.id === wanted || request.name === wanted)
      if (!hit) throw new Refused(`no request: ${wanted}`)

      const texts = requestText(hit.request)
      // Rule 1: the agent's own request may not reach for a secret — nor for
      // anything else of the user's. An environment value, a collection variable,
      // a default header or a folder's auth is a credential as often as not, and
      // this request goes to a host the agent picked.
      const own = hit.request.createdBy === "agent"
      if (own && (collectSecretTokens(texts).length > 0 || str(a.environment))) {
        throw new Refused("this request uses secrets and has not been approved")
      }
      const envVars = await environment(str(a.environment))
      const secrets = await resolveSecretVariables(texts, useMasterKeyStore.getState().encryptionKey)
      // The request alone, outside its folders: no variables, default headers,
      // auth, scripts or client certificates to inherit.
      const collection: Collection = own
        ? { id: hit.collection.id, name: hit.collection.name, items: [hit.request] }
        : hit.collection

      const scripts = createScriptsRunner()
      let response: ApiResponse | null = null
      try {
        const results = await runCollection({
          collection,
          iterations: 1,
          // `only` exists for exactly this: one request out of a collection.
          only: new Set([hit.request.id]),
          environmentVariables: { ...envVars, ...secrets },
          runScript: scripts.run,
          onResponse: (r) => {
            response = r
          },
        })
        const run = results[0]
        if (!run) throw new Error("the request did not run")
        // reqwest's message carries the full URL, query string and all.
        if (run.networkError) throw new Error(run.networkError)
        return {
          request: view(hit.request, hit.collection),
          // Rule 2: never hand back a secret the server echoed.
          response: response ? maskResponse(response, secrets) : null,
          tests: run.tests.map((t) => ({ name: maskSecrets(t.name, secrets), pass: t.pass })),
          errors: run.errors.map((e) => maskSecrets(e, secrets)),
        }
      } catch (e) {
        // Whatever fails past this point may quote the request with its secrets
        // substituted in ("Invalid URL: …", a network error's URL).
        throw new Error(maskSecrets(e instanceof Error ? e.message : String(e), secrets))
      } finally {
        scripts.dispose()
      }
    },
  },
  api_last_response: {
    group: "api",
    run: async (req: ToolRequest) => {
      const wanted = str(args(req).request)
      if (!wanted) throw new Refused("no request named")
      // History keeps the request and its status, never the response body.
      const rows = await apiRequest<{ id: string; name?: string; method?: string; url?: string; status?: number; timestamp?: number }[]>(
        "GET",
        "/api/v1/api-client/history?limit=200",
      )
      const hit = rows.find((r) => r.name === wanted || r.id === wanted)
      if (!hit) return { found: false }
      return {
        found: true,
        name: hit.name ?? "",
        method: hit.method ?? "",
        url: hit.url ?? "",
        status: hit.status ?? null,
        at: hit.timestamp ?? null,
      }
    },
  },
  api_save_request: {
    group: "api",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const name = str(a.name)
      const url = str(a.url)
      const method = (str(a.method) || "GET").toUpperCase()
      if (!name || !url) throw new Refused("a name and a url are required")
      // Scripts run with the user's own sandbox and auth; an agent does not get
      // to write one, so the field is refused rather than quietly dropped.
      if (a.preRequestScript || a.testScript) throw new Refused("an agent cannot save scripts")

      const wanted = str(a.collection)
      const cols = await collections()
      const target = cols.find((c) => c.name === wanted || c.id === wanted)
      if (!target) throw new Refused(`no collection: ${wanted}`)
      if (target.source) throw new Refused("that collection is a folder on disk")

      const kv = (v: unknown) =>
        Object.entries((v ?? {}) as Record<string, unknown>).map(([key, value], i) => ({
          id: `${i}`,
          key,
          value: String(value ?? ""),
          active: true,
        }))

      const item: CollectionRequest = {
        id: crypto.randomUUID(),
        name,
        method: method as CollectionRequest["method"],
        url,
        params: [],
        headers: kv(a.headers),
        body:
          typeof a.body === "string" && a.body
            ? { type: "json", content: a.body }
            : { type: "none", content: "" },
        auth: { type: "none" },
        createdBy: "agent",
      }

      const { collection } = await apiRequest<{ collection: Collection }>(
        "POST",
        `${COLLECTIONS}/${target.id}/items:apply-delta`,
        { ops: [{ type: "add", parent_id: target.id, item }] },
      )
      return { saved: view(item, collection), note: "a person must save this request in the API client before it can use secrets" }
    },
  },
}
