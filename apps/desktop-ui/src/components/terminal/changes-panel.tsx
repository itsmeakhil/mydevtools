"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { toast } from "sonner"
import {
  IconChevronRight, IconFileDiff, IconFiles, IconFold, IconFoldDown, IconGitBranch, IconGitCommit, IconRefresh, IconX,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useTerminalStore, type TerminalProject } from "@/store/terminal-store"
import { leafIds } from "@/lib/terminal/layout"
import { allDirPaths, buildChangesTree, statusKind, statusLetter, type TreeNode } from "@/lib/terminal/changes-tree"
import { ago, encodeInput, singleFlight } from "@/lib/terminal/util"
import {
  terminalGitBranches, terminalGitChanges, terminalGitCommits, terminalOpenPath, terminalWrite,
  type GitChanges, type GitCommit,
} from "@/lib/desktop/terminal-bridge"
import { cn } from "@/lib/utils"
import { FilesPanel } from "./files-panel"

const POLL_MS = 5000
const COMMIT_COUNT = 50
const TABS = [
  { key: "files", label: "filesTab", Icon: IconFiles },
  { key: "changes", label: "changesTab", Icon: IconFileDiff },
  { key: "commits", label: "commitsTab", Icon: IconGitCommit },
] as const
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** `+12` / `−3`, hidden when zero so a rename or a binary file stays quiet. */
function Lines({ added, deleted }: { added: number; deleted: number }) {
  const t = useTranslations("Workspaces")
  if (!added && !deleted) return null
  return (
    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
      {added > 0 && <span className="text-success" aria-label={t("linesAdded", { count: added })}>+{added}</span>}
      {deleted > 0 && <span className="text-destructive" aria-label={t("linesDeleted", { count: deleted })}>−{deleted}</span>}
    </span>
  )
}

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

/** One tree row. Folders toggle, files open in the editor set in settings. */
const Row = React.memo(function Row({ node, depth, open, onToggle, onOpen }: {
  node: TreeNode; depth: number; open: boolean
  onToggle: (path: string) => void
  onOpen: ((path: string) => void) | null
}) {
  const t = useTranslations("Workspaces")
  const isDir = node.kind === "dir"
  const interactive = isDir || !!onOpen
  const label = node.kind === "file" && node.file.renamedFrom
    ? `${node.file.renamedFrom} → ${node.path}`
    : node.path
  return (
    <div
      role="treeitem"
      aria-expanded={isDir ? open : undefined}
      aria-level={depth + 1}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md pr-1.5 text-[13px] transition-colors",
        interactive && "cursor-pointer hover:bg-foreground/[0.05]",
      )}
      style={{ paddingLeft: depth * 12 + 6 }}
      {...(interactive
        ? {
          tabIndex: 0,
          onClick: () => (isDir ? onToggle(node.path) : onOpen?.(node.path)),
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key !== "Enter" && e.key !== " ") return
            e.preventDefault()
            if (isDir) onToggle(node.path)
            else onOpen?.(node.path)
          },
        }
        : {})}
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
    </div>
  )
})

