"use client"

import * as React from "react"
import { useShallow } from "zustand/react/shallow"
import { useLocale, useTranslations } from "use-intl"
import { AnimatePresence, motion } from "framer-motion"
import { IconAlertTriangle, IconChevronRight, IconClock, IconFile, IconFolder, IconFolderPlus, IconMessage, IconPlus, IconSearch, IconTrash } from "@tabler/icons-react"
import { useToolSidebarRail } from "@/components/tools/tool-sidebar"
import { Input } from "@/components/ui/input"
import { TaskDialog } from "@/components/terminal/task-dialog"
import { useTerminalStore, type TerminalProject, type TerminalTab } from "@/store/terminal-store"
import { useTabStore } from "@/store/tab-store"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { isDesktop } from "@/lib/desktop/is-desktop"
import {
  terminalAgentUsage, terminalAnswer, terminalPrompt,
  type AgentUsage, type PromptInfo, type PullRequest, type ToolFact,
} from "@/lib/desktop/terminal-bridge"
import { tabLeafIds, tabPanes } from "@/lib/terminal/layout"
import {
  needsAttention, needsYou, pinnedFirst, projectWaitingCount, readyToReview, tabStatus,
  type NeedsYouItem, type ReadyTask, type TermStatus,
} from "@/lib/terminal/status"
import type { Overlap } from "@/lib/terminal/conflicts"
import { ago, duration } from "@/lib/terminal/util"
import { agentName } from "@/lib/terminal/agents"
import { promptView } from "@/lib/terminal/agent-facts"
import { cn } from "@/lib/utils"
import { Lines } from "./lines"

export function StatusDot({ status }: { status: TermStatus | undefined }) {
  const t = useTranslations("Workspaces")
  const label =
    status === "waiting" ? t("statusWaiting") : status === "done" ? t("statusDone") : status === "running" ? t("statusRunning") : t("statusIdle")
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        "size-2 shrink-0 rounded-full",
        status === "waiting" ? "bg-warning" : status === "done" ? "bg-primary" : status === "running" ? "bg-success" : "border border-muted-foreground/60",
      )}
    />
  )
}

/** Which coding agent a pane is running (Codex, Gemini…). */
export function AgentTag({ agent }: { agent: string | undefined }) {
  if (!agent) return null
  return (
    <span className="shrink-0 rounded bg-foreground/[0.06] px-1 text-[11px] leading-4 text-muted-foreground">{agentName(agent)}</span>
  )
}

/** Display name for a pane: explicit name, else the program's window title, else the tab name (numbered when split). */
export function terminalLabel(tab: TerminalTab, id: string, titles: Record<string, string>) {
  const ids = tabLeafIds(tab)
  return tab.terminalNames[id] ?? titles[id] ?? (ids.length > 1 ? `${tab.name} · ${ids.indexOf(id) + 1}` : tab.name)
}

export interface GitInfo {
  branch: string | null
  changed: number | null
  /** Lines behind the changed files; null until a poll has read the diff. */
  added: number | null
  deleted: number | null
}

// Tab being dragged (tab bar chip or sidebar row); module-level so both surfaces share it.
let dragging: { projectId: string; tabId: string } | null = null
const DRAG_MIME = "application/x-mydt-terminal-tab"

/** Native drag-and-drop to reorder a project's tabs. `over` = tab id currently hovered as a drop target. */
export function useTabReorder() {
  const [over, setOver] = React.useState<string | null>(null)
  const [draggingId, setDraggingId] = React.useState<string | null>(null)
  const end = () => {
    dragging = null
    setOver(null)
    setDraggingId(null)
  }
  const props = (projectId: string, tabId: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      dragging = { projectId, tabId }
      setDraggingId(tabId)
      e.dataTransfer.effectAllowed = "move"
      e.dataTransfer.setData(DRAG_MIME, tabId) // custom type: never drops as text into a terminal
    },
    onDragOver: (e: React.DragEvent) => {
      if (dragging?.projectId !== projectId || dragging.tabId === tabId) return
      e.preventDefault()
      e.dataTransfer.dropEffect = "move"
      setOver(tabId)
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      if (dragging?.projectId === projectId) useTerminalStore.getState().moveTab(projectId, dragging.tabId, tabId)
      end()
    },
    onDragEnd: end,
  })
  return { over, draggingId, props }
}

