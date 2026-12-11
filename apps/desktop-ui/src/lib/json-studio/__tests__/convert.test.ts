import {
  ConvertError,
  convertFromJson,
  detectFormat,
  flattenRow,
  inferSchema,
  inferTypes,
  toJsonValue,
  toRows,
} from '../convert'

describe('detectFormat', () => {
  it.each([
    ['{"a":1}', 'json'],
    ['a: 1\nb:\n  - x\n', 'yaml'],
    ['<?xml version="1.0"?><a><b>1</b></a>', 'xml'],
    ['name,age\nann,3\nbob,4', 'csv'],
    ['', null],
    ['{"a":', null], // broken JSON is not YAML
    ['just some words', null],
    ['<a><b></a>', null],
  ])('%j -> %s', (text, expected) => {
    expect(detectFormat(text)).toBe(expected)
  })
})

describe('toJsonValue', () => {
  it('reads YAML', () => {
    expect(toJsonValue('a: 1\nb: [x, y]', 'yaml')).toEqual({ a: 1, b: ['x', 'y'] })
  })

  it('reads XML with attributes and drops the declaration', () => {
    expect(toJsonValue('<?xml version="1.0"?><user id="7"><name>Ann</name></user>', 'xml')).toEqual({
      user: { '@id': '7', name: 'Ann' },
    })
  })

  it('rejects malformed XML', () => {
    expect(() => toJsonValue('<a><b></a>', 'xml')).toThrow()
  })

  it('reads CSV with typed cells', () => {
    expect(toJsonValue('name,age,ok\nann,3,true', 'csv')).toEqual([{ name: 'ann', age: 3, ok: true }])
  })
})

describe('rows', () => {
  it('flattens nested objects with dots and keeps arrays', () => {
    expect(flattenRow({ a: { b: { c: 1 } }, d: [1, 2] })).toEqual({ 'a.b.c': 1, d: [1, 2] })
  })

  it('accepts one object, an array of objects, or an array of plain values', () => {
    expect(toRows({ a: 1 })).toEqual([{ a: 1 }])
    expect(toRows([{ a: { b: 1 } }])).toEqual([{ 'a.b': 1 }])
    expect(toRows([1, 'x'])).toEqual([{ value: 1 }, { value: 'x' }])
  })

  it('refuses values with no table shape', () => {
    expect(() => toRows(5)).toThrow(ConvertError)
    expect(() => toRows([])).toThrow(ConvertError)
  })
})

describe('convertFromJson', () => {
  const value = { name: 'Ann', tags: ['a', 'b'], 'odd key': 1 }

  it('round-trips through YAML', () => {
    expect(toJsonValue(convertFromJson(value, 'yaml'), 'yaml')).toEqual(value)
  })

  it('writes CSV with flattened headers', () => {
    expect(convertFromJson([{ a: { b: 1 }, c: 'x,y' }], 'csv')).toBe('a.b,c\n1,"x,y"')
  })

  it('wraps a multi-key object in a root element', () => {
    const xml = convertFromJson({ a: 1, b: 2 }, 'xml')
    expect(xml).toContain('<root>')
    expect(toJsonValue(xml, 'xml')).toEqual({ root: { a: 1, b: 2 } })
  })

  it('keeps a single-key object as the root and wraps arrays as items', () => {
    expect(convertFromJson({ user: { name: 'Ann' } }, 'xml')).not.toContain('<root>')
    expect(toJsonValue(convertFromJson([1, 2], 'xml'), 'xml')).toEqual({ root: { item: [1, 2] } })
  })

  it('escapes to a string literal that parses back', () => {
    expect(JSON.parse(JSON.parse(convertFromJson(value, 'string')))).toEqual(value)
  })

  it('unquotes identifier keys only', () => {
    const js = convertFromJson(value, 'jsObject')
    expect(js).toContain('  name: "Ann"')
    expect(js).toContain('  "odd key": 1')
  })
})

describe('inferSchema', () => {
  it('describes objects, arrays and number kinds', () => {
    expect(inferSchema({ id: 1, price: 1.5, tags: ['a'], none: null })).toEqual({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        id: { type: 'integer' },
        price: { type: 'number' },
        tags: { type: 'array', items: { type: 'string' } },
        none: { type: 'null' },
      },
      required: ['id', 'price', 'tags', 'none'],
    })
  })

  it('merges array items: union of keys, required only when always present', () => {
    expect(inferSchema([{ a: 1, b: 'x' }, { a: 2.5 }]).items).toEqual({
      type: 'object',
      properties: { a: { type: 'number' }, b: { type: 'string' } },
      required: ['a'],
    })
  })

  it('uses anyOf for mixed types, without duplicates', () => {
    expect(inferSchema([1, 'a', 2, null]).items).toEqual({
      anyOf: [{ type: 'integer' }, { type: 'string' }, { type: 'null' }],
    })
  })
})

describe('inferTypes', () => {
  it('declares one interface per object, parent first', () => {
    expect(inferTypes({ id: 1, owner: { name: 'Ann' }, items: [{ sku: 'x' }, { sku: 'y', qty: 2 }], 'odd key': null })).toBe(
      [
        'export interface Root {\n  id: number;\n  owner: Owner;\n  items: ItemsItem[];\n  "odd key": null;\n}',
        'export interface Owner {\n  name: string;\n}',
        'export interface ItemsItem {\n  sku: string;\n  qty?: number;\n}',
      ].join('\n\n'),
    )
  })

  it('aliases a non-object root and parenthesises unions in arrays', () => {
    expect(inferTypes([1, 'a'])).toBe('export type Root = (number | string)[];')
  })

  it('keeps interface names unique', () => {
    expect(inferTypes({ a: { user: { x: 1 } }, b: { user: { y: 1 } } })).toContain('export interface User2 {')
  })
})
