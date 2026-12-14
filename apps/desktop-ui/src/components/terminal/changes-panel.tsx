"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { toast } from "sonner"
import {
  IconArrowBackUp, IconChevronRight, IconExternalLink, IconFileDiff, IconFiles, IconFold, IconFoldDown, IconGitBranch,
  IconGitCommit, IconGitPullRequest, IconHistory, IconMinus, IconPlus, IconRefresh, IconRobot, IconSparkles, IconX,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useConfirm } from "@/components/confirm-dialog"
import { Lines } from "./lines"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useTerminalStore, type TerminalProject } from "@/store/terminal-store"
import { tabLeafIds } from "@/lib/terminal/layout"
import { allDirPaths, buildChangesTree, statusKind, statusLetter, type TreeNode } from "@/lib/terminal/changes-tree"
import { ago, singleFlight } from "@/lib/terminal/util"
import { typeInShell } from "@/lib/terminal/shell-pane"
import { askAboutDiff } from "@/lib/terminal/ask-agent"
import { openPromptBox } from "@/lib/terminal/prompt-open"
import { openExternal } from "@/lib/desktop/external-links"
import {
  terminalCheckpointPreview, terminalCheckpointRestore, terminalCheckpoints, terminalCheckpointTooBig,
  terminalGitBranches, terminalGitChanges, terminalGitCommit, terminalGitCommits, terminalGitDiscard,
  terminalGitStage, terminalGitUnstage, terminalOpenPath,
  type GitChanges, type GitCommit, type GitFile, type PullRequest,
} from "@/lib/desktop/terminal-bridge"
import { cn } from "@/lib/utils"
import { FilesPanel } from "./files-panel"
import { ActivityPanel } from "./activity-panel"

const POLL_MS = 5000
const COMMIT_COUNT = 50
const TABS = [
  { key: "files", label: "filesTab", Icon: IconFiles },
  { key: "changes", label: "changesTab", Icon: IconFileDiff },
  { key: "commits", label: "commitsTab", Icon: IconGitCommit },
  { key: "activity", label: "activityTab", Icon: IconRobot },
  // Last, and only while the workspace has a PR: its label is the number, like the reference app.
  { key: "pr", label: "prTab", Icon: IconGitPullRequest },
] as const
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const S = () => useTerminalStore.getState()

const LETTER_CLASS: Record<ReturnType<typeof statusKind>, string> = {
  added: "text-success",
  deleted: "text-destructive",
  renamed: "text-primary",
  conflict: "text-warning",
  modified: "text-muted-foreground",
}

function StatusLetter({ status }: { status: string }) {
  const t = useTranslations("Workspaces")
  const kind = statusKind(status)
  const label = t(
    kind === "added" ? (status === "??" ? "statusUntracked" : "statusAdded")
      : kind === "deleted" ? "statusDeleted"
        : kind === "renamed" ? "statusRenamed"
          : kind === "conflict" ? "statusConflict" : "statusModified",
  )
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn("w-3 shrink-0 text-center font-mono text-[11px] leading-none", LETTER_CLASS[kind])}
    >
      {statusLetter(status)}
    </span>
  )
}

/** A row's stage/unstage/discard button; hidden until the row is hovered or focused. */
function RowAction({ label, icon: Icon, onClick }: { label: string; icon: React.ElementType; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation() // the row itself opens the file
        onClick()
      }}
      className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

