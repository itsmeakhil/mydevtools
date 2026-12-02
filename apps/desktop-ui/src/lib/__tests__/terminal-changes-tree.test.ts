import {
  allDirPaths,
  buildChangesTree,
  statusKind,
  statusLetter,
  walkFiles,
  type TreeDir,
} from "@/lib/terminal/changes-tree"
import type { GitFile } from "@/lib/desktop/terminal-bridge"

const f = (path: string, over: Partial<GitFile> = {}): GitFile => ({
  path,
  status: " M",
  staged: false,
  added: 1,
  deleted: 0,
  renamedFrom: null,
  ...over,
})

const dir = (node: ReturnType<typeof buildChangesTree>[number]): TreeDir => {
  if (node.kind !== "dir") throw new Error(`expected a folder, got ${node.kind}`)
  return node
}

describe("buildChangesTree", () => {
  it("nests files under their folders", () => {
    const tree = buildChangesTree([f("src/app/page.tsx"), f("src/lib/util.ts"), f("README.md")])
    expect(tree.map((n) => n.name)).toEqual(["src", "README.md"])
    expect(dir(tree[0]).children.map((n) => n.name)).toEqual(["app", "lib"])
    expect(walkFiles(tree).map((n) => n.path)).toEqual(["src/app/page.tsx", "src/lib/util.ts", "README.md"])
  })

  it("collapses a chain of lone folders into one row", () => {
    const tree = buildChangesTree([f("a/b/c/deep.ts")])
    expect(tree).toHaveLength(1)
    expect(dir(tree[0]).name).toBe("a/b/c")
    expect(dir(tree[0]).path).toBe("a/b/c")
    expect(dir(tree[0]).children.map((n) => n.name)).toEqual(["deep.ts"])
  })

  it("stops collapsing where a folder has two children", () => {
    const tree = buildChangesTree([f("a/b/one.ts"), f("a/c/two.ts")])
    expect(dir(tree[0]).name).toBe("a")
    expect(dir(tree[0]).children.map((n) => n.name)).toEqual(["b", "c"])
  })

  it("sums added and deleted lines onto each folder", () => {
    const tree = buildChangesTree([
      f("src/a.ts", { added: 3, deleted: 1 }),
      f("src/sub/b.ts", { added: 10, deleted: 2 }),
    ])
    const src = dir(tree[0])
    expect([src.added, src.deleted, src.files]).toEqual([13, 3, 2])
    expect(dir(src.children[0]).added).toBe(10)
  })

  it("puts folders before files and sorts each group by name", () => {
    const tree = buildChangesTree([f("z.ts"), f("a.ts"), f("Mid/x.ts"), f("alpha/y.ts")])
    expect(tree.map((n) => n.name)).toEqual(["alpha", "Mid", "a.ts", "z.ts"])
  })

  it("keeps a file name that repeats in another folder", () => {
    const tree = buildChangesTree([f("one/page.tsx"), f("two/page.tsx")])
    expect(walkFiles(tree).map((n) => n.path)).toEqual(["one/page.tsx", "two/page.tsx"])
  })

  it("survives an empty list and junk paths", () => {
    expect(buildChangesTree([])).toEqual([])
    expect(buildChangesTree([f("///")])).toEqual([])
  })

  it("lists every folder path for expand-all", () => {
    expect(allDirPaths(buildChangesTree([f("a/b/one.ts"), f("a/c/two.ts")]))).toEqual(["a", "a/b", "a/c"])
  })
})

describe("statusLetter", () => {
  it("reads the index column first, then the worktree", () => {
    expect(statusLetter("M ")).toBe("M")
    expect(statusLetter(" M")).toBe("M")
    expect(statusLetter("A ")).toBe("A")
    expect(statusLetter(" D")).toBe("D")
    expect(statusLetter("R ")).toBe("R")
    expect(statusLetter("MM")).toBe("M")
    expect(statusLetter("AM")).toBe("A")
  })

  it("marks untracked and conflicted files", () => {
    expect(statusLetter("??")).toBe("?")
    expect(statusLetter("UU")).toBe("!")
    expect(statusLetter("AA")).toBe("!")
    expect(statusLetter("DD")).toBe("!")
  })

  it("never returns an empty letter", () => {
    expect(statusLetter("  ")).toBe("M")
    expect(statusLetter("")).toBe("M")
  })
})

describe("statusKind", () => {
  it("groups codes into the colours the panel uses", () => {
    expect(statusKind("??")).toBe("added")
    expect(statusKind("A ")).toBe("added")
    expect(statusKind(" D")).toBe("deleted")
    expect(statusKind("R ")).toBe("renamed")
    expect(statusKind("UU")).toBe("conflict")
    expect(statusKind(" M")).toBe("modified")
  })
})
