import { collectSpans } from '@/lib/json-visualizer'
import {
  addChild,
  deleteAt,
  describeNode,
  duplicateAt,
  parentPath,
  parsePath,
  pathAtOffset,
  searchDocument,
  setAt,
} from '../select'

const doc = { name: 'Ann', 'full name': 'Ann Lee', tags: ['a', 'b'], nested: { id: 7, ok: null } }
const opts = { caseSensitive: false, regex: false, exact: false }

describe('paths', () => {
  it('parses dotted, indexed and quoted keys', () => {
    expect(parsePath('$')).toEqual([])
    expect(parsePath('$.tags[1]')).toEqual(['tags', 1])
    expect(parsePath('$["full name"].x')).toEqual(['full name', 'x'])
    expect(parsePath('$["a\\"b"]["0"]')).toEqual(['a"b', '0'])
  })

  it('finds the parent', () => {
    expect(parentPath(doc, '$.tags[1]')).toBe('$.tags')
    expect(parentPath(doc, '$["full name"]')).toBe('$')
    expect(parentPath(doc, '$')).toBeNull()
  })

  it('maps a cursor offset to the innermost value', () => {
    const text = JSON.stringify(doc, null, 2)
    const spans = collectSpans(text)!
    expect(pathAtOffset(spans, text.indexOf('"b"') + 1)).toBe('$.tags[1]')
    expect(pathAtOffset(spans, text.indexOf('7'))).toBe('$.nested.id')
    expect(pathAtOffset(spans, text.indexOf('"tags"'))).toBe('$')
  })
})

describe('describeNode', () => {
  it('reports type, count and parent', () => {
    expect(describeNode(doc, '$.tags')).toMatchObject({ key: 'tags', type: 'array', count: 2, parent: '$' })
    expect(describeNode(doc, '$.nested.ok')).toMatchObject({ type: 'null', count: null, parent: '$.nested' })
    expect(describeNode(doc, '$.name')).toMatchObject({ type: 'string', count: 3 })
    expect(describeNode(doc, '$')).toMatchObject({ key: '$', type: 'object', count: 4, parent: null })
  })

  it('returns null for a path the document does not have', () => {
    expect(describeNode(doc, '$.missing')).toBeNull()
    expect(describeNode(doc, '$.tags[9]')).toBeNull()
  })
})

describe('searchDocument', () => {
  const paths = (query: string, o = opts) => searchDocument(doc, query, o).hits.map((h) => `${h.on}:${h.path}`)

  it('matches keys and values, ignoring case', () => {
    expect(paths('ann')).toEqual(['value:$.name', 'value:$["full name"]'])
    expect(paths('NAME')).toEqual(['key:$.name', 'key:$["full name"]'])
    expect(paths('7')).toEqual(['value:$.nested.id'])
  })

  it('honours case-sensitive and exact', () => {
    expect(paths('ann', { ...opts, caseSensitive: true })).toEqual([])
    expect(paths('Ann', { ...opts, exact: true })).toEqual(['value:$.name'])
  })

  it('matches paths when the query starts with $', () => {
    expect(paths('$.tags[')).toEqual(['path:$.tags[0]', 'path:$.tags[1]'])
  })

  it('supports regular expressions and reports a bad one', () => {
    expect(paths('^a$', { ...opts, regex: true })).toEqual(['value:$.tags[0]'])
    expect(searchDocument(doc, '(', { ...opts, regex: true }).error).toBeTruthy()
  })

  it('counts every match but returns only up to the limit', () => {
    const many = Array.from({ length: 50 }, () => 'x')
    const result = searchDocument(many, 'x', opts, 10)
    expect(result.hits).toHaveLength(10)
    expect(result.total).toBe(50)
  })
})

describe('edits', () => {
  it('sets a value without changing the original', () => {
    const next = setAt(doc, ['nested', 'id'], 8) as typeof doc
    expect(next.nested.id).toBe(8)
    expect(doc.nested.id).toBe(7)
    expect(next.tags).toBe(doc.tags) // untouched branches are shared
    expect(setAt(doc, [], 1)).toBe(1)
  })

  it('deletes object keys and array items', () => {
    expect(deleteAt(doc, ['name'])).not.toHaveProperty('name')
    expect((deleteAt(doc, ['tags', 0]) as typeof doc).tags).toEqual(['b'])
    expect(() => deleteAt(doc, [])).toThrow()
  })

  it('duplicates next to the original', () => {
    const arr = duplicateAt(doc, ['tags', 0])
    expect((arr.root as typeof doc).tags).toEqual(['a', 'a', 'b'])
    expect(arr.keys).toEqual(['tags', 1])

    const obj = duplicateAt(doc, ['name'])
    expect(Object.keys(obj.root as object)).toEqual(['name', 'name_copy', 'full name', 'tags', 'nested'])
    expect(obj.keys).toEqual(['name_copy'])
  })

  it('adds a member to an object or array', () => {
    const arr = addChild(doc, ['tags'], 'newKey')
    expect((arr.root as typeof doc).tags).toEqual(['a', 'b', null])
    expect(arr.keys).toEqual(['tags', 2])

    const obj = addChild({ newKey: 1 }, [], 'newKey')
    expect(obj.root).toEqual({ newKey: 1, newKey2: null })
    expect(obj.keys).toEqual(['newKey2'])
    expect(() => addChild(doc, ['name'], 'x')).toThrow()
  })
})
