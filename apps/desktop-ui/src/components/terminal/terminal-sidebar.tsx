"use client"

import * as React from "react"
import { useShallow } from "zustand/react/shallow"
import { useLocale, useTranslations } from "use-intl"
import { AnimatePresence, motion } from "framer-motion"
import { IconAlertTriangle, IconCheck, IconChevronRight, IconClock, IconFile, IconFolder, IconFolderPlus, IconMessage, IconPlus, IconRobot, IconSearch, IconTerminal2, IconTrash } from "@tabler/icons-react"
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
  type AgentUsage, type PromptInfo, type PullRequest,
} from "@/lib/desktop/terminal-bridge"
import { boardColumns, sessionGroups, type SessionGroup } from "@/lib/terminal/board"
import { tabLeafIds } from "@/lib/terminal/layout"
import {
  needsAttention, pinnedFirst, projectWaitingCount, readyToReview,
  type ReadyTask, type TermStatus,
} from "@/lib/terminal/status"
import type { Overlap } from "@/lib/terminal/conflicts"
import { ago, duration } from "@/lib/terminal/util"
import { agentName } from "@/lib/terminal/agents"
import { promptView } from "@/lib/terminal/agent-facts"
import { cn } from "@/lib/utils"
import { Lines } from "./lines"

/** Each status has its own shape as well as its hue: a diamond, a check, a filled dot, a ring. */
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
        "flex size-2 shrink-0 items-center justify-center",
        status === "waiting" ? "rotate-45 rounded-[1px] bg-warning"
          : status === "done" ? "text-foreground"
          : status === "running" ? "rounded-full bg-success"
          : "rounded-full border border-muted-foreground/60",
      )}
    >
      {status === "done" && <IconCheck className="size-3 shrink-0" stroke={3.5} aria-hidden />}
    </span>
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

// Tab being dragged in the tab bar.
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
 * project. Unlike the Done group above it, which is live status and empties as soon
 * as a pane is looked at, this mark is saved and stays until the user clears it.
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

/** One look for a group's title, whether it is a heading or the Shells toggle. */
const GROUP_TITLE = "flex w-full items-center gap-1 px-2 pb-1 pt-3 text-[11px] font-semibold"

const SESSION_GROUPS = ["blocked", "running", "done", "idle", "shells"] as const satisfies readonly SessionGroup[]

/**
 * Every session of every project, by what it needs from you, then by project.
 *
 * The headings and rows are one flat list of keyed siblings on purpose: a session that
 * changes status is then a moved DOM node, not a remounted one, so it keeps keyboard focus
 * (React restores it after a move), a rename in progress and the prompt it was showing.
 * Nesting rows inside a per-group element, animated or not, would lose all three.
 */
