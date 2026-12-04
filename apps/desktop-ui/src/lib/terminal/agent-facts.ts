import type { ToolFact } from "@/lib/desktop/terminal-bridge"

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

/** A tool fact as one line: `Bash: npm test`, or just the tool's name. */
export function toolLabel(tool: ToolFact | undefined, max = 80): string | undefined {
  if (!tool?.name) return undefined
  const detail = tool.detail?.replace(/\s+/g, " ").trim()
  if (!detail) return tool.name
  const line = `${tool.name}: ${detail}`
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}
