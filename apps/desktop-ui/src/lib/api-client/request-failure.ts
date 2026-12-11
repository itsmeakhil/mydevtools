/**
 * Requests that got no HTTP response (DNS, refused, timeout, TLS…). The Rust
 * engine sends `status: 0` plus `errorKind` (see `ErrorKind` in
 * `apps/desktop/src-tauri/src/http/proxy.rs`); the response panel renders these
 * as an error state instead of a "0 · 0ms · 0.00 KB" response.
 */

export const REQUEST_FAILURE_KINDS = [
    "dns",
    "refused",
    "timeout",
    "tls",
    "proxy",
    "connection",
    "redirect",
    "body",
    "tooLarge",
    "invalidRequest",
    "other",
] as const

export type RequestFailureKind = (typeof REQUEST_FAILURE_KINDS)[number]

export interface RequestFailure {
    kind: RequestFailureKind
    message: string
    /** Milliseconds spent before the failure, or null when unknown. */
    elapsedMs: number | null
}

interface FailureLike {
    status: number
    error?: string
    errorKind?: string
    time?: number
}

function isKnownKind(kind: string | undefined): kind is RequestFailureKind {
    return !!kind && (REQUEST_FAILURE_KINDS as readonly string[]).includes(kind)
}

/** `null` when the request got an HTTP response (any status, including 4xx/5xx). */
export function requestFailure(response: FailureLike | null | undefined): RequestFailure | null {
    if (!response || response.status !== 0 || !response.error) return null
    return {
        // Responses cached before `errorKind` existed, or a kind a newer engine
        // added, fall back to the generic state rather than a blank title.
        kind: isKnownKind(response.errorKind) ? response.errorKind : "other",
        message: response.error,
        elapsedMs: response.time && response.time > 0 ? response.time : null,
    }
}
