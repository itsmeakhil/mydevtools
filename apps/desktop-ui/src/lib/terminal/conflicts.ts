/**
 * Which tasks are working on the same files.
 *
 * Two tasks that have touched one file are not in conflict yet — git merges
 * disjoint edits in one file every day — so this is a hint, never a verdict:
 * the row says "also changed in <task>" and nothing stronger.
 */

/** One task's own checkout, which is the only thing worth asking git about. */
export interface TaskFolder {
  tabId: string
  path: string
  base?: string
}

/**
 * Tasks to compare, grouped by project. Only tabs with a worktree of their own:
 * tasks that share the project folder share every file by construction, so
 * saying so would be noise. A project with fewer than two is left out, which is
 * what stops the poll from running at all for most people.
 */
export const conflictGroups = (
  projects: readonly {
    tabs: readonly { id: string; worktree?: { path: string } | null; task?: { base?: string } | null }[]
  }[],
): TaskFolder[][] =>
  projects
    .map((p) =>
      p.tabs
        .filter((t) => !!t.worktree?.path)
        .map((t) => ({ tabId: t.id, path: t.worktree!.path, base: t.task?.base })),
    )
    .filter((g) => g.length > 1)

export interface Overlap {
  /** The other task's tab id. */
  with: string
  /** Files both have touched, in the order the first task reported them. */
  files: string[]
}

/**
 * `touched` maps a tab id to the files that task has changed since its base.
 * The answer is symmetric: a pair shows up under both tabs, so either row can
 * warn on its own. A tab with no overlap is left out entirely.
 */
export function overlaps(touched: Record<string, string[]>): Record<string, Overlap[]> {
  const ids = Object.keys(touched)
  const sets = new Map(ids.map((id) => [id, new Set(touched[id])]))
  const out: Record<string, Overlap[]> = {}
  for (const a of ids) {
    for (const b of ids) {
      if (a === b) continue
      const other = sets.get(b)!
      const files = touched[a].filter((f) => other.has(f))
      if (files.length) (out[a] ??= []).push({ with: b, files })
    }
  }
  return out
}
