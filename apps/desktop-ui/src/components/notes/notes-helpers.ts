import type { Note } from "@/app/app/notes/types/Note";
import { extractPlainText } from "@/app/app/notes/utils/noteContentUtils";

export type SortKey = "createdAt" | "updatedAt" | "title";
export type SortDir = "asc" | "desc";

// Module-level plain-text cache for sidebar search, keyed by note id. Notes hold
// metadata only (bodies live in NotesContentContext), so entries are written
// explicitly by the search-index warm and by every content save.
// ponytail: one entry per note, no cap — evicting made body search silently miss.
// Bounded by the note count; use an index in the store if that ever gets heavy.
const plainTextCache = new Map<string, string>();

function cacheSet(id: string, text: string): void {
    plainTextCache.set(id, text);
}

/** Sidebar preferences that should survive a restart. */
export function readPref<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(`notes-${key}`);
        return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
        return fallback;
    }
}

export function writePref(key: string, value: unknown): void {
    try {
        localStorage.setItem(`notes-${key}`, JSON.stringify(value));
    } catch {
        // storage full or unavailable: the preference just does not persist
    }
}

/** Cache a note's body as searchable plain text. */
export function setCachedPlainText(id: string, content: unknown): void {
    cacheSet(id, extractPlainText(content));
}

/** Forget one note's text (deleted note — plaintext shouldn't linger in memory). */
export function deleteCachedPlainText(id: string): void {
    plainTextCache.delete(id);
}

/** Drop all plaintext (vault lock — decrypted bodies must not survive it). */
export function clearPlainTextCache(): void {
    plainTextCache.clear();
}

/**
 * Plain text for search. Returns "" for a metadata-only note whose body hasn't
 * been warmed yet — such notes stay title/tag-searchable until the index warms.
 */
export function getCachedPlainText(note: Note): string {
    const hit = plainTextCache.get(note.id);
    if (hit !== undefined) return hit;
    if (note.content == null) return "";
    const v = extractPlainText(note.content);
    cacheSet(note.id, v);
    return v;
}

// ── Pending-save queue ────────────────────────────────────────────────────────
// The editor shares ONE debounced save across title, tags and body, so a title
// keystroke landing inside the body's debounce window would otherwise replace
// the queued body edit with itself. Updates are queued per note and merged.

export type PendingUpdates = Map<string, Partial<Note>>;

/** Queue one note update; later edits win field-by-field. */
export function mergePendingUpdate(
    queue: PendingUpdates,
    id: string,
    updates: Partial<Note>,
): void {
    queue.set(id, { ...queue.get(id), ...updates });
}

/** Put a failed batch back in the queue without clobbering newer edits. */
export function requeuePendingUpdates(
    queue: PendingUpdates,
    batch: Array<[string, Partial<Note>]>,
): void {
    for (const [id, updates] of batch) queue.set(id, { ...updates, ...queue.get(id) });
}

/** Every note below `id`, at any depth. */
export function descendantIds(notes: Note[], id: string): Set<string> {
    const children = buildChildrenMap(notes);
    const out = new Set<string>();
    const stack = [id];
    while (stack.length) {
        for (const child of children.get(stack.pop()!) ?? []) {
            if (child.id !== id && !out.has(child.id)) {
                out.add(child.id);
                stack.push(child.id);
            }
        }
    }
    return out;
}

/**
 * Show at the top level any note whose parent chain loops or leads nowhere.
 * Without this such a branch is invisible, and expanding a loop never ends.
 * Display only: nothing is written until the user moves the note.
 */
export function detachCycles(notes: Note[]): Note[] {
    const byId = new Map(notes.map((n) => [n.id, n]));
    const rooted = new Set<string>();
    const cut = new Set<string>();
    for (const note of notes) {
        const chain = new Set<string>();
        let cur: Note | undefined = note;
        while (cur && !rooted.has(cur.id)) {
            chain.add(cur.id);
            const parent: Note | undefined = cur.parentId ? byId.get(cur.parentId) : undefined;
            if (cur.parentId && (!parent || chain.has(parent.id))) {
                cut.add(cur.id);
                break;
            }
            cur = parent;
        }
        chain.forEach((id) => rooted.add(id));
    }
    return cut.size ? notes.map((n) => (cut.has(n.id) ? { ...n, parentId: null } : n)) : notes;
}

// Pre-computed map from parentId -> children (avoids O(n²) per render)
export type ChildrenMap = Map<string | null, Note[]>;

export function buildChildrenMap(notes: Note[]): ChildrenMap {
    const map: ChildrenMap = new Map();
    for (const note of notes) {
        const pid = note.parentId ?? null;
        if (!map.has(pid)) map.set(pid, []);
        map.get(pid)!.push(note);
    }
    return map;
}
