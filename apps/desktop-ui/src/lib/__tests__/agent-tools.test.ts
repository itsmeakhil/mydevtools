import { parseToolRequest, runTool, type ToolFn } from "@/lib/agent-tools/tools"
import { taskList } from "@/lib/agent-tools/tasks"
import { AGENT_TOOLS } from "@/lib/agent-tools/registry"
import { leaf, splitAt } from "@/lib/terminal/layout"
import type { TerminalProject, TerminalTab } from "@/store/terminal-store"

const body = (over: Record<string, unknown> = {}) => ({
  tool: "tasks_list",
  group: "tasks",
  args: null,
  projectId: "p1",
  pane: "pane-1",
  maxBytes: 1000,
  connections: [],
  ...over,
})

const reg = (run: ToolFn, group = "tasks") => ({ tasks_list: { group, run } })

/** Most tests care about dispatch, not the vault: unlocked. */
const unlocked = () => false

describe("runTool", () => {
  it("answers with the tool's value", async () => {
    await expect(runTool(reg(() => ({ tasks: [] })), body(), unlocked)).resolves.toEqual({ tasks: [] })
  })

  it("refuses an unknown tool and a group that does not match it", async () => {
    await expect(runTool(reg(() => 1), body({ tool: "drop_table" }), unlocked)).rejects.toThrow("no such tool: drop_table")
    await expect(runTool(reg(() => 1, "notes"), body(), unlocked)).rejects.toThrow("no such tool")
  })

  it("refuses an answer too big for an agent's context", async () => {
    const big = { rows: "x".repeat(2000) }
    await expect(runTool(reg(() => big), body(), unlocked)).rejects.toThrow("result too large")
    await expect(runTool(reg(() => big), body({ maxBytes: 4000 }), unlocked)).resolves.toEqual(big)
  })

  it("will not take a cap bigger than its own", () => {
    expect(parseToolRequest(body({ maxBytes: 99_000_000 })).maxBytes).toBe(256 * 1024)
    expect(parseToolRequest(body({ maxBytes: 0 })).maxBytes).toBe(256 * 1024)
    expect(parseToolRequest(body({ connections: ["a", 7, "b"] })).connections).toEqual(["a", "b"])
    expect(() => parseToolRequest(body({ tool: "" }))).toThrow("no tool named")
    expect(() => parseToolRequest(body({ projectId: undefined }))).toThrow("no project")
  })

  it("fails closed when the vault is locked, including a lock mid-call", async () => {
    const dataReg = { tasks_list: { group: "data", run: () => ({ rows: [] }) } }
    const call = (locked: () => boolean) => runTool(dataReg, body({ group: "data" }), locked)
    await expect(call(() => true)).rejects.toThrow("the vault is locked")

    // Locked while the query was running: the rows were read with a key the user
    // has since taken away, so they do not reach the agent.
    let locked = false
    const slow = { tasks_list: { group: "data", run: async () => { locked = true; return { rows: [[1]] } } } }
    await expect(runTool(slow, body({ group: "data" }), () => locked)).rejects.toThrow("the vault is locked")

    // A group that holds nothing the key covers is unaffected.
    await expect(runTool(reg(() => ({ tasks: [] })), body(), () => true)).resolves.toEqual({ tasks: [] })
  })

  it("gates notes on the vault like the other groups, and lets a tool opt out", async () => {
    await expect(runTool(reg(() => ({ notes: [] }), "notes"), body({ group: "notes" }), () => true)).rejects.toThrow("the vault is locked")
    // A tool that answers part of its question without the key handles locking itself.
    const partial = { tasks_list: { group: "api", vault: false, run: () => ({ locked: true }) } }
    await expect(runTool(partial, body({ group: "api" }), () => true)).resolves.toEqual({ locked: true })
  })

  it("names only tools Rust also offers", () => {
    // Rust's list (terminal/mcp.rs) is the other half of this contract.
    expect(Object.keys(AGENT_TOOLS)).toEqual([
      "tasks_list",
      "todo_list",
      "todo_add",
      "todo_update",
      "notes_list",
      "notes_read",
      "notes_append",
      "db_list_connections",
      "db_schema",
      "db_query",
      "db_find",
      "db_explain",
      "api_list",
      "api_run",
      "api_last_response",
      "api_save_request",
      "env_list",
    ])
    expect(AGENT_TOOLS.tasks_list.group).toBe("tasks")
    expect(AGENT_TOOLS.db_query.group).toBe("data")
    expect(AGENT_TOOLS.api_run.group).toBe("api")
    expect(AGENT_TOOLS.notes_append.group).toBe("notes")
    // The to-do tools sit behind the same gate as the terminal's task tabs.
    expect(AGENT_TOOLS.todo_add.group).toBe("tasks")
    // Names of environments say nothing an agent with the API tools cannot already use.
    expect(AGENT_TOOLS.env_list.group).toBe("api")
  })
})

describe("taskList", () => {
  const tab = (id: string, over: Partial<TerminalTab> = {}): TerminalTab => ({
    id,
    name: id,
    layout: leaf(`${id}-pane`),
    terminalNames: {},
    ...over,
  })
  const project = (tabs: TerminalTab[]): TerminalProject => ({
    id: "p1", path: "/x/a", name: "a", collapsed: false, tabs, activeTabId: tabs[0]?.id ?? null,
  })

  it("reports the project's tasks and leaves plain tabs out", () => {
    const p = project([
      tab("plain"),
      tab("t1", {
        task: { managed: true, base: "main", pr: 7, port: 4321, review: "ready" },
        worktree: { path: "/x/a.worktrees/t1", branch: "fix-login" },
      }),
    ])
    expect(taskList(p, { "t1-pane": "done" })).toEqual([
      { id: "t1", name: "t1", branch: "fix-login", base: "main", pr: 7, port: 4321, review: "ready", status: "done" },
    ])
  })

  it("reports what needs a person before what is merely running", () => {
    const layout = splitAt(leaf("a"), "a", "row", "b")
    const p = project([tab("t", { task: {}, layout })])
    expect(taskList(p, { a: "running", b: "waiting" })[0].status).toBe("waiting")
    expect(taskList(p, { a: "running", b: "done" })[0].status).toBe("done")
    expect(taskList(p, {})[0].status).toBe("idle")
  })
})
