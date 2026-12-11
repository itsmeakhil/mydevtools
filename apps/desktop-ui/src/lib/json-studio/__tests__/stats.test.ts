import { byteLength, describeParseError, docStats, formatBytes, parseDocument } from '../stats'

describe('json-studio stats', () => {
  it('treats blank text as empty, not invalid', () => {
    expect(parseDocument('  \n').ok).toBeNull()
  })

  it('parses valid JSON', () => {
    expect(parseDocument('{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
  })

  it('reports invalid JSON with a message', () => {
    const r = parseDocument('{"a":')
    expect(r.ok).toBe(false)
    if (r.ok === false) expect(r.error.message).toBeTruthy()
  })

  it('turns "position N" into a 1-based line and column', () => {
    expect(describeParseError('Unexpected token } in JSON at position 9', '{\n  "a": }')).toEqual({
      message: 'Unexpected token } in JSON at position 9',
      line: 2,
      column: 8,
    })
  })

  it('reads "line L column C" directly', () => {
    expect(describeParseError('JSON Parse error: x at line 3 column 4', '')).toMatchObject({ line: 3, column: 4 })
  })

  it('leaves the position out when the message has none', () => {
    expect(describeParseError('Unexpected end of JSON input', '{')).toEqual({ message: 'Unexpected end of JSON input' })
  })

  it('counts bytes, not characters', () => {
    expect(byteLength('é')).toBe(2)
  })

  it('computes sizes for a parsed document', () => {
    const text = '{\n  "a": 1\n}'
    expect(docStats(text, parseDocument(text))).toEqual({ lines: 3, bytes: 12, minifiedBytes: 7, tokens: 3 })
  })

  it('has no minified size for invalid JSON', () => {
    expect(docStats('{', parseDocument('{')).minifiedBytes).toBeNull()
  })

  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})
