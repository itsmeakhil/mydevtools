/** Table model shared by the JSON Studio Table and Chart views. */
import { escapePathKey } from '@/lib/json-visualizer'
import { flattenRow } from './convert'

export type Row = Record<string, unknown>
export interface TableData {
  columns: string[]
  rows: Row[]
}
export interface TableSource {
  /** JSONPath-style label, `$` for the root. */
  path: string
  keys: (string | number)[]
  count: number
}

const isRecord = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Arrays worth showing as a table: the root, then nested arrays, largest first. */
export function tableSources(value: unknown, maxDepth = 4): TableSource[] {
  const found: TableSource[] = []
  const walk = (node: unknown, keys: (string | number)[], path: string, depth: number) => {
    if (Array.isArray(node)) {
      if (node.length) found.push({ path, keys, count: node.length })
      return // arrays inside rows are cells, not tables
    }
    if (!isRecord(node) || depth >= maxDepth) return
    for (const [key, child] of Object.entries(node)) {
      walk(child, [...keys, key], path + escapePathKey(key), depth + 1)
    }
  }
  walk(value, [], '$', 0)
  const nested = found.filter((s) => s.path !== '$').sort((a, b) => b.count - a.count)
  const root = found.find((s) => s.path === '$')
  // An object root with no arrays is still a one-row table.
  return root ? [root, ...nested] : nested.length ? nested : value === undefined ? [] : [{ path: '$', keys: [], count: 1 }]
}

export function valueAt(value: unknown, keys: (string | number)[]): unknown {
  return keys.reduce<unknown>((node, key) => (node as Record<string | number, unknown> | undefined)?.[key], value)
}

/** Rows and the union of their keys, in first-seen order. */
export function buildTable(value: unknown, flatten: boolean): TableData {
  const items = Array.isArray(value) ? value : [value]
  const rows = items.map((item) => (isRecord(item) ? (flatten ? flattenRow(item) : item) : { value: item }))
  const columns: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue
      seen.add(key)
      columns.push(key)
    }
  }
  return { columns, rows }
}

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

export interface TableView {
  search: string
  filters: Record<string, string>
  sort: { column: string; dir: 'asc' | 'desc' } | null
}

function compareCells(a: unknown, b: unknown): number {
  const emptyA = a === null || a === undefined
  const emptyB = b === null || b === undefined
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1 // empty cells last
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return cellText(a).localeCompare(cellText(b), undefined, { numeric: true })
}

/** Filtered then sorted rows. Empty cells sort last in both directions. */
export function applyView(table: TableData, view: TableView): Row[] {
  const search = view.search.trim().toLowerCase()
  const filters = Object.entries(view.filters).filter(([, q]) => q.trim()).map(([c, q]) => [c, q.trim().toLowerCase()] as const)
  let rows = table.rows.filter(
    (row) =>
      (!search || table.columns.some((c) => cellText(row[c]).toLowerCase().includes(search))) &&
      filters.every(([c, q]) => cellText(row[c]).toLowerCase().includes(q)),
  )
  if (view.sort) {
    const { column, dir } = view.sort
    const empty = (v: unknown) => v === null || v === undefined
    rows = [...rows].sort((a, b) => {
      const order = compareCells(a[column], b[column])
      return dir === 'desc' && !empty(a[column]) && !empty(b[column]) ? -order : order
    })
  }
  return rows
}

/** Rows become columns: one row per field, one column per original row. */
export function transpose(table: TableData, fieldLabel: string): TableData {
  const columns = [fieldLabel, ...table.rows.map((_, i) => String(i + 1))]
  const rows = table.columns.map((column) =>
    Object.fromEntries([[fieldLabel, column], ...table.rows.map((row, i) => [String(i + 1), row[column]])]),
  )
  return { columns, rows }
}

export function toMarkdown(columns: string[], rows: Row[]): string {
  const cell = (v: unknown) => cellText(v).replace(/\|/g, '\\|').replace(/\n/g, ' ')
  return [
    `| ${columns.map(cell).join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${columns.map((c) => cell(row[c])).join(' | ')} |`),
  ].join('\n')
}

/** Rows cut down to the given columns, in that order (for export). */
export const pickColumns = (rows: Row[], columns: string[]): Row[] =>
  rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]])))
