/**
 * Which note the editor is holding unsaved edits for.
 *
 * `notes_append` writes a note through the API, behind the editor's back. If the
 * editor has edits of its own queued, its next autosave sends the whole body it
 * knows about and the appended text is gone. The editor therefore says when it is
 * dirty, and the tool refuses rather than racing the save.
 *
 * One note at a time: the editor shows one.
 */

let dirty: string | null = null

export const setNoteUnsaved = (id: string | null, isDirty: boolean) => {
  if (isDirty) dirty = id
  else if (dirty === id || id === null) dirty = null
}

export const noteHasUnsavedEdits = (id: string) => dirty === id

/** A note body was written behind the editor's back; it must reload before its next save. */
export const NOTE_CHANGED_EVENT = "notes:changed-outside"

export const noteChangedOutside = (id: string) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(NOTE_CHANGED_EVENT, { detail: id }))
}
