import { boardColumns, sessionGroups } from "@/lib/terminal/board"
import { leaf, splitAt } from "@/lib/terminal/layout"
import type { TerminalProject } from "@/store/terminal-store"

const project = (id: string, ids: string[], branch?: string): TerminalProject => {
  let layout = leaf(ids[0])
  for (const x of ids.slice(1)) layout = splitAt(layout, ids[0], "row", x)
  return {
    id, path: "/" + id, name: id, collapsed: false, activeTabId: "t",
    tabs: [{ id: "t", name: "T", layout, terminalNames: {}, ...(branch && { worktree: { path: "/wt", branch } }) }],
  }
}

describe("boardColumns", () => {
  it("columns sort blocked/done oldest first and carry reasons", () => {
    const p = project("p", ["a", "b", "c", "d", "e", "f"])
    const cols = boardColumns(
      [p],
      { a: "waiting", b: "waiting", c: "waiting", d: "done", e: "running", f: "running" },
      { a: { since: 30 }, b: { since: 10, message: "approve edit?" }, c: { since: 20 }, d: { since: 5 } },
      { e: 200, f: 100 },
    )
    expect(cols.blocked.map((c) => c.id)).toEqual(["b", "c", "a"])
    expect(cols.blocked[0].message).toBe("approve edit?")
    expect(cols.done.map((c) => c.id)).toEqual(["d"])
    expect(cols.running.map((c) => c.id)).toEqual(["f", "e"])
    expect(cols.idle).toEqual([])
    expect(cols.blocked[0]).toMatchObject({ projectId: "p", projectName: "p", tabName: "T", tabId: "t", since: 10 })
  })

  it("worktree tabs carry their branch", () => {
    const cols = boardColumns([project("p", ["a"], "fix-login")], {}, {}, {})
    expect(cols.idle[0].worktreeBranch).toBe("fix-login")
  })

  it("empty projects give empty columns", () => {
    expect(boardColumns([], {}, {}, {})).toEqual({ blocked: [], done: [], running: [], idle: [] })
  })

  it("file tabs give no cards", () => {
    const p = project("p", ["a"])
    p.tabs.push({ id: "f", name: "README.md", layout: { kind: "leaf", id: "x" }, terminalNames: {}, file: "/p/README.md" })
    expect(boardColumns([p], { x: "waiting" }, {}, {}).blocked).toEqual([])
  })

  it("helper cards carry their parent id", () => {
    const cols = boardColumns([project("p", ["a", "h"])], {}, {}, {}, { a: ["h"] })
    expect(cols.idle.find((c) => c.id === "h")?.parentId).toBe("a")
    expect(cols.idle.find((c) => c.id === "a")?.parentId).toBeUndefined()
  })
})

describe("sessionGroups", () => {
  const group = (
    projects: TerminalProject[],
    statuses: Parameters<typeof boardColumns>[1],
    attention: Parameters<typeof boardColumns>[2],
    agents: Record<string, string>,
  ) => {
    const g = sessionGroups(projects, boardColumns(projects, statuses, attention, {}), agents, attention)
    return Object.fromEntries(Object.entries(g).map(([k, cards]) => [k, cards.map((c) => c.id)]))
  }

  it("orders by project first, then longest blocked", () => {
    const projects = [project("p", ["a", "b"]), project("q", ["c", "d"])]
    const g = group(
      projects,
      { a: "waiting", b: "waiting", c: "waiting", d: "waiting" },
      { a: { since: 40 }, b: { since: 30 }, c: { since: 20 }, d: { since: 10 } },
      { a: "claude", b: "claude", c: "claude", d: "codex" },
    )
    expect(g.blocked).toEqual(["b", "a", "d", "c"])
  })

  it("files panes without an agent under shells, whatever their status", () => {
    const g = group(
      [project("p", ["a", "b", "c", "d"])],
      { a: "running", b: "running", c: "waiting" },
      { c: { since: 1, command: { code: 1, ms: 60_000 } } },
      { a: "claude", d: "codex" },
    )
    expect(g).toEqual({ blocked: [], running: ["a"], done: [], idle: ["d"], shells: ["c", "b"] })
  })

  it("never hides a program that is blocked on you under shells, even with its name unknown", () => {
    const g = group([project("p", ["a"])], { a: "waiting" }, { a: { since: 1 } }, {})
    expect(g.blocked).toEqual(["a"])
    expect(g.shells).toEqual([])
  })
})
