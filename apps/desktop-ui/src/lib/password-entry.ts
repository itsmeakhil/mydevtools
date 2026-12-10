import type { PasswordEntry, PasswordHistoryItem } from "@/store/password-store"

/** The fields a person types into the add / edit form. */
export type PasswordFields = Pick<PasswordEntry, "service" | "username" | "password"> & {
    url: string
    notes: string
    tags: string[]
    totpSecret: string
}

export const EMPTY_FIELDS: PasswordFields = {
    service: "", username: "", password: "", url: "", notes: "", tags: [], totpSecret: "",
}

/** Old passwords kept per entry, newest first. */
export const HISTORY_LIMIT = 5

export function toFields(entry: PasswordEntry): PasswordFields {
    return {
        service: entry.service,
        username: entry.username,
        password: entry.password,
        url: entry.url ?? "",
        notes: entry.notes ?? "",
        tags: entry.tags ?? [],
        totpSecret: entry.totpSecret ?? "",
    }
}

/**
 * When the password itself last changed. Entries saved before this field
 * existed fall back to `updatedAt`, which was the only clock they had.
 */
export function passwordAge(entry: Pick<PasswordEntry, "passwordChangedAt" | "updatedAt">): number {
    return entry.passwordChangedAt ?? entry.updatedAt
}

/**
 * The entry after an edit. Only a new password moves `passwordChangedAt` and
 * pushes the old one onto `history` — renaming or tagging an entry must not
 * make a two-year-old password look fresh. Everything the form doesn't know
 * about (favourite, history) is carried over.
 */
export function applyEdit(prev: PasswordEntry, fields: PasswordFields, now: number): PasswordEntry {
    const changed = fields.password !== prev.password
    const history: PasswordHistoryItem[] = changed
        ? [{ password: prev.password, replacedAt: now }, ...(prev.history ?? [])].slice(0, HISTORY_LIMIT)
        : prev.history ?? []
    return {
        ...prev,
        ...fields,
        passwordChangedAt: changed ? now : passwordAge(prev),
        history,
        updatedAt: now,
    }
}

/** What gets encrypted: everything but the row's own id and timestamps. */
export function encryptedPayload(entry: PasswordEntry): string {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, createdAt, updatedAt, ...rest } = entry
    return JSON.stringify(rest)
}

/** Ids of entries whose password is also used by another entry. */
export function reusedIds(passwords: PasswordEntry[]): Set<string> {
    const byPassword = new Map<string, string[]>()
    for (const p of passwords) {
        const ids = byPassword.get(p.password) ?? []
        ids.push(p.id)
        byPassword.set(p.password, ids)
    }
    const out = new Set<string>()
    for (const ids of byPassword.values()) if (ids.length > 1) ids.forEach((id) => out.add(id))
    return out
}

export type VaultSort = "name" | "date" | "strength"

/** Favourites first, then by `sort`. `score` is the entry's strength. */
export function sortEntries(
    entries: PasswordEntry[],
    sort: VaultSort,
    score: (e: PasswordEntry) => number,
): PasswordEntry[] {
    return [...entries].sort((a, b) => {
        if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1
        if (sort === "date") return b.updatedAt - a.updatedAt
        if (sort === "strength") return score(b) - score(a) || a.service.localeCompare(b.service)
        return a.service.localeCompare(b.service)
    })
}
