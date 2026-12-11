/** Document facts shown in the JSON Studio status bar. */

export interface ParseError {
  message: string
  /** 1-based; absent when the engine reports no position. */
  line?: number
  column?: number
}

export type ParseResult =
  | { ok: true; value: unknown }
  | { ok: false; error: ParseError }
  | { ok: null } // empty document

export function parseDocument(text: string): ParseResult {
  if (!text.trim()) return { ok: null }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (e) {
    return { ok: false, error: describeParseError(e instanceof Error ? e.message : String(e), text) }
  }
}

/** Pulls a line/column out of the engine's message (V8: "at position N", JSC: "line L column C"). */
export function describeParseError(message: string, text: string): ParseError {
  const lc = /line (\d+) column (\d+)/.exec(message)
  if (lc) return { message, line: Number(lc[1]), column: Number(lc[2]) }
  const pos = /position (\d+)/.exec(message)
  if (!pos) return { message }
  const before = text.slice(0, Number(pos[1]))
  const line = before.split('\n').length
  return { message, line, column: before.length - before.lastIndexOf('\n') }
}

export const byteLength = (text: string): number => new TextEncoder().encode(text).length

export interface DocStats {
  lines: number
  bytes: number
  /** Minified size; null when the document does not parse. */
  minifiedBytes: number | null
  /** Rough LLM token count. */
  tokens: number
}

export function docStats(text: string, parsed: ParseResult): DocStats {
  return {
    lines: text ? text.split('\n').length : 0,
    bytes: byteLength(text),
    minifiedBytes: parsed.ok ? byteLength(JSON.stringify(parsed.value)) : null,
    // ponytail: ~4 characters per token, the usual rule of thumb. Swap in a
    // real tokenizer if anyone needs exact counts.
    tokens: Math.ceil(text.length / 4),
  }
}

/** Gzip size via the platform's CompressionStream; null where it is missing. */
export async function gzipSize(text: string): Promise<number | null> {
  if (typeof CompressionStream === 'undefined') return null
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return (await new Response(stream).arrayBuffer()).byteLength
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
