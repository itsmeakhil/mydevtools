/** JSON Studio conversions: other formats to a JSON value, and a JSON value to other formats. */
import { dump, load } from 'js-yaml'
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import { csvTextToRows, rowsToCSV } from '@/lib/csv-excel-json-utils'

export type SourceFormat = 'json' | 'yaml' | 'xml' | 'csv'
export const TARGETS = ['yaml', 'xml', 'csv', 'typescript', 'schema', 'string', 'jsObject'] as const
export type Target = (typeof TARGETS)[number]

/** Thrown for input a target cannot represent; `code` picks the translated message. */
export class ConvertError extends Error {
  constructor(public code: 'notTabular') {
    super(code)
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

const XML_OPTIONS = { ignoreAttributes: false, attributeNamePrefix: '@' }

/** Best guess at what `text` is; null when empty or nothing fits. */
export function detectFormat(text: string): SourceFormat | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    JSON.parse(trimmed)
    return 'json'
  } catch {
    // not JSON
  }
  if (trimmed.startsWith('<')) return XMLValidator.validate(trimmed) === true ? 'xml' : null
  if (/^[[{"]/.test(trimmed)) return null // broken JSON, not another format
  const lines = trimmed.split('\n')
  const commas = (line: string) => line.split(',').length
  if (lines.length > 1 && commas(lines[0]) > 1 && commas(lines[0]) === commas(lines[1]) && !/^\s*[\w-]+:\s/.test(lines[0])) {
    return 'csv'
  }
  try {
    const value = load(trimmed)
    return typeof value === 'object' && value !== null ? 'yaml' : null
  } catch {
    return null
  }
}

/** Parses YAML, XML or CSV text into a JSON value. Throws the parser's own error on bad input. */
export function toJsonValue(text: string, format: Exclude<SourceFormat, 'json'>): unknown {
  if (format === 'yaml') return load(text)
  // ponytail: line-based CSV, so a quoted field cannot contain a newline.
  if (format === 'csv') return csvTextToRows(text)
  const valid = XMLValidator.validate(text)
  if (valid !== true) throw new Error(valid.err.msg)
  const parsed = new XMLParser(XML_OPTIONS).parse(text) as Record<string, unknown>
  delete parsed['?xml'] // the declaration is not data
  return parsed
}

/** `{a: {b: 1}}` to `{"a.b": 1}`; arrays stay as values. */
export function flattenRow(row: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (isRecord(value)) Object.assign(out, flattenRow(value, path))
    else out[path] = value
  }
  return out
}

/** Table rows for CSV / Excel: an array of objects, one object, or an array of plain values. */
export function toRows(value: unknown): Record<string, unknown>[] {
  const items = Array.isArray(value) ? value : [value]
  if (items.length === 0 || (!Array.isArray(value) && !isRecord(value))) throw new ConvertError('notTabular')
  return items.map((item) => (isRecord(item) ? flattenRow(item) : { value: item }))
}

function toXml(value: unknown): string {
  // XML needs exactly one root element.
  const keys = isRecord(value) ? Object.keys(value) : []
  const rooted =
    keys.length === 1 && !Array.isArray((value as Record<string, unknown>)[keys[0]])
      ? value
      : { root: Array.isArray(value) ? { item: value } : value }
  const body = new XMLBuilder({ ...XML_OPTIONS, format: true, indentBy: '  ' }).build(rooted) as string
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}`
}

// ---------- JSON Schema ----------

export interface Schema {
  type?: string
  properties?: Record<string, Schema>
  required?: string[]
  items?: Schema
  anyOf?: Schema[]
  $schema?: string
}

function mergeSchemas(a: Schema, b: Schema): Schema {
  if (a.type === 'object' && b.type === 'object') {
    const properties: Record<string, Schema> = { ...a.properties }
    for (const [key, schema] of Object.entries(b.properties ?? {})) {
      properties[key] = properties[key] ? mergeSchemas(properties[key], schema) : schema
    }
    return { type: 'object', properties, required: (a.required ?? []).filter((k) => b.required?.includes(k)) }
  }
  if (a.type === 'array' && b.type === 'array') {
    const items = a.items && b.items ? mergeSchemas(a.items, b.items) : a.items ?? b.items
    return items ? { type: 'array', items } : { type: 'array' }
  }
  if (a.type && a.type === b.type) return a
  const numeric = ['integer', 'number']
  if (numeric.includes(a.type ?? '') && numeric.includes(b.type ?? '')) return { type: 'number' }
  const seen = new Set<string>()
  const anyOf = [...(a.anyOf ?? [a]), ...(b.anyOf ?? [b])].filter((s) => {
    const id = JSON.stringify(s)
    return !seen.has(id) && seen.add(id)
  })
  return { anyOf }
}

function schemaOf(value: unknown): Schema {
  if (value === null) return { type: 'null' }
  if (Array.isArray(value)) {
    return value.length ? { type: 'array', items: value.map(schemaOf).reduce(mergeSchemas) } : { type: 'array' }
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    return {
      type: 'object',
      properties: Object.fromEntries(entries.map(([k, v]) => [k, schemaOf(v)])),
      required: entries.map(([k]) => k),
    }
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' }
  return { type: typeof value }
}

/** A JSON Schema (draft 2020-12) that the value satisfies. */
export function inferSchema(value: unknown): Schema {
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', ...schemaOf(value) }
}

// ---------- TypeScript ----------

const pascal = (name: string) =>
  name.replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string = '') => c.toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase()) || 'Value'

/** TypeScript declarations for the value, one interface per object shape. */
export function inferTypes(value: unknown, rootName = 'Root'): string {
  const declared: string[] = []
  const used = new Set<string>()

  const typeOf = (schema: Schema, hint: string): string => {
    if (schema.anyOf) return schema.anyOf.map((s) => typeOf(s, hint)).join(' | ')
    if (schema.type === 'array') {
      if (!schema.items) return 'unknown[]'
      const item = typeOf(schema.items, `${hint}Item`)
      return item.includes(' ') ? `(${item})[]` : `${item}[]`
    }
    if (schema.type === 'object') {
      const props = Object.entries(schema.properties ?? {})
      if (props.length === 0) return 'Record<string, unknown>'
      let name = hint
      for (let n = 2; used.has(name); n++) name = `${hint}${n}`
      used.add(name)
      const slot = declared.push('') - 1 // parents print before their children
      const lines = props.map(([key, prop]) => {
        const label = /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)
        return `  ${label}${schema.required?.includes(key) ? '' : '?'}: ${typeOf(prop, pascal(key))};`
      })
      declared[slot] = `export interface ${name} {\n${lines.join('\n')}\n}`
      return name
    }
    return schema.type === 'integer' ? 'number' : schema.type ?? 'unknown'
  }

  const root = typeOf(schemaOf(value), rootName)
  if (root !== rootName) declared.unshift(`export type ${rootName} = ${root};`)
  return declared.join('\n\n')
}

// ---------- entry point ----------

export function convertFromJson(value: unknown, target: Target): string {
  switch (target) {
    case 'yaml':
      return dump(value, { lineWidth: -1, noRefs: true })
    case 'xml':
      return toXml(value)
    case 'csv':
      return rowsToCSV(toRows(value))
    case 'typescript':
      return inferTypes(value)
    case 'schema':
      return JSON.stringify(inferSchema(value), null, 2)
    case 'string':
      return JSON.stringify(JSON.stringify(value))
    case 'jsObject':
      // Pretty JSON puts each key on its own line, so one pass unquotes them.
      return JSON.stringify(value, null, 2).replace(/^(\s*)"([A-Za-z_$][\w$]*)":/gm, '$1$2:')
  }
}

export const TARGET_FILE: Record<Target, { ext: string; language: string }> = {
  yaml: { ext: 'yaml', language: 'yaml' },
  xml: { ext: 'xml', language: 'xml' },
  csv: { ext: 'csv', language: 'plaintext' },
  typescript: { ext: 'ts', language: 'typescript' },
  schema: { ext: 'schema.json', language: 'json' },
  string: { ext: 'txt', language: 'plaintext' },
  jsObject: { ext: 'js', language: 'javascript' },
}
