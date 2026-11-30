import type { DirEntry } from "@/lib/desktop/terminal-bridge"

export type FileSort = "name" | "modified"

/** Folders first, then by name (numeric-aware) or newest first; dotfiles dropped unless `showHidden`. */
export function sortEntries(entries: DirEntry[], by: FileSort, showHidden: boolean): DirEntry[] {
  const byName = (a: DirEntry, b: DirEntry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  return entries
    .filter((e) => showHidden || !e.name.startsWith("."))
    .sort((a, b) =>
      Number(b.isDir) - Number(a.isDir)
      || (by === "modified" ? b.modified - a.modified : 0)
      || byName(a, b))
}

/** Folder a new entry goes into: the selected folder, a selected file's folder, else the root. */
export const createTarget = (root: string, selected: { path: string; isDir: boolean } | null) =>
  !selected ? root : selected.isDir ? selected.path : selected.path.slice(0, selected.path.lastIndexOf("/")) || root
