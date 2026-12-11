/** Paths, node details, search and edits shared by every JSON Studio view. */
import { escapePathKey } from '@/lib/json-visualizer'
import { pathOf } from './diff'
import { valueAt } from './table'

export type Keys = (string | number)[]
type Span = { start: number; end: number }

/** `$.a[0]["x y"]` → `['a', 0, 'x y']`. Bare `[n]` is always an array index. */
export function parsePath(path: string): Keys {
  const keys: Keys = []
  const token = /\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g
  for (let m = token.exec(path); m; m = token.exec(path)) {
    keys.push(m[1] ?? (m[2] !== undefined ? Number(m[2]) : (JSON.parse(m[3]) as string)))
  }
  return keys
}

export const parentPath = (root: unknown, path: string): string | null => {
  const keys = parsePath(path)
  return keys.length ? pathOf(root, keys.slice(0, -1)) : null
}

/**
 * Path of the smallest value whose source range holds `offset`.
 * ponytail: linear scan of every span; index by start offset if cursor moves lag on huge files.
 */
export function pathAtOffset(spans: Map<string, Span>, offset: number): string | null {
  let best: string | null = null
  let size = Infinity
  for (const [path, span] of spans) {
    if (span.start <= offset && offset <= span.end && span.end - span.start < size) {
      best = path
      size = span.end - span.start
    }
  }
  return best
}

export type NodeType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'

export const typeOf = (value: unknown): NodeType =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : (typeof value as NodeType)

export interface NodeInfo {
  path: string
  key: string
  type: NodeType
  value: unknown
  /** Members of an object or array, characters of a string; null otherwise. */
  count: number | null
  parent: string | null
}