function SessionList({ git, conflicts, now }: {
  git: Record<string, GitInfo>
  conflicts: Record<string, Overlap[]>
  now: number
}) {
  const t = useTranslations("Workspaces")
  const projects = useTerminalStore((s) => s.projects)
  const statuses = useTerminalStore((s) => s.statuses)
  const attention = useTerminalStore((s) => s.attention)
  const runningSince = useTerminalStore((s) => s.runningSince)
  const children = useTerminalStore((s) => s.children)
  const agents = useTerminalStore((s) => s.agents)
  const [shellsOpen, setShellsOpen] = React.useState(true)
  const groups = React.useMemo(
    () => sessionGroups(projects, boardColumns(projects, statuses, attention, runningSince, children), agents, attention),
    [projects, statuses, attention, runningSince, children, agents],
  )

  const rows: React.ReactNode[] = []
  for (const group of SESSION_GROUPS) {
    const cards = groups[group]
    if (cards.length === 0) continue
    if (group === "shells") {
      const waiting = cards.filter((c) => needsAttention(statuses[c.id])).length
      rows.push(
        <button
          key="group:shells"
          type="button"
          aria-expanded={shellsOpen}
          onClick={() => setShellsOpen(!shellsOpen)}
          className={cn(GROUP_TITLE, "text-muted-foreground hover:text-foreground")}
        >
          {t("shells", { count: cards.length })}
          <IconChevronRight className={cn("size-3 transition-transform", shellsOpen && "rotate-90")} aria-hidden />
          {!shellsOpen && waiting > 0 && (
            <span className="ml-auto rounded-full bg-warning/[0.18] px-1.5 font-medium tabular-nums text-foreground">{waiting}</span>
          )}
        </button>,
      )
      if (!shellsOpen) continue
    } else
      rows.push(
        <h3 key={`group:${group}`} className={cn(GROUP_TITLE, group === "blocked" ? "text-foreground" : "text-muted-foreground")}>
          {group === "blocked"
            ? t("needsYou", { count: cards.length })
            : `${t(group === "running" ? "boardRunning" : group === "done" ? "statusDone" : "boardIdle")} · ${cards.length}`}
          {group === "blocked" && (
            <kbd title={t("nextWaitingHint")} className="ml-auto font-sans font-normal text-muted-foreground">⌘J</kbd>
          )}
        </h3>,
      )
    let last: string | undefined
    for (const card of cards) {
      const project = projects.find((p) => p.id === card.projectId)
      const tab = project?.tabs.find((x) => x.id === card.tabId)
      if (!project || !tab) continue
      if (projects.length > 1 && card.projectId !== last)
        rows.push(
          <p key={`${group}:${card.projectId}`} className="truncate px-2 pt-1 text-[11px] text-muted-foreground" title={project.path}>
            {project.name}
          </p>,
        )
      last = card.projectId
      const folder = tab.worktree?.path ?? project.path
      rows.push(
        <SessionRow
          key={card.id}
          id={card.id}
          projectId={project.id}
          tab={tab}
          folder={folder}
          git={git[folder]}
          helper={!!card.parentId}
          overlap={overlapTitle(project, conflicts[tab.id], t)}
          now={now}
        />,
      )
    }
  }
  return <div className="space-y-0.5 px-2">{rows}</div>
}

/** The tooltip for a task that shares files with another: who, then up to five files. */
function overlapTitle(project: TerminalProject, list: Overlap[] | undefined, t: ReturnType<typeof useTranslations<"Workspaces">>) {
  if (!list?.length) return undefined
  const names = list.map((o) => project.tabs.find((x) => x.id === o.with)?.name).filter(Boolean).join(", ")
  if (!names) return undefined
  const files = [...new Set(list.flatMap((o) => o.files))].slice(0, 5)
  return [t("alsoChangedIn", { task: names }), ...files].join("\n")
}

/**
 * One session (a pane). It reads its own live state, so a title or status change re-renders
 * this row alone. A blocked pane is asked what it is waiting on, and when that prompt is one
 * we have verified keys for, the row offers its answers: a click sends exactly one key, and
 * Rust refuses it if the screen moved on meanwhile.
 */
