import { matchTabs } from "@/lib/terminal/search-match"
import { leaf } from "@/lib/terminal/layout"
import type { TerminalProject } from "@/store/terminal-store"

const tab = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, layout: leaf(`pane-${id}`), terminalNames: {}, ...extra }) as TerminalProject["tabs"][number]

const projects: TerminalProject[] = [
  {
    id: "p1", path: "/a", name: "api", collapsed: false, activeTabId: "t1",
    tabs: [tab("t1", "Fix login"), tab("t2", "deploy.ts", { file: "/a/deploy.ts" })],
  },
  {
    id: "p2", path: "/b", name: "web", collapsed: false, activeTabId: "t3",
    tabs: [tab("t3", "fix header", { worktree: { path: "/b.worktrees/fix", branch: "fix" } })],
  },
]

describe("matchTabs", () => {
  it("matches across projects, ignoring case", () => {
    expect(matchTabs(projects, "fix").map((m) => m.tabId)).toEqual(["t1", "t3"])
    expect(matchTabs(projects, "FIX").map((m) => m.tabId)).toEqual(["t1", "t3"])
  })

  it("carries what the row needs to draw itself", () => {
    const [file] = matchTabs(projects, "deploy")
    expect(file).toMatchObject({ projectId: "p1", projectName: "api", file: "/a/deploy.ts", worktree: false })
    expect(matchTabs(projects, "header")[0].worktree).toBe(true)
  })

  it("an empty query matches nothing, so the dialog opens quiet", () => {
    expect(matchTabs(projects, "")).toEqual([])
    expect(matchTabs(projects, "   ")).toEqual([])
  })
})
