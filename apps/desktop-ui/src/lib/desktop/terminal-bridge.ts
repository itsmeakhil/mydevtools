/**
 * Thin wrappers over the Tauri terminal commands/events. `@tauri-apps/api` is
 * imported lazily (same as bridge.ts) so non-desktop bundles never pull it in.
 */
import { apiRequest } from "@/lib/backend-api"
import type { StatusSource, TermStatus } from "@/lib/terminal/status"
import type { TerminalPersisted } from "@/store/terminal-store"

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core")
  return invoke<T>(cmd, args)
}

export type TerminalChunk = { type: "data"; b64: string } | { type: "exit"; code: number | null }

export const terminalSpawn = (req: {
  id: string; cwd: string; cols: number; rows: number; projectName: string
  /** Open in this live pane's current directory instead of `cwd`, when it has one. */
  inheritCwdFrom?: string
  /** Extra environment for a fresh session (secrets for a CLI); Rust refuses shell-altering names. */
  env?: Record<string, string>
  /** Secrets to replace by `‹LABEL›` in all output (label → value); Rust refuses the pane unless each passes `mask_ok` and is an `env` value. */
  mask?: Record<string, string>
  /** Lets Rust check the project's helper-pane opt-in for `mdt-term run`. */
  projectId?: string
}) =>
  invoke<{ id: string; cwd: string; cwdFallback: boolean; resume?: Resume }>("terminal_spawn", { req })

/** Agent that was running in a restored pane when the app quit (Claude's session id when known). */
export interface Resume { agent: string; session?: string }

export async function terminalAttach(id: string, onMessage: (m: TerminalChunk) => void) {
  const { Channel } = await import("@tauri-apps/api/core")
  const channel = new Channel<TerminalChunk>()
  channel.onmessage = onMessage
  await invoke<void>("terminal_attach", { id, channel })
}

export interface Worktree { path: string; branch: string }

/** One check's outcome: its exit code, how long it took, and the last 40 lines it printed. */
export interface CheckResult {
  code: number
  ms: number
  tail: string
  timedOut: boolean
}
/** Runs `command` in `cwd` through the user's login shell, outside any pane. 10 minute cap. */
export const terminalRunCheck = (cwd: string, command: string) =>
  invoke<CheckResult>("terminal_run_check", { cwd, command })

/** Files this checkout has touched since it parted from `base` (its own branch's work). */
export const terminalGitTouched = (path: string, base?: string) =>
  invoke<string[]>("terminal_git_touched", { path, base: base ?? null })

/** A path printed in a pane that exists (resolved against the pane's current directory). */
export interface ResolvedPath { abs: string; isDir: boolean }
export const terminalResolvePaths = (id: string, paths: string[]) =>
  invoke<(ResolvedPath | null)[]>("terminal_resolve_paths", { id, paths })
/** Opens a path printed in pane `id`: a file at line:col in `editor`, a directory in Finder —
 *  or in `editor` as well with `editorDir`, which is what the "open in" button asks for. */
export const terminalOpenPath = (
  id: string, path: string, line: number | undefined, col: number | undefined, editor: string, editorDir?: boolean,
) => invoke<void>("terminal_open_path", { id, path, line: line ?? null, col: col ?? null, editor, editorDir: editorDir ?? null })
/** The real icon of an "open in" target's app as a PNG data URL (macOS). Rejects when the app
 *  isn't installed or the platform has no icon to read: the caller draws its glyph instead. */
export const terminalAppIcon = (id: string) => invoke<string>("terminal_app_icon", { id })
/** What a task's worktree checks out; the default is a new branch off the current HEAD. */
export type WorktreeMode =
  | { kind: "newBranch"; base?: string | null }
  | { kind: "existing"; branch: string }
  | { kind: "pr"; number: number }
/** Worktree for a task, beside the repo (`<repo>.worktrees/<slug>`), whatever folder of it you ask from. */
export const terminalWorktreeAdd = (path: string, name: string, mode?: WorktreeMode) =>
  invoke<Worktree>("terminal_worktree_add", { path, name, mode: mode ?? null })
/** A loopback port nothing is listening on. Free when handed out, not reserved. */
export const terminalFreePort = () => invoke<number>("terminal_free_port", {})
/** Every worktree of this repo, main checkout first; `branch` is empty when detached. */
export const terminalWorktreeList = (path: string) => invoke<Worktree[]>("terminal_worktree_list", { path })
/** `git worktree remove` without --force; rejects with git's message when there are changes. */
export const terminalWorktreeRemove = (path: string) => invoke<void>("terminal_worktree_remove", { path })
/** The project file's `worktree.teardown`, run in the worktree before it goes (60 s cap). */
/** Write the shipped mdt-* skills into this project; returns the paths written. */
export const terminalInstallSkills = (path: string) => invoke<string[]>("terminal_install_skills", { path })
export const terminalWorktreeTeardown = (path: string, command: string) =>
  invoke<CheckResult>("terminal_worktree_teardown", { path, command })
