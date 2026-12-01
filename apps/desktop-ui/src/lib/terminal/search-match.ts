import type { TerminalProject } from "@/store/terminal-store"

/** An open tab whose name contains the query, with what the search row needs to draw itself. */
export interface TabMatch {
  projectId: string
  projectName: string
  tabId: string
  name: string
  file?: string
  worktree: boolean
}

/** Open tabs matching `query` by name, across every project. Case-insensitive; empty matches none. */
export function matchTabs(projects: TerminalProject[], query: string): TabMatch[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return projects.flatMap((p) =>
    p.tabs
      .filter((t) => t.name.toLowerCase().includes(q))
      .map((t) => ({ projectId: p.id, projectName: p.name, tabId: t.id, name: t.name, file: t.file, worktree: !!t.worktree })),
  )
}
