/**
 * Turning a flat list of changed files into the folder tree the Workspaces
 * changes panel draws. Pure: no React, no Tauri.
 */
import type { GitFile } from "@/lib/desktop/terminal-bridge"

export interface TreeFile {
  kind: "file"
  /** Repo-relative path; unique, so it doubles as the row key. */
  path: string
  /** Last segment, what the row shows. */
  name: string
  file: GitFile
}

export interface TreeDir {
  kind: "dir"
  path: string
  /** One segment, or several joined by `/` when a chain of lone folders was collapsed. */
  name: string
  children: TreeNode[]
  /** Totals of every file underneath. */
  added: number
  deleted: number
  files: number
}

export type TreeNode = TreeDir | TreeFile

/** Git's porcelain XY code as the single letter the row shows. */
export function statusLetter(status: string): string {
  if (status === "??") return "?"
  const [index, worktree] = [status[0] ?? " ", status[1] ?? " "]
  if (index === "U" || worktree === "U" || status === "AA" || status === "DD") return "!"
  // The index column wins: it is the change that would be committed.
  return (index === " " ? worktree : index).trim() || "M"
}

/** Semantic class of a change, for the row's colour. */
export function statusKind(status: string): "added" | "deleted" | "modified" | "renamed" | "conflict" {
  switch (statusLetter(status)) {
    case "?":
    case "A":
      return "added"
    case "D":
      return "deleted"
    case "R":
    case "C":
      return "renamed"
    case "!":
      return "conflict"
    default:
      return "modified"
  }
}

interface Building {
  dirs: Map<string, Building>
  files: TreeFile[]
}

const empty = (): Building => ({ dirs: new Map(), files: [] })

/** Directories first, then files; each group by name, case-insensitively. */
const byName = (a: TreeNode, b: TreeNode) =>
  a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) : a.kind === "dir" ? -1 : 1

function finish(node: Building, prefix: string): TreeNode[] {
  const dirs: TreeNode[] = []
  for (const [name, child] of node.dirs) {
    const path = prefix ? `${prefix}/${name}` : name
    let dir: TreeDir = {
      kind: "dir",
      path,
      name,
      children: finish(child, path),
      added: 0,
      deleted: 0,
      files: 0,
    }
    // A folder whose only child is a folder is shown as one `a/b` row, the way
    // editors do it: deep source trees otherwise cost a row per empty level.
    while (dir.children.length === 1 && dir.children[0].kind === "dir") {
      const only = dir.children[0]
      dir = { ...only, name: `${dir.name}/${only.name}` }
    }
    const leaves = walkFiles(dir.children)
    dirs.push({
      ...dir,
      added: leaves.reduce((n, f) => n + f.file.added, 0),
      deleted: leaves.reduce((n, f) => n + f.file.deleted, 0),
      files: leaves.length,
    })
  }
  return [...dirs, ...node.files].sort(byName)
}

/** Every file row under `nodes`, depth first. */
export function walkFiles(nodes: TreeNode[]): TreeFile[] {
  return nodes.flatMap((n) => (n.kind === "file" ? [n] : walkFiles(n.children)))
}

/** Folder tree for `files`. Paths are split on `/` (git reports them that way on every platform). */
export function buildChangesTree(files: GitFile[]): TreeNode[] {
  const root = empty()
  for (const file of files) {
    const segments = file.path.split("/").filter(Boolean)
    const name = segments.pop()
    if (!name) continue // a path of only slashes is not a file
    let at = root
    const walked: string[] = []
    for (const segment of segments) {
      walked.push(segment)
      let next = at.dirs.get(segment)
      if (!next) {
        next = empty()
        at.dirs.set(segment, next)
      }
      at = next
    }
    at.files.push({ kind: "file", path: file.path, name, file })
  }
  return finish(root, "")
}

/** Every folder path in the tree — what "expand all" opens. */
export function allDirPaths(nodes: TreeNode[]): string[] {
  return nodes.flatMap((n) => (n.kind === "dir" ? [n.path, ...allDirPaths(n.children)] : []))
}
