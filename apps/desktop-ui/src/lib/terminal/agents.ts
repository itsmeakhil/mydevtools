/** Display names for agent manifest ids (Rust `terminal/agents/*.toml`). Product names, not translated. */
const NAMES: Record<string, string> = {
  agy: "Antigravity", amp: "Amp", claude: "Claude", cline: "Cline", codex: "Codex", copilot: "Copilot",
  cursor: "Cursor", devin: "Devin", droid: "Droid", gemini: "Gemini", grok: "Grok", hermes: "Hermes",
  kilo: "Kilo", kimi: "Kimi", kiro: "Kiro", letta: "Letta", maki: "Maki", muse: "Muse",
  opencode: "opencode", pi: "Pi", qodercli: "Qoder", qwen: "Qwen",
}

export const agentName = (id: string) => NAMES[id] ?? id

/** Shell command that picks up an agent's last conversation in this folder; null when it can't. */
export function resumeCommand(r: { agent: string; session?: string }): string | null {
  if (r.agent === "claude") return r.session && /^[\w-]+$/.test(r.session) ? `claude --resume ${r.session}` : "claude --continue"
  if (r.agent === "codex") return "codex resume --last"
  return null
}

/**
 * Agent CLIs the new-tab menu can start: the command it types, with the manifest id that
 * gives it a display name (the two differ where the CLI is named for its product). Rust
 * looks each one up in the user's login shell; only the installed ones are offered.
 */
export const AGENT_CLIS: { cmd: string; id: string }[] = [
  { cmd: "claude", id: "claude" },
  { cmd: "codex", id: "codex" },
  { cmd: "gemini", id: "gemini" },
  { cmd: "opencode", id: "opencode" },
  { cmd: "amp", id: "amp" },
  { cmd: "cursor-agent", id: "cursor" },
  { cmd: "copilot", id: "copilot" },
  { cmd: "droid", id: "droid" },
  { cmd: "qwen", id: "qwen" },
]

/**
 * Agent CLIs that take their first prompt as an argument. The task sheet passes the
 * user's text in `TASK_PROMPT` and references it, so nothing of theirs is quoted into
 * a shell line. An agent not listed here starts bare and the variable is still there
 * for them to use.
 */
const PROMPT_ARG = new Set(["claude", "codex"])

/** Command to start `cmd`, with the task's first prompt when the CLI accepts one. */
export const agentRun = (cmd: string, withPrompt: boolean) =>
  withPrompt && PROMPT_ARG.has(cmd) ? `${cmd} "$TASK_PROMPT"` : cmd

/** The four that were offered before anything was looked up; used until the probe answers. */
export const LAUNCH_AGENTS = ["claude", "codex", "gemini", "opencode"] as const

/**
 * Which agents to put in the menu. `installed` is the probe's answer: the commands a pane
 * could run. Until it answers (`null`), or when the probe failed, offer the old static
 * four, so the menu is never empty for a working setup; an empty array means the probe
 * ran and found nothing.
 */
export function launchAgents(installed: string[] | null): { cmd: string; id: string }[] {
  if (installed === null) return AGENT_CLIS.filter((a) => (LAUNCH_AGENTS as readonly string[]).includes(a.cmd))
  return AGENT_CLIS.filter((a) => installed.includes(a.cmd))
}