export const terminalWrite = (id: string, b64: string) => invoke<void>("terminal_write", { id, b64 })
export const terminalResize = (id: string, cols: number, rows: number) =>
  invoke<void>("terminal_resize", { id, cols, rows })
export const terminalKill = (id: string) => invoke<void>("terminal_kill", { id })
/** Drop the saved scrollback (⌘K), so a remount doesn't replay what was cleared. */
export const terminalClearScrollback = (id: string) => invoke<void>("terminal_clear_scrollback", { id })
export const terminalGitInfo = (path: string, withChanged: boolean) =>
  invoke<{ branch: string | null; changed: number | null; added: number | null; deleted: number | null }>(
    "terminal_git_info",
    { path, withChanged },
  )

/** One changed file: `status` is git's porcelain XY code (`??` = untracked). */
export interface GitFile {
  path: string
  status: string
  staged: boolean
  added: number
  deleted: number
  renamedFrom: string | null
}
export interface GitChanges {
  files: GitFile[]
  added: number
  deleted: number
  /** Files left out because the repo has more changes than the panel lists. */
  truncated: number
}
/** Changed files of the repo containing `path`, with per-file line counts. Read-only. */
export const terminalGitChanges = (path: string) => invoke<GitChanges>("terminal_git_changes", { path })

/** The committed (`HEAD`) text of a repo-relative file; empty when HEAD doesn't have it. */
export const terminalGitCommittedText = (path: string, file: string) =>
  invoke<string>("terminal_git_committed_text", { path, file })
/** Adds repo-relative `paths` to the index. */
export const terminalGitStage = (path: string, paths: string[]) => invoke<void>("terminal_git_stage", { path, paths })
/** Takes `paths` out of the index, leaving the working tree alone. */
export const terminalGitUnstage = (path: string, paths: string[]) => invoke<void>("terminal_git_unstage", { path, paths })
/** Throws away a file's uncommitted work — not undoable, so confirm before calling. */
export const terminalGitDiscard = (path: string, file: string, untracked: boolean) =>
  invoke<void>("terminal_git_discard", { path, file, untracked })
/** Commits what is staged; resolves to the new commit's short sha. */
export const terminalGitCommit = (path: string, message: string) =>
  invoke<string>("terminal_git_commit", { path, message })

/** Rolled-up CI state of a PR's head commit. Anything `gh` reports oddly counts as pending. */
export interface PrChecks { passed: number; failed: number; pending: number }
export interface PullRequest {
  number: number
  title: string
  /** `OPEN` | `MERGED` | `CLOSED`. */
  state: string
  /** `MERGEABLE` | `CONFLICTING` | `UNKNOWN`. */
  mergeable: string
  url: string
  /** Branches the PR merges into and from; empty when `gh` didn't say. */
  base: string
  head: string
  checks: PrChecks
}
/** The PR of the branch checked out in `path`, through the user's own `gh`.
 *  `available: false` means `gh` is not installed: hide every PR control, including "create". */
export const terminalGhPr = (path: string) =>
  invoke<{ available: boolean; pr: PullRequest | null }>("terminal_gh_pr", { path })

export interface GitCommit { sha: string; short: string; subject: string; author: string; unix: number }
/** Newest commits of HEAD; Rust clamps `limit` to 1–200. */
export const terminalGitCommits = (path: string, limit: number) =>
  invoke<GitCommit[]>("terminal_git_commits", { path, limit })

/** Local branches, newest-committed first. Nothing here checks one out. */
export const terminalGitBranches = (path: string) =>
  invoke<{ current: string | null; all: string[] }>("terminal_git_branches", { path })

/** One matching line; `path` is relative to the folder searched. */
export interface SearchHit { path: string; line: number; text: string }
/** Literal by default; `regex` asks the tool for a pattern instead. */
export interface SearchOpts { ignoreCase: boolean; regex: boolean }
/** Find-in-files through the user's `rg`, falling back to `git grep`. The query is one argument
 *  after `-e`, never a shell word. Rejects only when neither tool could run. 200 hits max. */
export const terminalSearch = (path: string, query: string, opts?: SearchOpts) =>
  invoke<SearchHit[]>("terminal_search", { path, query, opts })

/** One prompt the user typed to an agent in this folder, from that agent's own session log. */
export interface TranscriptHit { agent: string; session?: string; ts: string; text: string }
/** Prompts matching `query` in the agents' session logs for this folder, newest session first.
 *  Read-only and bounded; a log that is missing or in a format we cannot read is no hits. */