function Tree({ nodes, depth, collapsed, onToggle, onOpen }: {
  nodes: TreeNode[]; depth: number; collapsed: Set<string>
  onToggle: (path: string) => void
  onOpen: ((path: string) => void) | null
}) {
  return (
    <>
      {nodes.map((node) => {
        const open = node.kind === "dir" && !collapsed.has(node.path)
        return (
          <React.Fragment key={node.path}>
            <Row node={node} depth={depth} open={open} onToggle={onToggle} onOpen={onOpen} />
            {node.kind === "dir" && open && (
              <Tree nodes={node.children} depth={depth + 1} collapsed={collapsed} onToggle={onToggle} onOpen={onOpen} />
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

/** Changes + commits of a project's repo; polled while the panel is on screen. */
function useGit(path: string, visible: boolean) {
  const [changes, setChanges] = React.useState<GitChanges | null>(null)
  const [commits, setCommits] = React.useState<GitCommit[]>([])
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
        run("commits", () => terminalGitCommits(path, COMMIT_COUNT)),
        run("branches", () => terminalGitBranches(path)),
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
    [path, run],
  )

  React.useEffect(() => {
    if (!visible) return
    void refresh()
    const h = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(h)
  }, [visible, refresh])

  return { changes, commits, branch, branches, error, refresh }
}

export function ChangesPanel({ project, visible, onClose }: {
  project: TerminalProject
  /** False while the tool is in the background: stops the poll. */
  visible: boolean
  onClose: () => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const editor = useTerminalStore((s) => s.prefs.editor)
  const focusedId = useTerminalStore((s) => s.focusedTerminalId)
  const [tab, setTab] = React.useState<"files" | "changes" | "commits">("files")
  const now = useNow(tab === "commits")
  // Folders start open — a changed-file list the user has to unfold is a list
  // they can't read — so only the ones they collapsed are tracked.
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set())
  const { changes, commits, branch, branches, error, refresh } = useGit(project.path, visible)
  // Only the button spins: a background poll that flickered the icon every five
  // seconds would read as something going wrong.
  const [spinning, setSpinning] = React.useState(false)

  const tree = React.useMemo(() => buildChangesTree(changes?.files ?? []), [changes])
  const dirPaths = React.useMemo(() => allDirPaths(tree), [tree])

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
  const paneId = React.useMemo(() => {
    const open = project.tabs.find((x) => x.id === project.activeTabId) ?? project.tabs[0]
    const ids = open ? leafIds(open.layout) : []
    return focusedId && ids.includes(focusedId) ? focusedId : ids[0] ?? null
  }, [project, focusedId])

  const openAbs = React.useMemo(
    () => (paneId
      ? (abs: string) => {
        terminalOpenPath(paneId, abs, undefined, undefined, editor).catch((e) => toast.error(errMsg(e)))
      }
      : null),
    [paneId, editor],
  )
  const openFile = React.useMemo(
    () => (openAbs ? (rel: string) => openAbs(`${project.path}/${rel}`) : null),
    [openAbs, project.path],
  )
  // The file tree follows the tab: a worktree task browses its own checkout.
  const filesRoot = (project.tabs.find((x) => x.id === project.activeTabId) ?? project.tabs[0])?.worktree?.path ?? project.path

  /** Types `git switch <branch>` into the focused pane, without running it. */
  const typeSwitch = (branch: string) => {
    if (!paneId) return
    terminalWrite(paneId, encodeInput(`git switch ${branch}`)).catch((e) => toast.error(errMsg(e)))
  }

  const count = changes?.files.length ?? 0

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border" aria-label={t("changesPanel")}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <div role="tablist" aria-label={t("changesPanel")} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {TABS.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors",
                tab === key ? "bg-primary/[0.12] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t(label)}
              {key === "changes" && count > 0 && <span className="tabular-nums text-muted-foreground">{count}</span>}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={onClose} aria-label={t("hideChanges")} title={t("hideChanges")}>
          <IconX className="h-4 w-4" />
        </Button>
      </div>

      {tab === "files" ? (
        <FilesPanel key={filesRoot} root={filesRoot} visible={visible} onOpen={openAbs} />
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
        <p className="p-4 text-[13px] text-muted-foreground">{t("notARepo")}</p>
      ) : tab === "changes" ? (
        <>
          <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border px-2.5 text-[12px] text-muted-foreground">
            <span className="min-w-0 truncate">{t("changedFiles", { count })}</span>
            <span className="ml-auto">
              <Lines added={changes?.added ?? 0} deleted={changes?.deleted ?? 0} />
            </span>
          </div>
          <div role="tree" aria-label={t("changesTab")} className="min-h-0 flex-1 overflow-y-auto p-1">
            {count === 0 ? (
              <p className="p-3 text-[13px] text-muted-foreground">{t("noChanges")}</p>
            ) : (
              <>
                <Tree nodes={tree} depth={0} collapsed={collapsed} onToggle={toggle} onOpen={openFile} />
                {!!changes?.truncated && (
                  <p className="px-2.5 py-1.5 text-[12px] text-muted-foreground">{t("moreFiles", { count: changes.truncated })}</p>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto p-1">
          {commits.length === 0 ? (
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
    </aside>
  )
}