/** One tree row. Folders toggle, files open in a tab and carry the git actions. */
const Row = React.memo(function Row({ node, depth, open, onToggle, onOpen, onAct }: {
  node: TreeNode; depth: number; open: boolean
  onToggle: (path: string) => void
  onOpen: (path: string, external: boolean) => void
  onAct: (file: GitFile, kind: "stage" | "unstage" | "discard") => void
}) {
  const t = useTranslations("Workspaces")
  const isDir = node.kind === "dir"
  const label = node.kind === "file" && node.file.renamedFrom
    ? `${node.file.renamedFrom} → ${node.path}`
    : node.path
  return (
    <div
      role="treeitem"
      aria-selected={false}
      aria-expanded={isDir ? open : undefined}
      aria-level={depth + 1}
      className="group/row flex h-7 cursor-pointer items-center gap-1.5 rounded-md pr-1.5 text-[13px] transition-colors hover:bg-foreground/[0.05]"
      style={{ paddingLeft: depth * 12 + 6 }}
      tabIndex={0}
      onClick={(e) => (isDir ? onToggle(node.path) : onOpen(node.path, e.metaKey || e.altKey))}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        if (isDir) onToggle(node.path)
        else onOpen(node.path, e.metaKey || e.altKey)
      }}
      title={isDir ? node.path : label}
    >
      {isDir ? (
        <IconChevronRight className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
      ) : (
        <StatusLetter status={node.file.status} />
      )}
      <span className={cn("min-w-0 flex-1 truncate", isDir ? "text-muted-foreground" : "text-foreground")}>
        {node.name}
      </span>
      {node.kind === "file" && node.file.staged && (
        <span className="shrink-0 rounded bg-primary/[0.12] px-1 text-[10px] leading-4 text-muted-foreground">{t("staged")}</span>
      )}
      {node.kind === "file" ? <Lines added={node.file.added} deleted={node.file.deleted} /> : !open && <Lines added={node.added} deleted={node.deleted} />}
      {node.kind === "file" && (
        <span className="flex shrink-0 items-center">
          <RowAction
            label={t("commentToAgent")}
            icon={IconSparkles}
            // The file, not its diff: nothing here produces a unified diff, and the
            // agent can read the working tree itself.
            onClick={() => openPromptBox({ text: askAboutDiff({ path: node.path }) })}
          />
          <RowAction label={t("discardFile")} icon={IconArrowBackUp} onClick={() => onAct(node.file, "discard")} />
          <RowAction
            label={node.file.staged ? t("unstage") : t("stage")}
            icon={node.file.staged ? IconMinus : IconPlus}
            onClick={() => onAct(node.file, node.file.staged ? "unstage" : "stage")}
          />
        </span>
      )}
    </div>
  )
})

function Tree({ nodes, depth, collapsed, onToggle, onOpen, onAct }: {
  nodes: TreeNode[]; depth: number; collapsed: Set<string>
  onToggle: (path: string) => void
  onOpen: (path: string, external: boolean) => void
  onAct: (file: GitFile, kind: "stage" | "unstage" | "discard") => void
}) {
  return (
    <>
      {nodes.map((node) => {
        const open = node.kind === "dir" && !collapsed.has(node.path)
        return (
          <React.Fragment key={node.path}>
            <Row node={node} depth={depth} open={open} onToggle={onToggle} onOpen={onOpen} onAct={onAct} />
            {node.kind === "dir" && open && (
              <Tree nodes={node.children} depth={depth + 1} collapsed={collapsed} onToggle={onToggle} onOpen={onOpen} onAct={onAct} />
            )}
          </React.Fragment>
        )
      })}
    </>
  )
}

/** Ticking clock for the commit list's relative times; idle while it is hidden. */
function useNow(active: boolean) {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return
    const h = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(h)
  }, [active])
  return now
}

/**
 * Changes + commits of a project's repo; polled while the panel is on screen. The change
 * list always (its count labels the Changes tab); log and branches only with `detail`,
 * while the Changes or Commits tab is the one showing.
 */
