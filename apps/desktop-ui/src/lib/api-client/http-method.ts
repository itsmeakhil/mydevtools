export const STANDARD_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"] as const

/** Uppercased method when `raw` is a valid HTTP token (RFC 9110 §5.6.2), else null. */
export function normalizeMethod(raw: unknown): string | null {
    if (typeof raw !== "string") return null
    const m = raw.trim().toUpperCase()
    return /^[!#$%&'*+.^_`|~0-9A-Z-]+$/.test(m) ? m : null
}

/**
 * Text colour for an HTTP method label. DESIGN.md allows hues for HTTP methods;
 * this is the one table every method chip, select and sidebar row reads.
 */
export function getMethodColor(method: string): string {
    switch (method) {
        case "GET": return "text-sky-500"
        case "POST": return "text-emerald-500"
        case "PUT": return "text-amber-500"
        case "DELETE": return "text-rose-500"
        case "PATCH": return "text-yellow-600"
        default: return "text-muted-foreground"
    }
}
