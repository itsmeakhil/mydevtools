import type { ApiKeyEntry, ApiKeyEnv } from "@/store/api-key-vault-store"

/** Parse a decrypted API-key envelope payload; null on malformed JSON. */
export function parseApiKeyPayload(plain: string): Omit<ApiKeyEntry, "id" | "createdAt" | "updatedAt"> | null {
    try {
        const o = JSON.parse(plain)
        if (typeof o !== "object" || o === null) return null
        const env: ApiKeyEnv =
            o.env === "staging" || o.env === "production" ? o.env : "development"
        return {
            name: typeof o.name === "string" ? o.name : "",
            apiKey: typeof o.apiKey === "string" ? o.apiKey : "",
            secret: typeof o.secret === "string" ? o.secret : "",
            env,
            notes: typeof o.notes === "string" ? o.notes : "",
        }
    } catch {
        return null
    }
}

/**
 * Masked form shown on a card. Short values show nothing; longer ones show the
 * last 4 characters, and only long keys also show the first 4 (enough to tell
 * `sk_live_…` from `sk_test_…`), so at most a fifth of a key is ever visible.
 */
export function maskSecret(v: string): string {
    if (!v) return ""
    if (v.length < 12) return "•".repeat(8)
    if (v.length < 20) return "•".repeat(8) + v.slice(-4)
    return v.slice(0, 4) + "•".repeat(12) + v.slice(-4)
}

/** The token API Client requests and terminal panes use (see lib/secret-variables). */
export function vaultReference(name: string, field: "key" | "secret" = "key"): string {
    return `{{vault.${name.trim()}${field === "secret" ? ".secret" : ""}}}`
}

export type ApiKeyNameProblem = "duplicate" | "braces"

/**
 * References resolve by exact name (first match wins), so a second entry with
 * the same name could never be reached, and braces would end the `{{…}}` token.
 * An empty name is left to the required-field check.
 */
export function checkApiKeyName(
    name: string,
    entries: Pick<ApiKeyEntry, "id" | "name">[],
    selfId?: string
): ApiKeyNameProblem | null {
    const n = name.trim()
    if (!n) return null
    if (/[{}]/.test(n)) return "braces"
    if (entries.some((e) => e.id !== selfId && e.name.trim() === n)) return "duplicate"
    return null
}