/** Details of the value at `path`, or null when the document has nothing there. */
export function describeNode(root: unknown, path: string): NodeInfo | null {
  const keys = parsePath(path)
  const value = valueAt(root, keys)
  if (value === undefined) return null
  const type = typeOf(value)
  return {
    path,
    key: keys.length ? String(keys[keys.length - 1]) : '$',
    type,
    value,
    count:
      type === 'array' || type === 'string'
        ? (value as unknown[] | string).length
        : type === 'object'
          ? Object.keys(value as object).length
          : null,
    parent: keys.length ? pathOf(root, keys.slice(0, -1)) : null,
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface SearchOptions {
  caseSensitive: boolean
  regex: boolean
  /** The whole key or value must match, not just part of it. */
  exact: boolean
}

export interface SearchHit {
  path: string
  on: 'key' | 'value' | 'path'
  preview: string
}

export interface SearchResult {
  hits: SearchHit[]
  /** All matches, including those past `limit`. */
  total: number
  /** Set when a regular expression does not compile. */
  error?: string
}

const PREVIEW = 80
const clip = (s: string) => (s.length > PREVIEW ? `${s.slice(0, PREVIEW)}…` : s)

/** Keys and primitive values that match; a query starting with `$` matches paths instead. */
export function searchDocument(root: unknown, query: string, options: SearchOptions, limit = 500): SearchResult {
  const hits: SearchHit[] = []
  let total = 0
  if (!query || root === undefined) return { hits, total }

  let test: (s: string) => boolean
  if (options.regex) {
    try {
      const source = options.exact ? `^(?:${query})$` : query
      const re = new RegExp(source, options.caseSensitive ? '' : 'i')
      test = (s) => re.test(s)
    } catch (e) {
      return { hits, total, error: e instanceof Error ? e.message : String(e) }
    }
  } else {
    const fold = (s: string) => (options.caseSensitive ? s : s.toLowerCase())
    const q = fold(query)
    test = options.exact ? (s) => fold(s) === q : (s) => fold(s).includes(q)
  }

  const byPath = !options.regex && query.startsWith('$')
  const add = (hit: SearchHit) => {
    if (total++ < limit) hits.push(hit)
  }

  const walk = (node: unknown, path: string, key: string | null) => {
    const container = node !== null && typeof node === 'object'
    if (byPath) {
      if (test(path)) add({ path, on: 'path', preview: container ? '' : clip(String(node)) })
    } else if (key !== null && test(key)) {
      add({ path, on: 'key', preview: container ? '' : clip(String(node)) })
    } else if (!container && test(String(node))) {
      add({ path, on: 'value', preview: clip(String(node)) })
    }
    if (Array.isArray(node)) node.forEach((child, i) => walk(child, `${path}[${i}]`, null))
    else if (container) {
      for (const [k, child] of Object.entries(node as object)) walk(child, path + escapePathKey(k), k)
    }
  }
  walk(root, '$', null)
  return { hits, total }
}

// ---------------------------------------------------------------------------
// Edits: each returns a new document and never touches the one passed in.
// ---------------------------------------------------------------------------

type Container = Record<string, unknown> | unknown[]

/** Copies the containers along `keys` and hands the innermost one to `change`. */
function editAt(root: unknown, keys: Keys, change: (parent: Container, key: string | number) => void): unknown {
  if (!keys.length) throw new Error('The root has no parent')
  const copy = (v: unknown): Container => {
    if (Array.isArray(v)) return [...v]
    if (v !== null && typeof v === 'object') return { ...(v as Record<string, unknown>) }
    throw new Error('Path does not exist')
  }
  const next = copy(root)
  let node = next
  for (const key of keys.slice(0, -1)) {
    const child = copy((node as Record<string | number, unknown>)[key])
    ;(node as Record<string | number, unknown>)[key] = child
    node = child
  }
  change(node, keys[keys.length - 1])
  return next
}

export function setAt(root: unknown, keys: Keys, value: unknown): unknown {
  if (!keys.length) return value
  return editAt(root, keys, (parent, key) => {
    ;(parent as Record<string | number, unknown>)[key] = value
  })
}

export function deleteAt(root: unknown, keys: Keys): unknown {
  return editAt(root, keys, (parent, key) => {
    if (Array.isArray(parent)) parent.splice(Number(key), 1)
    else delete parent[key]
  })
}

/** Copies a value next to itself. Returns the new document and the keys of the copy. */
export function duplicateAt(root: unknown, keys: Keys): { root: unknown; keys: Keys } {
  let copyKey: string | number = ''
  const next = editAt(root, keys, (parent, key) => {
    if (Array.isArray(parent)) {
      copyKey = Number(key) + 1
      parent.splice(copyKey, 0, structuredClone(parent[Number(key)]))
      return
    }
    copyKey = freeKey(parent, `${key}_copy`)
    // Rebuilt so the copy sits right after the original instead of at the end.
    const entries = Object.entries(parent).flatMap(([k, v]): [string, unknown][] =>
      k === key ? [[k, v], [copyKey as string, structuredClone(v)]] : [[k, v]],
    )
    for (const k of Object.keys(parent)) delete parent[k]
    Object.assign(parent, Object.fromEntries(entries))
  })
  return { root: next, keys: [...keys.slice(0, -1), copyKey] }
}

/** Adds an empty member to the object or array at `keys`. Returns the keys of the new member. */
export function addChild(root: unknown, keys: Keys, name: string): { root: unknown; keys: Keys } {
  const target = valueAt(root, keys)
  if (Array.isArray(target)) return { root: setAt(root, keys, [...target, null]), keys: [...keys, target.length] }
  if (target === null || typeof target !== 'object') throw new Error('Only objects and arrays hold members')
  const key = freeKey(target as Record<string, unknown>, name)
  return { root: setAt(root, keys, { ...target, [key]: null }), keys: [...keys, key] }
}

function freeKey(parent: Record<string, unknown>, wanted: string): string {
  let key = wanted
  for (let n = 2; key in parent; n++) key = `${wanted}${n}`
  return key
}
