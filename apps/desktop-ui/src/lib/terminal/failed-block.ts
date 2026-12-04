/**
 * The newest failed command of each pane, so the prompt box can mention it.
 *
 * Command blocks live in a pane's xterm buffer, which only that pane's component can
 * read; a dialog cannot reach it. The pane therefore records the text of a block the
 * moment it ends badly, which is also the only moment the output is still
 * addressable — the buffer scrolls and the markers are disposed later.
 *
 * In memory, newest only, per pane: this is "the thing that just broke", not history.
 */

export interface FailedBlock {
  command: string
  exit: number
  output: string
  at: number
}

const latest = new Map<string, FailedBlock>()

export function rememberFailedBlock(paneId: string, b: Omit<FailedBlock, "at">) {
  if (!b.command.trim()) return
  latest.set(paneId, { ...b, at: Date.now() })
}

export const lastFailedBlock = (paneId: string): FailedBlock | undefined => latest.get(paneId)

export const forgetFailedBlocks = (paneId: string) => latest.delete(paneId)
