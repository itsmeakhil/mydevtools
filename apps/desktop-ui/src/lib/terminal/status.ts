import type { TerminalProject } from "@/store/terminal-store"
import { tabLeafIds, type SplitNode } from "./layout"

/** waiting = blocked on the user; done = finished a turn, ready for review. */
export type TermStatus = "idle" | "running" | "waiting" | "done"

/** Who reported a status: the program itself (hooks, OSC 7501), the shell (OSC 133), or the screen reader. */
export type StatusSource = "program" | "shell" | "screen"

/** Waiting or done: shown in Needs-you, counted on badges, cleared by looking at the pane. */
export const needsAttention = (s: TermStatus | undefined): s is "waiting" | "done" => s === "waiting" || s === "done"

export interface NeedsYouItem {
  terminalId: string
  status: "waiting" | "done"
  projectId: string
  projectName: string
  terminalName: string
}

/** Blocked panes first, then finished ones; project/tab order within each. */
export function needsYou(projects: TerminalProject[], statuses: Record<string, TermStatus>): NeedsYouItem[] {
  const out: NeedsYouItem[] = []
  for (const p of projects)
    for (const t of p.tabs)
      for (const id of tabLeafIds(t)) {
        const status = statuses[id]
        if (needsAttention(status))
          out.push({ terminalId: id, status, projectId: p.id, projectName: p.name, terminalName: t.terminalNames[id] ?? t.name })
      }
  return out.sort((a, b) => Number(a.status === "done") - Number(b.status === "done"))
}

/**
 * A project's tabs with the pinned ones first, order otherwise untouched. The
 * sidebar and the tab bar both show this, so a pinned task is in the same place
 * in both and ⌘1…⌘9 still counts what the user sees.
 */
export const pinnedFirst = <T extends { task?: { pinned?: boolean } }>(tabs: readonly T[]): T[] =>
  tabs.some((t) => t.task?.pinned)
    ? [...tabs].sort((a, b) => Number(b.task?.pinned === true) - Number(a.task?.pinned === true))
    : (tabs as T[])

export interface ReadyTask {
  projectId: string
  projectName: string
  tabId: string
  tabName: string
  /** The folder its panes work in: its own checkout, or the project's. */
  folder: string
  /** A pane of the tab, so opening the row can focus one; absent for a tab with none. */
  paneId?: string
}

/**
 * Task tabs whose work is done and unreviewed, across every project: a pane of
 * theirs finished and nothing has started since, and the user has not said they
 * looked. Project order, pinned tabs first inside each project — the order the
 * sidebar lists them in.
 */
export function readyToReview(projects: TerminalProject[]): ReadyTask[] {
  const out: ReadyTask[] = []
  for (const p of projects)
    for (const t of pinnedFirst(p.tabs))
      if (t.task?.review === "ready")
        out.push({
          projectId: p.id,
          projectName: p.name,
          tabId: t.id,
          tabName: t.name,
          folder: t.worktree?.path ?? p.path,
          paneId: tabLeafIds(t)[0],
        })
  return out
}

/** One status for a whole tab, shown on its chip and its sidebar row: blocked outranks finished, then running. */
export const tabStatus = (tab: { layout: SplitNode; file?: string }, statuses: Record<string, TermStatus>): TermStatus | undefined => {
  const all = tabLeafIds(tab).map((id) => statuses[id])
  return all.includes("waiting") ? "waiting" : all.includes("done") ? "done" : all.includes("running") ? "running" : undefined
}

export const projectWaitingCount = (p: TerminalProject, statuses: Record<string, TermStatus>) =>
  p.tabs.reduce((n, t) => n + tabLeafIds(t).filter((id) => needsAttention(statuses[id])).length, 0)

/** Counts only terminals that still exist in `projects` (closed panes can't inflate it). */
export const totalWaiting = (projects: TerminalProject[], statuses: Record<string, TermStatus>) =>
  projects.reduce((n, p) => n + projectWaitingCount(p, statuses), 0)

/** Panes that just started needing you (entered waiting/done, or switched between them). */
export const newlyNeedingYou = (prev: Record<string, TermStatus>, next: Record<string, TermStatus>) =>
  Object.keys(next).filter((id) => needsAttention(next[id]) && prev[id] !== next[id])
