/**
 * Two-way sync between the URL bar and the Params table.
 *
 * Storage stays as it was: `tab.url` holds the URL without its query, and the
 * query lives in `tab.params`, which every send path (proxy, code generation,
 * runner, CLI) appends. The URL bar shows `composeUrlWithParams(url, params)`;
 * typing in it runs `splitUrlQuery`, which moves the query into `params`.
 * Disabled params stay in the table but are left out of the URL, as in Postman.
 *
 * Values are kept decoded in the table (sending re-encodes them through
 * URLSearchParams), so a pasted `?q=a%20b` shows `q` = `a b`.
 */
import type { KeyValueItem } from "@/components/api-client/types"

function decode(text: string): string {
    const spaced = text.replace(/\+/g, " ")
    try {
        return decodeURIComponent(spaced)
    } catch {
        return spaced
    }
}

/** Escape only what would change how the query splits back apart. */
function encodeKey(text: string): string {
    return text.replace(/%/g, "%25").replace(/&/g, "%26").replace(/#/g, "%23").replace(/=/g, "%3D").replace(/\+/g, "%2B")
}
function encodeValue(text: string): string {
    return text.replace(/%/g, "%25").replace(/&/g, "%26").replace(/#/g, "%23").replace(/\+/g, "%2B")
}

/** `base?query#hash` → its three parts (query and hash without their markers). */
function splitParts(url: string): { base: string; query: string | null; hash: string } {
    const hashAt = url.indexOf("#")
    const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt)
    const hash = hashAt === -1 ? "" : url.slice(hashAt)
    const queryAt = beforeHash.indexOf("?")
    if (queryAt === -1) return { base: beforeHash, query: null, hash }
    return { base: beforeHash.slice(0, queryAt), query: beforeHash.slice(queryAt + 1), hash }
}

/** Parse a raw query string (no leading `?`) into key/value pairs. */
export function parseQueryString(query: string): { key: string; value: string }[] {
    if (!query) return []
    return query
        .split("&")
        .filter((part) => part !== "")
        .map((part) => {
            const eq = part.indexOf("=")
            return eq === -1
                ? { key: decode(part), value: "" }
                : { key: decode(part.slice(0, eq)), value: decode(part.slice(eq + 1)) }
        })
}

/** The query the URL bar shows for these params (active rows with a key only). */
export function buildQueryString(params: KeyValueItem[]): string {
    return params
        .filter((p) => p.active && p.key)
        .map((p) => (p.value === "" ? encodeKey(p.key) : `${encodeKey(p.key)}=${encodeValue(p.value)}`))
        .join("&")
}

/** What the URL bar shows: the stored URL with the active params as its query. */
export function composeUrlWithParams(url: string, params: KeyValueItem[]): string {
    const query = buildQueryString(params)
    if (!query) return url
    const { base, query: existing, hash } = splitParts(url)
    // Older tabs (and imports) can carry a query in the URL itself; sending
    // appends params after it, so show them the same way.
    const joined = existing ? `${existing}&${query}` : query
    return `${base}?${joined}${hash}`
}

/**
 * A URL typed into the bar → the URL to store (no query) and the new params.
 * Active rows are reused in order so their ids survive edits; disabled rows
 * keep their place untouched; extra pairs are appended as new rows.
 */
export function splitUrlQuery(
    typed: string,
    params: KeyValueItem[],
    newId: () => string = () => crypto.randomUUID(),
): { url: string; params: KeyValueItem[] } {
    const { base, query, hash } = splitParts(typed)
    const pairs = parseQueryString(query ?? "")
    const next: KeyValueItem[] = []
    let i = 0
    for (const item of params) {
        if (!item.active) {
            next.push(item)
        } else if (!item.key) {
            // A blank row someone just added in the table: keep it.
            next.push(item)
        } else if (i < pairs.length) {
            const pair = pairs[i++]
            next.push(item.key === pair.key && item.value === pair.value ? item : { ...item, ...pair })
        }
        // An active row with no matching pair was deleted from the URL: drop it.
    }
    for (; i < pairs.length; i++) {
        next.push({ id: newId(), key: pairs[i].key, value: pairs[i].value, active: true })
    }
    const unchanged = next.length === params.length && next.every((p, n) => p === params[n])
    return { url: `${base}${hash}`, params: unchanged ? params : next }
}

/** True when two URL-bar strings describe the same URL and params. */
export function sameComposedUrl(a: string, b: string): boolean {
    if (a === b) return true
    const pa = splitParts(a)
    const pb = splitParts(b)
    if (pa.base !== pb.base || pa.hash !== pb.hash) return false
    const qa = parseQueryString(pa.query ?? "")
    const qb = parseQueryString(pb.query ?? "")
    return qa.length === qb.length && qa.every((p, n) => p.key === qb[n].key && p.value === qb[n].value)
}

/**
 * A draft tab's name from its URL: the path (`/todos/1`), or the host when the
 * path is empty. The tab bar truncates, so leading with the scheme and host
 * showed only "https://jsonp…" for every tab.
 */
export function tabNameFromUrl(url: string): string {
    const trimmed = url.trim()
    if (!trimmed) return ""
    const { base } = splitParts(trimmed)
    const afterScheme = base.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    const slash = afterScheme.indexOf("/")
    if (slash === -1) return afterScheme || trimmed
    const path = afterScheme.slice(slash)
    return path === "/" ? afterScheme.slice(0, slash) || trimmed : path
}
