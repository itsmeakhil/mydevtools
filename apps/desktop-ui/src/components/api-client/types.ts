import type { Assertion } from "@/lib/api-client/assertions"
import type { GqlSchema } from "@/lib/api-client/graphql-schema"

/** Standard methods, or any custom HTTP token (e.g. PROPFIND) set via the method picker. */
export type RequestMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD" | "OPTIONS" | (string & {})

/** Persisted in localStorage; translate in UI with ApiClient.defaults */
export const API_CLIENT_DEFAULT_TAB_NAME = "New Request"
export const API_CLIENT_IMPORTED_TAB_NAME = "Imported Request"
/** Stored on failed requests; translate in UI via responsePanel.errorStatusLabel */
export const API_CLIENT_ERROR_STATUS_TEXT = "Error"

export interface KeyValueItem {
    id: string
    key: string
    value: string
    active: boolean
}

export interface RequestBody {
    type: "json" | "text" | "xml" | "none" | "form-data" | "x-www-form-urlencoded" | "graphql" | "binary"
    content: string
    formData?: RequestFormDataItem[]
    /** File sent as the raw body when `type === "binary"`. Bytes may be stripped
     *  (localStorage quota, history) — the name stays so the user can re-pick it. */
    binaryFile?: Pick<RequestFormDataItem, "fileName" | "fileType" | "fileContentBase64">
    urlEncoded?: KeyValueItem[]
    /** GraphQL variables — JSON-encoded string. Only used when `type === "graphql"`. */
    graphqlVariables?: string
}

export interface RequestFormDataItem {
    id: string
    key: string
    value: string
    active: boolean
    valueType: "text" | "file"
    fileName?: string
    fileType?: string
    fileContentBase64?: string
}

export interface AwsSigV4Config {
    accessKeyId: string
    secretAccessKey: string
    sessionToken?: string
    region: string
    service: string
}

export interface HawkConfig {
    id: string
    key: string
    /** Default sha256. */
    algorithm?: "sha256" | "sha1"
    ext?: string
    /** When true, body is hashed and included as `hash=...`. */
    includePayloadHash?: boolean
}

export interface NtlmConfig {
    username: string
    password: string
    domain?: string
    workstation?: string
}

export interface SpnegoConfig {
    /** Pre-acquired SPNEGO / Kerberos token (base64). */
    token: string
}

export interface JwtBearerConfig {
    algorithm: "HS256" | "HS384" | "HS512" | "RS256" | "ES256"
    secret?: string
    privateKeyPem?: string
    issuer?: string
    subject?: string
    audience?: string
    ttlSeconds?: number
    /** JSON object string of arbitrary extra claims merged into the payload. */
    extraClaimsJson?: string
}

export interface DigestConfig {
    username: string
    password: string
    realm: string
    nonce: string
    qop?: "auth" | "auth-int"
    algorithm?: "MD5" | "SHA-256"
    opaque?: string
    nc?: string
    cnonce?: string
}

export interface RequestAuth {
    /** `inherit` uses the nearest folder/collection auth at send time; `none` sends no auth. */
    type: "none" | "inherit" | "bearer" | "basic" | "api-key" | "oauth2" | "aws-sigv4" | "hawk" | "digest" | "ntlm" | "jwt-bearer" | "spnego"
    token?: string
    username?: string
    password?: string
    apiKeyKey?: string
    apiKeyValue?: string
    apiKeyLocation?: "header" | "query"
    oauth2?: import("@/lib/oauth2").OAuth2Config
    awsSigV4?: AwsSigV4Config
    hawk?: HawkConfig
    digest?: DigestConfig
    ntlm?: NtlmConfig
    jwtBearer?: JwtBearerConfig
    spnego?: SpnegoConfig
}

export interface RedirectHop {
    url: string
    status: number
}

export interface ScriptTestResult {
    name: string
    pass: boolean
    error?: string
}

export interface ScriptLog {
    level: "log" | "warn" | "error"
    args: string[]
}

export interface ScriptRunOutcome {
    tests: ScriptTestResult[]
    logs: ScriptLog[]
    /** Variables the script set on `pm.environment.*` — caller persists. */
    envMutations: { sets: Record<string, string>; unsets: string[] }
    /** Variables the script set on `pm.variables.*` — session-only, not persisted. */
    sessionVars: Record<string, string>
    /** Pre-request only: an overridden URL / headers / method / body the script wrote
     *  via `pm.request.*`. Empty when the script left them untouched. */
    requestOverrides?: {
        url?: string
        method?: string
        headers?: Record<string, string>
        body?: string
    }
    error?: string
}

