/**
 * The text each tool hands the prompt box when the user asks an agent about what is
 * on screen. Plain text, fenced where it quotes a machine, and short: a prompt the
 * user can read in full before sending is the only kind worth prefilling.
 */

/** Longest body or output quoted into a prompt. Past this the agent can fetch it itself. */
export const QUOTE_MAX = 4_000
const ROWS_QUOTED = 10

const clip = (s: string, max = QUOTE_MAX) => (s.length > max ? `${s.slice(0, max)}\n…` : s)

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body.replace(/\s+$/, "")}\n\`\`\``

/** A SQL statement with whatever came back: the error, or the first rows. */
export function askAboutQuery(q: {
  connection: string
  sql: string
  error?: string
  columns?: string[]
  rows?: unknown[][]
}): string {
  const parts = [`On ${q.connection}:`, fence("sql", clip(q.sql))]
  if (q.error) parts.push("It failed with:", fence("", clip(q.error)))
  else if (q.columns?.length) {
    const head = q.columns.join(" | ")
    const body = (q.rows ?? [])
      .slice(0, ROWS_QUOTED)
      .map((r) => r.map((c) => (c === null || c === undefined ? "NULL" : String(c))).join(" | "))
      .join("\n")
    parts.push(`It returned ${q.rows?.length ?? 0} rows:`, fence("", clip(`${head}\n${body}`)))
  }
  return `${parts.join("\n")}\n\n`
}

/** A request and what it answered. `body` must already be masked by the caller. */
export function askAboutResponse(r: {
  name: string
  method: string
  url: string
  status: number
  statusText?: string
  body?: string
}): string {
  const line = `${r.method.toUpperCase()} ${r.url} → ${r.status}${r.statusText ? ` ${r.statusText}` : ""}`
  const parts = [`The saved request "${r.name}" answered:`, fence("", line)]
  if (r.body?.trim()) parts.push(fence("", clip(r.body)))
  return `${parts.join("\n")}\n\n`
}

/** A check that failed, with the tail of what it printed. */
export function askAboutCheck(c: { name: string; command?: string; code: number; timedOut?: boolean; tail: string }): string {
  const how = c.timedOut ? "timed out" : `exited ${c.code}`
  const parts = [`The check "${c.name}" ${how}${c.command ? ` (\`${c.command}\`)` : ""}:`]
  if (c.tail.trim()) parts.push(fence("", clip(c.tail)))
  return `${parts.join("\n")}\n\n`
}

/** A file, or one hunk of it, for the user to write a comment under. */
export function askAboutDiff(d: { path: string; hunk?: string }): string {
  const parts = [`In ${d.path}:`]
  if (d.hunk?.trim()) parts.push(fence("diff", clip(d.hunk)))
  return `${parts.join("\n")}\n\n`
}
