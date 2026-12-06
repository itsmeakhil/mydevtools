import { toast } from "sonner"
import { terminalWrite } from "@/lib/desktop/terminal-bridge"
import { encodeInput } from "./util"

/**
 * Types `command` into a pane and stops there: the user reads it and presses Enter themselves.
 * Every git and `gh` action the panels offer goes through this, so nothing that rewrites history,
 * pushes or merges ever runs from a click.
 */
export const typeInPane = (paneId: string, command: string) =>
  terminalWrite(paneId, encodeInput(command)).catch((e) => toast.error(e instanceof Error ? e.message : String(e)))

/**
 * Everything a terminal reads as a command rather than as text: C0 and C1 controls,
 * minus the tab and newline a prompt legitimately contains. An ESC would let the
 * text move the cursor, close bracketed paste early or drive the program's own key
 * bindings, so what the user typed into the box would not be what the pane receives.
 */
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

/** Wrapped in bracketed paste so a newline is text to the program, not a submit. */
const bracketed = (text: string) => `\u001b[200~${text}\u001b[201~`

/**
 * Sends `text` to a pane and presses Enter, which `typeInPane` deliberately does not:
 * this is the user's own prompt, written in a box and sent on purpose, not a command a
 * panel composed for them to read first.
 *
 * Rejects rather than toasts, so a caller holding queued text can keep it. Async so that
 * every failure — bad text or a write the pane refused — is a rejection: a synchronous
 * throw slips past `.catch`, and a caller's try/catch misses the rejection.
 */
export async function submitToPane(paneId: string, text: string): Promise<void> {
  const body = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "")
  if (!body.trim()) throw new Error("nothing to send")
  if (CONTROLS.test(body)) throw new Error("the prompt contains control characters")
  // One line needs no bracketing, and some programs read a bracketed single line as a
  // paste to confirm rather than a prompt to answer.
  await terminalWrite(paneId, encodeInput(`${body.includes("\n") ? bracketed(body) : body}\r`))
}
