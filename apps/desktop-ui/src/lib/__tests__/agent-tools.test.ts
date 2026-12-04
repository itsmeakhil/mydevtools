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

describe("runTool", () => {
  it("answers with the tool's value", async () => {
    await expect(runTool(reg(() => ({ tasks: [] })), body())).resolves.toEqual({ tasks: [] })
  })

  it("refuses an unknown tool and a group that does not match it", async () => {
    await expect(runTool(reg(() => 1), body({ tool: "drop_table" }))).rejects.toThrow("no such tool: drop_table")
    await expect(runTool(reg(() => 1, "notes"), body())).rejects.toThrow("no such tool")
  })

  it("refuses an answer too big for an agent's context", async () => {
    const big = { rows: "x".repeat(2000) }
    await expect(runTool(reg(() => big), body())).rejects.toThrow("result too large")
    await expect(runTool(reg(() => big), body({ maxBytes: 4000 }))).resolves.toEqual(big)
  })

  it("will not take a cap bigger than its own", () => {
    expect(parseToolRequest(body({ maxBytes: 99_000_000 })).maxBytes).toBe(256 * 1024)
    expect(parseToolRequest(body({ maxBytes: 0 })).maxBytes).toBe(256 * 1024)
    expect(parseToolRequest(body({ connections: ["a", 7, "b"] })).connections).toEqual(["a", "b"])
    expect(() => parseToolRequest(body({ tool: "" }))).toThrow("no tool named")
    expect(() => parseToolRequest(body({ projectId: undefined }))).toThrow("no project")
  })

  it("names only tools Rust also offers", () => {
    // Rust's list (terminal/mcp.rs) is the other half of this contract.
    expect(Object.keys(AGENT_TOOLS)).toEqual([
      "tasks_list",
      "db_list_connections",
      "db_schema",
      "db_query",
      "db_explain",
      "api_list",
      "api_run",
      "api_last_response",
      "api_save_request",
    ])
    expect(AGENT_TOOLS.tasks_list.group).toBe("tasks")
    expect(AGENT_TOOLS.db_query.group).toBe("data")
    expect(AGENT_TOOLS.api_run.group).toBe("api")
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