export interface ApiResponse {
    status: number
    statusText: string
    headers: Record<string, string>
    /** Each Set-Cookie header preserved separately. Multi-header Set-Cookie can't be
     *  recovered from the comma-joined value in `headers`, so the proxy emits them here. */
    setCookies?: string[]
    /** Hops walked before the final response (final response itself NOT included).
     *  Empty / undefined ⇒ no redirect. */
    redirectChain?: RedirectHop[]
    body: string
    isBase64?: boolean
    time: number
    size: number
    error?: string
    /** Why no HTTP response arrived (status 0): dns, refused, timeout, tls… See lib/api-client/request-failure. */
    errorKind?: string
    /** What was actually sent and when (desktop proxy only). In memory only — it holds auth headers. */
    timeline?: ResponseTimeline
    /** Live messages of an SSE stream or GraphQL subscription, oldest first. */
    streamEvents?: import("@/lib/api-client/sse").StreamEvent[]
}

/** One request the proxy sent: the original, a redirect hop, or a digest retry. */
export interface TimelineHop {
    method: string
    url: string
    status: number
    /** Offset from the start of the send, ms. */
    startMs: number
    /** Request sent → response headers received (includes DNS/TCP/TLS on a new connection), ms. */
    ttfbMs: number
    /** Headers as handed to the HTTP client, in order; duplicates kept. */
    headers: [string, string][]
}

export interface ResponseTimeline {
    hops: TimelineHop[]
    /** Final response body read, ms. */
    downloadMs: number
    totalMs: number
}

export type TabKind = "rest" | "websocket" | "grpc"

export interface GrpcWebState {
    /** Pasted .proto source. */
    protoSource: string
    /** Selected `package.Service/Method` path. */
    selectedPath?: string
    /** JSON for the request message — protobufjs-style camelCase keys. */
    requestJson: string
    /** Use the base64 grpc-web-text wire format (helps when binary is blocked). */
    useTextFormat?: boolean
    /** "web" → direct fetch with gRPC-Web framing.
     *  "native" → routed through `/api/proxy-grpc` with HTTP/2 + standard gRPC framing. */
    transport?: "web" | "native"
    /** Extra request messages for client-streaming / bidi. JSON strings.
     *  `requestJson` is the first frame; entries here follow in order. */
    extraRequestMessages?: string[]
    /** Live transcript across all invocations on this tab — captures every sent + received message. */
    transcript?: Array<{
        id: string
        direction: "sent" | "received"
        timestamp: number
        json: string
        sizeBytes: number
    }>
    /** Last unary response, decoded. */
    response?: {
        status: number
        grpcStatus?: number
        grpcMessage?: string
        time: number
        size: number
        messageJson: string
        headers: Record<string, string>
        trailers: Record<string, string>
    }
}

export interface WebSocketMessage {
    id: string
    direction: "sent" | "received"
    timestamp: number
    data: string
}

export interface WebSocketState {
    status: "idle" | "connecting" | "open" | "closing" | "closed"
    closeCode?: number
    closeReason?: string
    messages: WebSocketMessage[]
    /** Editor draft — what the user has typed but not yet sent. */
    draft: string
    /** Optional list of `key:value` lines to attach as `Sec-WebSocket-Protocol` and headers. */
    protocols?: string
}

/** Public-only fragment of the GraphQL spec we care about for the schema explorer. */
export interface ApiRequestState {
    id: string
    name: string
    /** "rest" (default — HTTP request) or "websocket" (WS client). */
    kind?: TabKind
    method: RequestMethod
    url: string
    params: KeyValueItem[]
    headers: KeyValueItem[]
    body: RequestBody
    auth: RequestAuth
    response: ApiResponse | null
    isLoading: boolean
    websocket?: WebSocketState
    grpc?: GrpcWebState
    /** Last successful GraphQL introspection result for this tab. */
    graphqlSchema?: GqlSchema
    /** Per-request timeout override (ms). Falls back to proxy default when omitted. */
    timeoutMs?: number
    /** When false, the cookie jar does not attach cookies or store Set-Cookie for this request.
     *  Defaults to true. */
    useCookieJar?: boolean
    /** Lowercased keys of collection/folder default headers this request opts out of. */
    omitHeaders?: string[]
    /** Follow 3xx responses (default true). Off returns the redirect response itself. */
    followRedirects?: boolean
    /** Redirect hops before giving up (default 5, capped at 50 by the Rust engine). */
    maxRedirects?: number
    /** Verify TLS certificates (default true). Off accepts self-signed/invalid certs. */
    verifySsl?: boolean
    /** Declarative checks (`res.status eq 200`) reported alongside `pm.test` results. */
    assertions?: Assertion[]
    /** Markdown docs shown in the Docs tab and the HTML docs export. */
    description?: string
    /** Optional JS sandbox script run before each send (Postman-style `pm.*`). */
    preRequestScript?: string
    /** Optional JS sandbox script run after each response — assertions land in the Tests tab. */
    testScript?: string
    /** Most recent script results (pre-request + test combined). Cleared on send. */
    scriptResults?: {
        tests: ScriptTestResult[]
        logs: ScriptLog[]
        errors: string[]
    }
    /** Saved response snapshots — copied from the request when loaded from a collection,
     *  appended when the user clicks Save-as-example. */
    examples?: SavedExample[]
    /** Threaded discussion on this request. Persisted with the collection. */
    comments?: RequestComment[]
    /** The collection request this tab was opened from or saved as — ⌘S overwrites it. */
    source?: { requestId: string }
    /** `requestFingerprint` as last saved/loaded; a different live value = unsaved changes. */
    savedFingerprint?: string
}