/**
 * Whether Workspaces is the tool on screen. The tab stays mounted behind other tools,
 * and its clocks and polls have nobody to show anything to there.
 */
function useShown() {
  return useTabStore((s) => s.activeTabPath === "/app/workspaces")
}

/** Re-renders every 30 s so "5m ago" labels stay current; idle while Workspaces is hidden. */
function useClock() {
  const shown = useShown()
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!shown) return
    const tick = () => setNow(Date.now())
    // Back on screen after a while: catch up at once, not 30 s later.
    const first = setTimeout(tick, 0)
    const h = setInterval(tick, 30_000)
    return () => {
      clearTimeout(first)
      clearInterval(h)
    }
  }, [shown])
  return now
}

/**
 * Tasks whose agent has finished and that nobody has looked at yet, across every
 * project. The counterpart of Needs-you: that box is work that is stuck, this one
 * is work that is done. Neither replaces the project list below — they are a view
 * of state over the same tabs, not a second way to organise them.
 */
function ReadyBox({ git }: { git: Record<string, GitInfo> }) {
  const t = useTranslations("Workspaces")
  const projects = useTerminalStore((s) => s.projects)
  const prs = useTerminalStore((s) => s.prs)
  const items = React.useMemo(() => readyToReview(projects), [projects])
  if (!items.length) return null
  return (
    <div className="mx-2 mt-2 rounded-xl border border-success/40 bg-success/[0.08] p-1.5">
      <p className="px-1.5 pb-1 pt-0.5 text-[11px] font-semibold text-foreground">
        {t("readyToReview", { count: items.length })}
      </p>
      {items.map((it) => (
        <ReadyRow key={it.tabId} item={it} git={git[it.folder]} pr={prs[it.folder]} t={t} />
      ))}
    </div>
  )
}

