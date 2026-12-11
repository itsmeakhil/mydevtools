/**
 * "Send when idle": a prompt the user wrote for a pane that is busy, held until the
 * pane finishes its turn.
 *
 * Held in memory only. A queued prompt is something the user decided seconds ago
 * about what an agent is doing right now; surviving a restart, it would arrive in a
 * pane whose turn ended long before, with nobody watching.
 */

import { toast } from "sonner"
import { tabLeafIds } from "./layout"
import { submitToPane } from "./pane-input"
import type { TermStatus } from "./status"
import { useTerminalStore, type TerminalProject } from "@/store/terminal-store"

/** Pane id → the text waiting for it. One message per pane: a second prompt is appended to it. */
export type PromptQueue = Record<string, string>

/** A pane takes a prompt when it is between turns: idle (no status at all) or done. */
export const sendable = (status: TermStatus | undefined) => status === undefined || status === "done"

/**
 * What to send now and what to keep waiting. A pane that no longer exists drops its
 * prompt: there is nothing left to answer, and the next pane to reuse the id would
 * not be the one the user wrote to.
 */
export function queueStep(
  queue: PromptQueue,
  statuses: Record<string, TermStatus>,
  live: ReadonlySet<string>,
): { queue: PromptQueue; send: [string, string][]; dropped: string[] } {
  const keep: PromptQueue = {}
  const send: [string, string][] = []
  const dropped: string[] = []
  for (const [paneId, text] of Object.entries(queue)) {
    if (!live.has(paneId)) dropped.push(paneId)
    else if (sendable(statuses[paneId])) send.push([paneId, text])
    else keep[paneId] = text
  }
  return { queue: keep, send, dropped }
}

/** Every pane the app currently has, helpers included. */
export const livePanes = (projects: TerminalProject[]) =>
  new Set(projects.flatMap((p) => p.tabs.flatMap((t) => tabLeafIds(t))))

// ---- the live queue ----

let queue: PromptQueue = {}
const listeners = new Set<() => void>()

const announce = () => listeners.forEach((f) => f())

/** For a dialog that shows what is waiting; returns an unsubscribe. */
export function onQueueChange(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

export const queuedFor = (paneId: string): string | undefined => queue[paneId]

/**
 * Holds `text` for `paneId`. A prompt already waiting keeps its place and this one follows
 * it in the same message, so queueing twice never drops what was queued first.
 */
export function queuePrompt(paneId: string, text: string) {
  const before = queue[paneId]
  queue = { ...queue, [paneId]: before ? `${before}\n\n${text}` : text }
  announce()
  // The pane may already be between turns (it finished while the box was open).
  flush()
}

export function cancelPrompt(paneId: string) {
  const { [paneId]: gone, ...rest } = queue
  if (gone === undefined) return
  queue = rest
  announce()
}

/** Sends what is due and forgets what has no pane left. Safe to call on every change. */
export function flush() {
  if (Object.keys(queue).length === 0) return
  const s = useTerminalStore.getState()
  const step = queueStep(queue, s.statuses, livePanes(s.projects))
  if (step.send.length === 0 && step.dropped.length === 0) return
  queue = step.queue
  announce()
  for (const [paneId, text] of step.send)
    submitToPane(paneId, text).catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
}

/**
 * Watches the statuses so a held prompt goes out the moment its pane is between
 * turns. One subscription for the app; call it once and keep the unsubscribe.
 */
export const startPromptQueue = () =>
  useTerminalStore.subscribe((s, prev) => {
    if (s.statuses !== prev.statuses || s.projects !== prev.projects) flush()
  })
