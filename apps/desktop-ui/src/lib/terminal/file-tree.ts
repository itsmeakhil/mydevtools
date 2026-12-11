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

/** Monaco language ids by extension; anything missing opens as plain text. */
const LANGUAGES: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json",
  css: "css", scss: "scss", less: "less",
  html: "html", htm: "html", vue: "html", svelte: "html",
  md: "markdown", mdx: "markdown",
  yml: "yaml", yaml: "yaml", toml: "ini", ini: "ini", cfg: "ini", conf: "ini", env: "ini",
  sh: "shell", bash: "shell", zsh: "shell", fish: "shell",
  py: "python", rb: "ruby", rs: "rust", go: "go", java: "java", kt: "kotlin", swift: "swift",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp", cs: "csharp", php: "php",
  sql: "sql", xml: "xml", svg: "xml", graphql: "graphql", gql: "graphql", lua: "lua",
}
/** Files whose whole name decides the language (no extension to go by). */
const BY_NAME: Record<string, string> = {
  dockerfile: "dockerfile", makefile: "plaintext", ".gitignore": "plaintext", ".env": "ini",
}

/** Monaco language for a file name or path. */
export function languageForFile(nameOrPath: string): string {
  const name = nameOrPath.slice(nameOrPath.lastIndexOf("/") + 1)
  const lower = name.toLowerCase()
  if (BY_NAME[lower]) return BY_NAME[lower]
  const dot = name.lastIndexOf(".")
  // A leading dot is the whole name (`.gitignore`), not an extension.
  return (dot > 0 && LANGUAGES[name.slice(dot + 1).toLowerCase()]) || "plaintext"
}

/**
 * Folders between `root` and `file`, outermost first — what the tree has to open for `file`'s row
 * to exist. Empty for a file outside the root, for the root's own children, and for no file.
 */
export function ancestors(root: string, file: string | undefined): string[] {
  if (!file || !file.startsWith(`${root}/`)) return []
  const parts = file.slice(root.length + 1).split("/").slice(0, -1)
  let dir = root
  return parts.map((part) => (dir = `${dir}/${part}`))
}

/** Folder a new entry goes into: the selected folder, a selected file's folder, else the root. */
export const createTarget = (root: string, selected: { path: string; isDir: boolean } | null) =>
  !selected ? root : selected.isDir ? selected.path : selected.path.slice(0, selected.path.lastIndexOf("/")) || root
