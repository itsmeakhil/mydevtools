"use client"

import * as React from "react"
import { useShallow } from "zustand/react/shallow"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import {
  IconArchive, IconArrowDown, IconArrowsMaximize, IconArrowsMinimize, IconArrowsUpDown, IconArrowUp, IconBell, IconBrandGithub,
  IconChevronDown, IconCode, IconDots, IconFile, IconFolderCode, IconFolderOpen, IconFolderPlus, IconGitBranch, IconGitMerge,
  IconGitPullRequest, IconHome, IconLayoutColumns, IconLayoutRows, IconPin, IconPinnedOff, IconPlus, IconKeyboard, IconLayoutKanban,
  IconRefresh, IconSettings,
  IconTerminal2, IconX,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuShortcut, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { openExternal } from "@/lib/desktop/external-links"
import { Input } from "@/components/ui/input"
import { ToolSidebarLayout } from "@/components/tools/tool-sidebar"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { useAppIcons } from "@/hooks/use-app-icon"
import { useConfirm } from "@/components/confirm-dialog"
import { useTabStore } from "@/store/tab-store"
import { nextTabNumber, projectView, useTerminalStore, withHelpers, type TerminalProject, type TerminalTab } from "@/store/terminal-store"
import { paneFolder, tabLeafIds } from "@/lib/terminal/layout"
import { needsAttention, needsYou, pinnedFirst, tabStatus } from "@/lib/terminal/status"
import { conflictGroups, overlaps, type Overlap } from "@/lib/terminal/conflicts"
import { ChecksMenu } from "./checks-menu"
import { useFileRunGuard } from "./use-file-run-guard"
import {
  EDITORS, editorLabel, gitPaths, isForeignEditable, matchShortcut, neighborPane, nextWaiting, singleFlight, tabIndexFor,
  tildify,
  type Editor, type PaneRect,
} from "@/lib/terminal/util"
import { typeInShell } from "@/lib/terminal/shell-pane"
import { startPromptQueue } from "@/lib/terminal/prompt-queue"
import { openPromptBox } from "@/lib/terminal/prompt-open"
import { onOpenTaskSheet } from "@/lib/terminal/task-open"
import { needsTrust } from "@/lib/terminal/workspace"
import { useCipherKey } from "@/lib/use-cipher-key"
import {
  onClosePane, terminalGhPr, terminalGitInfo, terminalGitTouched, terminalOpenPath, terminalSetViewing,
  terminalWorktreeRemove, terminalWorktreeTeardown,
  type GitChanges, type PullRequest, type Worktree,
} from "@/lib/desktop/terminal-bridge"
import { cn } from "@/lib/utils"
import { usePaletteActions, type PaletteActionGroup } from "@/lib/palette-actions"
import { agentName } from "@/lib/terminal/agents"
import { useInstalledAgents } from "./use-installed-agents"
import { LaunchMenu, openWorkspace, preferredAgent, startAgent } from "./launch-menu"
import { TaskDialog } from "./task-dialog"
import { TerminalSettings } from "./terminal-settings"
import { ShortcutsDialog } from "./shortcuts-dialog"
import { SearchDialog } from "./search-dialog"
import { SchedulesDialog } from "./schedules-dialog"
import { AgentBoard } from "./agent-board"
import { ChangesPanel } from "./changes-panel"
import { FileTab } from "./file-tab"
import { SplitView } from "./split-view"
import { StatusDot, TerminalSidebar, useTabReorder, type GitInfo } from "./terminal-sidebar"
import { anyBusy, CloseGuardContext, useCloseGuard, type CloseGuard } from "./close-guard"

const TOOL_PATH = "/app/workspaces"
/** Show a tab: a file tab has no pane to focus, so it is selected directly. */
const showTab = (projectId: string, tab: TerminalTab) =>
  tab.file ? S().selectTab(projectId, tab.id) : S().focusTerminal(tabLeafIds(tab)[0])
const GIT_POLL_MS = 5000
/** Folders outside the open project are read every 6th tick (30 s). */
const GIT_SLOW_EVERY = 6
/** Two tasks touching one file is slow news; 30 s is soon enough to hear it. */
const CONFLICT_POLL_MS = 30_000
/** `gh pr view` hits the network, and a PR's state rarely changes within a minute. */
const PR_POLL_MS = 60_000
/** Close enough to the minute a schedule names, without a timer that wakes every second. */
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const S = () => useTerminalStore.getState()
/** Panes of the tab on screen (active project's active tab), read fresh from the store. */
const visibleLeaves = () => {
  const st = S()
  const p = st.projects.find((x) => x.id === st.activeProjectId) ?? st.projects[0]
  const tab = p?.tabs.find((x) => x.id === p.activeTabId)
  return tab ? tabLeafIds(tab) : []
}
/** On-screen boxes of the visible panes (hidden tabs measure 0×0 and are skipped). */
const paneRects = (ids: string[]): PaneRect[] =>
  ids.flatMap((id) => {
    const el = document.querySelector(`[data-terminal-id="${CSS.escape(id)}"]`)
    const r = el?.getBoundingClientRect()
    return r && r.width > 0 ? [{ id, left: r.left, top: r.top, right: r.right, bottom: r.bottom }] : []
  })

/** Any live pane of a project, for the commands that need one (opening a path, typing git). */
const anyVisiblePane = (p: TerminalProject): string | null =>
  p.tabs.flatMap((t) => tabLeafIds(t))[0] ?? null

/** Home folder, for "Open home folder" and shortening paths to ~. */
function useHomeDir() {
  const [home, setHome] = React.useState<string | null>(null)
  React.useEffect(() => {
    let live = true
    import("@tauri-apps/api/path")
      .then(({ homeDir }) => homeDir())
      .then((h) => live && setHome(h))
      .catch(() => {}) // not in Tauri: paths stay absolute, the home action is hidden
    return () => {
      live = false
    }
  }, [])
  return home
}

function useWindowFocused() {
  const [focused, setFocused] = React.useState(() => typeof document === "undefined" || document.hasFocus())
  React.useEffect(() => {
    const on = () => setFocused(true)
    const off = () => setFocused(false)
    window.addEventListener("focus", on)
    window.addEventListener("blur", off)
    return () => {
      window.removeEventListener("focus", on)
      window.removeEventListener("blur", off)
    }
  }, [])
  return focused
}

const sameGit = (a: GitInfo | undefined, b: GitInfo) =>
  a?.branch === b.branch && a?.changed === b.changed && a?.added === b.added && a?.deleted === b.deleted

/**
 * Branch and change counts per folder, keyed by path: a project's checkout and
 * each worktree task's own. Every folder on show/focus; then the open project's
 * every 5 s and the rest every 30 s, plus a folder at once when a pane in it
 * stops running (an agent turn or a command just ended: the likely moment its
 * files changed). The folder the Changes panel shows is left to the panel, which
 * reads the same status every 5 s anyway and hands its counts over (`report`).
 *
 * Each read is several git processes (status, two numstats, untracked counts),
 * so polling every folder of every project at 5 s grew with the sidebar.
 * A worktree task has its own branch and its own diff, so one poll per project
 * could only ever show the project folder's. `singleFlight` per path is the
 * backpressure: while a folder's read is slow, its next ticks are skipped
 * rather than queued.
 */
function useGitInfo(visible: boolean) {
  const [git, setGit] = React.useState<Record<string, GitInfo>>({})
  const run = React.useMemo(() => singleFlight<string>(), [])
  const pathsKey = useTerminalStore((s) => gitPaths(s.projects).join("\n"))
  const covered = React.useRef<string | null>(null)
  const report = React.useCallback((path: string, c: GitChanges | null) => {
    covered.current = c ? path : null
    if (!c) return
    setGit((g) => {
      const info = { branch: g[path]?.branch ?? null, changed: c.files.length + c.truncated, added: c.added, deleted: c.deleted }
      return sameGit(g[path], info) ? g : { ...g, [path]: info }
    })
  }, [])
  React.useEffect(() => {
    if (!visible) return
    const read = (path: string) =>
      run(path, () => terminalGitInfo(path, true))
        .then((info) => {
          if (!info) return // previous call for this folder still in flight
          setGit((g) => (sameGit(g[path], info) ? g : { ...g, [path]: info }))
        })
        .catch(() => {}) // Rust returns empty info on failure; an IPC error just skips this tick
    let n = 0
    const tick = () => {
      const st = S()
      const open = st.projects.filter((p) => p.id === st.activeProjectId)
      if (n++ % GIT_SLOW_EVERY === 0) gitPaths(st.projects).forEach(read)
      else gitPaths(open).filter((path) => path !== covered.current).forEach(read)
    }
    tick()
    const h = setInterval(tick, GIT_POLL_MS)
    const off = useTerminalStore.subscribe((s, prev) => {
      if (s.runningSince === prev.runningSince) return
      for (const id of Object.keys(prev.runningSince)) {
        if (id in s.runningSince) continue
        const path = paneFolder(s.projects, id)
        if (path) void read(path)
      }
    })
    return () => {
      clearInterval(h)
      off()
    }
  }, [visible, pathsKey, run])
  return { git, report }
}

/**
 * Which tasks of a project are working on the same files, every 30 s while the
 * window is visible. Only projects with two worktree tasks are asked at all, so
 * this costs nothing in the common case of one task at a time.
 *
 * A shared file is a hint and the row says only that; git merges disjoint edits
 * in one file without complaint, so calling it a conflict would cry wolf.
 */
function useConflicts(visible: boolean) {
  const [conflicts, setConflicts] = React.useState<Record<string, Overlap[]>>({})
  const run = React.useMemo(() => singleFlight<string>(), [])
  const groupsKey = useTerminalStore((s) =>
    conflictGroups(s.projects)
      .map((g) => g.map((t) => `${t.tabId}@${t.path}:${t.base ?? ""}`).join(","))
      .join("\n"),
  )
  React.useEffect(() => {
    if (!visible) return
    let live = true
    const tick = () =>
      run("all", async () => {
        const next: Record<string, Overlap[]> = {}
        for (const group of conflictGroups(S().projects)) {
          const touched: Record<string, string[]> = {}
          await Promise.all(
            // A folder git cannot answer for (removed, mid-rebase) counts as
            // having touched nothing rather than dropping the whole group.
            group.map(async (t) => {
              touched[t.tabId] = await terminalGitTouched(t.path, t.base).catch(() => [])
            }),
          )
          Object.assign(next, overlaps(touched))
        }
        if (live) setConflicts(next)
      }).catch(() => {})
    tick()
    const h = setInterval(tick, CONFLICT_POLL_MS)
    return () => {
      live = false
      clearInterval(h)
    }
  }, [visible, groupsKey, run])
  return conflicts
}

/**
 * The PR of the workspace on screen, through the user's own `gh`. One folder at a time: `gh pr
 * view` is a network call, and polling every open workspace would mean one a minute each. The
 * answer is kept with its folder, so switching tabs never shows the last workspace's PR.
 */
function usePr(folder: string, visible: boolean) {
  const [got, setGot] = React.useState<{ folder: string; available: boolean; pr: PullRequest | null } | null>(null)
  const run = React.useMemo(() => singleFlight<string>(), [])
  React.useEffect(() => {
    if (!visible || !folder) return
    const tick = () => {
      run("pr", () => terminalGhPr(folder))
        .then((r) => {
          if (!r) return
          setGot({ folder, available: r.available, pr: r.pr })
          // The sidebar reads this; it never asks `gh` itself, so rows cost no requests.
          S().setPr(folder, r.pr)
        })
        .catch(() => {}) // no `gh`, no login, no PR: all of them mean "nothing to show"
    }
    tick()
    const h = setInterval(tick, PR_POLL_MS)
    return () => clearInterval(h)
  }, [folder, visible, run])
  return got?.folder === folder ? got : null
}

const MERGE_METHODS = [["merge", "mergeCommit"], ["squash", "squashMerge"], ["rebase", "rebaseMerge"]] as const

/**
 * Every git and `gh` action for the workspace, in one split button: the main half does the
 * obvious thing (merge the PR, or create one), the chevron opens the rest. Nothing here runs —
 * each item types its command into the pane, so a merge or a push is still the user's keystroke.
 * PR items need `gh`; plain git ones do not, so the menu stays even without it.
 */
function GitMenu({ gh, leaves, worktree, pinned, onPin, onArchive }: {
  gh: { available: boolean; pr: PullRequest | null } | null
  /** The active tab's panes; commands go to a shell among them, never an agent's prompt. */
  leaves: string[]
  /** The active tab is a worktree task, so it can be archived (closed, checkout offered up). */
  worktree: boolean
  /** Task tabs only: whether this one is pinned, and the toggle. */
  pinned?: boolean
  onPin?: (on: boolean) => void
  onArchive: () => void
}) {
  const t = useTranslations("Workspaces")
  if (!leaves.length) return null
  const pr = gh?.pr ?? null
  const open = pr?.state === "OPEN"
  const type = (command: string) => typeInShell(leaves, command)
  const primary = open
    ? { label: `${t("mergePr")} (${t("mergeCommit")})`, Icon: IconGitMerge, run: () => type("gh pr merge --merge") }
    : gh?.available
      ? { label: t("createPr"), Icon: IconGitPullRequest, run: () => type("gh pr create") }
      : null

  return (
    <div className="flex shrink-0 items-center">
      {primary && (
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-[13px]" onClick={primary.run} title={t("prCommandHint")}>
          <primary.Icon className="h-3.5 w-3.5" aria-hidden />
          <span className="max-w-48 truncate">{primary.label}</span>
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-5" aria-label={t("gitActions")} title={t("gitActions")}>
            <IconChevronDown className="h-3 w-3" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">{t("prCommandHint")}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => type("git pull")}>
            <IconArrowDown className="h-4 w-4" aria-hidden />
            {t("pull")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => type("git push")}>
            <IconArrowUp className="h-4 w-4" aria-hidden />
            {t("push")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => type("git pull && git push")}>
            <IconArrowsUpDown className="h-4 w-4" aria-hidden />
            {t("pullAndPush")}
          </DropdownMenuItem>
          {/* These name the PR's base branch, so they appear only once `gh` has told us what it is. */}
          {open && pr.base && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => type(`git fetch origin ${pr.base} && git merge origin/${pr.base}`)}>
                <IconRefresh className="h-4 w-4" aria-hidden />
                {t("updateFrom", { branch: pr.base })}
              </DropdownMenuItem>
              {pr.head && (
                <DropdownMenuItem onSelect={() => type(`git switch ${pr.base} && git merge ${pr.head}`)}>
                  <IconGitMerge className="h-4 w-4" aria-hidden />
                  {t("mergeLocally")}
                </DropdownMenuItem>
              )}
            </>
          )}
          {pr?.url.startsWith("https://") && (
            <DropdownMenuItem onSelect={() => void openExternal(pr.url).catch((e) => toast.error(errMsg(e)))}>
              <IconBrandGithub className="h-4 w-4" aria-hidden />
              {t("viewPr")}
            </DropdownMenuItem>
          )}
          {open && (
            <>
              <DropdownMenuSeparator />
              {MERGE_METHODS.map(([flag, label]) => (
                <DropdownMenuItem key={flag} onSelect={() => type(`gh pr merge --${flag}`)}>
                  <IconBrandGithub className="h-4 w-4" aria-hidden />
                  {t("mergePr")} ({t(label)})
                </DropdownMenuItem>
              ))}
            </>
          )}
          {worktree && (
            <>
              <DropdownMenuSeparator />
              {onPin && (
                <DropdownMenuItem onSelect={() => onPin(!pinned)}>
                  {pinned ? <IconPinnedOff className="h-4 w-4" aria-hidden /> : <IconPin className="h-4 w-4" aria-hidden />}
                  {pinned ? t("unpinTask") : t("pinTask")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={onArchive}>
                <IconArchive className="h-4 w-4" aria-hidden />
                {t("archiveWorkspace")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * Opens the workspace folder in the app the chevron last picked (Finder by default). A folder
 * only reaches an editor when it was asked for by name, so the click passes `editorDir`.
 */
/**
 * The target's own icon: GitHub's mark for the repo page, the installed app's real icon for
 * everything else. An editor that isn't installed has no icon to read, and no icon set carries the
 * editors' marks, so it shows a code glyph rather than a wrong-looking drawing of a logo. Finder
 * falls back to its own icon, which is also the stand-in for the button before any icon arrives.
 */
function AppIcon({ app, src, finder }: { app: Editor; src: string | undefined; finder: string | undefined }) {
  if (app === "github") return <IconBrandGithub className="h-4 w-4 shrink-0" aria-hidden />
  const icon = src ?? (app === "system" ? finder : undefined)
  if (icon) return <img src={icon} alt="" aria-hidden className="h-4 w-4 shrink-0" />
  return app === "system"
    ? <IconFolderOpen className="h-4 w-4 shrink-0" aria-hidden />
    : <IconCode className="h-4 w-4 shrink-0" aria-hidden />
}

function OpenInButton({ folder, paneId }: { folder: string; paneId: string | undefined }) {
  const t = useTranslations("Workspaces")
  const openIn = useTerminalStore((s) => s.prefs.openIn)
  const icons = useAppIcons(EDITORS)
  // "system" means the file manager for a folder, so it keeps the Finder wording.
  const label = (app: Editor) => editorLabel(app, t("openInFinder"))
  const title = openIn === "system" ? t("openInFinder") : t("openIn", { app: label(openIn) })
  const open = (app: Editor) => {
    if (!paneId) return
    terminalOpenPath(paneId, folder, undefined, undefined, app, app !== "system").catch((e) => toast.error(errMsg(e)))
  }
  return (
    <div className="flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        disabled={!paneId}
        onClick={() => open(openIn)}
        aria-label={title}
        title={title}
      >
        <AppIcon app={openIn} src={icons[openIn]} finder={icons.system} />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-5" disabled={!paneId} aria-label={t("openInPick")} title={t("openInPick")}>
            <IconChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {EDITORS.map((app) => (
            <DropdownMenuItem
              key={app}
              onSelect={() => {
                S().setPrefs({ openIn: app })
                open(app)
              }}
            >
              <AppIcon app={app} src={icons[app]} finder={icons.system} />
              {label(app)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * Pane actions for the tab in view: maximize as a button of its own, the rest — splitting, closing
 * — behind a menu that names each shortcut, which the icon buttons this replaces never did. Both
 * act on the focused pane, so they are dimmed until a pane of this tab has focus.
 */
function PaneActions({ tab }: { tab: TerminalTab | undefined }) {
  const t = useTranslations("Workspaces")
  const focusedId = useTerminalStore((s) => s.focusedTerminalId)
  const zoomed = useTerminalStore((s) => s.zoomedId)
  const leaves = tab ? tabLeafIds(tab) : []
  const target = focusedId && leaves.includes(focusedId) ? focusedId : null
  const split = leaves.length > 1
  return (
    <>
      {/* Maximize sits outside the menu, as the one pane action worth a click of its own. */}
      {split && (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          disabled={!target}
          onClick={() => target && S().toggleZoom(target)}
          aria-pressed={zoomed === target}
          aria-label={zoomed === target ? t("restorePane") : t("maximizePane")}
          title={`${zoomed === target ? t("restorePane") : t("maximizePane")} (⌘⇧↵)`}
        >
          {zoomed === target
            ? <IconArrowsMinimize className="h-4 w-4" aria-hidden />
            : <IconArrowsMaximize className="h-4 w-4" aria-hidden />}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            disabled={!target}
            aria-label={t("palettePanes")}
            title={t("palettePanes")}
          >
            <IconDots className="h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem onSelect={() => target && S().split(target, "row")}>
            <IconLayoutColumns className="h-4 w-4" aria-hidden />
            {t("splitRight")}
            <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => target && S().split(target, "col")}>
            <IconLayoutRows className="h-4 w-4" aria-hidden />
            {t("splitDown")}
            <DropdownMenuShortcut>⌘⇧D</DropdownMenuShortcut>
          </DropdownMenuItem>
          {/* Closing a pane only means something once the tab holds more than one. */}
          {split && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => target && S().closeTerminal(target)}>
                <IconX className="h-4 w-4" aria-hidden />
                {t("closePane")}
                <DropdownMenuShortcut>⌘W</DropdownMenuShortcut>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

function TabBar({ project, isRepo, gh, onWorktreeClosed }: {
  project: TerminalProject; isRepo: boolean
  /** The active workspace's PR, polled once for the whole layout; null when `gh` has nothing. */
  gh: { available: boolean; pr: PullRequest | null } | null
  onWorktreeClosed: (wt: Worktree) => void
}) {
  const t = useTranslations("Workspaces")
  const boardOpen = useTerminalStore((s) => s.boardOpen)
  const changesOpen = useTerminalStore((s) => s.prefs.changesPanel)
  // Each tab's rolled-up status, compared tab by tab: a pane changing state re-renders
  // the bar only when its tab's dot changes.
  const rolls = useTerminalStore(
    useShallow((s) => Object.fromEntries(project.tabs.map((tab) => [tab.id, tabStatus(tab, s.statuses)]))),
  )
  const dirtyFiles = useTerminalStore((s) => s.dirtyFiles)
  const [editing, setEditing] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState("")
  const dnd = useTabReorder()
  const guardClose = useCloseGuard()
  // A check command may come out of the repo file, which runs nothing untrusted.
  const { guarded, dialog: trustDialog } = useFileRunGuard(project)
  const tabRefs = React.useRef(new Map<string, HTMLButtonElement>())

  const commit = (tabId: string) => {
    const name = draft.trim()
    if (name) S().renameTab(project.id, tabId, name)
    setEditing(null)
  }
  const activeTab = project.tabs.find((tab) => tab.id === project.activeTabId)
  // Pinned tasks lead here and in the sidebar, so ←/→ walk the order on screen.
  const shownTabs = pinnedFirst(project.tabs)
  // Finder opens the folder this tab's panes run in — a worktree task's checkout
  // rather than the project folder when the tab has one. It goes through a pane
  // because that is the command that owns the system opener; any pane of the tab
  // will do, since the path is absolute.
  const tabFolder = activeTab?.worktree?.path ?? project.path
  const anyPane = activeTab ? tabLeafIds(activeTab)[0] : undefined

  return (
    <div className="shrink-0 border-b border-border">
      {/*
        Row one says what this workspace is and what to do with it; row two is tabs alone. One row
        for both made the tab labels shrink as actions crowded them, and moved every button
        sideways whenever a tab opened or closed.
      */}
      <div className="flex h-9 items-center gap-2 px-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {activeTab?.worktree
            ? <IconGitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            : <IconHome className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
          <span className="truncate text-[13px] font-medium">{activeTab?.name ?? project.name}</span>
          {/* Second: which checkout the panes run in. A task tab names its branch, since that is
              what tells two tasks on the same project apart; any other tab names the project. */}
          <span className="truncate text-[12px] text-muted-foreground">
            {activeTab?.worktree?.branch ?? project.name}
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <ChecksMenu project={project} tabId={activeTab?.id} guarded={guarded} />
          <OpenInButton folder={tabFolder} paneId={anyPane} />
          <GitMenu
            gh={gh}
            leaves={activeTab ? tabLeafIds(activeTab) : []}
            worktree={!!activeTab?.worktree}
            pinned={activeTab?.task?.pinned === true}
            onPin={activeTab?.task ? (on) => S().setTaskPinned(project.id, activeTab.id, on) : undefined}
            onArchive={() =>
              activeTab
              && guardClose(withHelpers(tabLeafIds(activeTab)), () => {
                S().closeTab(project.id, activeTab.id)
                if (activeTab.worktree) onWorktreeClosed(activeTab.worktree)
              }, dirtyFiles[activeTab.id] ? "unsaved" : undefined)
            }
          />
          <div className="h-5 w-px bg-border" />
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", boardOpen && "bg-primary/[0.12] text-foreground")}
            onClick={() => S().toggleBoard()}
            aria-pressed={boardOpen}
            aria-label={t("board")}
            title={`${t("board")} (⌘B)`}
          >
            <IconLayoutKanban className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", changesOpen && "bg-primary/[0.12] text-foreground")}
            onClick={() => S().setPrefs({ changesPanel: !changesOpen })}
            aria-pressed={changesOpen}
            aria-label={t("changesPanel")}
            title={`${t("changesPanel")} (⌘⇧G)`}
          >
            <IconFolderCode className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="flex h-8 items-center gap-1 px-2">
        <div role="tablist" aria-label={project.name} className="flex min-w-0 shrink items-center gap-1 overflow-x-auto">
          {shownTabs.map((tab, i) => {
            const active = tab.id === project.activeTabId
            // Blocked outranks finished when a tab has both; running needs no chip here.
            const roll = rolls[tab.id]
            const attention = roll === "waiting" || roll === "done" ? roll : null
            return (
              <div
                key={tab.id}
                {...(editing === tab.id ? {} : dnd.props(project.id, tab.id))}
                className={cn(
                  "group/tab flex h-7 shrink-0 items-center gap-1.5 rounded-md pl-2.5 pr-1 text-[13px] transition-colors",
                  active ? "bg-primary/[0.12] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                  dnd.over === tab.id && "ring-2 ring-inset ring-primary/50",
                  dnd.draggingId === tab.id && "opacity-50",
                )}
              >
                {attention && <StatusDot status={attention} />}
                {tab.file && (
                  <IconFile
                    className={cn("h-3.5 w-3.5 shrink-0", dirtyFiles[tab.id] ? "text-warning" : "text-muted-foreground")}
                    aria-label={dirtyFiles[tab.id] ? t("unsaved") : undefined}
                    aria-hidden={dirtyFiles[tab.id] ? undefined : true}
                  />
                )}
                {tab.worktree && (
                  <IconGitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={tab.worktree.branch} />
                )}
                {editing === tab.id ? (
                  <Input
                    autoFocus
                    value={draft}
                    aria-label={t("renameTab")}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commit(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commit(tab.id)
                      if (e.key === "Escape") setEditing(null)
                    }}
                    className="h-5 w-32 px-1 text-[13px]"
                  />
                ) : (
                  <button
                    ref={(el) => {
                      if (el) tabRefs.current.set(tab.id, el)
                      else tabRefs.current.delete(tab.id)
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => showTab(project.id, tab)}
                    onDoubleClick={() => {
                      setDraft(tab.name)
                      setEditing(tab.id)
                    }}
                    onKeyDown={(e) => {
                      // Roving tabindex: ←/→ (Home/End) select the neighbouring tab; F2 renames.
                      const n = shownTabs.length
                      const to =
                        e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n
                          : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null
                      if (e.key === "F2") {
                        e.preventDefault()
                        setDraft(tab.name)
                        setEditing(tab.id)
                      }
                      if (to === null) return
                      e.preventDefault()
                      const next = shownTabs[to]
                      showTab(project.id, next)
                      tabRefs.current.get(next.id)?.focus()
                    }}
                    title={tab.name}
                    className="max-w-40 truncate rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {tab.name}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    guardClose(withHelpers(tabLeafIds(tab)), () => {
                      S().closeTab(project.id, tab.id)
                      if (tab.worktree) onWorktreeClosed(tab.worktree)
                    }, dirtyFiles[tab.id] ? "unsaved" : undefined)
                  }
                  aria-label={t("closeTab")}
                  title={t("closeTab")}
                  className={cn(
                    "rounded p-0.5 text-muted-foreground transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100",
                    active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
                  )}
                >
                  <IconX className="h-3 w-3" aria-hidden />
                </button>
              </div>
            )
          })}
        </div>
        {/* Outside the scrolling tablist, so "+" stays put however many tabs are open — and so
            the list holds tabs alone, which is all a tablist may contain. */}
        <LaunchMenu project={project} isRepo={isRepo} />
        {/* Pane actions keep the far end; everything that makes a tab stays beside the tabs. */}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <PaneActions tab={activeTab} />
        </div>
      </div>
      {trustDialog}
    </div>
  )
}

/** Leave typing in other fields (tab rename, dialogs, ⌘K palette) and open dialogs alone. */
const shortcutsBlocked = (el: HTMLElement | null) =>
  isForeignEditable(el) || !!document.querySelector('[role="dialog"], [role="alertdialog"]')

function Empty({ message, action, onAction, secondary, extra, icon: Icon }: {
  message: string; action: string; onAction: () => void; icon: React.ElementType
  secondary?: { label: string; icon: React.ElementType; onClick: () => void }
  /** More choices after the buttons, e.g. the full "+" menu. */
  extra?: React.ReactNode
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <Icon className="h-8 w-8 text-muted-foreground/60" aria-hidden />
      <p className="text-[13px] text-muted-foreground">{message}</p>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={onAction}>{action}</Button>
        {secondary && (
          <Button size="sm" variant="ghost" onClick={secondary.onClick}>
            <secondary.icon className="h-4 w-4" aria-hidden />
            {secondary.label}
          </Button>
        )}
        {extra}
      </div>
    </div>
  )
}

export function TerminalLayout() {
  const t = useTranslations("Workspaces")
  const { confirm, dialog } = useConfirm()
  const projects = useTerminalStore((s) => s.projects)
  const focusedId = useTerminalStore((s) => s.focusedTerminalId)
  const loaded = useTerminalStore((s) => s.loaded)
  const loadError = useTerminalStore((s) => s.loadError)
  const activeProjectId = useTerminalStore((s) => s.activeProjectId)
  const toolActive = useTabStore((s) => s.activeTabPath === TOOL_PATH)
  const agents = useInstalledAgents()
  // Read by the ⌘⇧T handler, which is bound once per tool visit rather than per probe answer.
  const agentsRef = React.useRef(agents)
  React.useEffect(() => {
    agentsRef.current = agents
  }, [agents])
  const windowFocused = useWindowFocused()
  const home = useHomeDir()
  const boardOpen = useTerminalStore((s) => s.boardOpen)
  const changesPref = useTerminalStore((s) => s.prefs.changesPanel)
  const isMobile = useIsMobile()
  // The panel is a third column: on a phone there is no room for one, and the
  // panes come first.
  const changesOpen = changesPref && !isMobile
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false)
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [schedulesOpen, setSchedulesOpen] = React.useState(false)
  const [taskOpen, setTaskOpen] = React.useState(false)
  // The palette's "New task" can come from outside this tool, before this mounted.
  React.useEffect(() => onOpenTaskSheet(() => setTaskOpen(true)), [])

  const project = projects.find((p) => p.id === activeProjectId) ?? projects[0]
  const activeTab = project?.tabs.find((tab) => tab.id === project.activeTabId) ?? null
  const activeLeaves = React.useMemo(() => (activeTab ? tabLeafIds(activeTab) : []), [activeTab])
  const { git, report: reportChanges } = useGitInfo(toolActive && windowFocused)
  const conflicts = useConflicts(toolActive && windowFocused)
  // A worktree task's PR is its own, so the poll follows the tab's folder, not the project's.
  const gh = usePr(activeTab?.worktree?.path ?? project?.path ?? "", toolActive && windowFocused)

  // Load once on mount (idempotent; a later app-wide listener may have done it already).
  React.useEffect(() => void S().load(), [])

  // Keep visited tabs mounted (hidden) so switching back doesn't reattach; unvisited tabs
  // never spawn — except one with a command waiting to run (a schedule fired), whose shell
  // has to start now, on screen or not.
  const [mounted, setMounted] = React.useState<Set<string>>(() => new Set())
  const owed = useTerminalStore((s) => s.runOnStart)
  const due = projects
    .flatMap((p) => p.tabs)
    .filter((tab) => !mounted.has(tab.id) && (tab.id === activeTab?.id || tabLeafIds(tab).some((id) => id in owed)))
  // (State adjusted during render — React's documented alternative to a sync effect.)
  if (due.length > 0) setMounted(new Set([...mounted, ...due.map((tab) => tab.id)]))

  // Focus always lives in the visible tab: pick its first pane when it's elsewhere (or closed).
  React.useEffect(() => {
    // Plain focus move: no structural change, so a collapsed project stays collapsed.
    if (activeLeaves.length && (!focusedId || !activeLeaves.includes(focusedId)))
      useTerminalStore.setState({ focusedTerminalId: activeLeaves[0] })
  }, [activeLeaves, focusedId])

  // Tell Rust which pane the user is looking at (suppresses its notification and clears waiting).
  // Re-sent when that pane turns waiting, because the user is already looking at it.
  const viewing = toolActive && windowFocused && focusedId && activeLeaves.includes(focusedId) ? focusedId : null
  // Narrow selectors: the layout re-renders when this one pane's state flips, not on
  // every status change or `cd` in any pane.
  const viewingWaiting = useTerminalStore((s) => (viewing ? needsAttention(s.statuses[viewing]) : false))
  React.useEffect(() => {
    terminalSetViewing(viewing).catch(() => {}) // best effort: only affects notifications
  }, [viewing, viewingWaiting])
  React.useEffect(() => () => void terminalSetViewing(null).catch(() => {}), [])

  // Asks only when closing would lose something: a running command, an agent waiting on you,
  // helper panes, or unsaved file edits. An idle pane and a saved file tab just close — a dialog
  // that always says yes is a dialog nobody reads.
  const guardClose = React.useCallback<CloseGuard>(
    async (ids, close, reason) => {
      const kids = useTerminalStore.getState().children
      const helpers = ids.filter((id) => kids[id]).reduce((n, id) => n + kids[id].length, 0)
      const busy = anyBusy(ids)
      const unsaved = reason === "unsaved"
      if (!unsaved && !helpers && !busy) return close()
      const ok = await confirm({
        title: t("closeRunningTitle"),
        description: unsaved ? t("closeUnsavedBody") : helpers ? t("closeWithHelpers") : t("closeRunningBody"),
        confirmLabel: t("close"),
        cancelLabel: t("cancel"),
        destructive: true,
      })
      if (ok) close()
    },
    [confirm, t],
  )
  const guardRef = React.useRef(guardClose)
  React.useEffect(() => {
    guardRef.current = guardClose
  }, [guardClose])

  // ⌘W comes from the macOS menu (it pre-empts the webview), not a keydown.
  React.useEffect(() => {
    let unlisten: (() => void) | undefined
    let gone = false
    onClosePane(({ id }) => {
      if (shortcutsBlocked(document.activeElement as HTMLElement | null)) return
      if (visibleLeaves().includes(id)) guardRef.current(withHelpers([id]), () => S().closeTerminal(id))
    })
      .then((u) => (gone ? u() : (unlisten = u)))
      .catch(() => {})
    return () => {
      gone = true
      unlisten?.()
    }
  }, [])

  // One watcher for held prompts, for as long as the workstation is open.
  React.useEffect(() => startPromptQueue(), [])

  // Capture phase so the shortcut never reaches xterm's textarea.
  React.useEffect(() => {
    if (!toolActive) return
    const onKey = (e: KeyboardEvent) => {
      const action = matchShortcut(e)
      if (!action) return
      if (shortcutsBlocked(e.target as HTMLElement | null)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return // holding ⌘D must not split repeatedly
      const st = S()
      const p = st.projects.find((x) => x.id === st.activeProjectId) ?? st.projects[0]
      const focused = st.focusedTerminalId
      if (typeof action === "object") {
        if ("tab" in action) {
          // Pinned tasks lead on screen, so ⌘1 is the first tab the user sees.
          const shown = p ? pinnedFirst(p.tabs) : []
          const i = p ? tabIndexFor(action.tab, shown.length) : null
          if (p && i !== null) showTab(p.id, shown[i])
        } else if (focused) {
          const ids = visibleLeaves()
          const id = ids.includes(focused) ? neighborPane(paneRects(ids), focused, action.focus) : null
          if (id) st.focusTerminal(id)
        }
        return
      }
      switch (action) {
        case "board":
          st.toggleBoard()
          break
        case "changes":
          st.setPrefs({ changesPanel: !st.prefs.changesPanel })
          break
        case "shortcuts":
          setShortcutsOpen(true)
          break
        case "search":
          setSearchOpen(true)
          break
        case "prompt":
          openPromptBox()
          break
        case "zoomPane":
          if (focused && visibleLeaves().includes(focused)) st.toggleZoom(focused)
          break
        case "splitRow":
        case "splitCol":
          // Only a pane on screen: focus can linger on a hidden project's pane (e.g. zero-tab project).
          if (!focused || !visibleLeaves().includes(focused)) return
          st.split(focused, action === "splitRow" ? "row" : "col")
          break
        case "newTab":
          if (!p) return
          st.newTab(p.id, t("untitledTab", { n: nextTabNumber(p) }))
          break
        case "nextTab":
        case "prevTab": {
          if (!p || p.tabs.length < 2) return
          const shown = pinnedFirst(p.tabs)
          const n = shown.length
          const at = shown.findIndex((x) => x.id === p.activeTabId)
          const next = shown[(at + (action === "nextTab" ? 1 : n - 1) + n) % n]
          showTab(p.id, next)
          break
        }
        case "nextWaiting": {
          const id = nextWaiting(needsYou(st.projects, st.statuses).map((i) => i.terminalId), focused)
          if (!id) return
          st.focusTerminal(id)
          break
        }
        case "agentTab": {
          const agent = preferredAgent(agentsRef.current, st.prefs.lastAgent)
          if (p && agent) startAgent(p.id, agent)
          break
        }
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [toolActive, t])

  const addProject = React.useCallback(async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog")
      const dir = await open({ directory: true })
      if (typeof dir === "string") S().addProject(dir, t("untitledTab", { n: 1 }))
    } catch (e) {
      toast.error(errMsg(e))
    }
  }, [t])
  const openHome = React.useMemo(
    () => (home ? { label: t("openHome"), icon: IconHome, onClick: () => S().addProject(home, t("untitledTab", { n: 1 })) } : undefined),
    [home, t],
  )

  const files = useTerminalStore((s) => s.projectFiles)
  const key = useCipherKey()
  // Commands and layouts can come out of the repo file, so the palette runs them through trust too.
  const { guarded, dialog: trustDialog } = useFileRunGuard(project)
  const projectIsRepo = !!git[project?.path ?? ""]?.branch
  // This project's commands and saved layouts, whether its own or the repo file's.
  const view = React.useMemo(
    () => (project ? projectView(project, files) : { commands: [], workspaces: [], worktree: undefined }),
    [project, files],
  )

  // ⌘K actions while the Terminal is the open tool.
  const paletteGroup = React.useMemo((): PaletteActionGroup | null => {
    if (!toolActive) return null
    const project = () => {
      const st = S()
      return st.projects.find((x) => x.id === st.activeProjectId) ?? st.projects[0]
    }
    const visibleFocus = () => {
      const f = S().focusedTerminalId
      return f && visibleLeaves().includes(f) ? f : null
    }
    const withProject = (fn: (p: TerminalProject) => void) => () => {
      const p = project()
      if (p) fn(p)
    }
    return {
      heading: t("title"),
      actions: [
        { id: "terminal-new-tab", title: t("newTab"), hint: "⌘T", Icon: IconPlus,
          run: withProject((p) => S().newTab(p.id, t("untitledTab", { n: nextTabNumber(p) }))) },
        ...(projectIsRepo
          ? [{ id: "terminal-new-task", title: t("newWorktreeTask"), Icon: IconGitBranch, run: () => setTaskOpen(true) }]
          : []),
        ...agents.map(({ cmd, id }) => ({
          id: `terminal-start-${cmd}`, title: t("startAgent", { agent: agentName(id) }), Icon: IconTerminal2,
          run: withProject((p) => startAgent(p.id, { cmd, id })),
        })),
        { id: "terminal-split-right", title: t("splitRight"), hint: "⌘D", Icon: IconLayoutColumns,
          run: () => { const f = visibleFocus(); if (f) S().split(f, "row") } },
        { id: "terminal-split-down", title: t("splitDown"), hint: "⌘⇧D", Icon: IconLayoutRows,
          run: () => { const f = visibleFocus(); if (f) S().split(f, "col") } },
        { id: "terminal-maximize", title: t("maximizePane"), hint: "⌘⇧↵", Icon: IconArrowsMaximize,
          run: () => { const f = visibleFocus(); if (f) S().toggleZoom(f) } },
        { id: "terminal-next-waiting", title: t("nextWaitingHint"), hint: "⌘J", Icon: IconBell,
          run: () => {
            const st = S()
            const id = nextWaiting(needsYou(st.projects, st.statuses).map((i) => i.terminalId), st.focusedTerminalId)
            if (id) st.focusTerminal(id)
          } },
        { id: "terminal-add-project", title: t("addProject"), Icon: IconFolderPlus, run: () => void addProject() },
        { id: "terminal-settings", title: t("settings"), Icon: IconSettings, run: () => setSettingsOpen(true) },
        { id: "terminal-shortcuts", title: t("shortcutsTitle"), hint: "⌘/", Icon: IconKeyboard, run: () => setShortcutsOpen(true) },
        { id: "terminal-board", title: t("board"), hint: "⌘B", Icon: IconLayoutKanban, run: () => S().toggleBoard() },
        { id: "terminal-changes", title: t("changesPanel"), hint: "⌘⇧G", Icon: IconFolderCode,
          run: () => S().setPrefs({ changesPanel: !S().prefs.changesPanel }) },
        { id: "terminal-prompt", title: t("promptTitle"), hint: "⌘⇧P", Icon: IconTerminal2, run: () => openPromptBox() },
        { id: "terminal-schedules", title: t("schedules"), Icon: IconRefresh, run: () => setSchedulesOpen(true) },
        ...view.commands.map((c, i) => ({
          id: `terminal-command-${i}`, title: c.name, keywords: [t("projectCommands"), c.command], Icon: IconTerminal2,
          run: withProject((p) => guarded(() => S().newTab(p.id, c.name, { run: c.command }))),
        })),
        ...view.workspaces.map((w, i) => ({
          id: `terminal-layout-${i}`, title: w.name, keywords: [t("savedLayouts")], Icon: IconLayoutColumns,
          run: withProject((p) => guarded(() => void openWorkspace(p, w, key, t), needsTrust(w))),
        })),
      ],
    }
  }, [toolActive, t, addProject, agents, projectIsRepo, view, guarded, key])
  usePaletteActions("terminal", paletteGroup)

  const removeProject = React.useCallback(
    async (p: TerminalProject) => {
      const ok = await confirm({
        title: t("removeProject"),
        description: t("removeProjectBody", { name: p.name }),
        confirmLabel: t("removeProject"),
        cancelLabel: t("cancel"),
        destructive: true,
      })
      if (ok) S().removeProject(p.id)
    },
    [confirm, t],
  )

  // The status bar follows the tab on screen: a worktree task's branch and diff are its own.
  const info = git[activeTab?.worktree?.path ?? project?.path ?? ""]
  // Closing a worktree tab: offer to delete its checkout (the branch always stays).
  const offerRemoveWorktree = React.useCallback(
    async (wt: Worktree) => {
      const teardown = view.worktree?.teardown
      const ok = await confirm({
        title: t("removeWorktreeTitle", { branch: wt.branch }),
        description: teardown ? `${t("removeWorktreeBody")} ${t("removeWorktreeTeardown", { command: teardown })}` : t("removeWorktreeBody"),
        confirmLabel: t("removeWorktree"),
        cancelLabel: t("keepWorktree"),
        destructive: true,
      })
      if (!ok) return
      const remove = () => terminalWorktreeRemove(wt.path).catch((e) => toast.error(errMsg(e)))
      if (!teardown) return void remove()
      // The project file's command, so it waits on trust; a teardown that fails keeps
      // the worktree, because its leftovers are the reason it was asked for.
      guarded(() => {
        void (async () => {
          try {
            const r = await terminalWorktreeTeardown(wt.path, teardown)
            if (r.timedOut) return toast.error(t("teardownTimedOut"), { description: r.tail || undefined })
            if (r.code !== 0) return toast.error(t("teardownFailed", { code: r.code }), { description: r.tail || undefined })
          } catch (e) {
            return toast.error(errMsg(e))
          }
          await remove()
        })()
      })
    },
    [confirm, t, view, guarded],
  )
  const lastAgent = useTerminalStore((s) => s.prefs.lastAgent)
  const emptyAgent = preferredAgent(agents, lastAgent)
  // Status bar follows the focused pane's directory (OSC 7); the project folder until the shell reports one.
  const focusedCwd = useTerminalStore((s) => (focusedId ? s.cwds[focusedId] : undefined))
  const shownPath = (focusedId && activeLeaves.includes(focusedId) && focusedCwd) || project?.path || ""

  return (
    <CloseGuardContext.Provider value={guardClose}>
    {/* No primaryAction: "Add project" lives in the sidebar footer, beside Search and Schedules,
        and in ⌘K. A second copy in the header said the same thing twice. */}
    <ToolSidebarLayout
      toolId="workspaces"
      icon={IconTerminal2}
      title={t("title")}
      sidebar={
        <TerminalSidebar
          git={git}
          conflicts={conflicts}
          onAddProject={addProject}
          onRemoveProject={removeProject}
          onSearch={() => setSearchOpen(true)}
          onPrompt={() => openPromptBox()}
          onSchedules={project ? () => setSchedulesOpen(true) : undefined}
        />
      }
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        {!project && loadError ? (
          // Nothing is saved until a load succeeds, so a project added now would not stick.
          <Empty icon={IconTerminal2} message={`${t("loadFailed")} ${loadError}`} action={t("retry")} onAction={() => void S().load()} />
        ) : !project && !loaded ? (
          <p className="flex flex-1 items-center justify-center text-[13px] text-muted-foreground">{t("fileLoading")}</p>
        ) : !project ? (
          <Empty icon={IconTerminal2} message={t("noProjects")} action={t("addProject")} onAction={addProject} secondary={openHome} />
        ) : (
          <>
            {project.tabs.length > 0 && (
              <TabBar project={project} isRepo={!!info?.branch} gh={gh} onWorktreeClosed={offerRemoveWorktree} />
            )}
            <ResizablePanelGroup direction="horizontal" className="min-h-0 flex-1">
            <ResizablePanel id="panes" order={1} minSize={35} className="relative min-w-0">
              {/* Over the panes, which stay mounted underneath. */}
              {boardOpen && (
                <div className="absolute inset-0 z-30">
                  <AgentBoard />
                </div>
              )}
              {project.tabs.length === 0 && (
                <div className="absolute inset-0 flex">
                  <Empty
                    icon={IconTerminal2}
                    message={t("noTabs")}
                    action={t("newTab")}
                    onAction={() => S().newTab(project.id, t("untitledTab", { n: nextTabNumber(project) }))}
                    // The tab bar (and its "+" menu) is hidden with no tabs, so its choices live here:
                    // the agent most likely wanted, then everything else.
                    secondary={emptyAgent ? {
                      label: t("startAgent", { agent: agentName(emptyAgent.id) }),
                      icon: IconTerminal2,
                      onClick: () => startAgent(project.id, emptyAgent),
                    } : undefined}
                    extra={<LaunchMenu project={project} isRepo={!!info?.branch} />}
                  />
                </div>
              )}
              {projects.flatMap((p) =>
                p.tabs
                  .filter((tab) => mounted.has(tab.id) || tab.id === activeTab?.id)
                  .map((tab) => {
                    const shown = tab.id === activeTab?.id
                    return (
                      <div key={tab.id} className={cn("absolute inset-0", !shown && "hidden")}>
                        {tab.file ? (
                          <FileTab
                            path={tab.file}
                            tabId={tab.id}
                            repo={p.path}
                            startInDiff={!!tab.diff}
                            line={tab.line}
                            paneId={anyVisiblePane(p)}
                          />
                        ) : (
                          <SplitView
                            node={tab.layout}
                            path={[]}
                            ctx={{ tab, cwd: tab.worktree?.path ?? p.path, projectName: p.name, projectId: p.id, visible: shown && toolActive && !boardOpen }}
                          />
                        )}
                      </div>
                    )
                  }),
              )}
            </ResizablePanel>
            {changesOpen && (
              <>
                <ResizableHandle />
                <ResizablePanel id="changes" order={2} defaultSize={26} minSize={16} maxSize={50} className="min-w-0">
                  <ChangesPanel
                    project={project}
                    visible={toolActive && windowFocused}
                    pr={gh?.pr ?? null}
                    activeFile={activeTab?.file}
                    onChanges={reportChanges}
                    onClose={() => S().setPrefs({ changesPanel: false })}
                  />
                </ResizablePanel>
              </>
            )}
            </ResizablePanelGroup>
            <div className="flex h-7 shrink-0 items-center gap-3 border-t border-border px-3 text-[12px] text-muted-foreground">
              {info?.branch && (
                <span className="flex min-w-0 shrink-0 items-center gap-1">
                  <IconGitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate font-mono">{info.branch}</span>
                </span>
              )}
              <span className="min-w-0 truncate" title={shownPath}>{tildify(shownPath, home)}</span>
              <span className="ml-auto flex shrink-0 items-center gap-3">
                {info?.changed != null && info.changed > 0 && (
                  <span className="tabular-nums">{t("changedFiles", { count: info.changed })}</span>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label={t("settings")}
                  title={t("settings")}
                  className="rounded p-0.5 hover:bg-foreground/[0.06] hover:text-foreground"
                >
                  <IconSettings className="h-3.5 w-3.5" aria-hidden />
                </button>
              </span>
            </div>
          </>
        )}
      </div>
      {dialog}
      {settingsOpen && <TerminalSettings open onOpenChange={setSettingsOpen} />}
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      {/* Mounted only while open, so its clock and its query start fresh each time. */}
      {searchOpen && (
        <SearchDialog
          folder={activeTab?.worktree?.path ?? project?.path ?? ""}
          projectId={project?.id ?? null}
          open
          onOpenChange={setSearchOpen}
        />
      )}
      {schedulesOpen && project && <SchedulesDialog project={project} open onOpenChange={setSchedulesOpen} />}
      {project && <TaskDialog project={project} open={taskOpen} onOpenChange={setTaskOpen} isRepo={projectIsRepo} />}
      {trustDialog}
    </ToolSidebarLayout>
    </CloseGuardContext.Provider>
  )
}
