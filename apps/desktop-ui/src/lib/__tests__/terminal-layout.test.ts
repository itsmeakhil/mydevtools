import { leaf, splitAt, removeLeaf, leafIds, setSizes, cloneLayout, tabPanes, paneFolder, LAYOUT_PRESETS, type SplitNode } from "../terminal/layout"

describe("terminal layout", () => {
  it("splits a leaf into a 50/50 split", () => {
    expect(splitAt(leaf("a"), "a", "row", "b")).toEqual({
      kind: "split", dir: "row", children: [leaf("a"), leaf("b")], sizes: [50, 50],
    })
  })
  it("inserts a sibling in a same-dir split and renormalizes to 100", () => {
    const r = splitAt(splitAt(leaf("a"), "a", "row", "b"), "a", "row", "c") as Extract<SplitNode, { kind: "split" }>
    expect(leafIds(r)).toEqual(["a", "c", "b"])
    expect(r.sizes.reduce((x, y) => x + y, 0)).toBeCloseTo(100)
  })
  it("nests when the direction differs", () => {
    const r = splitAt(splitAt(leaf("a"), "a", "row", "b"), "b", "col", "c")
    expect(leafIds(r)).toEqual(["a", "b", "c"])
    expect((r as any).children[1].kind).toBe("split")
  })
  it("removeLeaf collapses a 2-child split", () => {
    expect(removeLeaf(splitAt(leaf("a"), "a", "row", "b"), "a")).toEqual(leaf("b"))
  })
  it("removing the only leaf gives null", () => {
    expect(removeLeaf(leaf("a"), "a")).toBeNull()
  })
  it("leafIds is depth-first left to right", () => {
    const t = splitAt(splitAt(splitAt(leaf("a"), "a", "row", "b"), "a", "col", "c"), "b", "col", "d")
    expect(leafIds(t)).toEqual(["a", "c", "b", "d"])
  })
  it("setSizes updates the split at path", () => {
    const t = splitAt(splitAt(leaf("a"), "a", "row", "b"), "b", "col", "c")
    const r = setSizes(t, [1], [30, 70]) as any
    expect(r.children[1].sizes).toEqual([30, 70])
    expect(setSizes(t, [], [20, 80])).toMatchObject({ sizes: [20, 80] })
  })
  it("removeLeaf on a 3-child split renormalizes sizes to 100", () => {
    const t = splitAt(splitAt(leaf("a"), "a", "row", "b"), "b", "row", "c") as any
    const r = removeLeaf(t, "b") as any
    expect(leafIds(r)).toEqual(["a", "c"])
    expect(r.sizes.reduce((x: number, y: number) => x + y, 0)).toBeCloseTo(100)
  })
  it("nested removal collapses into a valid tree", () => {
    const t = splitAt(splitAt(leaf("a"), "a", "row", "b"), "b", "col", "c")
    const r = removeLeaf(t, "c") as any
    expect(r.kind).toBe("split")
    expect(r.children).toEqual([leaf("a"), leaf("b")])
    expect(r.sizes).toHaveLength(2)
  })

  it("cloneLayout keeps shape and sizes with fresh ids; presets have the advertised pane counts", () => {
    let n = 0
    const c = cloneLayout(LAYOUT_PRESETS.grid, () => `id${++n}`)
    expect(leafIds(c)).toEqual(["id1", "id2", "id3", "id4"])
    expect(c).toMatchObject({ kind: "split", dir: "row", sizes: [50, 50] })
    const counts = Object.values(LAYOUT_PRESETS).map((l) => leafIds(l).length)
    expect(counts).toEqual([2, 2, 3, 4])
  })

  describe("tabPanes", () => {
    const tab = { layout: splitAt(splitAt(leaf("a"), "a", "row", "h"), "a", "row", "b") } // a, b, h
    it("puts each helper right under the pane that started it, and never twice", () => {
      expect(tabPanes(tab, { a: ["h"] })).toEqual([
        { id: "a", helper: false },
        { id: "h", helper: true },
        { id: "b", helper: false },
      ])
    })
    it("ignores helpers that live in another tab", () => {
      expect(tabPanes({ layout: leaf("a") }, { a: ["x"] })).toEqual([{ id: "a", helper: false }])
    })
    it("reports no panes for a file tab", () => {
      expect(tabPanes({ layout: leaf("a"), file: "/x/y.ts" }, {})).toEqual([])
    })
  })
  it("finds the folder a pane works in", () => {
    const projects = [
      { path: "/repo", tabs: [{ layout: leaf("a") }, { layout: leaf("b"), worktree: { path: "/wt/b" } }, { layout: leaf("f"), file: "/repo/x.ts" }] },
    ]
    expect(paneFolder(projects, "a")).toBe("/repo")
    expect(paneFolder(projects, "b")).toBe("/wt/b")
    expect(paneFolder(projects, "f")).toBeNull()
    expect(paneFolder(projects, "gone")).toBeNull()
  })
})
