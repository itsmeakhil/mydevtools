/**
 * Two-way sync between the URL field and the Params table.
 *
 * Storage keeps its old shape: `tab.url` holds the URL without the table's
 * params, and send appends the active params. The URL field shows
 * `composeUrl(url, params)`; what the user types there goes back through
 * `splitUrl` + `mergeParams`. Parsing is by hand, not `new URL()`, because the
 * text may hold unresolved `{{variables}}` or be half typed.
 */
import type { KeyValueItem } from "@/components/api-client/types"

export interface QueryPair {
    key: string
    value: string
}

const decode = (s: string): string => {
    const spaced = s.replace(/\+/g, " ")
    try {
        return decodeURIComponent(spaced)
    } catch {
        return spaced
    }
}

// Escape only what would change meaning when the shown text is parsed again,
// so `{{var}}`, slashes and spaces stay readable.
const encodeValue = (s: string) =>
    s.replace(/%/g, "%25").replace(/&/g, "%26").replace(/#/g, "%23").replace(/\+/g, "%2B")
const encodeKey = (s: string) => encodeValue(s).replace(/=/g, "%3D")

/** Split typed text into the URL without its query, and the query's pairs. */
export function splitUrl(raw: string): { base: string; pairs: QueryPair[] } {
    const hashAt = raw.indexOf("#")
    const beforeHash = hashAt === -1 ? raw : raw.slice(0, hashAt)
    const hash = hashAt === -1 ? "" : raw.slice(hashAt)
    const q = beforeHash.indexOf("?")
    if (q === -1) return { base: raw, pairs: [] }
    const pairs = beforeHash
        .slice(q + 1)
        .split("&")
        .filter((part) => part !== "")
        .map((part) => {
            const eq = part.indexOf("=")
            return eq === -1
                ? { key: decode(part), value: "" }
                : { key: decode(part.slice(0, eq)), value: decode(part.slice(eq + 1)) }
        })
    return { base: beforeHash.slice(0, q) + hash, pairs }
}

/** The URL as the field shows it: `url` plus every active, keyed param. */
export function composeUrl(url: string, params: KeyValueItem[]): string {
    const query = params
        .filter((p) => p.active && p.key)
        .map((p) => (p.value === "" ? encodeKey(p.key) : `${encodeKey(p.key)}=${encodeValue(p.value)}`))
        .join("&")
    if (!query) return url
    const hashAt = url.indexOf("#")
    const base = hashAt === -1 ? url : url.slice(0, hashAt)
    const hash = hashAt === -1 ? "" : url.slice(hashAt)
    return `${base}${base.includes("?") ? "&" : "?"}${query}${hash}`
}

/**
 * The params after the URL's query changed: the parsed pairs become the
 * active params (reusing existing ids in order, so rows don't remount), and
 * disabled params, which the URL never shows, are kept after them.
 */
export function mergeParams(
    params: KeyValueItem[],
    pairs: QueryPair[],
    newId: () => string = () => crypto.randomUUID(),
): KeyValueItem[] {
    const shown = params.filter((p) => p.active && p.key)
    const hidden = params.filter((p) => !p.active)
    const next = pairs.map((pair, i) => ({
        id: shown[i]?.id ?? newId(),
        key: pair.key,
        value: pair.value,
        active: true,
    }))
    return [...next, ...hidden]
}
