import type { PromptInfo, ToolFact } from "@/lib/desktop/terminal-bridge"

/** How long a prompt-derived pane title may be. */
const TITLE_MAX = 48

/**
 * A prompt as a one-line pane title: first line, whitespace collapsed, cut on a word
 * boundary. A prompt that is only a slash command keeps the command as its title (that is
 * all the user typed); one that follows a command with real text drops the command.
 */
export function promptTitle(prompt: string, max = TITLE_MAX): string {
  const line = prompt.replace(/\s+/g, " ").trim()
  const rest = line.replace(/^\/[\w:-]+\s+/, "")
  const text = rest || line
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** Lines of a prompt screen that are chrome, not the question: option rows and box edges. */
const CHROME = /^(?:[❯>*\s]*\d+[.)]\s|[─━═│┃┌┐└┘├┤╭╮╰╯\s]*$|[❯>]\s*(?:yes|no)\b)/i

/**
 * The line of a prompt screen worth putting on the row: the last line that is neither an
 * option ("1. Yes"), a box edge, nor blank. Falls back to the last non-empty line.
 */
export function promptQuestion(tail: string, max = 80): string | undefined {
  const lines = tail
    .split("\n")
    .map((l) => l.replace(/[│┃]/g, " ").trim())
    .filter(Boolean)
  const line = [...lines].reverse().find((l) => !CHROME.test(l)) ?? lines[lines.length - 1]
  if (!line) return undefined
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}

/**
 * What a blocked row shows and offers: the tool its hooks reported (exact, when the agent
 * has hooks), else the question read off the screen, plus the answers that prompt allows.
 */
export function promptView(prompt: PromptInfo | null, tool?: ToolFact) {
  return {
    detail: toolLabel(tool) ?? (prompt ? promptQuestion(prompt.tail) : undefined),
    answers: prompt?.answers ?? [],
    rule: prompt?.rule,
  }
}

/** A tool fact as one line: `Bash: npm test`, or just the tool's name. */
export function toolLabel(tool: ToolFact | undefined, max = 80): string | undefined {
  if (!tool?.name) return undefined
  const detail = tool.detail?.replace(/\s+/g, " ").trim()
  if (!detail) return tool.name
  const line = `${tool.name}: ${detail}`
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}
