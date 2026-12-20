import { create } from "zustand"
import { toast } from "sonner"
import { cloneLayout, leaf, splitAt, removeLeaf, tabLeafIds, setSizes, replaceLeaf, type SplitNode } from "@/lib/terminal/layout"
import { needsAttention, type StatusSource, type TermStatus } from "@/lib/terminal/status"
import {
  loadTerminalState, saveTerminalState, terminalKill, terminalRunCheck, terminalSetProjectPrefs, terminalProjectFileRead,
  terminalProjectFileWrite,
  type AgentFact, type AgentTools, type CommandEnd, type LocalPort, type PullRequest, type ToolFact, type Worktree,
} from "@/lib/desktop/terminal-bridge"
import { promptTitle } from "@/lib/terminal/agent-facts"
import { resumeCommand } from "@/lib/terminal/agents"
import { isDue, LOG_KEEP, type Schedule, type ScheduleRun } from "@/lib/terminal/schedules"
import { parseProjectConfig, serializeProjectConfig, type ProjectConfigV1, type Workspace } from "@/lib/terminal/project-config"
import { configHash } from "@/lib/terminal/trust"
import { clampFontSize, DEFAULT_PREFS, FONT_SIZE, normalizePrefs, type TerminalPrefs } from "@/lib/terminal/util"

/** What a tab opened from the new-task sheet knows about itself, beyond its panes. */
export interface TabTask {
  /** We made the worktree, so archiving the tab may remove it. */
  managed?: boolean
  /** Ref the branch was cut from, for the header. */
  base?: string
  /** Opened from this pull request. */
  pr?: number
  /** Environment Manager set its panes were given, so History can reopen with it. */
  envName?: string
  /** Port handed to the panes as `TASK_PORT`. */
  port?: number
  /** "ready": a pane finished since the last one started. "reviewed": the user said so. */
  review?: "ready" | "reviewed"
  /** Sorts first inside its project. */
  pinned?: boolean
}

export interface TerminalTab {
  id: string; name: string; layout: SplitNode; terminalNames: Record<string, string>
  /** Tab opened as a task in its own git worktree: its panes start there instead of the project folder. */
  worktree?: Worktree
  /** Set when the tab was opened as a task; unlike `statuses`, it is persisted. */
  task?: TabTask
  /**
   * File tab: shows this absolute path in the editor instead of panes. Its `layout` is a
   * placeholder that never mounts, so `tabLeafIds` reports no panes for it.
   */
  file?: string
  /** A file tab that opened on its diff against HEAD; the header toggles the view either way. */
  diff?: boolean
  /** A file tab opened from a search hit: the editor scrolls to this 1-based line. */
  line?: number
  /** When the tab was opened (ms), for the sidebar's age. Saves made before this shipped lack it. */
  createdAt?: number
}
export interface TerminalProject {
  id: string; path: string; name: string; collapsed: boolean; tabs: TerminalTab[]; activeTabId: string | null
  /** Highest tab number handed out, so closing tab 1 of [1, 2] still makes the next one 3. */
  tabSeq?: number
  /** Saved launch commands ("dev server" → `npm run dev`), offered in the new-tab menu. */
  commands?: SavedCommand[]
  /** Saved tab layouts (split shape only), offered in the new-tab menu. */
  layouts?: SavedLayout[]
  /** Agents in this project's panes may start helper panes (`mdt-term run`). Off by default. */
  agentsCanSpawn?: boolean
  /** Agent tool groups this project allows (`lib/agent-tools`). Everything is off when absent. */
  agentTools?: AgentTools
  /** Run the project's checks whenever a task's pane finishes. Off by default. */
  runChecksOnDone?: boolean
}

export interface SavedLayout { name: string; layout: SplitNode }

/** A tab that was closed, kept so History can open it again. */
export interface ClosedTab {
  name: string
  projectId: string
  /** Set when it was a worktree task: reopening checks the same worktree out again. */
  worktree?: Worktree
  /** Task fields it carried, so History reopens it with its env set and base. */
  task?: TabTask
  /** Set when it was a file tab: reopening reopens the file. */
  file?: string
  /** Agent that was running in it (manifest id): reopening offers its conversation back. */
  agent?: string
  closedAt: number
}
/** History is a way back to this morning's work, not an archive. */
const CLOSED_CAP = 200

export interface ProjectFile {
  text: string
  config: ProjectConfigV1
  /** SHA-256 of `text`; empty while being recomputed after an edit made here. */
  hash: string
  /** An edit made here to a trusted file: still trusted while its new hash is computed. */
  pendingTrust?: boolean
}

/** What a project offers in the new-tab menu: its repo file when it has one, else its local saves. */
export function projectView(p: TerminalProject, files: Record<string, ProjectFile>) {
  const f = files[p.id]
  return {
    fromFile: !!f,
    commands: f ? (f.config.commands ?? []) : (p.commands ?? []),
    workspaces: (f ? (f.config.workspaces ?? []) : (p.layouts ?? [])) as Workspace[],
    // Only a repo file can ask for setup/teardown; there is no UI to type them locally.
    worktree: f?.config.worktree,
  }
}

/** One finished check, kept for the row and the output dialog. */
export interface CheckRun {
  name: string
  code: number
  ms: number
  tail: string
  timedOut?: boolean
  /** When it finished (ms). */
  at: number
}

export interface SavedCommand {
  name: string
  command: string
  /** Also a check: run outside a pane in the task's folder, for its exit code and output tail. */
  check?: boolean
}

/**
 * Number for the project's next untitled tab. Older saves lack `tabSeq`: use the highest trailing
 * number in tab names. With every tab closed the sequence restarts, so a fresh tab is "Terminal 1".
 */
export const nextTabNumber = (p: Pick<TerminalProject, "tabs" | "tabSeq">) =>
  p.tabs.length === 0 ? 1 : (p.tabSeq ?? Math.max(p.tabs.length, ...p.tabs.map((t) => Number(/\s(\d+)$/.exec(t.name)?.[1] ?? 0)))) + 1
export interface TerminalPersisted {
  projects: TerminalProject[]; activeProjectId: string | null
  /** Shared by every pane (⌘+ / ⌘− / ⌘0). Older saves lack it. */
  fontSize?: number
  /** ⌥ sends Meta (readline word jumps) instead of typing ⌥ characters. Off by default: non-US layouts type @ € etc. with ⌥. */
  optionAsMeta?: boolean
  /** Older saves lack it; normalized on load. */
  prefs?: Partial<TerminalPrefs>
  /** Project path → SHA-256 of the repo config text the user trusted to run. Local only, never in the repo. */
  trusted?: Record<string, string>
  /** Closed tabs, newest first (History). Older saves lack it. */
  closed?: ClosedTab[]
  /** Timed tabs (Schedules). Older saves lack it. */
  schedules?: Schedule[]
}

