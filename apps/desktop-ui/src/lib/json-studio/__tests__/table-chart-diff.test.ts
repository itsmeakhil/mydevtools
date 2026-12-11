import { applyView, buildTable, pickColumns, tableSources, toMarkdown, transpose, valueAt } from '../table'
import { buildChart, formatNumber, niceTicks, numericColumns, summarize } from '../chart'
import { diffCounts, diffValues } from '../diff'
import { generateSample, SAMPLE_KINDS } from '../sample'

const doc = {
  meta: { page: 1 },
  items: [
    { name: 'b', price: 2, tag: { color: 'red' } },
    { name: 'a', price: 10 },
    { name: 'c', price: null },
  ],
  'odd key': [1, 2],
}

describe('table', () => {
  it('lists nested arrays, largest first, with usable keys', () => {
    const sources = tableSources(doc)
    expect(sources.map((s) => s.path)).toEqual(['$.items', '$["odd key"]'])
    expect(valueAt(doc, sources[1].keys)).toEqual([1, 2])
  })

  it('puts a root array first and treats a plain object as one row', () => {
    expect(tableSources([{ a: [1] }])[0]).toMatchObject({ path: '$', count: 1 })
    expect(tableSources({ a: 1 })).toEqual([{ path: '$', keys: [], count: 1 }])
  })

  it('builds columns from the union of keys, optionally flattened', () => {
    expect(buildTable(doc.items, false).columns).toEqual(['name', 'price', 'tag'])
    expect(buildTable(doc.items, true).columns).toEqual(['name', 'price', 'tag.color'])
    expect(buildTable([1, 'x'], false)).toEqual({ columns: ['value'], rows: [{ value: 1 }, { value: 'x' }] })
  })

  const table = buildTable(doc.items, true)
  const view = { search: '', filters: {}, sort: null }

  it('sorts numbers numerically with empty cells last both ways', () => {
    const names = (dir: 'asc' | 'desc') =>
      applyView(table, { ...view, sort: { column: 'price', dir } }).map((r) => r.name)
    expect(names('asc')).toEqual(['b', 'a', 'c'])
    expect(names('desc')).toEqual(['a', 'b', 'c'])
  })

  it('filters by global search and per column', () => {
    expect(applyView(table, { ...view, search: 'RED' }).map((r) => r.name)).toEqual(['b'])
    expect(applyView(table, { ...view, filters: { price: '1' } }).map((r) => r.name)).toEqual(['a'])
  })

  it('transposes rows into columns', () => {
    expect(transpose(buildTable([{ a: 1, b: 2 }, { a: 3 }], false), 'Field')).toEqual({
      columns: ['Field', '1', '2'],
      rows: [
        { Field: 'a', '1': 1, '2': 3 },
        { Field: 'b', '1': 2, '2': undefined },
      ],
    })
  })

  it('writes Markdown and escapes pipes', () => {
    expect(toMarkdown(['a', 'b'], [{ a: 'x|y', b: null }])).toBe('| a | b |\n| --- | --- |\n| x\\|y |  |')
  })

  it('keeps only the chosen columns for export', () => {
    expect(pickColumns([{ a: 1, b: 2 }], ['b'])).toEqual([{ b: 2 }])
  })
})

describe('chart', () => {
  const rows = buildTable(doc.items, true).rows

  it('finds numeric columns', () => {
    expect(numericColumns(['name', 'price'], rows)).toEqual(['price'])
  })

  it('builds series, sorted and cut to the top N', () => {
    expect(buildChart(rows, 'name', ['price'], 'desc', 2)).toEqual({
      labels: ['a', 'b'],
      series: [{ name: 'price', values: [10, 2] }],
    })
  })

  it('numbers the points when there is no label column', () => {
    expect(buildChart(rows, null, ['price'], 'original', null).labels).toEqual(['1', '2', '3'])
  })

  it('summarizes values', () => {
    expect(summarize([1, 2, 6])).toEqual({ sum: 9, avg: 3, min: 1, max: 6 })
    expect(summarize([])).toBeNull()
  })

  it('makes round ticks that include zero and cover the data', () => {
    expect(niceTicks(3, 47)).toEqual([0, 10, 20, 30, 40, 50])
    expect(niceTicks(-12, 30)).toEqual([-20, -10, 0, 10, 20, 30])
    expect(niceTicks(0, 0)).toEqual([0, 1])
    expect(niceTicks(0, 0.3)).toEqual([0, 0.1, 0.2, 0.3])
  })

  it('shortens large numbers', () => {
    expect(formatNumber(1234)).toBe('1234')
    expect(formatNumber(12500)).toBe('12.5K')
    expect(formatNumber(3_000_000)).toBe('3M')
    expect(formatNumber(1.23456)).toBe('1.23')
  })
})

describe('diff', () => {
  it('reports added, removed and changed paths', () => {
    const entries = diffValues({ a: 1, b: { c: [1, 2] }, gone: true }, { a: 2, b: { c: [1, 2, 3] }, 'new key': 1 })
    expect(entries).toEqual([
      { path: '$.a', kind: 'changed', before: 1, after: 2 },
      { path: '$.b.c[2]', kind: 'added', after: 3 },
      { path: '$.gone', kind: 'removed', before: true },
      { path: '$["new key"]', kind: 'added', after: 1 },
    ])
    expect(diffCounts(entries)).toEqual({ added: 2, removed: 1, changed: 1 })
  })

  it('ignores key order', () => {
    expect(diffValues({ a: 1, b: 2 }, { b: 2, a: 1 })).toEqual([])
  })

  it('treats array order as a change unless told otherwise', () => {
    const a = [{ id: 1 }, { id: 2 }]
    const b = [{ id: 2 }, { id: 1 }]
    expect(diffValues(a, b)).toHaveLength(2)
    expect(diffValues(a, b, true)).toEqual([])
  })

  it('reports a type change at the node itself', () => {
    expect(diffValues({ a: [1] }, { a: { x: 1 } })).toEqual([{ path: '$.a', kind: 'changed', before: [1], after: { x: 1 } }])
  })
})

describe('sample data', () => {
  it.each(SAMPLE_KINDS)('generates %s rows deterministically', (kind) => {
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const rows = generateSample(kind, 5, random) as Record<string, unknown>[]
    expect(rows).toHaveLength(5)
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5])
    expect(JSON.parse(JSON.stringify(rows))).toEqual(rows)
  })

  it('keeps order totals consistent', () => {
    for (const row of generateSample('orders', 20) as { quantity: number; unitPrice: number; total: number }[]) {
      expect(row.total).toBeCloseTo(row.quantity * row.unitPrice, 2)
    }
  })
})

describe('paths', () => {
  const { nearestSpan, pathOf } = jest.requireActual('../diff')
  const { collectSpans } = jest.requireActual('@/lib/json-visualizer')

  it('builds the path a validator reports as keys', () => {
    expect(pathOf({ items: [{ 'odd key': 1 }] }, ['items', '0', 'odd key'])).toBe('$.items[0]["odd key"]')
  })

  it('finds the span of a path, or of its nearest ancestor', () => {
    const text = '{"a": {"b": 1}}'
    const spans = collectSpans(text)
    expect(text.slice(...Object.values(nearestSpan(spans, '$.a.b')) as [number, number])).toBe('1')
    expect(text.slice(...Object.values(nearestSpan(spans, '$.a.missing[3]')) as [number, number])).toBe('{"b": 1}')
    expect(nearestSpan(null, '$.a')).toBeNull()
  })
})