export const terminalTranscripts = (path: string, query: string) =>
  invoke<TranscriptHit[]>("terminal_transcripts", { path, query })

/** One agent rate-limit window still open; `resetsAt` is in seconds since the epoch. */
export interface AgentUsage { agent: string; percent: number; windowMinutes: number; resetsAt: number }
/** Limit windows the agent CLIs recorded on this machine (Codex only today). Empty for an agent
 *  that records nothing, so the UI shows no meter rather than a zero that looks like headroom. */
export const terminalAgentUsage = () => invoke<AgentUsage[]>("terminal_agent_usage")

/** One entry of a folder; `modified` is seconds since the epoch (0 = unknown). */
export interface DirEntry { name: string; isDir: boolean; modified: number }
/** One level of the folder at `path`, unsorted. */
export const terminalListDir = (path: string) => invoke<DirEntry[]>("terminal_list_dir", { path })
/** A file's text. `text` is empty when `binary` or `tooLarge`; `mtime` is ms since the epoch. */
export interface FileText { text: string; bytes: number; mtime: number; binary: boolean; tooLarge: boolean }
/** Reads a file for the editor. Files over 2 MB and binary ones come back empty, not as an error. */
export const terminalReadFile = (path: string) => invoke<FileText>("terminal_read_file", { path })
/** Overwrites `path`, refusing when its mtime moved since `expectedMtime`. Returns the new mtime. */
export const terminalWriteFile = (path: string, text: string, expectedMtime: number | null) =>
  invoke<number>("terminal_write_file", { path, text, expectedMtime })

/** Empty file or folder `name` directly inside `path`; Rust refuses separators and never overwrites. */
export const terminalCreateEntry = (path: string, name: string, isDir: boolean) =>
  invoke<void>("terminal_create_entry", { path, name, isDir })
export const terminalStatuses =() => invoke<Record<string, TermStatus>>("terminal_statuses")
/** Last non-empty lines of a pane's rendered screen (board previews); `lines` is clamped to 1–40 in Rust. */
export const terminalScreenTail = (id: string, lines: number) => invoke<string>("terminal_screen_tail", { id, lines })
/** Save a pasted PNG (base64) as an owner-only file in the app's data dir; resolves to its path. */
export const terminalSaveImage = (pngB64: string) => invoke<string>("terminal_save_image", { pngB64 })
/** `<project>/.mydevtools/terminal.json` text, or null when the repo has none (symlinks refused). */
export const terminalProjectFileRead = (project: string) => invoke<string | null>("terminal_project_file_read", { project })
/** Replace that file atomically (creates `.mydevtools/`). */
export const terminalProjectFileWrite = (project: string, text: string) =>
  invoke<void>("terminal_project_file_write", { project, text })
export const terminalClearWaiting = (id: string) => invoke<void>("terminal_clear_waiting", { id })
export const terminalSetViewing = (id: string | null) => invoke<void>("terminal_set_viewing", { id })
export const terminalSetStrings = (waitingBody: string, doneBody: string, failedBody: string, quitTitle: string) =>
  invoke<void>("terminal_set_strings", { waitingBody, doneBody, failedBody, quitTitle })
/** Which notifications Rust shows (the Dock badge always counts), and whether they play a sound. */
export const terminalSetNotify = (blocked: boolean, done: boolean, sound: boolean) =>
  invoke<void>("terminal_set_notify", { blocked, done, sound })
/** Whether agents in this project may start helper panes; Rust refuses `run` for projects it wasn't told about. */
/** Which groups of agent tools a project allows; `data` is an allow-list of connection ids. */
export interface AgentTools { data?: string[]; api?: boolean; notes?: boolean; tasks?: boolean }
export const terminalSetProjectPrefs = (projectId: string, agentsCanSpawn: boolean, agentTools?: AgentTools) =>
  invoke<void>("terminal_set_project_prefs", { projectId, agentsCanSpawn, agentTools: agentTools ?? null })
/** The MCP server entry as JSON, for pasting into an agent this app can't configure itself. */
export const terminalMcpConfig = () => invoke<string>("terminal_mcp_config", {})
export const appQuitConfirmed = () => invoke<void>("app_quit_confirmed")
export const appQuitCancelled = () => invoke<void>("app_quit_cancelled")

async function on<T>(event: string, cb: (p: T) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event")
  return listen<T>(event, (e) => cb(e.payload))
}
/** How a long shell command ended (sent with the status it caused). */
export interface CommandEnd { code: number | null; ms: number }
export const onTerminalStatus = (cb: (p: { id: string; status: TermStatus; message?: string | null; command?: CommandEnd | null; source?: StatusSource }) => void) =>
  on("terminal://status", cb)
