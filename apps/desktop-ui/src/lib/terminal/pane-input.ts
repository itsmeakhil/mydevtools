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
