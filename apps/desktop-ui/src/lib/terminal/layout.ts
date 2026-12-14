export type SplitNode =
  | { kind: "leaf"; id: string }
  | { kind: "split"; dir: "row" | "col"; children: SplitNode[]; sizes: number[] }

export const leaf = (id: string): SplitNode => ({ kind: "leaf", id })

const equal = (n: number) => Array.from({ length: n }, () => 100 / n)

export function splitAt(root: SplitNode, targetId: string, dir: "row" | "col", newId: string): SplitNode {
  if (root.kind === "leaf") {
    return root.id === targetId
      ? { kind: "split", dir, children: [root, leaf(newId)], sizes: [50, 50] }
      : root
  }
  // Same-direction split with the target as a direct child: insert a sibling.
  const idx = root.children.findIndex((c) => c.kind === "leaf" && c.id === targetId)
  if (idx >= 0 && root.dir === dir) {
    const children = [...root.children]
    children.splice(idx + 1, 0, leaf(newId))
    return { ...root, children, sizes: equal(children.length) }
  }
  return { ...root, children: root.children.map((c) => splitAt(c, targetId, dir, newId)) }
}

export function removeLeaf(root: SplitNode, id: string): SplitNode | null {
  if (root.kind === "leaf") return root.id === id ? null : root
  const kept: { node: SplitNode; size: number }[] = []
  root.children.forEach((c, i) => {
    const n = removeLeaf(c, id)
    if (n) kept.push({ node: n, size: root.sizes[i] })
  })
  if (kept.length === 0) return null
  if (kept.length === 1) return kept[0].node
  if (kept.length === root.children.length) return { ...root, children: kept.map((k) => k.node) }
  const total = kept.reduce((s, k) => s + k.size, 0) || 1
  return { ...root, children: kept.map((k) => k.node), sizes: kept.map((k) => (k.size / total) * 100) }
}

/**
 * The panes of a tab: none for a file tab, whose placeholder layout never mounts.
 * Anything that kills, focuses, counts or guards panes goes through this, not `leafIds`.
 */
export const tabLeafIds = (tab: { layout: SplitNode; file?: string }): string[] => (tab.file ? [] : leafIds(tab.layout))

/** The folder a pane works in: its tab's worktree, else its project's checkout; null for a closed pane. */
export const paneFolder = (
  projects: readonly { path: string; tabs: readonly { layout: SplitNode; file?: string; worktree?: { path: string } | null }[] }[],
  id: string,
): string | null => {
  for (const p of projects) for (const t of p.tabs) if (tabLeafIds(t).includes(id)) return t.worktree?.path ?? p.path
  return null
}

/**
 * A tab's panes in sidebar order: each pane followed by the helper panes it started.
 * `children` is the whole store map, so a helper is placed under its own agent and
 * never listed twice.
 */
export const tabPanes = (
  tab: { layout: SplitNode; file?: string },
  children: Record<string, string[]>,
): { id: string; helper: boolean }[] => {
  const ids = tabLeafIds(tab)
  const helpers = new Set(Object.values(children).flat())
  return ids
    .filter((id) => !helpers.has(id))
    .flatMap((id) => [
      { id, helper: false },
      ...(children[id] ?? []).filter((c) => ids.includes(c)).map((c) => ({ id: c, helper: true })),
    ])
}

export function leafIds(root: SplitNode): string[] {
  return root.kind === "leaf" ? [root.id] : root.children.flatMap(leafIds)
}

/** `path` = child indices from root to the split whose sizes change. */
export function setSizes(root: SplitNode, path: number[], sizes: number[]): SplitNode {
  if (root.kind === "leaf") return root
  if (path.length === 0) return { ...root, sizes }
  const [i, ...rest] = path
  return { ...root, children: root.children.map((c, j) => (j === i ? setSizes(c, rest, sizes) : c)) }
}

/** Same tree with leaf `id` renamed to `newId` (sizes kept). */
export function replaceLeaf(root: SplitNode, id: string, newId: string): SplitNode {
  if (root.kind === "leaf") return root.id === id ? leaf(newId) : root
  return { ...root, children: root.children.map((c) => replaceLeaf(c, id, newId)) }
}

/** Same split shape and sizes with fresh pane ids (a layout used as a template). */
export function cloneLayout(root: SplitNode, newId: () => string): SplitNode {
  return root.kind === "leaf" ? leaf(newId()) : { ...root, children: root.children.map((c) => cloneLayout(c, newId)) }
}

const split = (dir: "row" | "col", children: SplitNode[]): SplitNode => ({ kind: "split", dir, children, sizes: equal(children.length) })

/** Built-in tab layouts (ids are placeholders: always applied through `cloneLayout`). */
export const LAYOUT_PRESETS = {
  columns2: split("row", [leaf("a"), leaf("b")]),
  rows2: split("col", [leaf("a"), leaf("b")]),
  columns3: split("row", [leaf("a"), leaf("b"), leaf("c")]),
  grid: split("row", [split("col", [leaf("a"), leaf("b")]), split("col", [leaf("c"), leaf("d")])]),
} as const satisfies Record<string, SplitNode>
