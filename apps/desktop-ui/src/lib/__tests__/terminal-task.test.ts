import { planTask, slug, taskReady, type TaskForm } from "@/lib/terminal/task"

const form = (over: Partial<TaskForm> = {}): TaskForm => ({ name: "Fix login", where: "newBranch", ...over })

describe("planTask", () => {
  it("puts the first prompt in the environment, never in the command line", () => {
    const p = planTask(form({ agent: "claude", prompt: '  rm -rf / "; echo pwned  ' }))
    expect(p.panes[0].run).toBe('claude "$TASK_PROMPT"')
    expect(p.panes[0].env).toEqual({ TASK_PROMPT: 'rm -rf / "; echo pwned' })
  })

  it("starts an agent that takes no prompt argument bare, with the prompt still there to use", () => {
    const p = planTask(form({ agent: "gemini", prompt: "ship it" }))
    expect(p.panes[0].run).toBe("gemini")
    expect(p.panes[0].env?.TASK_PROMPT).toBe("ship it")
  })

  it("gives every pane the environment and the port, and the agent only to the first", () => {
    const p = planTask(form({ agent: "claude", port: 4321, env: { API: "x" }, paneCount: 3 }))
    expect(p.panes).toHaveLength(3)
    expect(p.panes.map((x) => x.run)).toEqual(["claude", undefined, undefined])
    expect(p.panes[1].env).toEqual({ API: "x", TASK_PORT: "4321" })
    expect(p.task.port).toBe(4321)
  })

  it("asks for the worktree the chosen place needs", () => {
    expect(planTask(form({ where: "folder" })).worktree).toBeNull()
    expect(planTask(form()).worktree).toEqual({ kind: "newBranch", base: null })
    expect(planTask(form({ base: " release " })).worktree).toEqual({ kind: "newBranch", base: "release" })
    expect(planTask(form({ where: "existingBranch", branch: "release" })).worktree).toEqual({ kind: "existing", branch: "release" })
    expect(planTask(form({ where: "pr", pr: 42 })).worktree).toEqual({ kind: "pr", number: 42 })
  })

  it("records what the task is, so History and the header can say it", () => {
    expect(planTask(form({ where: "folder" })).task).toEqual({})
    expect(planTask(form({ base: "main", envName: "staging" })).task).toEqual({ managed: true, base: "main", envName: "staging" })
    expect(planTask(form({ where: "existingBranch", branch: "release" })).task).toEqual({ managed: true, base: "release" })
    expect(planTask(form({ where: "pr", pr: 7 })).task).toEqual({ managed: true, pr: 7 })
    expect(planTask(form({ name: "  Fix login  " })).name).toBe("Fix login")
  })
})

describe("planTask setup", () => {
  it("types setup as its own line before the agent, so a failed setup is visible", () => {
    const p = planTask(form({ agent: "claude", prompt: "go", setup: "  pnpm install  " }))
    expect(p.panes[0].run).toBe('pnpm install\nclaude "$TASK_PROMPT"')
  })

  it("runs setup with no agent, and not at all for a task in the project folder", () => {
    expect(planTask(form({ setup: "pnpm install" })).panes[0].run).toBe("pnpm install")
    expect(planTask(form({ where: "folder", agent: "claude", setup: "pnpm install" })).panes[0].run).toBe("claude")
    expect(planTask(form({ where: "folder", setup: "pnpm install" })).panes[0].run).toBeUndefined()
  })
})

describe("slug", () => {
  // Same cases as Rust's `slug_makes_safe_branch_names`: the preview must not lie.
  it("matches Rust's branch names", () => {
    expect(slug("Fix login bug!")).toBe("fix-login-bug")
    expect(slug("  --weird__name--  ")).toBe("weird-name")
    expect(slug("日本語")).toBe("task")
    expect(slug("a".repeat(60))).toHaveLength(48)
  })
})

describe("taskReady", () => {
  it("wants a name, and the ref the chosen place needs", () => {
    expect(taskReady(form({ name: "  " }))).toBe(false)
    expect(taskReady(form())).toBe(true)
    expect(taskReady(form({ where: "existingBranch" }))).toBe(false)
    expect(taskReady(form({ where: "existingBranch", branch: "main" }))).toBe(true)
    expect(taskReady(form({ where: "pr" }))).toBe(false)
    expect(taskReady(form({ where: "pr", pr: 3 }))).toBe(true)
  })
})
