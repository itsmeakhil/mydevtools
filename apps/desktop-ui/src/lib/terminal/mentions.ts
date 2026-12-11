/**
 * `@` mentions in the prompt box. A mention inserts plain text into the prompt and
 * nothing else: what the user sees in the box is what the pane receives. There is no
 * attachment, no reference the agent has to resolve, and nothing travels that the
 * user cannot read before sending.
 */

/** The `@…` token the caret sits in, if any. `start`/`end` include the `@`. */
export interface ActiveMention {
  query: string
  start: number
  end: number
}

/**
 * `@` only counts at the start of a word, so an email address or a Git ref is not a
 * mention. A space ends the token, which is why a path with a space cannot be
 * completed; the file list still inserts it correctly once picked.
 */
export function activeMention(text: string, caret: number): ActiveMention | null {
  const upto = text.slice(0, caret)
  const at = upto.lastIndexOf("@")
  if (at < 0) return null
  if (at > 0 && !/[\s(]/.test(text[at - 1])) return null
  const query = upto.slice(at + 1)
  if (/[\s]/.test(query)) return null
  return { query, start: at, end: caret }
}

/** Splits a typed path into the folder to list and the prefix to filter it by. */
export function pathParts(query: string): { dir: string; prefix: string } {
  const cut = query.lastIndexOf("/")
  return cut < 0 ? { dir: "", prefix: query } : { dir: query.slice(0, cut + 1), prefix: query.slice(cut + 1) }
}

/** Case-insensitive substring, which is what a picker of a few dozen rows needs. */
export const matches = (haystack: string, needle: string) =>
  haystack.toLowerCase().includes(needle.toLowerCase())

/** Puts `insert` in place of the mention and says where the caret goes. */
export function replaceMention(text: string, m: ActiveMention, insert: string): { text: string; caret: number } {
  const body = `${text.slice(0, m.start)}${insert}${text.slice(m.end)}`
  return { text: body, caret: m.start + insert.length }
}

// ---- what each kind of mention inserts ----

/** Last 40 lines: enough to see a failure, short enough not to fill a context. */
export const OUTPUT_LINES = 40

export const fileMention = (relativePath: string) => relativePath

/**
 * A failed command as the agent needs to read it: the command, its exit code, and the
 * tail of its output in a fence so the shell's own text is not read as instructions.
 */
export function blockMention(b: { command: string; exit?: number; output?: string }): string {
  const tail = (b.output ?? "").split("\n").slice(-OUTPUT_LINES).join("\n").replace(/\s+$/, "")
  const head = b.exit === undefined ? b.command : `${b.command}   # exit ${b.exit}`
  return tail ? `\n\`\`\`\n$ ${head}\n${tail}\n\`\`\`\n` : `\n\`\`\`\n$ ${head}\n\`\`\`\n`
}

/** The saved request by name, with the hint that `api_run` is how to send it. */
export const requestMention = (r: { name: string; method: string; url: string }) =>
  `the saved request "${r.name}" (${r.method.toUpperCase()} ${r.url}, run it with api_run)`

/** A table the project already lets the agent read, with its columns so it can write SQL. */
export const tableMention = (t: { connection: string; table: string; columns?: string[] }) =>
  t.columns?.length
    ? `${t.connection}.${t.table} (${t.columns.join(", ")})`
    : `${t.connection}.${t.table}`
