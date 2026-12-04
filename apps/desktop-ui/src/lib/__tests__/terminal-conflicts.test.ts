import { conflictGroups, overlaps } from "@/lib/terminal/conflicts"

describe("conflictGroups", () => {
  it("groups a project's worktree tasks and skips everything else", () => {
    const groups = conflictGroups([
      {
        tabs: [
          { id: "t1", worktree: { path: "/wt/1" }, task: { base: "main" } },
          { id: "t2", worktree: { path: "/wt/2" } },
          { id: "shell" }, // no worktree: works in the project folder
        ],
      },
      // One task alone has nobody to clash with.
      { tabs: [{ id: "t3", worktree: { path: "/wt/3" } }] },
    ])
    expect(groups).toEqual([
      [
        { tabId: "t1", path: "/wt/1", base: "main" },
        { tabId: "t2", path: "/wt/2", base: undefined },
      ],
    ])
  })
})

describe("overlaps", () => {
  it("pairs the tasks that touched the same file, both ways round", () => {
    const out = overlaps({
      a: ["src/app.ts", "src/only-a.ts"],
      b: ["src/app.ts", "src/only-b.ts"],
    })
    expect(out.a).toEqual([{ with: "b", files: ["src/app.ts"] }])
    expect(out.b).toEqual([{ with: "a", files: ["src/app.ts"] }])
  })

  it("says nothing when the tasks keep to themselves", () => {
    expect(overlaps({ a: ["one.ts"], b: ["two.ts"], c: [] })).toEqual({})
  })

  it("reports one entry per other task, each with its own files", () => {
    const out = overlaps({
      a: ["x.ts", "y.ts"],
      b: ["x.ts"],
      c: ["y.ts"],
    })
    expect(out.a).toEqual([
      { with: "b", files: ["x.ts"] },
      { with: "c", files: ["y.ts"] },
    ])
    expect(out.b).toEqual([{ with: "a", files: ["x.ts"] }])
  })

  it("handles one task on its own, and a task that reported nothing", () => {
    expect(overlaps({ a: ["x.ts"] })).toEqual({})
    expect(overlaps({})).toEqual({})
  })
})