export interface Attention {
  since: number
  message?: string
  /** Set when a long shell command's end caused it. */
  command?: CommandEnd
}

interface TerminalState extends TerminalPersisted {
  statuses: Record<string, TermStatus>
  /** File tabs with unsaved edits, by tab id; not persisted. (`dirty` below is the save flag.) */
  dirtyFiles: Record<string, boolean>
  /** Who last reported each pane's status (shown as a tooltip); not persisted. */
  sources: Record<string, StatusSource>
  /** Triage board shown instead of the panes (⌘B); session-only. */
  boardOpen: boolean
  toggleBoard: () => void
  /** When each running pane started running (ms); not persisted. */
  runningSince: Record<string, number>
  /** Coding agent running in the foreground of a pane (manifest id); not persisted. */
  agents: Record<string, string>
  /** Waiting panes: when they started waiting and the program's reason, if it gave one. Not persisted. */
  attention: Record<string, Attention>
  /** Live window titles set by the shell/program (OSC 0/2); not persisted. */
  titles: Record<string, string>
  /** Last prompt each agent pane was given, from its hooks; not persisted. */
  prompts: Record<string, string>
  /** Tool each agent pane last started, from its hooks; not persisted. */
  tools: Record<string, ToolFact>
  /**
   * PR of each workspace folder we have already asked `gh` about — the top bar polls the folder on
   * screen, and the sidebar reads its answers. Nothing here starts a call of its own, so a row
   * shows a number once you have visited that workspace and never costs a request per row.
   * Not persisted: a PR merges while the app is closed.
   */
  prs: Record<string, PullRequest | null>
  setPr: (folder: string, pr: PullRequest | null) => void
  /**
   * Last run of each check, per tab id. Not persisted: a check's answer is only
   * true of the tree it ran against, and that has moved on by the next session.
   */
  checks: Record<string, CheckRun[]>
  /** Tabs whose checks are running now, so a row can say so and a second click does nothing. */
  checksRunning: Record<string, true>
  /**
   * Run every command the project marks `check` in this tab's folder, in order.
   * Does nothing when the commands come from a repo file the user has not
   * trusted — the caller asks for trust first, as the launch menu does.
   */
  runChecks: (projectId: string, tabId: string) => Promise<void>
  setRunChecksOnDone: (projectId: string, on: boolean) => void
  fontSize: number
  optionAsMeta: boolean
  prefs: TerminalPrefs
  setPrefs: (patch: Partial<TerminalPrefs>) => void
  /** Live current directory per pane from OSC 7; not persisted. */
  cwds: Record<string, string>
  /** Local servers each pane started that are listening now (from Rust); not persisted. */
  ports: Record<string, LocalPort[]>
  setPorts: (id: string, ports: LocalPort[]) => void
  /** Pane maximized over its tab (⌘⇧↵); only honoured while it is also the focused pane. Not persisted. */
  zoomedId: string | null
  /** Agent pane id → helper panes it started (one level deep); not persisted. */
  children: Record<string, string[]>
  /** Rust spawned a helper under `id`: put a pane for it next to `parent`. */
  addHelper: (parent: string, id: string, name: string | null) => void
  /** Rust says the helper was closed: drop its pane without asking. An exited one keeps its pane. Unknown ids are ignored. */
  helperClosed: (id: string, reason: "closed" | "exited") => void
  setAgentsCanSpawn: (projectId: string, on: boolean) => void
  setAgentTools: (projectId: string, tools: AgentTools) => void
  /** New pane id → the pane whose current directory it opens in (read once at spawn); not persisted. */
  cwdFrom: Record<string, string>
  /** New pane id → command to run once its shell starts (read once at spawn); not persisted. */
  runOnStart: Record<string, string>
  /** New pane id → text to type (not run) once its shell starts, for a git command the user confirms. */
  typeOnStart: Record<string, string>
  /** New pane id → extra environment for its process (secrets; read once at spawn); never persisted. */
  envOnStart: Record<string, Record<string, string>>
  /** New pane id → secrets to mask in its output, label → value (read once at spawn); never persisted. */
  maskOnStart: Record<string, Record<string, string>>
  /** Pane id → labels of the secrets masked in it (names only, for the header); not persisted. */
  masked: Record<string, string[]>
  focusedTerminalId: string | null
  dirty: boolean
  loaded: boolean
  /** Why the last load failed, until one succeeds; the layout offers a retry. */
  loadError: string | null
  load: () => Promise<void>
  /** Save a pending debounced change now; resolves once no save is in flight. */
  flushNow: () => Promise<void>
  addProject: (path: string, firstTabName?: string) => void
  /** Parsed `.mydevtools/terminal.json` per project id (when the repo has one); runtime only. */
  projectFiles: Record<string, ProjectFile>
  /** (Re)read a project's repo config; an invalid file keeps the last good one and toasts once. */
  loadProjectFile: (projectId: string) => Promise<void>
  /** Write the project's local commands and layouts to a new repo config file. */
  shareProjectConfig: (projectId: string) => Promise<void>
  trusted: Record<string, string>
  /** Trust the repo config file only if its text is still `shownText` (what the user reviewed). */
  trustProjectFile: (projectId: string, shownText: string) => Promise<boolean>
  /** Whether commands/workspaces may run: always for local saves, only for a trusted repo file. */
  fileRunAllowed: (projectId: string) => boolean
  removeProject: (id: string) => void
  toggleCollapsed: (id: string) => void
  selectProject: (id: string) => void
  /** `run` is typed into the new pane's shell once it has started; `worktree` makes it a worktree task tab. */
  newTab: (
    projectId: string,
    name?: string,
    opts?: {
      run?: string; env?: Record<string, string>; mask?: Record<string, string>; worktree?: Worktree; layout?: SplitNode
      panes?: { run?: string; env?: Record<string, string>; mask?: Record<string, string> }[]
      task?: TabTask
    },
    /** The id of the tab's first pane, so a caller can follow what it does. */
  ) => string | undefined
  /** Mark a task tab reviewed, or clear the mark; `undefined` drops `review` entirely. */
  setTaskReview: (projectId: string, tabId: string, review?: TabTask["review"]) => void
  /** Pin a task tab, so it sorts first inside its project wherever its tabs are listed. */
  setTaskPinned: (projectId: string, tabId: string, pinned: boolean) => void
  takeEnvOnStart: (terminalId: string) => Record<string, string> | undefined
  /** The pane's mask, removed as it's read; its labels stay in `masked`. Build it with `maskFor`. */
  takeMaskOnStart: (terminalId: string) => Record<string, string> | undefined
  /** Save a tab's split shape under its name; `removeLayout` by index. */
  saveLayout: (projectId: string, tabId: string) => void
  removeLayout: (projectId: string, index: number) => void
  /** The command queued for a pane's first start, removed as it's read. */
  takeRunOnStart: (terminalId: string) => string | undefined
  takeTypeOnStart: (terminalId: string) => string | undefined
  /** Splits a shell pane off `nextTo` with `command` typed into it, waiting for Enter. */
  splitShellWith: (nextTo: string, command: string) => void
  addCommand: (projectId: string, cmd: SavedCommand) => void
  removeCommand: (projectId: string, index: number) => void
  closeTab: (projectId: string, tabId: string) => void
  /** Show a tab without touching pane focus — the only way to reach a file tab. */
  selectTab: (projectId: string, tabId: string) => void
  /** Open `path` (absolute) as a file tab, reusing the tab that already holds it.
   * `diff` starts it on the diff against HEAD — what a click in the Changes list means;
   * `line` scrolls to a 1-based line, which is what a search hit wants. */
  openFile: (projectId: string, path: string, diff?: boolean, line?: number) => void
  closed: ClosedTab[]
  /** Open a closed tab again and drop it from History. */
  reopenClosed: (entry: ClosedTab) => void
  clearClosed: () => void
  schedules: Schedule[]
  addSchedule: (s: Omit<Schedule, "id">) => void
  updateSchedule: (id: string, patch: Partial<Omit<Schedule, "id">>) => void
  removeSchedule: (id: string) => void
  /**
   * The schedules owed a run right now, marked as run before they are returned: a schedule
   * whose tab fails to open has still had its turn, and the next tick must not fire it again.
   * Opening the tabs is `runDueSchedules` (lib/terminal/schedule-run.ts), which can decrypt.
   */
  takeDueSchedules: (now?: number) => Schedule[]
  /** Record how one run of a schedule ended; keeps the last [`LOG_KEEP`]. */
  appendScheduleRun: (id: string, run: ScheduleRun) => void
  /** Unsaved edits in a file tab, so the tab strip can mark it and closing can warn. */
  setTabDirty: (tabId: string, dirty: boolean) => void
  renameTab: (projectId: string, tabId: string, name: string) => void
  /** Move tab `fromId` into `toId`'s position within the project (drag-and-drop reorder). */
  moveTab: (projectId: string, fromId: string, toId: string) => void
  /** Custom pane name; blank clears it so the label falls back to the shell's window title. */
  renameTerminal: (terminalId: string, name: string) => void
  split: (terminalId: string, dir: "row" | "col", newId?: string) => void
  closeTerminal: (terminalId: string) => void
  /** Replace an exited pane with a fresh shell in the same slot, opening in its last directory. */
  restartTerminal: (terminalId: string) => void
  toggleZoom: (terminalId: string) => void
  resize: (tabId: string, path: number[], sizes: number[]) => void
  focusTerminal: (terminalId: string) => void
  setStatus: (id: string, s: TermStatus, message?: string, command?: CommandEnd, source?: StatusSource) => void
  setAgent: (id: string, agent: string | null) => void
  /** A fact an agent pane's hooks reported; the first prompt also names an unnamed pane. */
  setAgentFact: (id: string, fact: AgentFact) => void
  setTitle: (id: string, title: string) => void
  setFontSize: (size: number) => void
  setOptionAsMeta: (on: boolean) => void
  setCwd: (id: string, cwd: string) => void
}

