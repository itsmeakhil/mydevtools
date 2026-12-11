/** Structural diff of two JSON values for the JSON Studio Compare view. */
import { escapePathKey } from '@/lib/json-visualizer'

export interface DiffEntry {
  /** JSONPath-style, matching the paths the graph and span scanner use. */
  path: string
  kind: 'added' | 'removed' | 'changed'
  before?: unknown
  after?: unknown
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

const keyPath = (path: string, key: string) => path + escapePathKey(key)

/** Key order never matters; array order matters unless `ignoreArrayOrder`. */
export function diffValues(before: unknown, after: unknown, ignoreArrayOrder = false): DiffEntry[] {
  const out: DiffEntry[] = []
  const canonical = (v: unknown): string =>
    JSON.stringify(v, (_k, val) =>
      isRecord(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => (a < b ? -1 : 1))) : val,
    )
  const ordered = (list: unknown[]) =>
    ignoreArrayOrder ? [...list].sort((a, b) => (canonical(a) < canonical(b) ? -1 : 1)) : list

  const walk = (a: unknown, b: unknown, path: string) => {
    if (isRecord(a) && isRecord(b)) {
      for (const key of Object.keys(a)) {
        if (key in b) walk(a[key], b[key], keyPath(path, key))
        else out.push({ path: keyPath(path, key), kind: 'removed', before: a[key] })
      }
      for (const key of Object.keys(b)) {
        if (!(key in a)) out.push({ path: keyPath(path, key), kind: 'added', after: b[key] })
      }
      return
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      const left = ordered(a)
      const right = ordered(b)
      for (let i = 0; i < Math.max(left.length, right.length); i++) {
        const at = `${path}[${i}]`
        if (i >= right.length) out.push({ path: at, kind: 'removed', before: left[i] })
        else if (i >= left.length) out.push({ path: at, kind: 'added', after: right[i] })
        else walk(left[i], right[i], at)
      }
      return
    }
    if (canonical(a) !== canonical(b)) out.push({ path, kind: 'changed', before: a, after: b })
  }

  walk(before, after, '$')
  return out
}

export function diffCounts(entries: DiffEntry[]): Record<DiffEntry['kind'], number> {
  const counts = { added: 0, removed: 0, changed: 0 }
  for (const entry of entries) counts[entry.kind]++
  return counts
}

/** The entry for a path, or for its closest ancestor when the path itself has none (source ranges, graph nodes). */
export function nearestSpan<T>(spans: Map<string, T> | null, path: string): T | null {
  for (let at = path; spans && at; at = at.replace(/(\.[^.[\]]+|\[[^\]]*\])$/, '')) {
    const span = spans.get(at)
    if (span) return span
    if (at === '$') break
  }
  return null
}

/** Path string for a list of keys (as JSON Schema validators report them). */
export function pathOf(root: unknown, keys: (string | number)[]): string {
  let node = root
  let path = '$'
  for (const key of keys) {
    path += Array.isArray(node) ? `[${key}]` : escapePathKey(String(key))
    node = (node as Record<string | number, unknown> | undefined)?.[key]
  }
  return path
}