function useGit(path: string, visible: boolean, detail: boolean) {
  const [changes, setChanges] = React.useState<GitChanges | null>(null)
  // null until the first read: "no commits" is an answer, not a loading state.
  const [commits, setCommits] = React.useState<GitCommit[] | null>(null)
  const [branches, setBranches] = React.useState<string[]>([])
  const [branch, setBranch] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const run = React.useMemo(() => singleFlight<string>(), [])

  // State is only ever set from a callback, never in this function's own body:
  // an effect that calls it must not setState synchronously.
  const refresh = React.useCallback(
    () =>
      Promise.all([
        run("changes", () => terminalGitChanges(path)),
        detail ? run("commits", () => terminalGitCommits(path, COMMIT_COUNT)) : undefined,
        detail ? run("branches", () => terminalGitBranches(path)) : undefined,
      ]).then(
        ([c, log, br]) => {
          // `undefined` = that read's previous call is still in flight; keep what we have.
          if (c) setChanges(c)
          if (log) setCommits(log)
          if (br) {
            setBranches(br.all)
            setBranch(br.current)
          }
          setError(null)
        },
        (e: unknown) => {
          // The usual cause is "not a git repository" — a plain message, not a toast.
          setError(errMsg(e))
          setChanges(null)
        },
      ),
    [path, run, detail],
  )

  React.useEffect(() => {
    if (!visible) return
    void refresh()
    const h = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(h)
  }, [visible, refresh])

  return { changes, commits, branch, branches, error, refresh }
}

/** Commit what is staged. Clears only once git accepted the message. */
function CommitBox({ path, staged, onCommitted }: { path: string; staged: number; onCommitted: () => void }) {
  const t = useTranslations("Workspaces")
  const [message, setMessage] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  const commit = async () => {
    if (!message.trim() || busy) return
    setBusy(true)
    try {
      const sha = await terminalGitCommit(path, message)
      // The text stays put on failure, so a rejected commit (hook, identity) loses nothing.
      setMessage("")
      toast.success(t("committed", { sha }))
      onCommitted()
    } catch (e) {
      toast.error(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shrink-0 border-t border-border p-2">
      <Textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault()
            void commit()
          }
        }}
        aria-label={t("commitMessage")}
        placeholder={t("commitMessage")}
        rows={2}
        className="min-h-0 resize-none text-[13px]"
      />
      <Button
        size="sm"
        className="mt-1.5 w-full"
        disabled={busy || !message.trim() || staged === 0}
        onClick={() => void commit()}
        title={staged === 0 ? t("nothingStaged") : undefined}
      >
        {t("commitStaged", { count: staged })}
      </Button>
    </div>
  )
}

/** What `gh` knows about the workspace's PR. Read-only: merging lives in the top bar, which
 *  types the command into a pane. */
function PrPanel({ pr }: { pr: PullRequest }) {
  const t = useTranslations("Workspaces")
  const { passed, failed, pending } = pr.checks
  const state = pr.state === "OPEN" ? t("prOpen") : pr.state === "MERGED" ? t("prMerged") : t("prClosed")
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-[13px]">
      <p className="font-medium text-foreground">{pr.title}</p>
      <p className="mt-1 flex items-center gap-2 text-[12px] text-muted-foreground">
        <span className="tabular-nums">#{pr.number}</span>
        <span>·</span>
        <span>{state}</span>
      </p>
      {passed + failed + pending > 0 && (
        <p className={cn("mt-2 text-[12px]", failed > 0 ? "text-destructive" : "text-muted-foreground")}>
          {t("prChecks", { passed, failed, pending })}
        </p>
      )}
      {pr.state === "OPEN" && pr.mergeable === "CONFLICTING" && (
        <p className="mt-2 text-[12px] text-warning">{t("prConflicting")}</p>
      )}
      {/* `gh` gives the PR's own page; anything else is not a link we opened. */}
      {pr.url.startsWith("https://") && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 h-7 gap-1.5 text-[12px]"
          onClick={() => void openExternal(pr.url).catch((e) => toast.error(errMsg(e)))}
        >
          <IconExternalLink className="h-3.5 w-3.5" aria-hidden />
          {t("prOpenPage")}
        </Button>
      )}
    </div>
  )
}

