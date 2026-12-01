import { ancestors, createTarget, languageForFile, sortEntries } from "@/lib/terminal/file-tree"

const e = (name: string, isDir = false, modified = 0) => ({ name, isDir, modified })

describe("sortEntries", () => {
  const list = [e("b.ts", false, 5), e(".git", true, 1), e("apps", true, 2), e("A.md", false, 9), e("file10", false, 1), e("file2", false, 1)]

  it("puts folders first, then names, case-insensitive and numeric-aware", () => {
    expect(sortEntries(list, "name", true).map((x) => x.name)).toEqual([".git", "apps", "A.md", "b.ts", "file2", "file10"])
  })

  it("sorts newest first within folders and files", () => {
    expect(sortEntries(list, "modified", true).map((x) => x.name)).toEqual(["apps", ".git", "A.md", "b.ts", "file2", "file10"])
  })

  it("drops dotfiles when hidden files are off, without mutating the input", () => {
    const before = list.map((x) => x.name)
    expect(sortEntries(list, "name", false).map((x) => x.name)).not.toContain(".git")
    expect(list.map((x) => x.name)).toEqual(before)
  })
})

describe("languageForFile", () => {
  it("maps by extension, case-insensitively, from a bare name or a path", () => {
    expect(languageForFile("a.TS")).toBe("typescript")
    expect(languageForFile("/r/src/main.rs")).toBe("rust")
    expect(languageForFile("x.d.ts")).toBe("typescript")
  })

  it("maps whole names that carry no extension", () => {
    expect(languageForFile("Dockerfile")).toBe("dockerfile")
    expect(languageForFile("/r/.env")).toBe("ini")
  })

  it("falls back to plaintext for unknown and dot-only names", () => {
    expect(languageForFile("notes")).toBe("plaintext")
    expect(languageForFile("a.unknownext")).toBe("plaintext")
    // A leading dot is the name, not an extension: `.ts` is not TypeScript source.
    expect(languageForFile(".ts")).toBe("plaintext")
  })
})

describe("createTarget", () => {
  it("uses the selected folder, a selected file's folder, or the root", () => {
    expect(createTarget("/r", null)).toBe("/r")
    expect(createTarget("/r", { path: "/r/src", isDir: true })).toBe("/r/src")
    expect(createTarget("/r", { path: "/r/src/a.ts", isDir: false })).toBe("/r/src")
  })
})

describe("ancestors", () => {
  it("lists the folders the tree must open for a file, outermost first", () => {
    expect(ancestors("/r", "/r/src/app/page.tsx")).toEqual(["/r/src", "/r/src/app"])
    expect(ancestors("/r", "/r/README.md")).toEqual([])
  })

  it("stays empty for no file and for one outside the workspace", () => {
    expect(ancestors("/r", undefined)).toEqual([])
    expect(ancestors("/r", "/other/src/a.ts")).toEqual([])
    // A sibling whose name merely starts with the root is not inside it.
    expect(ancestors("/r", "/root/src/a.ts")).toEqual([])
  })
})