function ReadyRow({ item, git, pr, t }: {
  item: ReadyTask
  git?: GitInfo
  pr?: PullRequest | null
  t: ReturnType<typeof useTranslations<"Workspaces">>
}) {
  const open = () => {
    const s = useTerminalStore.getState()
    s.selectTab(item.projectId, item.tabId)
    // Focus a pane as well, so the tab opens where the work happened.
    if (item.paneId) s.focusTerminal(item.paneId)
  }
  return (
    <div className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-foreground/[0.05]">
      <button type="button" onClick={open} className="flex min-w-0 flex-1 items-baseline gap-2 text-left text-[13px] text-foreground/90">
        <span className="min-w-0 truncate">{`${item.projectName} / ${item.tabName}`}</span>
        {pr?.number !== undefined && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">#{pr.number}</span>}
        {git && <Lines added={git.added ?? 0} deleted={git.deleted ?? 0} />}
      </button>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 shrink-0 px-2 text-[11px]"
        onClick={() => useTerminalStore.getState().setTaskReview(item.projectId, item.tabId, "reviewed")}
      >
        {t("markReviewed")}
      </Button>
    </div>
  )
}

function NeedsYouBox() {
  const projects = useTerminalStore((s) => s.projects)
  // Only the panes that need you: a pane starting or finishing a command elsewhere
  // doesn't re-render the box.
  const statuses = useTerminalStore(
    useShallow((s) => Object.fromEntries(Object.entries(s.statuses).filter(([, v]) => needsAttention(v)))),
  )
  const items = React.useMemo(() => needsYou(projects, statuses), [projects, statuses])
  return items.length > 0 ? <NeedsYouList items={items} /> : null
}

/** Mounted only while something needs you, so its clock starts fresh each time. */
function NeedsYouList({ items }: { items: NeedsYouItem[] }) {
  const t = useTranslations("Workspaces")
  const projects = useTerminalStore((s) => s.projects)
  const titles = useTerminalStore((s) => s.titles)
  const focusTerminal = useTerminalStore((s) => s.focusTerminal)
  const attention = useTerminalStore((s) => s.attention)
  const agents = useTerminalStore((s) => s.agents)
  const tools = useTerminalStore((s) => s.tools)
  const locale = useLocale()
  const now = useClock()
  // Same precedence as the sidebar rows: custom name, then the live shell title, then the tab name.
  const labelOf = (projectId: string, id: string, fallback: string) => {
    const tab = projects.find((p) => p.id === projectId)?.tabs.find((tb) => tabLeafIds(tb).includes(id))
    return tab ? terminalLabel(tab, id, titles) : fallback
  }
  return (
    <div className="mx-2 mt-2 rounded-xl border border-warning/40 bg-warning/[0.08] p-1.5">
      <p className="flex items-center px-1.5 pb-1 pt-0.5 text-[11px] font-semibold text-foreground">
        {t("needsYou", { count: items.length })}
        <kbd title={t("nextWaitingHint")} className="ml-auto font-sans text-[11px] font-normal text-muted-foreground">⌘J</kbd>
      </p>
      {items.map((it) => {
        const a = attention[it.terminalId]
        // What it is blocked on, in order of how much it tells you: the program's own
        // reason, how a long shell command ended, else what the row reads off the pane.
        const reason =
          a?.message ??
          (a?.command
            ? a.command.code
              ? t("commandFailed", { code: a.command.code, duration: duration(a.command.ms, locale) })
              : t("commandFinished", { duration: duration(a.command.ms, locale) })
            : undefined)
        return (
          <NeedsYouRow
            key={it.terminalId}
            item={it}
            reason={reason}
            label={`${it.projectName} / ${labelOf(it.projectId, it.terminalId, it.terminalName)}`}
            agent={agents[it.terminalId]}
            tool={tools[it.terminalId]}
            since={a?.since}
            now={now}
            onOpen={() => focusTerminal(it.terminalId)}
          />
        )
      })}
    </div>
  )
}

/**
 * One row of the Needs-you box. A blocked pane is asked what it is waiting on, and when
 * that prompt is one we have verified keys for, the row offers its answers: a click sends
 * exactly one key, and Rust refuses it if the screen moved on meanwhile.
 */
function NeedsYouRow({
  item, reason, label, agent, tool, since, now, onOpen,
}: {
  item: NeedsYouItem
  reason?: string
  label: string
  agent?: string
  tool?: ToolFact
  since?: number
  now: number
  onOpen: () => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const [prompt, setPrompt] = React.useState<PromptInfo | null>(null)
  const [reread, rereadPrompt] = React.useReducer((n: number) => n + 1, 0)
  const blocked = item.status === "waiting"

  React.useEffect(() => {
    // Not blocked: leave whatever was read last in place; `promptView` below ignores it
    // until the pane blocks again, and `since` changing re-reads it then.
    if (!blocked || !isDesktop()) return
    let live = true
    terminalPrompt(item.terminalId).then((p) => void (live && setPrompt(p)), () => {})
    return () => void (live = false)
  }, [blocked, item.terminalId, since, reread])

  const view = promptView(blocked ? prompt : null, tool)
  const detail = reason ?? view.detail
  const answer = (name: string) => {
    if (!view.rule || !prompt) return
    terminalAnswer(item.terminalId, prompt, name).then(
      () => setPrompt(null), // the next poll brings the pane's new status
      (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        toast.error(msg === "prompt changed" ? t("promptChanged") : msg)
        rereadPrompt()
      },
    )
  }

  return (
    <div className="rounded-lg px-1.5 py-1 transition-colors hover:bg-foreground/[0.05]">
      <button type="button" onClick={onOpen} title={detail} className="flex w-full items-start gap-2 text-left text-[13px] text-foreground/90">
        <span className="flex h-5 items-center"><StatusDot status={item.status} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 truncate">{label}</span>
            <AgentTag agent={agent} />
            {since && <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">{ago(since, now, locale)}</span>}
          </span>
          {detail && <span className="block truncate text-[12px] text-muted-foreground">{detail}</span>}
        </span>
      </button>
      {view.answers.length > 0 && (
        <div className="flex gap-1 pl-5 pt-1">
          {view.answers.map((name) => (
            <Button key={name} variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => answer(name)}>
              {name === "yes" ? t("answerYes") : name === "no" ? t("answerNo") : name}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

const INDENT = { tab: "pl-7", pane: "pl-11", helper: "pl-14" } as const

/**
 * One sidebar row. `indent: "tab"` is a workspace (a tab): it shows the age and branch and,
 * with no pane of its own (`paneId` null), selects the tab instead of focusing a pane.
 * Every prop is primitive so `React.memo` holds in a long sidebar.
 */
const TerminalRow = React.memo(function TerminalRow({
  paneId, projectId, tabId, label, status, agent, active, indent, age, branch, file, pr, prState, git, runningFor, overlap, checksBad, lone,
}: {
  /** The pane this row acts on; null for a workspace row that has none (a file tab, a split tab). */
  paneId: string | null
  projectId: string; tabId: string; label: string; status: TermStatus | undefined; agent: string | undefined; active: boolean
  indent: keyof typeof INDENT
  /** Workspace rows: relative age ("2h ago"), the worktree branch, and whether the tab shows a file. */
  age?: string
  branch?: string
  file?: boolean
  /** PR number of this workspace's folder, when the top bar has already asked `gh` about it. */
  pr?: number
  prState?: string
  /** Lines changed in this workspace's folder, from the sidebar's own git poll. */
  git?: GitInfo
  /** How long this pane has been running ("3m"), while it is. */
  runningFor?: string
  /** "also changed in <task>" plus the files, when another task shares them. */
  overlap?: string
  /** Failing checks of this tab's last run; 0 means they all passed, undefined means none ran. */
  checksBad?: number
  /** The row is a one-pane tab: renaming it renames the tab as well as the pane. */
  lone?: boolean
}) {
  const t = useTranslations("Workspaces")
  const [draft, setDraft] = React.useState<string | null>(null)
  const dnd = useTabReorder()
  const select = () => (paneId ? useTerminalStore.getState().focusTerminal(paneId) : useTerminalStore.getState().selectTab(projectId, tabId))
  const commit = () => {
    if (draft !== null) {
      const s = useTerminalStore.getState()
      if (paneId) s.renameTerminal(paneId, draft)
      // A one-pane tab's row stands for the tab too, so the tab bar takes the same name.
      if ((!paneId || lone) && draft.trim()) s.renameTab(projectId, tabId, draft.trim())
    }
    setDraft(null)
  }

  if (draft !== null)
    return (
      <div className={cn("flex h-7 items-center gap-2 pr-1", INDENT[indent])}>
        <StatusDot status={status} />
        <Input
          autoFocus
          value={draft}
          aria-label={paneId ? t("renameTerminal") : t("renameTab")}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit()
            if (e.key === "Escape") setDraft(null)
          }}
          className="h-6 min-w-0 flex-1 px-1.5 text-[13px]"
        />
      </div>
    )

  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      title={label}
      onClick={select}
      onDoubleClick={() => setDraft(label)}
      {...dnd.props(projectId, tabId)}
      className={cn(
        "flex h-7 w-full items-center gap-2 rounded-lg pr-2.5 text-left text-[13px] transition-colors",
        INDENT[indent],
        active ? "bg-primary/[0.12] font-medium text-foreground" : "text-foreground/80 hover:bg-foreground/[0.05] hover:text-foreground",
        dnd.over && "ring-2 ring-inset ring-primary/50",
        dnd.draggingId && "opacity-50",
      )}
    >
      {file ? <IconFile className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> : <StatusDot status={status} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {indent === "helper" && <span className="shrink-0 rounded bg-foreground/[0.06] px-1 text-[11px] leading-4 text-muted-foreground">{t("helperTag")}</span>}
      <AgentTag agent={agent} />
      {pr !== undefined && (
        <span
          title={prState ? t("prState", { state: prState }) : undefined}
          className={cn(
            "shrink-0 text-[11px] tabular-nums",
            prState === "OPEN" ? "text-muted-foreground" : "text-muted-foreground/60 line-through",
          )}
        >
          #{pr}
        </span>
      )}
      {branch && <span className="min-w-0 max-w-[40%] shrink truncate font-mono text-[11px] text-muted-foreground">{branch}</span>}
      {checksBad !== undefined && (
        <span
          className={cn("shrink-0 text-[11px] tabular-nums", checksBad > 0 ? "text-destructive" : "text-success")}
          title={checksBad > 0 ? t("checksFailedCount", { count: checksBad }) : t("checksPassed")}
        >
          {checksBad > 0 ? `✕${checksBad}` : "✓"}
        </span>
      )}
      {overlap && (
        <span className="flex shrink-0 items-center text-warning" title={overlap} aria-label={overlap}>
          <IconAlertTriangle className="size-3.5" aria-hidden />
        </span>
      )}
      {git && <Lines added={git.added ?? 0} deleted={git.deleted ?? 0} />}
      {runningFor
        ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{t("runningFor", { duration: runningFor })}</span>
        : age && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{age}</span>}
    </button>
  )
})

/** The entries of `m` under `keys`; with useShallow, a row re-renders only when its own entries change. */
const pick = <T,>(m: Record<string, T>, keys: string[]): Record<string, T> => {
  const out: Record<string, T> = {}
  for (const k of keys) if (k in m) out[k] = m[k]
  return out
}

const ProjectRow = React.memo(function ProjectRow({
  project, active, git, conflicts, now, onRemove,
}: {
  project: TerminalProject
  active: boolean
  /** Branch and line counts per folder, keyed by path: the project's and each worktree task's. */
  git: Record<string, GitInfo>
  /** Overlapping files per tab id, from the conflict poll. */
  conflicts: Record<string, Overlap[]>
  /** Ticks in the sidebar so every row's age stays current. */
  now: number
  onRemove: (p: TerminalProject) => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const toggleCollapsed = useTerminalStore((s) => s.toggleCollapsed)
  const selectProject = useTerminalStore((s) => s.selectProject)
  // Each row reads only its own panes and folders, so a status flip, title change or
  // `cd` in one project leaves every other project's row alone.
  const ids = React.useMemo(() => project.tabs.flatMap((tab) => tabLeafIds(tab)), [project.tabs])
  const folders = React.useMemo(
    () => [project.path, ...project.tabs.flatMap((tab) => (tab.worktree ? [tab.worktree.path] : []))],
    [project.path, project.tabs],
  )
  const tabIds = React.useMemo(() => project.tabs.map((tab) => tab.id), [project.tabs])
  const statuses = useTerminalStore(useShallow((s) => pick(s.statuses, ids)))
  const agents = useTerminalStore(useShallow((s) => pick(s.agents, ids)))
  const titles = useTerminalStore(useShallow((s) => pick(s.titles, ids)))
  const runningSince = useTerminalStore(useShallow((s) => pick(s.runningSince, ids)))
  /** PRs already fetched by the top bar, by workspace folder. Nothing here fetches. */
  const prs = useTerminalStore(useShallow((s) => pick(s.prs, folders)))
  const checks = useTerminalStore(useShallow((s) => pick(s.checks, tabIds)))
  const focusedId = useTerminalStore((s) => (s.focusedTerminalId && ids.includes(s.focusedTerminalId) ? s.focusedTerminalId : null))
  const waiting = projectWaitingCount(project, statuses)
  const branch = git[project.path]?.branch
  /** The tooltip for a task that shares files with another: who, then up to five files. */
  const overlapTitle = (tabId: string) => {
    const list = conflicts[tabId]
    if (!list?.length) return undefined
    const names = list.map((o) => project.tabs.find((x) => x.id === o.with)?.name).filter(Boolean).join(", ")
    if (!names) return undefined
    const files = [...new Set(list.flatMap((o) => o.files))].slice(0, 5)
    return [t("alsoChangedIn", { task: names }), ...files].join("\n")
  }
  const open = !project.collapsed
  const children = useTerminalStore((s) => s.children)
  const [newWorkspace, setNewWorkspace] = React.useState(false)
  // One workspace row per tab. A tab with a single pane is that row — same as before, so its
  // live shell title and rename still work; only split tabs and file tabs get a header of their own.
  const blocks = pinnedFirst(project.tabs).map((tab) => ({ tab, panes: tabPanes(tab, children) }))

  return (
    <div>
      <div className="group/row flex items-center gap-0.5 px-2">
        <button
          type="button"
          onClick={() => toggleCollapsed(project.id)}
          aria-expanded={open}
          aria-label={project.name}
          className="flex h-8 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <IconChevronRight className={cn("h-3 w-3 transition-transform", open && "rotate-90")} aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => selectProject(project.id)}
          aria-current={active ? "true" : undefined}
          title={project.path}
          className={cn(
            "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors",
            active ? "font-medium text-foreground" : "text-foreground/80 hover:bg-foreground/[0.05] hover:text-foreground",
          )}
        >
          <span className="min-w-0 truncate">{project.name}</span>
          {!open && waiting > 0 ? (
            <span className="ml-auto shrink-0 rounded-full bg-warning/[0.18] px-1.5 text-[11px] font-medium tabular-nums text-foreground">
              {waiting}
            </span>
          ) : branch ? (
            <span className="ml-auto min-w-0 max-w-[50%] shrink truncate font-mono text-[11px] text-muted-foreground">{branch}</span>
          ) : null}
        </button>
        {branch && (
          <button
            type="button"
            onClick={() => setNewWorkspace(true)}
            aria-label={t("taskTitle")}
            title={t("taskTitle")}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100"
          >
            <IconPlus className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={() => onRemove(project)}
          aria-label={t("removeProject")}
          title={t("removeProject")}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100"
        >
          <IconTrash className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && blocks.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="space-y-0.5 overflow-hidden px-2"
          >
            {blocks.map(({ tab, panes }) => {
              const lone = panes.length === 1 && !tab.file
              const folder = tab.worktree?.path ?? project.path
              const pr = tab.file ? null : prs[folder]
              // A pane that has been running a while says so instead of its age:
              // "how long has this been going" is the live question of the two.
              const since = lone ? runningSince[panes[0].id] : undefined
              const running = since !== undefined && now - since >= 10_000
              return (
                <React.Fragment key={tab.id}>
                  <TerminalRow
                    paneId={lone ? panes[0].id : null}
                    lone={lone}
                    projectId={project.id}
                    tabId={tab.id}
                    label={lone ? terminalLabel(tab, panes[0].id, titles) : tab.name}
                    status={lone ? statuses[panes[0].id] : tabStatus(tab, statuses)}
                    agent={lone ? agents[panes[0].id] : undefined}
                    active={lone ? panes[0].id === focusedId : tab.id === project.activeTabId}
                    indent="tab"
                    age={tab.createdAt ? ago(tab.createdAt, now, locale) : undefined}
                    branch={tab.worktree?.branch}
                    file={!!tab.file}
                    pr={pr?.number}
                    prState={pr?.state}
                    git={tab.file ? undefined : git[folder]}
                    runningFor={running && since !== undefined ? duration(now - since, locale) : undefined}
                    overlap={overlapTitle(tab.id)}
                    checksBad={checks[tab.id] ? checks[tab.id].filter((r) => r.code !== 0).length : undefined}
                  />
                  {!lone
                    && panes.map((r) => (
                      <TerminalRow
                        key={r.id}
                        paneId={r.id}
                        projectId={project.id}
                        tabId={tab.id}
                        label={terminalLabel(tab, r.id, titles)}
                        status={statuses[r.id]}
                        agent={agents[r.id]}
                        active={r.id === focusedId}
                        indent={r.helper ? "helper" : "pane"}
                      />
                    ))}
                </React.Fragment>
              )
            })}
          </motion.div>
        )}
      </AnimatePresence>
      {newWorkspace && <TaskDialog project={project} open onOpenChange={setNewWorkspace} isRepo={!!branch} />}
    </div>
  )
})

/** How often an agent's limit file is re-read. It only changes when the agent answers a prompt. */
const USAGE_POLL_MS = 60_000

/**
 * Agent limit meters, from what the agent CLIs already wrote on this machine. Only Codex records
 * its windows locally today, so this is usually one or two chips or nothing at all — an agent that
 * reports nothing gets no chip, never a 0% that would read as headroom.
 */
function UsageMeters() {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  // The reading and the moment it was taken, so the countdown is dated by the poll, not by render.
  const [got, setGot] = React.useState<{ rows: AgentUsage[]; at: number }>({ rows: [], at: 0 })
  const shown = useShown()
  React.useEffect(() => {
    if (!shown) return
    let live = true
    const tick = () =>
      terminalAgentUsage().then(
        (r) => live && setGot({ rows: r, at: Date.now() }),
        () => {},
      )
    void tick()
    const h = setInterval(tick, USAGE_POLL_MS)
    return () => {
      live = false
      clearInterval(h)
    }
  }, [shown])
  if (got.rows.length === 0) return null
  const pct = (n: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(n / 100)
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-border px-2.5 py-2" aria-label={t("usageTitle")}>
      {got.rows.map((r) => {
        const window = duration(r.windowMinutes * 60_000, locale)
        return (
          <span
            key={`${r.agent}-${r.windowMinutes}`}
            title={t("usageTooltip", {
              agent: agentName(r.agent),
              percent: pct(r.percent),
              window,
              when: duration(r.resetsAt * 1000 - got.at, locale),
            })}
            className="rounded bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground"
          >
            {pct(r.percent)} {window}
          </span>
        )
      })}
    </div>
  )
}

/** A sidebar action row: Search, Schedules, Add project. */
function ActionButton({ icon: Icon, label, shortcut, onClick }: {
  icon: React.ElementType
  label: string
  shortcut?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
      {shortcut && <kbd className="ml-auto font-sans text-[11px] text-muted-foreground">{shortcut}</kbd>}
    </button>
  )
}

export function TerminalSidebar({
  git, conflicts, onAddProject, onRemoveProject, onSearch, onPrompt, onSchedules,
}: {
  git: Record<string, GitInfo>
  /** Tasks working on the same files, by tab id; a hint, never a verdict. */
  conflicts: Record<string, Overlap[]>
  onAddProject: () => void
  onRemoveProject: (p: TerminalProject) => void
  /** Opens the search + History dialog (⌘⇧F). */
  onSearch: () => void
  /** Opens the prompt box (⌘⇧P). */
  onPrompt: () => void
  /** Opens the active project's Schedules; absent while there is no project to schedule for. */
  onSchedules?: () => void
}) {
  const t = useTranslations("Workspaces")
  const projects = useTerminalStore((s) => s.projects)
  // Counts only, compared item by item: the rail re-renders when a count changes.
  const waitingCounts = useTerminalStore(useShallow((s) => s.projects.map((p) => projectWaitingCount(p, s.statuses))))
  const activeId = useTerminalStore((s) => s.activeProjectId) ?? projects[0]?.id
  const now = useClock()

  // Collapsed-sidebar rail: one entry per project with its waiting count.
  useToolSidebarRail(
    "projects",
    projects.map((p, i) => ({
      id: p.id,
      label: p.name,
      icon: IconFolder,
      count: waitingCounts[i] || undefined,
      active: p.id === activeId,
      onSelect: () => useTerminalStore.getState().selectProject(p.id),
    })),
  )

  return (
    <>
      {/* Actions first: what the user came to the sidebar to do, above a project list that grows
          long enough to push anything under it out of sight. */}
      <div className="shrink-0 border-b border-border p-2">
        <ActionButton icon={IconSearch} label={t("searchTitle")} shortcut="⌘⇧F" onClick={onSearch} />
        <ActionButton icon={IconMessage} label={t("promptTitle")} shortcut="⌘⇧P" onClick={onPrompt} />
        {onSchedules && <ActionButton icon={IconClock} label={t("schedules")} onClick={onSchedules} />}
        <ActionButton icon={IconFolderPlus} label={t("addProject")} onClick={onAddProject} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        <NeedsYouBox />
        <ReadyBox git={git} />
        {projects.length > 0 && (
          <p className="px-4 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground/70">{t("projects")}</p>
        )}
        {projects.map((p) => (
          <ProjectRow
            key={p.id}
            project={p}
            active={p.id === activeId}
            git={git}
            conflicts={conflicts}
            now={now}
            onRemove={onRemoveProject}
          />
        ))}
      </div>
      <UsageMeters />
    </>
  )
}