export function ChangesPanel({ project, visible, pr, activeFile, onChanges, onClose }: {
  project: TerminalProject
  /** False while the tool is in the background: stops the poll. */
  visible: boolean
  /** The workspace's pull request, polled by the layout; null when there is none to show. */
  pr: PullRequest | null
  /** Absolute path of the open file tab, so the Files tree can follow it. */
  activeFile?: string
  /** Each read of the folder's changes, and null once the panel stops reading, so the sidebar can skip its own. */
  onChanges?: (path: string, changes: GitChanges | null) => void
  onClose: () => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const editor = useTerminalStore((s) => s.prefs.editor)
  const focusedId = useTerminalStore((s) => s.focusedTerminalId)
  const [picked, setTab] = React.useState<(typeof TABS)[number]["key"]>("files")
  // The PR tab disappears when the workspace has no PR (branch switched, PR merged and pruned).
  const tab = picked === "pr" && !pr ? "files" : picked
  const now = useNow(tab === "commits")
  // Folders start open — a changed-file list the user has to unfold is a list
  // they can't read — so only the ones they collapsed are tracked.
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set())
  const { changes, commits, branch, branches, error, refresh } = useGit(
    project.path,
    visible,
    tab === "changes" || tab === "commits",
  )
  React.useEffect(() => {
    if (!changes || !onChanges) return
    onChanges(project.path, changes)
    return () => onChanges(project.path, null)
  }, [changes, onChanges, project.path])
  // Only the button spins: a background poll that flickered the icon every five
  // seconds would read as something going wrong.
  const [spinning, setSpinning] = React.useState(false)

  const { confirm, dialog } = useConfirm()
  // Two trees, because staging is the one thing you do to a changed file and the
  // index is what the next commit will hold.
  const staged = React.useMemo(() => (changes?.files ?? []).filter((f) => f.staged), [changes])
  const unstaged = React.useMemo(() => (changes?.files ?? []).filter((f) => !f.staged), [changes])
  const stagedTree = React.useMemo(() => buildChangesTree(staged), [staged])
  const unstagedTree = React.useMemo(() => buildChangesTree(unstaged), [unstaged])
  // One collapse set across both sections: the same folder reads the same in each.
  const dirPaths = React.useMemo(
    () => [...new Set([...allDirPaths(stagedTree), ...allDirPaths(unstagedTree)])],
    [stagedTree, unstagedTree],
  )

  const act = React.useCallback(
    async (file: GitFile, kind: "stage" | "unstage" | "discard") => {
      try {
        if (kind === "stage") await terminalGitStage(project.path, [file.path])
        else if (kind === "unstage") await terminalGitUnstage(project.path, [file.path])
        else {
          const ok = await confirm({
            title: t("discardFile"),
            description: t(file.status === "??" ? "discardUntrackedBody" : "discardBody", { file: file.path }),
            confirmLabel: t("discardFile"),
            cancelLabel: t("cancel"),
            destructive: true,
          })
          if (!ok) return
          await terminalGitDiscard(project.path, file.path, file.status === "??")
        }
        await refresh()
      } catch (e) {
        toast.error(errMsg(e))
      }
    },
    [project.path, confirm, t, refresh],
  )

  // One git call for a whole section: twenty files an agent touched should not take twenty clicks.
  const actAll = async (files: GitFile[], kind: "stage" | "unstage") => {
    try {
      const paths = files.map((f) => f.path)
      await (kind === "stage" ? terminalGitStage(project.path, paths) : terminalGitUnstage(project.path, paths))
      await refresh()
    } catch (e) {
      toast.error(errMsg(e))
    }
  }

  const toggle = React.useCallback((path: string) => {
    setCollapsed((c) => {
      const next = new Set(c)
      if (!next.delete(path)) next.add(path)
      return next
    })
  }, [])
  const allOpen = dirPaths.length > 0 && collapsed.size === 0

  // Opening a file goes through a pane, which is what resolves and launches the
  // editor; with no pane in the project the rows are plain text.
  const leaves = React.useMemo(() => {
    const open = project.tabs.find((x) => x.id === project.activeTabId) ?? project.tabs[0]
    return open ? tabLeafIds(open) : []
  }, [project])
  const paneId = focusedId && leaves.includes(focusedId) ? focusedId : leaves[0] ?? null
  // Checkpoints belong to agent panes, so Undo looks past a focused shell split.
  const agents = useTerminalStore((s) => s.agents)
  const agentPane = paneId && agents[paneId] ? paneId : leaves.find((id) => agents[id]) ?? paneId

  // A plain click opens the file in a tab; ⌘ (or ⌥) sends it to the external editor,
  // which needs a pane — that is the command that owns the system opener.
  const openAbs = React.useCallback(
    (abs: string, external: boolean, diff = false) => {
      if (!external) return S().openFile(project.id, abs, diff)
      if (paneId) terminalOpenPath(paneId, abs, undefined, undefined, editor).catch((e) => toast.error(errMsg(e)))
    },
    [project.id, paneId, editor],
  )
  // A changed file opens on its diff: that is what the user clicked it to see.
  const openFile = React.useCallback(
    (rel: string, external: boolean) => openAbs(`${project.path}/${rel}`, external, true),
    [openAbs, project.path],
  )
  // The file tree follows the tab: a worktree task browses its own checkout.
  const filesRoot = (project.tabs.find((x) => x.id === project.activeTabId) ?? project.tabs[0])?.worktree?.path ?? project.path

  // Undo of an agent's last turn: the checkpoints are per pane, so the panel undoes
  // the turn of the pane it is showing. Read on click — a poll would snapshot the
  // worktree every five seconds for a button nobody pressed.
  const [undoing, setUndoing] = React.useState(false)
  const undoTurn = React.useCallback(async () => {
    if (!agentPane) return
    setUndoing(true)
    try {
      const [last] = await terminalCheckpoints(project.path, agentPane)
      if (!last) {
        // No undo for two very different reasons; saying which is the difference
        // between "nothing happened yet" and "this folder never gets one".
        toast.error((await terminalCheckpointTooBig(agentPane).catch(() => false)) ? t("checkpointTooBig") : t("noCheckpoint"))
        return
      }
      const p = await terminalCheckpointPreview(project.path, agentPane, last.name)
      const ok = await confirm({
        title: t("undoTurn"),
        description: t("undoTurnBody", { changed: p.changed.length, deleted: p.deleted.length }),
        confirmLabel: t("undoTurn"),
        cancelLabel: t("cancel"),
        destructive: true,
      })
      if (!ok) return
      await terminalCheckpointRestore(project.path, agentPane, last.name)
      await refresh()
    } catch (e) {
      toast.error(errMsg(e))
    } finally {
      setUndoing(false)
    }
  }, [agentPane, project.path, confirm, t, refresh])

  /** Types `git switch <branch>` into a shell pane (never an agent's prompt), without running it. */
  const typeSwitch = (branch: string) => typeInShell(leaves, `git switch ${branch}`)

  const count = changes?.files.length ?? 0

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border" aria-label={t("changesPanel")}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <div role="tablist" aria-label={t("changesPanel")} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {TABS.filter(({ key }) => key !== "pr" || pr).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              title={key === "pr" ? t(label) : undefined}
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors",
                tab === key ? "bg-primary/[0.12] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {key === "pr" && pr ? <span className="tabular-nums">#{pr.number}</span> : t(label)}
              {key === "changes" && count > 0 && <span className="tabular-nums text-muted-foreground">{count}</span>}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={onClose} aria-label={t("hideChanges")} title={t("hideChanges")}>
          <IconX className="h-4 w-4" />
        </Button>
      </div>

      {tab === "files" ? (
        <FilesPanel key={filesRoot} root={filesRoot} visible={visible} activeFile={activeFile} onOpen={openAbs} />
      ) : tab === "activity" ? (
        <ActivityPanel projectId={project.id} tabId={project.activeTabId ?? undefined} visible={visible} />
      ) : tab === "pr" && pr ? (
        <PrPanel pr={pr} />
      ) : (
        <>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 min-w-0 gap-1.5 px-1.5" disabled={!branches.length}>
              <IconGitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate font-mono text-[12px]">{branch ?? project.name}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">{t("switchBranchHint")}</DropdownMenuLabel>
            {branches.map((b) => (
              <DropdownMenuItem key={b} onSelect={() => typeSwitch(b)} className="font-mono text-[12px]">
                {b}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={!agentPane || undoing}
            onClick={() => void undoTurn()}
            aria-label={t("undoTurn")}
            title={t("undoTurn")}
          >
            <IconHistory className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={!dirPaths.length}
            onClick={() => setCollapsed(allOpen ? new Set(dirPaths) : new Set())}
            aria-label={allOpen ? t("collapseAll") : t("expandAll")}
            title={allOpen ? t("collapseAll") : t("expandAll")}
          >
            {allOpen ? <IconFold className="h-4 w-4" /> : <IconFoldDown className="h-4 w-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => {
              setSpinning(true)
              void refresh().finally(() => setSpinning(false))
            }}
            aria-label={t("refresh")}
            title={t("refresh")}
          >
            <IconRefresh className={cn("h-4 w-4", spinning && "animate-spin")} />
          </Button>
        </span>
      </div>


      {error ? (
        // Only git's own "not a git repository" means that; a lock file or a timeout says what it is.
        <p className="p-4 text-[13px] text-muted-foreground">{/not a git repository/i.test(error) ? t("notARepo") : error}</p>
      ) : tab === "changes" ? (
        <>
          <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border px-2.5 text-[12px] text-muted-foreground">
            <span className="min-w-0 truncate">{t("changedFiles", { count })}</span>
            <span className="ml-auto">
              <Lines added={changes?.added ?? 0} deleted={changes?.deleted ?? 0} />
            </span>
          </div>
          <div role="tree" aria-label={t("changesTab")} className="min-h-0 flex-1 overflow-y-auto p-1">
            {changes === null ? (
              <p className="p-3 text-[13px] text-muted-foreground">{t("fileLoading")}</p>
            ) : count === 0 ? (
              <p className="p-3 text-[13px] text-muted-foreground">{t("noChanges")}</p>
            ) : (
              <>
                {[
                  { key: "staged", nodes: stagedTree, files: staged },
                  { key: "unstaged", nodes: unstagedTree, files: unstaged },
                ].map(({ key, nodes, files }) => files.length > 0 && (
                  <React.Fragment key={key}>
                    <div className="flex items-center gap-2 px-2 pb-0.5 pt-1.5">
                      <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-muted-foreground">
                        {t(key === "staged" ? "stagedSection" : "unstagedSection", { count: files.length })}
                      </p>
                      <button
                        type="button"
                        onClick={() => void actAll(files, key === "staged" ? "unstage" : "stage")}
                        className="shrink-0 rounded px-1 text-[11px] text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                      >
                        {t(key === "staged" ? "unstageAll" : "stageAll")}
                      </button>
                    </div>
                    <Tree nodes={nodes} depth={0} collapsed={collapsed} onToggle={toggle} onOpen={openFile} onAct={act} />
                  </React.Fragment>
                ))}
                {!!changes?.truncated && (
                  <p className="px-2.5 py-1.5 text-[12px] text-muted-foreground">{t("moreFiles", { count: changes.truncated })}</p>
                )}
              </>
            )}
          </div>
          {count > 0 && <CommitBox path={project.path} staged={staged.length} onCommitted={() => void refresh()} />}
        </>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto p-1">
          {commits === null ? (
            <p className="p-3 text-[13px] text-muted-foreground">{t("fileLoading")}</p>
          ) : commits.length === 0 ? (
            <p className="p-3 text-[13px] text-muted-foreground">{t("noCommits")}</p>
          ) : (
            commits.map((c) => (
              <li key={c.sha} className="flex items-start gap-1.5 rounded-md px-1.5 py-1.5 text-[13px]">
                <IconGitCommit className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate" title={c.subject}>{c.subject}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    <span className="font-mono">{c.short}</span> · {c.author} · {ago(c.unix * 1000, now, locale)}
                  </span>
                </span>
              </li>
            ))
          )}
        </ul>
      )}
        </>
      )}
      {dialog}
    </aside>
  )
}
