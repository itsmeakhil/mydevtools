/**
 * Asking for the new-task sheet from outside the Workspaces tool.
 *
 * The palette's always-on "New task" opens the tool's tab first, so the layout
 * that hosts the sheet may not be mounted yet: the request is kept until it
 * registers, then handed over once.
 */

type Listener = () => void

let listener: Listener | null = null
let pending = false

/** The host registers itself; the last one mounted wins, and there is only ever one. */
export function onOpenTaskSheet(f: Listener): () => void {
  listener = f
  if (pending) {
    pending = false
    f()
  }
  return () => {
    if (listener === f) listener = null
  }
}

export function openTaskSheet() {
  if (listener) listener()
  else pending = true
}
