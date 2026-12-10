/** "Open this note" from outside Notes (a dashboard row), whether or not Notes is mounted yet. */
export const OPEN_NOTE_EVENT = "notes:open"

let pending: string | null = null

export const requestOpenNote = (id: string) => {
  pending = id
  window.dispatchEvent(new Event(OPEN_NOTE_EVENT))
}

export const takeOpenNote = () => {
  const id = pending
  pending = null
  return id
}