const uid = () => crypto.randomUUID()
const makeTab = (n: number, name?: string): TerminalTab => ({ id: uid(), name: name || `Terminal ${n}`, layout: leaf(uid()), terminalNames: {}, createdAt: Date.now() })
const kill = (ids: string[]) => ids.forEach((id) => terminalKill(id).catch(() => {}))
const find = (projects: TerminalProject[], terminalId: string) => {
  for (const p of projects)
    for (const t of p.tabs) if (tabLeafIds(t).includes(terminalId)) return { p, t }
  return null
}

/** The panes that close with these: each one's helpers follow it. */
export const withHelpers = (ids: string[]) => {
  const { children } = useTerminalStore.getState()
  return ids.flatMap((id) => [id, ...(children[id] ?? []).filter((c) => !ids.includes(c))])
}

/**
 * Panes a schedule opened, by pane id, until their command ends. Not saved: a run
 * whose result the app never saw (it was quit) has no result, and inventing one later
 * would be worse than the gap.
 */
const scheduleWatch = new Map<string, string>()

/** Follow this pane's first finished command as the result of schedule `scheduleId`. */
export const watchSchedulePane = (paneId: string, scheduleId: string) => scheduleWatch.set(paneId, scheduleId)

/** Whether any project's layout still holds this terminal (false once its pane was closed). */
export const terminalExists = (terminalId: string) => find(useTerminalStore.getState().projects, terminalId) !== null

const SAVE_DELAY_MS = 500
let timer: ReturnType<typeof setTimeout> | undefined
let inflight: Promise<void> | null = null
let rerun = false
let failedOnce = false
let loadFailedOnce = false
let loading: Promise<void> | null = null

/** Test hook: clear module-level save/load bookkeeping. */
/** Last error toasted per project for its repo config file (so a broken file toasts once). */
const fileErrors = new Map<string, string>()

