import { agentRun } from "./agents"
import type { WorktreeMode } from "@/lib/desktop/terminal-bridge"
import type { TabTask } from "@/store/terminal-store"

/** What the new-task sheet collects. `env` is already resolved: this module never decrypts. */
export interface TaskForm {
  name: string
  /** "folder": run in the project itself; the rest each get a worktree. */
  where: "folder" | "newBranch" | "existingBranch" | "pr"
  /** New branch: the ref to cut from (the current HEAD when empty). */
  base?: string
  /** Existing branch: the one to check out. */
  branch?: string
  pr?: number
  /** Agent CLI to start in the first pane, e.g. `claude`. */
  agent?: string
  /** Environment Manager set name, for the task's own record. */
  envName?: string
  /** That set's variables, resolved by the caller. */
  env?: Record<string, string>
  /** Port for the task, from `terminalFreePort`. */
  port?: number
  /** First prompt for the agent. */
  prompt?: string
  /** The project file's `worktree.setup`, for a task that gets a worktree of its own. */
  setup?: string
  /** Panes the chosen layout has; every one gets the task's environment. */
  paneCount?: number
}

export interface TaskPlan {
  name: string
  /** `null`: no worktree, the task runs in the project folder. */
  worktree: WorktreeMode | null
  panes: { run?: string; env?: Record<string, string> }[]
  task: TabTask
}

/**
 * Turn the sheet's fields into what `newTab` needs. Pure: the caller makes the
 * worktree, allocates the port and masks the environment.
 *
 * The first prompt travels as `TASK_PROMPT` and the launch command references it, so the
 * user's text is never quoted into a shell line. `TASK_PORT` is the task's port — not
 * `PORT`, which would silently change what the project's own tools do.
 */
export function planTask(form: TaskForm): TaskPlan {
  const name = form.name.trim()
  const prompt = form.prompt?.trim()
  const env = {
    ...form.env,
    ...(prompt ? { TASK_PROMPT: prompt } : {}),
    ...(form.port ? { TASK_PORT: String(form.port) } : {}),
  }
  const agent = form.agent ? agentRun(form.agent, !!prompt) : undefined
  // Setup is its own line, not `setup && agent`: joined with &&, a setup failure would
  // look to the user like the agent refusing to start. Only a worktree task gets it.
  const setup = worktreeMode(form) ? form.setup?.trim() : undefined
  const run = [setup, agent].filter(Boolean).join("\n") || undefined
  const count = Math.max(1, form.paneCount ?? 1)
  // Only the first pane runs the agent; the rest are the user's own shells in the same place.
  const panes = Array.from({ length: count }, (_, i) => ({ ...(i === 0 && run ? { run } : {}), env }))

  return {
    name,
    worktree: worktreeMode(form),
    panes,
    task: {
      ...(form.where !== "folder" ? { managed: true } : {}),
      ...(form.where === "newBranch" && form.base ? { base: form.base } : {}),
      ...(form.where === "existingBranch" && form.branch ? { base: form.branch } : {}),
      ...(form.where === "pr" && form.pr ? { pr: form.pr } : {}),
      ...(form.envName ? { envName: form.envName } : {}),
      ...(form.port ? { port: form.port } : {}),
    },
  }
}

function worktreeMode(form: TaskForm): WorktreeMode | null {
  switch (form.where) {
    case "folder":
      return null
    case "newBranch":
      return { kind: "newBranch", base: form.base?.trim() || null }
    case "existingBranch":
      return { kind: "existing", branch: form.branch ?? "" }
    case "pr":
      return { kind: "pr", number: form.pr ?? 0 }
  }
}

/**
 * The branch and folder name a task gets, mirroring Rust's `git::slug` so the sheet can
 * show it before anything is created. Keep the two in step.
 */
export function slug(name: string): string {
  let s = ""
  for (const c of name.trim().toLowerCase()) {
    if (/[a-z0-9]/.test(c)) s += c
    else if (s && !s.endsWith("-")) s += "-"
  }
  return s.slice(0, 48).replace(/-+$/, "") || "task"
}

/** Is the form complete enough to open? */
export const taskReady = (form: TaskForm) =>
  !!form.name.trim() &&
  (form.where !== "existingBranch" || !!form.branch) &&
  (form.where !== "pr" || !!form.pr)
