/**
 * Opening the prompt box from anywhere in the app.
 *
 * The tools that have something worth asking an agent about — a failed query, a
 * response, a hunk, a broken command — are on their own routes, with no path to the
 * box through props. Each builds the text and asks for the box; nothing is sent until
 * the user reads it and presses Send, which is the whole point of prefilling rather
 * than dispatching.
 */

export interface PromptRequest {
  /** Text to start the box with. The user edits and sends it. */
  text?: string
  /** Pane to aim at, when the caller knows which agent it means. */
  paneId?: string
}

type Listener = (r: PromptRequest) => void

let listener: Listener | null = null

/** The host registers itself; the last one mounted wins, and there is only ever one. */
export function onOpenPromptBox(f: Listener): () => void {
  listener = f
  return () => {
    if (listener === f) listener = null
  }
}

/** True when a box is mounted to receive it, so a caller can hide its own button. */
export const promptBoxReady = () => listener !== null

export function openPromptBox(r: PromptRequest = {}) {
  listener?.(r)
}