const SessionRow = React.memo(function SessionRow({ id, projectId, tab, folder, git, helper, overlap, now }: {
  id: string
  projectId: string
  tab: TerminalTab
  /** The folder it works in: its task's worktree, else the project's. */
  folder: string
  git?: GitInfo
  /** Started by an agent in another pane. */
  helper: boolean
  /** "also changed in <task>" plus the files, when another task shares them. */
  overlap?: string
  now: number
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const status = useTerminalStore((s) => s.statuses[id])
  const source = useTerminalStore((s) => s.sources[id])
  const agent = useTerminalStore((s) => s.agents[id])
  const attention = useTerminalStore((s) => s.attention[id])
  const runningSince = useTerminalStore((s) => s.runningSince[id])
  const tool = useTerminalStore((s) => s.tools[id])
  const label = useTerminalStore((s) => terminalLabel(tab, id, s.titles))
  const active = useTerminalStore((s) => s.focusedTerminalId === id)
  /** Already fetched by the top bar; nothing here fetches. */
  const pr = useTerminalStore((s) => s.prs[folder])
  const checks = useTerminalStore((s) => s.checks[tab.id])
  const [draft, setDraft] = React.useState<string | null>(null)
  const [prompt, setPrompt] = React.useState<PromptInfo | null>(null)
  const [reread, rereadPrompt] = React.useReducer((n: number) => n + 1, 0)
  const blocked = status === "waiting"
  const since = attention?.since

  React.useEffect(() => {
    // Not blocked: leave whatever was read last in place; `promptView` below ignores it
    // until the pane blocks again, and `since` changing re-reads it then.
    if (!blocked || !isDesktop()) return
    let live = true
    terminalPrompt(id).then((p) => void (live && setPrompt(p)), () => {})
    return () => void (live = false)
  }, [blocked, id, since, reread])

  const view = promptView(blocked ? prompt : null, tool)
  const command = attention?.command
  // What it is blocked on, in order of how much it tells you: the program's own
  // reason, how a long shell command ended, else what the row reads off the pane.
  const detail = needsAttention(status)
    ? attention?.message
      ?? (command
        ? command.code
          ? t("commandFailed", { code: command.code, duration: duration(command.ms, locale) })
          : t("commandFinished", { duration: duration(command.ms, locale) })
        : view.detail)
    : undefined
  const answer = (name: string) => {
    if (!view.rule || !prompt) return
    terminalAnswer(id, prompt, name).then(
      () => setPrompt(null), // the next poll brings the pane's new status
      (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        toast.error(msg === "prompt changed" ? t("promptChanged") : msg)
        rereadPrompt()
      },
    )
  }
  const commit = () => {
    if (draft !== null) {
      const s = useTerminalStore.getState()
      s.renameTerminal(id, draft)
      // A one-pane tab's row stands for the tab too, so the tab bar takes the same name.
      if (tabLeafIds(tab).length === 1 && draft.trim()) s.renameTab(projectId, tab.id, draft.trim())
    }
    setDraft(null)
  }

  const branch = tab.worktree?.branch ?? git?.branch
  const checksBad = checks?.filter((r) => r.code !== 0).length
  const time =
    needsAttention(status) && since !== undefined
      ? ago(since, now, locale)
      : runningSince !== undefined && now - runningSince >= 10_000
        ? t("runningFor", { duration: duration(now - runningSince, locale) })
        : undefined
  const Icon = agent ? IconRobot : IconTerminal2

  if (draft !== null)
    return (
      <div className="flex h-8 items-center gap-2 px-2">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <Input
          autoFocus
          value={draft}
          aria-label={t("renameTerminal")}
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
    <div className={cn("rounded-lg transition-colors", active ? "bg-primary/[0.12]" : "hover:bg-foreground/[0.05]")}>
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        title={detail ? `${label}\n${detail}` : label}
        onClick={() => useTerminalStore.getState().focusTerminal(id)}
        onDoubleClick={() => setDraft(label)}
        className="flex w-full items-start gap-2 rounded-lg px-2 py-1 text-left text-[13px] text-foreground/90"
      >
        <span className="flex h-5 shrink-0 items-center text-muted-foreground"><Icon className="size-4" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="flex h-5 items-center gap-2">
            <span className={cn("min-w-0 truncate", active && "font-medium")}>{label}</span>
            {helper && <span className="shrink-0 rounded bg-foreground/[0.06] px-1 text-[11px] leading-4 text-muted-foreground">{t("helperTag")}</span>}
            <AgentTag agent={agent} />
            {time && <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">{time}</span>}
          </span>
          <span className="flex h-4 items-center gap-1.5 text-[11px] text-muted-foreground">
            <StatusDot status={status} />
            {status && source && <span className="shrink-0">{t("viaSource", { source })}</span>}
            {branch && <span className="min-w-0 truncate font-mono" title={branch}>{branch}</span>}
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {pr && (
                <span
                  title={t("prState", { state: pr.state })}
                  className={cn("tabular-nums", pr.state !== "OPEN" && "text-muted-foreground/60 line-through")}
                >
                  #{pr.number}
                </span>
              )}
              {checksBad !== undefined && (
                <span
                  className={cn("tabular-nums", checksBad > 0 ? "text-destructive" : "text-success")}
                  title={checksBad > 0 ? t("checksFailedCount", { count: checksBad }) : t("checksPassed")}
                >
                  {checksBad > 0 ? `✕${checksBad}` : "✓"}
                </span>
              )}
              {overlap && (
                <span role="img" className="flex items-center text-warning" title={overlap} aria-label={overlap}>
                  <IconAlertTriangle className="size-3.5" aria-hidden />
                </span>
              )}
              {git && <Lines added={git.added ?? 0} deleted={git.deleted ?? 0} />}
            </span>
          </span>
          {detail && <span className="block truncate text-[12px] text-muted-foreground">{detail}</span>}
        </span>
      </button>
      {view.answers.length > 0 && (
        <div className="flex gap-1 pb-1 pl-8">
          {view.answers.map((name) => (
            <Button key={name} variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => answer(name)}>
              {name === "yes" ? t("answerYes") : name === "no" ? t("answerNo") : name}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
})

/** A project: select it, start a task in it, remove it. Its sessions are listed above by status; its open files are here. */
const ProjectRow = React.memo(function ProjectRow({ project, active, branch, onRemove }: {
  project: TerminalProject
  active: boolean
  branch?: string | null
  onRemove: (p: TerminalProject) => void
}) {
  const t = useTranslations("Workspaces")
  const toggleCollapsed = useTerminalStore((s) => s.toggleCollapsed)
  const selectProject = useTerminalStore((s) => s.selectProject)
  const open = !project.collapsed
  const [newWorkspace, setNewWorkspace] = React.useState(false)
  const files = pinnedFirst(project.tabs).filter((tab) => tab.file)

  return (
    <div>
      <div className="group/row flex items-center gap-0.5 px-2">
        {files.length > 0 ? (
          <button
            type="button"
            onClick={() => toggleCollapsed(project.id)}
            aria-expanded={open}
            aria-label={project.name}
            className="flex h-8 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          >
            <IconChevronRight className={cn("h-3 w-3 transition-transform", open && "rotate-90")} aria-hidden />
          </button>
        ) : (
          <span className="flex w-5 shrink-0 justify-center text-muted-foreground"><IconFolder className="size-3.5" aria-hidden /></span>
        )}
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
          {branch && <span className="ml-auto min-w-0 max-w-[50%] shrink truncate font-mono text-[11px] text-muted-foreground">{branch}</span>}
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
        {open && files.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="space-y-0.5 overflow-hidden px-2"
          >
            {files.map((tab) => (
              <button
                key={tab.id}
                type="button"
                title={tab.file}
                aria-current={active && tab.id === project.activeTabId ? "true" : undefined}
                onClick={() => useTerminalStore.getState().selectTab(project.id, tab.id)}
                className={cn(
                  "flex h-7 w-full items-center gap-2 rounded-lg pl-7 pr-2.5 text-left text-[13px] transition-colors",
                  active && tab.id === project.activeTabId
                    ? "bg-primary/[0.12] font-medium text-foreground"
                    : "text-foreground/80 hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                <IconFile className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{tab.name}</span>
              </button>
            ))}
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
        <SessionList git={git} conflicts={conflicts} now={now} />
        <ReadyBox git={git} />
        {projects.length > 0 && (
          <p className="px-4 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground/70">{t("projects")}</p>
        )}
        {projects.map((p) => (
          <ProjectRow
            key={p.id}
            project={p}
            active={p.id === activeId}
            branch={git[p.path]?.branch}
            onRemove={onRemoveProject}
          />
        ))}
      </div>
      <UsageMeters />
    </>
  )
}