export function resetTerminalSaveState() {
  fileErrors.clear()
  fileEdits = Promise.resolve()
  clearTimeout(timer)
  inflight = null
  rerun = false
  failedOnce = false
  loadFailedOnce = false
  loading = null
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Store messages, translated by the UI (`Terminal.<key>`); the store itself has no `t`. */
type Say = (key: "configInvalid" | "configChanged", values: Record<string, string>) => string
let say: Say = (key, v) => [key, ...Object.values(v)].join(": ")
export const setTerminalSay = (fn: Say) => void (say = fn)
const configPath = (p: TerminalProject) => `${p.path}/.mydevtools/terminal.json`
/** Repo config edits run one at a time, each against what the previous one wrote. */
let fileEdits: Promise<void> = Promise.resolve()

export const useTerminalStore = create<TerminalState>((set, get) => {
  // Saves are serialized: at most one PUT in flight; changes arriving meanwhile
  // trigger exactly one follow-up with the latest state. Only the last result
  // decides dirty/toast. Nothing is sent until load() has succeeded (fail closed).
  const flush = () => {
    if (!get().loaded) return
    if (inflight) {
      rerun = true
      return
    }
    inflight = (async () => {
      let ok = false
      do {
        rerun = false
        const { projects, activeProjectId, fontSize, optionAsMeta, prefs, trusted, closed, schedules } = get()
        try {
          await saveTerminalState({ projects, activeProjectId, fontSize, optionAsMeta, prefs, trusted, closed, schedules })
          ok = true
        } catch (e) {
          ok = false
          if (!rerun && !failedOnce) toast.error(errMsg(e))
          if (!rerun) failedOnce = true
        }
      } while (rerun)
      if (ok) {
        failedOnce = false
        set({ dirty: false })
      }
      inflight = null
    })()
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(flush, SAVE_DELAY_MS)
  }
  // Apply a structural change, mark dirty, schedule the debounced save.
  const mutate = (fn: (s: TerminalState) => Partial<TerminalState>) => {
    set((s) => ({ ...fn(s), dirty: true }))
    schedule()
  }
  const dropStatuses = (ids: string[]) =>
    set((s) => {
      const statuses = { ...s.statuses }
      const attention = { ...s.attention }
      const agents = { ...s.agents }
      const runningSince = { ...s.runningSince }
      const sources = { ...s.sources }
      const masked = { ...s.masked }
      // A pane closed before it spawned: drop the secrets it was holding.
      const envOnStart = { ...s.envOnStart }
      const maskOnStart = { ...s.maskOnStart }
      const children: Record<string, string[]> = {}
      for (const [parent, list] of Object.entries(s.children)) {
        const kept = list.filter((c) => !ids.includes(c))
        if (!ids.includes(parent) && kept.length) children[parent] = kept
      }
      ids.forEach((id) => {
        delete runningSince[id]
        delete sources[id]
        delete statuses[id]
        delete attention[id]
        delete agents[id]
        delete masked[id]
        delete envOnStart[id]
        delete maskOnStart[id]
      })
      return { statuses, attention, agents, runningSince, sources, children, masked, envOnStart, maskOnStart }
    })
  /**
   * File-backed project: apply `fn` to its repo config and write the file back. False when not file-backed.
   * Never writes over what the user has on disk: refused while the file is invalid, and when it changed
   * since it was read (e.g. a git pull) the edit is dropped and the file reloaded.
   */
  const editFile = (projectId: string, fn: (c: ProjectConfigV1) => ProjectConfigV1) => {
    const p = get().projects.find((x) => x.id === projectId)
    if (!p || !get().projectFiles[projectId]) return false
    const invalid = fileErrors.get(projectId)
    if (invalid !== undefined) {
      toast.error(say("configInvalid", { path: configPath(p), error: invalid }))
      return true
    }
    const edit = async () => {
      let disk: string | null
      try {
        disk = await terminalProjectFileRead(p.path)
      } catch (e) {
        return void toast.error(errMsg(e))
      }
      const f = get().projectFiles[projectId]
      if (!f) return
      if (disk !== f.text) {
        toast.error(say("configChanged", { path: configPath(p) }))
        return get().loadProjectFile(projectId)
      }
      // An edit the user makes here keeps a trusted file trusted; it never vouches for an untrusted one.
      const wasTrusted = get().fileRunAllowed(projectId)
      const config = fn(f.config)
      const text = serializeProjectConfig(config)
      set((s) => ({ projectFiles: { ...s.projectFiles, [projectId]: { text, config, hash: "", pendingTrust: wasTrusted } } }))
      void configHash(text).then((hash) => {
        if (get().projectFiles[projectId]?.text !== text) return // a newer edit took over
        set((s) => ({ projectFiles: { ...s.projectFiles, [projectId]: { text, config, hash } } }))
        if (wasTrusted) mutate((s) => ({ trusted: { ...s.trusted, [p.path]: hash } }))
      })
      try {
        await terminalProjectFileWrite(p.path, text)
      } catch (e) {
        toast.error(errMsg(e))
        await get().loadProjectFile(projectId) // back to what's actually on disk
      }
    }
    fileEdits = fileEdits.then(edit, edit)
    return true
  }
  const taskOf = (projects: TerminalProject[], projectId: string, tabId: string) =>
    projects.find((p) => p.id === projectId)?.tabs.find((t) => t.id === tabId)?.task
  const mapProject = (id: string, fn: (p: TerminalProject) => TerminalProject) => (s: TerminalState) => ({
    projects: s.projects.map((p) => (p.id === id ? fn(p) : p)),
  })

  const doLoad = async () => {
    try {
      const d = await loadTerminalState()
      const loaded = d.projects ?? []
      set((s) => {
        const ids = new Set(loaded.map((p) => p.id))
        // Keep loaded projects, append any created while loading.
        return {
          projects: [...loaded, ...s.projects.filter((p) => !ids.has(p.id))],
          activeProjectId: s.activeProjectId ?? d.activeProjectId ?? null,
          fontSize: s.dirty || d.fontSize === undefined ? s.fontSize : clampFontSize(d.fontSize),
          optionAsMeta: s.dirty || d.optionAsMeta === undefined ? s.optionAsMeta : d.optionAsMeta === true,
          prefs: s.dirty || d.prefs === undefined ? s.prefs : normalizePrefs(d.prefs),
          trusted: { ...(d.trusted ?? {}), ...s.trusted },
          // Anything closed while loading is newer than what was saved.
          closed: [...s.closed, ...(d.closed ?? [])].slice(0, CLOSED_CAP),
          schedules: s.dirty || d.schedules === undefined ? s.schedules : d.schedules,
          loaded: true,
        }
      })
      loadFailedOnce = false
      set({ loadError: null })
      if (get().dirty) schedule()
      get().projects.forEach((p) => {
        void get().loadProjectFile(p.id)
        // Rust only lets `run` through for projects it was told about.
        terminalSetProjectPrefs(p.id, p.agentsCanSpawn === true, p.agentTools).catch(() => {})
      })
    } catch (e) {
      // Fail closed: stay unloaded so nothing is ever saved over real data.
      if (!loadFailedOnce) toast.error(errMsg(e))
      loadFailedOnce = true
      set({ loadError: errMsg(e) })
    }
  }

  return {
    projects: [], activeProjectId: null, statuses: {}, dirtyFiles: {}, attention: {}, agents: {}, runningSince: {}, sources: {}, boardOpen: false, projectFiles: {}, trusted: {}, titles: {}, prompts: {}, tools: {}, prs: {}, checks: {}, checksRunning: {}, fontSize: FONT_SIZE.default, cwdFrom: {}, children: {}, runOnStart: {}, typeOnStart: {}, envOnStart: {}, maskOnStart: {}, masked: {},
    optionAsMeta: false, prefs: DEFAULT_PREFS, cwds: {}, ports: {}, zoomedId: null, closed: [],
    focusedTerminalId: null, dirty: false, loaded: false, loadError: null,

    // Idempotent: a no-op once loaded; concurrent callers share one request.
    load: () => {
      if (get().loaded) return Promise.resolve()
      loading ??= doLoad().finally(() => (loading = null))
      return loading
    },

    flushNow: async () => {
      clearTimeout(timer)
      if (get().dirty) flush()
      while (inflight) await inflight
    },

    addProject: (path, firstTabName) => {
      const tab = makeTab(1, firstTabName)
      const project: TerminalProject = {
        id: uid(), path, name: path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path,
        collapsed: false, tabs: [tab], activeTabId: tab.id, tabSeq: 1,
      }
      mutate((s) => ({ projects: [...s.projects, project], activeProjectId: project.id }))
      void get().loadProjectFile(project.id)
    },

    removeProject: (id) => {
      const p = get().projects.find((x) => x.id === id)
      if (p) {
        const ids = p.tabs.flatMap((t) => tabLeafIds(t))
        kill(ids)
        dropStatuses(ids)
      }
      mutate((s) => ({
        projects: s.projects.filter((x) => x.id !== id),
        activeProjectId: s.activeProjectId === id ? (s.projects.find((x) => x.id !== id)?.id ?? null) : s.activeProjectId,
      }))
    },

    toggleCollapsed: (id) => mutate(mapProject(id, (p) => ({ ...p, collapsed: !p.collapsed }))),

    selectProject: (id) => {
      if (get().activeProjectId !== id) mutate(() => ({ activeProjectId: id }))
    },

    // Opens where the focused pane is, when that pane belongs to this project.
    newTab: (projectId, name, { run, env, mask, worktree, layout, panes, task } = {}) => {
      const p = get().projects.find((x) => x.id === projectId)
      if (!p) return undefined
      const n = nextTabNumber(p)
      const tab: TerminalTab = {
        ...makeTab(n, name),
        ...(worktree && { worktree }),
        ...(task && { task }),
        ...(layout && { layout: cloneLayout(layout, uid) }),
      }
      const ids = tabLeafIds(tab)
      const from = get().focusedTerminalId
      // A worktree tab starts in its worktree, not wherever the focused pane is.
      if (!worktree && from && find([p], from))
        set((s) => ({ cwdFrom: { ...s.cwdFrom, ...Object.fromEntries(ids.map((id) => [id, from])) } }))
      // `panes` (a workspace) gives each pane its own command/env; `run`/`env` are for the first pane.
      const perPane = panes ?? [{ run, env, mask }]
      ids.forEach((id, i) => {
        const p = perPane[i]
        if (p?.run?.trim()) set((s) => ({ runOnStart: { ...s.runOnStart, [id]: p.run!.trim() } }))
        if (p?.env && Object.keys(p.env).length) set((s) => ({ envOnStart: { ...s.envOnStart, [id]: p.env! } }))
        if (p?.mask && Object.keys(p.mask).length) set((s) => ({ maskOnStart: { ...s.maskOnStart, [id]: p.mask! } }))
      })
      mutate(mapProject(projectId, (x) => ({ ...x, tabs: [...x.tabs, tab], activeTabId: tab.id, tabSeq: n })))
      return ids[0]
    },

    takeRunOnStart: (terminalId) => {
      const run = get().runOnStart[terminalId]
      if (run !== undefined)
        set((s) => {
          const { [terminalId]: _taken, ...rest } = s.runOnStart
          return { runOnStart: rest }
        })
      return run
    },

    takeTypeOnStart: (terminalId) => {
      const text = get().typeOnStart[terminalId]
      if (text !== undefined)
        set((s) => {
          const { [terminalId]: _taken, ...rest } = s.typeOnStart
          return { typeOnStart: rest }
        })
      return text
    },

    splitShellWith: (nextTo, command) => {
      const id = uid()
      set((s) => ({ typeOnStart: { ...s.typeOnStart, [id]: command } }))
      get().split(nextTo, "row", id)
    },

    toggleBoard: () => set((s) => ({ boardOpen: !s.boardOpen })),

    takeEnvOnStart: (terminalId) => {
      const env = get().envOnStart[terminalId]
      if (env)
        set((s) => {
          const { [terminalId]: _taken, ...rest } = s.envOnStart
          return { envOnStart: rest }
        })
      return env
    },

    takeMaskOnStart: (terminalId) => {
      const mask = get().maskOnStart[terminalId]
      if (mask)
        set((s) => {
          const { [terminalId]: _taken, ...rest } = s.maskOnStart
          return { maskOnStart: rest, masked: { ...s.masked, [terminalId]: Object.keys(mask) } }
        })
      return mask
    },

    addCommand: (projectId, cmd) => {
      const name = cmd.name.trim()
      const command = cmd.command.trim()
      if (!command) return
      const entry = { name: name || command, command }
      if (editFile(projectId, (c) => ({ ...c, commands: [...(c.commands ?? []), entry] }))) return
      mutate(mapProject(projectId, (p) => ({ ...p, commands: [...(p.commands ?? []), entry] })))
    },

    saveLayout: (projectId, tabId) => {
      const tab = get().projects.find((p) => p.id === projectId)?.tabs.find((t) => t.id === tabId)
      if (!tab || tab.layout.kind === "leaf") return // a single pane is just "New tab"
      const entry = { name: tab.name, layout: tab.layout }
      if (editFile(projectId, (c) => ({ ...c, workspaces: [...(c.workspaces ?? []), entry] }))) return
      mutate(mapProject(projectId, (p) => ({ ...p, layouts: [...(p.layouts ?? []), entry] })))
    },

    removeLayout: (projectId, index) => {
      if (editFile(projectId, (c) => ({ ...c, workspaces: (c.workspaces ?? []).filter((_, i) => i !== index) }))) return
      mutate(mapProject(projectId, (p) => ({ ...p, layouts: (p.layouts ?? []).filter((_, i) => i !== index) })))
    },

    removeCommand: (projectId, index) => {
      if (editFile(projectId, (c) => ({ ...c, commands: (c.commands ?? []).filter((_, i) => i !== index) }))) return
      mutate(mapProject(projectId, (p) => ({ ...p, commands: (p.commands ?? []).filter((_, i) => i !== index) })))
    },

    loadProjectFile: async (projectId) => {
      const p = get().projects.find((x) => x.id === projectId)
      if (!p) return
      const fail = (error: string, message = error) => {
        if (fileErrors.get(projectId) === error) return
        fileErrors.set(projectId, error)
        toast.error(message)
      }
      let text: string | null
      try {
        text = await terminalProjectFileRead(p.path)
      } catch (e) {
        return fail(errMsg(e))
      }
      if (text === null || text === undefined) {
        fileErrors.delete(projectId)
        if (get().projectFiles[projectId])
          set((s) => {
            const { [projectId]: _gone, ...rest } = s.projectFiles
            return { projectFiles: rest }
          })
        return
      }
      const parsed = parseProjectConfig(text)
      if (!parsed.ok) return fail(parsed.error, say("configInvalid", { path: configPath(p), error: parsed.error }))
      fileErrors.delete(projectId)
      const file = { text, config: parsed.config, hash: await configHash(text) }
      set((s) => ({ projectFiles: { ...s.projectFiles, [projectId]: file } }))
    },

    trustProjectFile: async (projectId, shownText) => {
      const p = get().projects.find((x) => x.id === projectId)
      const f = get().projectFiles[projectId]
      if (!p || !f || f.text !== shownText) return false // changed since the user looked: trust nothing
      const hash = await configHash(f.text)
      if (get().projectFiles[projectId]?.text !== shownText) return false
      set((s) => ({ projectFiles: { ...s.projectFiles, [projectId]: { ...s.projectFiles[projectId], hash } } }))
      mutate((s) => ({ trusted: { ...s.trusted, [p.path]: hash } }))
      return true
    },

    fileRunAllowed: (projectId) => {
      const p = get().projects.find((x) => x.id === projectId)
      const f = get().projectFiles[projectId]
      return !f || !!f.pendingTrust || (!!p && !!f.hash && get().trusted[p.path] === f.hash)
    },

    shareProjectConfig: async (projectId) => {
      const p = get().projects.find((x) => x.id === projectId)
      if (!p) return
      const config: ProjectConfigV1 = { version: 1, commands: p.commands, workspaces: p.layouts }
      const text = serializeProjectConfig(config)
      try {
        await terminalProjectFileWrite(p.path, text)
        const hash = await configHash(text)
        set((s) => ({ projectFiles: { ...s.projectFiles, [projectId]: { text, config, hash } } }))
        // The user just wrote these commands themselves.
        mutate((s) => ({ trusted: { ...s.trusted, [p.path]: hash } }))
      } catch (e) {
        toast.error(errMsg(e))
      }
    },

    closeTab: (projectId, tabId) => {
      const t = get().projects.find((p) => p.id === projectId)?.tabs.find((x) => x.id === tabId)
      // Read the agent before the panes are killed: after `kill` there is nothing left to ask.
      const agent = t && tabLeafIds(t).map((id) => get().agents[id]).find(Boolean)
      if (t) {
        kill(tabLeafIds(t))
        dropStatuses(tabLeafIds(t))
      }
      get().setTabDirty(tabId, false)
      mutate((s) => ({
        // Newest first, capped: History is a way back to this morning's task, not an archive.
        closed: t
          ? [{ name: t.name, projectId, worktree: t.worktree, task: t.task, file: t.file, agent, closedAt: Date.now() }, ...s.closed].slice(0, CLOSED_CAP)
          : s.closed,
        ...mapProject(projectId, (p) => {
          const tabs = p.tabs.filter((x) => x.id !== tabId)
          return { ...p, tabs, activeTabId: p.activeTabId === tabId ? (tabs[tabs.length - 1]?.id ?? null) : p.activeTabId }
        })(s),
      }))
    },

    reopenClosed: (entry) => {
      // The project may be gone; drop the entry either way, so the list can't grow stale items.
      if (get().projects.some((x) => x.id === entry.projectId)) {
        if (entry.file) get().openFile(entry.projectId, entry.file)
        else {
          // An agent workspace comes back with its own resume command typed into the new pane —
          // the agent picks the conversation, since the session id never leaves Rust.
          const run = entry.agent ? (resumeCommand({ agent: entry.agent }) ?? undefined) : undefined
          get().newTab(entry.projectId, entry.name, { worktree: entry.worktree, task: entry.task, run })
        }
      }
      mutate((s) => ({ closed: s.closed.filter((c) => c !== entry) }))
    },

    clearClosed: () => mutate(() => ({ closed: [] })),

    schedules: [],
    addSchedule: (s) => mutate((st) => ({ schedules: [...st.schedules, { ...s, id: uid() }] })),
    updateSchedule: (id, patch) =>
      mutate((st) => ({ schedules: st.schedules.map((s) => (s.id === id ? { ...s, ...patch } : s)) })),
    removeSchedule: (id) => mutate((st) => ({ schedules: st.schedules.filter((s) => s.id !== id) })),

    takeDueSchedules: (now = Date.now()) => {
      const due = get().schedules.filter((s) => isDue(s, now))
      if (!due.length) return []
      const ids = new Set(due.map((s) => s.id))
      mutate((st) => ({ schedules: st.schedules.map((s) => (ids.has(s.id) ? { ...s, lastRun: now } : s)) }))
      // A schedule whose project was removed has had its turn too; there is just nothing to open.
      return due.filter((s) => get().projects.some((p) => p.id === s.projectId)).map((s) => ({ ...s, lastRun: now }))
    },

    appendScheduleRun: (id, run) =>
      mutate((st) => ({
        schedules: st.schedules.map((s) => (s.id === id ? { ...s, log: [...(s.log ?? []), run].slice(-LOG_KEEP) } : s)),
      })),

    selectTab: (projectId, tabId) =>
      mutate(({ projects }) => ({
        projects: projects.map((p) => (p.id === projectId ? { ...p, activeTabId: tabId, collapsed: false } : p)),
        activeProjectId: projectId,
      })),

    openFile: (projectId, path, diff, line) => {
      const p = get().projects.find((x) => x.id === projectId)
      if (!p) return
      const open = p.tabs.find((t) => t.file === path)
      // Already open: show it. A line from a new search hit still moves the cursor there.
      if (open) {
        if (line) mutate(mapProject(projectId, (x) => ({
          ...x,
          tabs: x.tabs.map((tb) => (tb.id === open.id ? { ...tb, line } : tb)),
        })))
        return get().selectTab(projectId, open.id)
      }
      const n = nextTabNumber(p)
      const tab: TerminalTab = {
        ...makeTab(n, path.slice(path.lastIndexOf("/") + 1) || path),
        file: path,
        ...(diff && { diff: true }),
        ...(line && { line }),
      }
      mutate(({ projects }) => ({
        projects: projects.map((x) => (x.id === projectId ? { ...x, tabs: [...x.tabs, tab], activeTabId: tab.id, tabSeq: n } : x)),
        activeProjectId: projectId,
      }))
    },

    setTabDirty: (tabId, dirty) =>
      set((s) => {
        if (!!s.dirtyFiles[tabId] === dirty) return s
        const next = { ...s.dirtyFiles }
        if (dirty) next[tabId] = true
        else delete next[tabId]
        return { dirtyFiles: next }
      }),

    renameTab: (projectId, tabId, name) =>
      mutate(mapProject(projectId, (p) => ({ ...p, tabs: p.tabs.map((t) => (t.id === tabId ? { ...t, name } : t)) }))),

    moveTab: (projectId, fromId, toId) => {
      const tabs = get().projects.find((p) => p.id === projectId)?.tabs ?? []
      const from = tabs.findIndex((t) => t.id === fromId)
      const to = tabs.findIndex((t) => t.id === toId)
      if (from < 0 || to < 0 || from === to) return
      const next = [...tabs]
      next.splice(to, 0, ...next.splice(from, 1))
      mutate(mapProject(projectId, (p) => ({ ...p, tabs: next })))
    },

    renameTerminal: (terminalId, name) => {
      const hit = find(get().projects, terminalId)
      if (!hit) return
      const terminalNames = { ...hit.t.terminalNames }
      if (name.trim()) terminalNames[terminalId] = name.trim()
      else delete terminalNames[terminalId]
      mutate(mapProject(hit.p.id, (p) => ({
        ...p,
        tabs: p.tabs.map((t) => (t.id === hit.t.id ? { ...t, terminalNames } : t)),
      })))
    },

    split: (terminalId, dir, id) => {
      const hit = find(get().projects, terminalId)
      if (!hit) return
      const newId = id ?? uid()
      mutate(mapProject(hit.p.id, (p) => ({
        ...p,
        tabs: p.tabs.map((t) => (t.id === hit.t.id ? { ...t, layout: splitAt(t.layout, terminalId, dir, newId) } : t)),
      })))
      set((s) => ({ focusedTerminalId: newId, zoomedId: null, cwdFrom: { ...s.cwdFrom, [newId]: terminalId } }))
    },

    addHelper: (parent, id, name) => {
      if (find(get().projects, id)) return
      if (!find(get().projects, parent)) return kill([id]) // Rust already spawned it; no pane will ever own it
      const focused = get().focusedTerminalId
      get().split(parent, "row", id)
      set((s) => ({ focusedTerminalId: focused, children: { ...s.children, [parent]: [...(s.children[parent] ?? []), id] } }))
      if (name) get().renameTerminal(id, name)
    },

    // Exited: the pane stays with its output and exit banner (the user closes it, or the agent does).
    helperClosed: (id, reason) => void (reason === "closed" && get().closeTerminal(id)),

    setAgentsCanSpawn: (projectId, on) => {
      const tools = get().projects.find((p) => p.id === projectId)?.agentTools
      mutate(mapProject(projectId, (p) => ({ ...p, agentsCanSpawn: on })))
      terminalSetProjectPrefs(projectId, on, tools).catch((e) => toast.error(errMsg(e)))
    },

    setAgentTools: (projectId, tools) => {
      const spawn = get().projects.find((p) => p.id === projectId)?.agentsCanSpawn === true
      mutate(mapProject(projectId, (p) => ({ ...p, agentTools: tools })))
      // Rust refuses a group it was not told about, so the mirror is the gate.
      terminalSetProjectPrefs(projectId, spawn, tools).catch((e) => toast.error(errMsg(e)))
    },

    // A parent takes its helpers with it.
    closeTerminal: (terminalId) => {
      const hit = find(get().projects, terminalId)
      if (!hit) return
      const ids = withHelpers([terminalId])
      kill(ids)
      dropStatuses(ids)
      const layout = ids.reduce<SplitNode | null>((l, id) => l && removeLeaf(l, id), hit.t.layout)
      mutate(mapProject(hit.p.id, (p) => {
        if (!layout) {
          const tabs = p.tabs.filter((t) => t.id !== hit.t.id)
          return { ...p, tabs, activeTabId: p.activeTabId === hit.t.id ? (tabs[tabs.length - 1]?.id ?? null) : p.activeTabId }
        }
        const names = Object.fromEntries(Object.entries(hit.t.terminalNames).filter(([k]) => !ids.includes(k)))
        return { ...p, tabs: p.tabs.map((t) => (t.id === hit.t.id ? { ...t, layout, terminalNames: names } : t)) }
      }))
    },

    restartTerminal: (oldId) => {
      const hit = find(get().projects, oldId)
      if (!hit) return
      // The exited session stays in Rust until the new pane has spawned from its cwd (the pane kills it then).
      const newId = uid()
      dropStatuses([oldId])
      const { [oldId]: name, ...rest } = hit.t.terminalNames
      const terminalNames = name ? { ...rest, [newId]: name } : rest
      mutate(mapProject(hit.p.id, (p) => ({
        ...p,
        tabs: p.tabs.map((t) => (t.id === hit.t.id ? { ...t, layout: replaceLeaf(t.layout, oldId, newId), terminalNames } : t)),
      })))
      set((s) => ({
        cwdFrom: { ...s.cwdFrom, [newId]: oldId },
        focusedTerminalId: s.focusedTerminalId === oldId ? newId : s.focusedTerminalId,
      }))
    },

    toggleZoom: (terminalId) => {
      const hit = find(get().projects, terminalId)
      if (!hit || tabLeafIds(hit.t).length < 2) return
      set((s) => ({ zoomedId: s.zoomedId === terminalId ? null : terminalId, focusedTerminalId: terminalId }))
    },

    resize: (tabId, path, sizes) =>
      mutate((s) => ({
        projects: s.projects.map((p) => ({
          ...p,
          tabs: p.tabs.map((t) => (t.id === tabId ? { ...t, layout: setSizes(t.layout, path, sizes) } : t)),
        })),
      })),

    focusTerminal: (terminalId) => {
      const hit = find(get().projects, terminalId)
      if (!hit) return
      // Pure focus moves inside the visible tab don't touch persisted state.
      if (get().activeProjectId === hit.p.id && hit.p.activeTabId === hit.t.id && !hit.p.collapsed) {
        set({ focusedTerminalId: terminalId })
        return
      }
      // Expands a collapsed project so a Needs-you jump lands on a visible row.
      mutate(({ projects }) => ({
        projects: projects.map((p) => (p.id === hit.p.id ? { ...p, activeTabId: hit.t.id, collapsed: false } : p)),
        activeProjectId: hit.p.id,
        focusedTerminalId: terminalId,
      }))
    },

    setTaskPinned: (projectId, tabId, pinned) => {
      // Unchanged: no new `projects` (every subscriber re-renders) and no save.
      const task = taskOf(get().projects, projectId, tabId)
      if (!task || !!task.pinned === pinned) return
      mutate(
        mapProject(projectId, (p) => ({
          ...p,
          tabs: p.tabs.map((t) => {
            if (t.id !== tabId || !t.task) return t
            const { pinned: _was, ...rest } = t.task
            return { ...t, task: pinned ? { ...rest, pinned } : rest }
          }),
        })),
      )
    },

    setTaskReview: (projectId, tabId, review) => {
      // Called on every running/done status of an agent turn, which mostly changes nothing.
      const task = taskOf(get().projects, projectId, tabId)
      if (!task || task.review === review) return
      mutate(
        mapProject(projectId, (p) => ({
          ...p,
          tabs: p.tabs.map((t) => {
            if (t.id !== tabId || !t.task) return t
            const { review: _old, ...rest } = t.task
            return { ...t, task: review ? { ...rest, review } : rest }
          }),
        })),
      )
    },

    setStatus: (id, s, message, command, source) => {
      // A pane a schedule opened: its first finished command is that run's result.
      const watched = command && scheduleWatch.get(id)
      if (watched) {
        scheduleWatch.delete(id)
        get().appendScheduleRun(watched, { at: Date.now(), ...(command.code !== null && { code: command.code }), ms: command.ms })
      }
      // A task tab is "ready to review" once a pane of it finishes, and stops being
      // ready as soon as one starts working again.
      if (s === "done" || s === "running") {
        const hit = find(get().projects, id)
        if (hit?.t.task) {
          get().setTaskReview(hit.p.id, hit.t.id, s === "done" ? "ready" : undefined)
          // Checks on finish, for a project that asked for it: the answer is
          // usually what the user would go and look for next anyway.
          if (s === "done" && hit.p.runChecksOnDone) void get().runChecks(hit.p.id, hit.t.id)
        }
      }
      set((st) => {
        if (!find(st.projects, id)) return st
        const { [id]: was, ...attention } = st.attention
        const { [id]: started, ...runningSince } = st.runningSince
        const sources = source ? { ...st.sources, [id]: source } : st.sources
        if (s === "running") runningSince[id] = started ?? Date.now()
        if (needsAttention(s))
          // Still waiting (e.g. a replay): keep when it started; a new reason replaces the old one.
          attention[id] = { since: was?.since ?? Date.now(), message: message || was?.message, command: command ?? was?.command }
        if (s === "idle") {
          const { [id]: _gone, ...rest } = st.statuses
          return { statuses: rest, attention, runningSince, sources }
        }
        return { statuses: { ...st.statuses, [id]: s }, attention, runningSince, sources }
      })
    },

    setAgent: (id, agent) =>
      set((st) => {
        if (!find(st.projects, id) || (st.agents[id] ?? null) === agent) return st
        const { [id]: _gone, ...agents } = st.agents
        return { agents: agent ? { ...agents, [id]: agent } : agents }
      }),

    setAgentFact: (id, fact) =>
      set((st) => {
        const hit = find(st.projects, id)
        if (!hit) return st
        if (fact.kind === "tool") return { tools: { ...st.tools, [id]: { name: fact.name, detail: fact.detail } } }
        // The first prompt names the pane, so a sidebar row says what the agent is doing.
        // A pane the user named keeps that name (`terminalLabel` precedence), and later
        // prompts never rename: the title is what this pane was started for.
        const title = !st.prompts[id] && !hit.t.terminalNames[id] ? promptTitle(fact.text) : null
        return {
          prompts: { ...st.prompts, [id]: fact.text },
          ...(title ? { titles: { ...st.titles, [id]: title } } : {}),
        }
      }),

    // ponytail: titles of closed panes are never pruned (a few bytes per uuid per session).
    setTitle: (id, title) => set((st) => (st.titles[id] === title ? st : { titles: { ...st.titles, [id]: title } })),

    setFontSize: (size) => {
      const fontSize = clampFontSize(size)
      if (fontSize !== get().fontSize) mutate(() => ({ fontSize }))
    },

    setPrefs: (patch) => {
      const prefs = normalizePrefs({ ...get().prefs, ...patch })
      if (Object.entries(prefs).some(([k, v]) => get().prefs[k as keyof TerminalPrefs] !== v)) mutate(() => ({ prefs }))
    },

    setOptionAsMeta: (on) => {
      if (on !== get().optionAsMeta) mutate(() => ({ optionAsMeta: on }))
    },

    setPorts: (id, ports) =>
      set((st) => {
        const { [id]: _gone, ...rest } = st.ports
        return { ports: ports.length ? { ...rest, [id]: ports } : rest }
      }),

    setRunChecksOnDone: (projectId, on) => mutate(mapProject(projectId, (p) => ({ ...p, runChecksOnDone: on }))),

    runChecks: async (projectId, tabId) => {
      const s = get()
      const p = s.projects.find((x) => x.id === projectId)
      const tab = p?.tabs.find((t) => t.id === tabId)
      if (!p || !tab || s.checksRunning[tabId]) return
      const { commands, fromFile } = projectView(p, s.projectFiles)
      // A command out of the repo file runs only once the user has trusted that
      // file's exact text; asking is the caller's job, so this just declines.
      if (fromFile && !s.fileRunAllowed(projectId)) return
      const list = commands.filter((c) => c.check)
      if (!list.length) return
      const cwd = tab.worktree?.path ?? p.path
      set((st) => ({ checksRunning: { ...st.checksRunning, [tabId]: true } }))
      const runs: CheckRun[] = []
      try {
        for (const c of list) {
          // One at a time: two test runners in one folder fight over the same
          // build output, and the tab shows them in the file's order anyway.
          try {
            const r = await terminalRunCheck(cwd, c.command)
            runs.push({ name: c.name, code: r.code, ms: r.ms, tail: r.tail, timedOut: r.timedOut || undefined, at: Date.now() })
          } catch (e) {
            runs.push({ name: c.name, code: -1, ms: 0, tail: errMsg(e), at: Date.now() })
          }
          // Each result lands as it comes, so a long run is visible while the rest go.
          set((st) => ({ checks: { ...st.checks, [tabId]: [...runs] } }))
        }
      } finally {
        set((st) => {
          const { [tabId]: _gone, ...rest } = st.checksRunning
          return { checksRunning: rest }
        })
      }
    },

    setPr: (folder, pr) =>
      set((st) => {
        const had = st.prs[folder]
        // The poll repeats every minute; only a real change should re-render the sidebar.
        if (had === pr || (had?.number === pr?.number && had?.state === pr?.state)) return st
        return { prs: { ...st.prs, [folder]: pr } }
      }),
    setCwd: (id, cwd) => set((st) => (st.cwds[id] === cwd ? st : { cwds: { ...st.cwds, [id]: cwd } })),
  }
})
