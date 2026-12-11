import { needsYou, newlyNeedingYou, pinnedFirst, projectWaitingCount, readyToReview, totalWaiting } from "../terminal/status"
import { leaf, splitAt } from "../terminal/layout"
import type { TerminalProject } from "@/store/terminal-store"

const proj = (id: string, collapsed: boolean, ids: string[]): TerminalProject => {
  let layout = leaf(ids[0])
  for (const i of ids.slice(1)) layout = splitAt(layout, ids[0], "row", i)
  return {
    id, path: "/" + id, name: id, collapsed, activeTabId: "t",
    tabs: [{ id: "t", name: "T", layout, terminalNames: { [ids[0]]: "zsh" } }],
  }
}
const projects = [proj("p1", true, ["a", "b"]), proj("p2", false, ["c"])]

describe("terminal status", () => {
  it("needsYou includes collapsed projects, in project order", () => {
    const r = needsYou(projects, { c: "waiting", a: "waiting", b: "running" })
    expect(r.map((x) => x.terminalId)).toEqual(["a", "c"])
    expect(r[0]).toMatchObject({ projectId: "p1", projectName: "p1", terminalName: "zsh" })
  })
  it("needsYou lists blocked before finished, each in project order", () => {
    const r = needsYou(projects, { a: "done", b: "waiting", c: "waiting" })
    expect(r.map((x) => [x.terminalId, x.status])).toEqual([["b", "waiting"], ["c", "waiting"], ["a", "done"]])
  })
  it("counts include done", () => {
    expect(projectWaitingCount(projects[0], { a: "done", b: "waiting" })).toBe(2)
    expect(totalWaiting(projects, { a: "done", b: "running", c: "idle" })).toBe(1)
  })
  it("newlyNeedingYou: entering or switching attention states only", () => {
    expect(newlyNeedingYou({ a: "running", b: "waiting", c: "waiting" }, { a: "waiting", b: "waiting", c: "done", d: "running" }))
      .toEqual(["a", "c"])
  })
  it("projectWaitingCount ignores idle", () => {
    expect(projectWaitingCount(projects[0], { a: "waiting", b: "idle" })).toBe(1)
  })
  it("totalWaiting ignores idle/running and unknown ids", () => {
    expect(totalWaiting(projects, { a: "waiting", b: "running", c: "idle", gone: "waiting" })).toBe(1)
  })
})

describe("review state", () => {
  /** A project with three task tabs; only `ready` ones belong in the box. */
  const tasks = (): TerminalProject[] => [
    {
      id: "p1", path: "/p1", name: "p1", collapsed: false, activeTabId: "t1",
      tabs: [
        { id: "t1", name: "first", layout: leaf("a"), terminalNames: {}, task: { review: "ready" } },
        { id: "t2", name: "second", layout: leaf("b"), terminalNames: {}, task: { review: "reviewed" } },
        { id: "t3", name: "third", layout: leaf("c"), terminalNames: {}, task: { review: "ready", pinned: true }, worktree: { path: "/wt/3", branch: "three" } },
        { id: "t4", name: "plain", layout: leaf("d"), terminalNames: {} },
      ],
    },
  ]

  it("lists only unreviewed finished tasks, pinned first, with the folder they work in", () => {
    const r = readyToReview(tasks())
    expect(r.map((x) => x.tabId)).toEqual(["t3", "t1"])
    expect(r[0]).toMatchObject({ projectName: "p1", tabName: "third", folder: "/wt/3", paneId: "c" })
    // A task without a worktree works in the project folder.
    expect(r[1].folder).toBe("/p1")
  })

  it("pinnedFirst keeps the order it was given when nothing is pinned", () => {
    const tabs = tasks()[0].tabs
    expect(pinnedFirst(tabs).map((t) => t.id)).toEqual(["t3", "t1", "t2", "t4"])
    const none = tabs.filter((t) => !t.task?.pinned)
    // Same array back: a sidebar that re-renders on every tick must not get a new one.
    expect(pinnedFirst(none)).toBe(none)
  })
})
