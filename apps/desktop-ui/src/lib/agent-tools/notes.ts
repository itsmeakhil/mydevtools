/**
 * The agent's side of Notes. Bodies are encrypted in the UI, so only this side can
 * read or write one: a locked vault fails closed here as everywhere else.
 *
 * Three tools, and append is the only write. There is no overwrite and no delete: an
 * agent that misreads a note should not be able to replace what the user wrote, and
 * appending leaves every earlier version of the text in place above it.
 */

import { apiRequest } from "@/lib/backend-api"
import { decryptField, encryptField, isEnvelope, type ContentEnvelope } from "@/lib/content-envelope"
import { noteHasUnsavedEdits } from "@/lib/notes/unsaved"
import { useMasterKeyStore } from "@/store/master-key-store"
import { Refused, type ToolRequest } from "@/lib/agent-tools/tools"

/** Enough notes to find the one meant; not the user's whole notebook. */
export const PAGE = 200
/** Longest body handed to an agent in one read. */
export const BODY_MAX = 32 * 1024
const APPEND_MAX = 8 * 1024

interface NoteDoc {
  id: string
  title?: string
  content?: unknown
  tags?: string[]
  updatedAt?: string
}

const args = (req: ToolRequest) => (req.args ?? {}) as Record<string, unknown>

function key(): CryptoKey {
  const k = useMasterKeyStore.getState().encryptionKey
  // Fail closed: a note body is only readable with the master key, and a tool call
  // is not a reason to unlock the vault.
  if (!k) throw new Refused("the vault is locked")
  return k
}

/** Markdown, or the legacy rich-editor tree a note may still hold. */
async function body(note: NoteDoc): Promise<string> {
  if (!isEnvelope(note.content)) return typeof note.content === "string" ? note.content : ""
  const text = await decryptField<unknown>(key(), note.content as ContentEnvelope)
  return typeof text === "string" ? text : JSON.stringify(text ?? "")
}

const list = () => apiRequest<NoteDoc[]>("GET", `/api/v1/notes?skip=0&limit=${PAGE}`)

/** Matched by id first, then by exact title, then by a unique partial title. */
async function find(wanted: string): Promise<NoteDoc> {
  const notes = (await list()) ?? []
  const byId = notes.find((n) => n.id === wanted)
  if (byId) return byId
  const lower = wanted.toLowerCase()
  const exact = notes.filter((n) => (n.title ?? "").toLowerCase() === lower)
  const hits = exact.length > 0 ? exact : notes.filter((n) => (n.title ?? "").toLowerCase().includes(lower))
  if (hits.length === 0) throw new Refused(`no note: ${wanted}`)
  if (hits.length > 1) throw new Refused(`more than one note matches "${wanted}"; use its id`)
  return hits[0]
}

export const NOTES_TOOLS = {
  notes_list: {
    group: "notes",
    run: async () => {
      const notes = (await list()) ?? []
      // Titles and ids only. A list of every body is both a context full of the
      // user's writing and more than any question needs.
      return { notes: notes.map((n) => ({ id: n.id, title: n.title ?? "", updatedAt: n.updatedAt })) }
    },
  },
  notes_read: {
    group: "notes",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const wanted = typeof a.note === "string" ? a.note.trim() : ""
      if (!wanted) throw new Refused("no note named")
      const note = await find(wanted)
      // The list has no bodies, so the note itself is fetched for its content.
      const full = await apiRequest<NoteDoc>("GET", `/api/v1/notes/${encodeURIComponent(note.id)}`)
      const text = await body(full ?? note)
      return {
        id: note.id,
        title: note.title ?? "",
        content: text.length > BODY_MAX ? `${text.slice(0, BODY_MAX)}\n…` : text,
        truncated: text.length > BODY_MAX || undefined,
      }
    },
  },
  notes_append: {
    group: "notes",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const wanted = typeof a.note === "string" ? a.note.trim() : ""
      const text = typeof a.text === "string" ? a.text : ""
      if (!wanted) throw new Refused("no note named")
      if (!text.trim()) throw new Refused("nothing to append")
      if (text.length > APPEND_MAX) throw new Refused(`text is longer than ${APPEND_MAX} characters`)
      const note = await find(wanted)
      // The editor's next autosave sends the whole body it knows about, which would
      // drop whatever was appended behind its back.
      if (noteHasUnsavedEdits(note.id)) throw new Refused("that note is open with unsaved edits")
      const full = await apiRequest<NoteDoc>("GET", `/api/v1/notes/${encodeURIComponent(note.id)}`)
      const before = await body(full ?? note)
      const next = before.replace(/\s+$/, "")
      const content = next ? `${next}\n\n${text.trim()}\n` : `${text.trim()}\n`
      await apiRequest<NoteDoc>("PATCH", `/api/v1/notes/${encodeURIComponent(note.id)}`, {
        content: await encryptField(key(), content),
      })
      return { id: note.id, title: note.title ?? "", appended: text.trim().length }
    },
  },
}
