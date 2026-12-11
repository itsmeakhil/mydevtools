import { useTerminalStore } from "@/store/terminal-store"
import { typeInPane } from "./pane-input"

/**
 * A pane among `leaves` that runs a shell rather than an agent: the focused one when it
 * qualifies, else the first. Git and `gh` commands typed into an agent's TUI land in its
 * prompt box, not the shell.
 */
export function shellPane(leaves: string[], focused: string | null, agents: Record<string, string>): string | null {
  if (focused && leaves.includes(focused) && !agents[focused]) return focused
  return leaves.find((id) => !agents[id]) ?? null
}

/** Types `command` into a shell pane of the tab, splitting one off the first pane when every pane is an agent. */
export function typeInShell(leaves: string[], command: string): void {
  const s = useTerminalStore.getState()
  const id = shellPane(leaves, s.focusedTerminalId, s.agents)
  if (id) {
    s.focusTerminal(id)
    void typeInPane(id, command)
  } else if (leaves[0]) {
    s.splitShellWith(leaves[0], command)
  }
}