export interface SavedExampleRequest {
    method: RequestMethod
    url: string
    headers: KeyValueItem[]
    body: RequestBody
}

export interface SavedExampleResponse {
    status: number
    statusText: string
    headers: Record<string, string>
    body: string
    isBase64?: boolean
    contentType?: string
}

export interface SavedExample {
    id: string
    name: string
    request: SavedExampleRequest
    response: SavedExampleResponse
    /** Epoch ms when the snapshot was taken. */
    capturedAt: number
}

export interface RequestComment {
    id: string
    /** Display name of the author (Firebase displayName / email / fallback). */
    author: string
    /** Epoch ms */
    createdAt: number
    text: string
}

/** Per-request transport options edited in the request Settings tab. */
export type RequestSettings = Pick<ApiRequestState, "timeoutMs" | "useCookieJar" | "followRedirects" | "maxRedirects" | "verifySsl">

export interface CollectionRequest extends Omit<ApiRequestState, "response" | "isLoading" | "scriptResults" | "source" | "savedFingerprint"> {
    id: string
    name: string
    examples?: SavedExample[]
    /**
     * Set to "agent" on a request an agent saved, and cleared the first time a
     * person saves it in the API client. While it is set the request cannot
     * resolve `{{vault.*}}` / `{{env.*}}`: otherwise an agent could write a
     * request that posts a secret to a host it chose, then run it.
     *
     * `null` is the cleared state: a patch has to carry the field to overwrite
     * it, and `undefined` would be dropped on the way to the store.
     */
    createdBy?: "agent" | null
}

export interface CollectionFolder {
    id: string
    name: string
    type: "folder"
    items: (CollectionFolder | CollectionRequest)[]
    isOpen?: boolean
    /** Folder-level defaults — merged into requests inside this folder when loaded
     *  or run. Headers are appended; auth is only used when the request has no
     *  explicit auth; scripts run before/after the request's own scripts. */
    defaultHeaders?: KeyValueItem[]
    defaultAuth?: RequestAuth
    preRequestScript?: string
    testScript?: string
    /** Markdown docs for this folder. */
    description?: string
}

export interface Collection {
    id: string
    name: string
    items: (CollectionFolder | CollectionRequest)[]
    /** Free-form workspace label (e.g. "Personal", "Acme Prod"). Empty / undefined = default workspace. */
    workspace?: string
    /** Desktop-only: set when this collection is backed by a folder — our YAML
     *  files, or a live-linked Bruno folder (edits write back to its .bru files).
     *  In-memory marker — never sent to the backend. */
    source?: { kind: "file"; path: string } | ({ kind: "bruno"; path: string } & import("@/lib/import/bruno-write").BrunoLink)
    /** Collection-level defaults — the root of the folder chain, resolved live at
     *  send/run time (never copied into requests). */
    defaultHeaders?: KeyValueItem[]
    defaultAuth?: RequestAuth
    preRequestScript?: string
    testScript?: string
    /** Collection variables: below the environment, above globals. */
    variables?: KeyValueItem[]
    /** Markdown docs for this collection. */
    description?: string
    /** Client certificates for this collection's hosts (checked before the global ones). */
    clientCerts?: import("@/lib/api-client/network-settings").ClientCertEntry[]
    /** Extra CA certificate files (PEM) trusted for this collection's requests. */
    caPaths?: string[]
}

export interface HistoryRequest extends CollectionRequest {
    timestamp: number
    status?: number
}