/** What a blocked pane is waiting on: the rule its agent's screen matches, and the answers it allows. */
export interface PromptInfo { agent: string; rule: string; answers: string[]; tail: string }
/** `null` when the pane is not blocked on a prompt we can read. */
export const terminalPrompt = (id: string) => invoke<PromptInfo | null>("terminal_prompt", { id })
/**
 * Send one key for the prompt on screen. Rust re-checks that the pane is still blocked on
 * `rule` with the same `tail` the row was drawn from (two prompts in a row can share a rule)
 * and rejects with "prompt changed" otherwise, so an answer never lands on the next prompt.
 */
export const terminalAnswer = (id: string, prompt: Pick<PromptInfo, "rule" | "tail">, answer: string) =>
  invoke<void>("terminal_answer", { id, rule: prompt.rule, tail: prompt.tail, answer })
/** A worktree snapshot taken when an agent pane started a turn. */
export interface Checkpoint { name: string; commit: string; at: number }
/** What restoring a checkpoint would write back (`changed`) and remove (`deleted`). */
export interface CheckpointPreview { changed: string[]; deleted: string[] }
/** A pane's checkpoints, newest first. */
export const terminalCheckpoints = (path: string, pane: string) =>
  invoke<Checkpoint[]>("terminal_checkpoints", { path, pane })
/** True when this pane has no checkpoints because its worktree is too big to index in time. */
export const terminalCheckpointTooBig = (pane: string) => invoke<boolean>("terminal_checkpoint_too_big", { pane })
export const terminalCheckpointPreview = (path: string, pane: string, name: string) =>
  invoke<CheckpointPreview>("terminal_checkpoint_preview", { path, pane, name })
/** Put the worktree back to `name`; a checkpoint of the current state is taken first. */
export const terminalCheckpointRestore = (path: string, pane: string, name: string) =>
  invoke<CheckpointPreview>("terminal_checkpoint_restore", { path, pane, name })
export const terminalCheckpointsClear = (path: string, pane: string) =>
  invoke<void>("terminal_checkpoints_clear", { path, pane })
/** Of `names`, the agent CLIs a new pane could run (looked up in the user's login shell). */
export const terminalAgentsInstalled = (names: string[]) => invoke<string[]>("terminal_agents_installed", { names })
/** A tool an agent pane started, from its hooks. */
export interface ToolFact { name: string; detail?: string | null }
/** What an agent pane's hooks reported about its turn: the prompt it was given, or a tool it ran. */
export type AgentFact = { kind: "prompt"; text: string } | ({ kind: "tool" } & ToolFact)
export const onTerminalAgentFact = (cb: (p: { id: string } & AgentFact) => void) => on("terminal://agent-fact", cb)
/** Last facts per live pane, replayed after a webview reload. */
export const terminalAgentFacts = () =>
  invoke<Record<string, { prompt?: string | null; tool?: ToolFact | null }>>("terminal_agent_facts")
/** Pane's foreground agent changed: manifest id (`codex`, `claude`…) or null. */
export const onTerminalAgent = (cb: (p: { id: string; agent: string | null }) => void) => on("terminal://agent", cb)
/** A local server a pane printed that is listening (`url` keeps the scheme and path it printed). */
export interface LocalPort { port: number; url: string }
export const onTerminalPorts = (cb: (p: { id: string; ports: LocalPort[] }) => void) => on("terminal://ports", cb)
export const terminalPorts = (id: string) => invoke<LocalPort[]>("terminal_ports", { id })
export const onTerminalFocus = (cb: (p: { id: string }) => void) => on("terminal://focus", cb)
export const onQuitRequested = (cb: (p: { count: number }) => void) => on("terminal://quit-requested", cb)
export const onClosePane = (cb: (p: { id: string }) => void) => on("terminal://close-pane", cb)

export const loadTerminalState = () => apiRequest<TerminalPersisted>("GET", "/api/v1/terminal/state")
export const saveTerminalState = (state: TerminalPersisted) =>
  apiRequest<unknown>("PUT", "/api/v1/terminal/state", state).then(() => undefined)
/** An agent started a helper pane (Rust already spawned its session under `id`). */
export const onTerminalSpawnChild = (cb: (p: { parent: string; id: string; name: string | null; cwd: string }) => void) =>
  on("terminal://spawn-child", cb)
/** A helper pane was closed (drop its pane) or its process exited (keep it: output, exit banner). */
export const onTerminalChildClosed = (cb: (p: { id: string; parent: string; reason: "closed" | "exited" }) => void) =>
  on("terminal://child-closed", cb)
