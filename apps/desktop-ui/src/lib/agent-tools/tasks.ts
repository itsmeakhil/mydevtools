import { tabStatus, type TermStatus } from "@/lib/terminal/status"
import type { TerminalProject } from "@/store/terminal-store"

/** One task as an agent sees it: no paths, no ids of anything but the task itself. */
export interface TaskView {
  id: string
  name: string
  /** Branch of its worktree; absent when the task runs in the project folder. */
  branch?: string
  base?: string
  pr?: number
  port?: number
  review?: "ready" | "reviewed"
  /** The tab's own status: waiting on a person outranks finished, then running. */
  status: TermStatus
}

/**
 * The project's tasks for `tasks_list`. Pure: the caller passes the pane statuses,
 * which live outside the saved state.
 */
export function taskList(project: TerminalProject, statuses: Record<string, TermStatus>): TaskView[] {
  return project.tabs
    .filter((t) => t.task)
    .map((t) => {
      const { base, pr, port, review } = t.task!
      return {
        id: t.id,
        name: t.name,
        ...(t.worktree?.branch ? { branch: t.worktree.branch } : {}),
        ...(base ? { base } : {}),
        ...(pr ? { pr } : {}),
        ...(port ? { port } : {}),
        ...(review ? { review } : {}),
        status: tabStatus(t, statuses) ?? "idle",
      }
    })
}
