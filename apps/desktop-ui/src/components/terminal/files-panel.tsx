"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import {
  IconBraces, IconChevronDown, IconChevronRight, IconEye, IconEyeOff, IconFile, IconFilePlus, IconFolderPlus,
  IconMarkdown, IconRefresh,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ancestors, createTarget, sortEntries, type FileSort } from "@/lib/terminal/file-tree"
import { terminalCreateEntry, terminalListDir, type DirEntry } from "@/lib/desktop/terminal-bridge"
import { cn } from "@/lib/utils"

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Icon by extension. One muted colour for all: the design system has no per-type hues. */
function EntryIcon({ entry, open }: { entry: DirEntry; open: boolean }) {
  const cls = "h-3.5 w-3.5 shrink-0 text-muted-foreground"
  if (entry.isDir) return <IconChevronRight className={cn(cls, "transition-transform", open && "rotate-90")} aria-hidden />
  const ext = entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase()
  if (ext === "md" || ext === "mdx") return <IconMarkdown className={cls} aria-hidden />
  if (ext === "json") return <IconBraces className={cls} aria-hidden />
  return <IconFile className={cls} aria-hidden />
}

function Tool({ label, icon: Icon, onClick, spin }: { label: string; icon: React.ElementType; onClick: () => void; spin?: boolean }) {
  return (
    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClick} aria-label={label} title={label}>
      <Icon className={cn("h-4 w-4", spin && "animate-spin")} />
    </Button>
  )
}

interface TreeCtx {
  dirs: Record<string, DirEntry[]>
  expanded: Set<string>
  selected: string | null
  sort: FileSort
  showHidden: boolean
  onPick: (path: string, isDir: boolean, external: boolean) => void
}

const FileRow = React.memo(function FileRow({ entry, path, depth, open, selected, onPick }: {
  entry: DirEntry; path: string; depth: number; open: boolean; selected: boolean
  onPick: (path: string, isDir: boolean, external: boolean) => void
}) {
  return (
    <div
      role="treeitem"
      aria-expanded={entry.isDir ? open : undefined}
      aria-selected={selected}
      aria-level={depth + 1}
      tabIndex={0}
      title={path}
      onClick={(e) => onPick(path, entry.isDir, e.metaKey || e.altKey)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        onPick(path, entry.isDir, e.metaKey || e.altKey)
      }}
      className={cn(
        "flex h-7 cursor-pointer items-center gap-2 rounded-md pr-1.5 text-[13px] transition-colors hover:bg-foreground/[0.05]",
        selected && "bg-foreground/[0.06]",
      )}
      style={{ paddingLeft: depth * 12 + 6 }}
    >
      <EntryIcon entry={entry} open={open} />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </div>
  )
})

function Level({ dir, depth, ctx }: { dir: string; depth: number; ctx: TreeCtx }) {
  const t = useTranslations("Workspaces")
  const raw = ctx.dirs[dir]
  const entries = React.useMemo(() => sortEntries(raw ?? [], ctx.sort, ctx.showHidden), [raw, ctx.sort, ctx.showHidden])
  if (raw && entries.length === 0) {
    return <p className="py-1 text-[12px] text-muted-foreground" style={{ paddingLeft: depth * 12 + 28 }}>{t("emptyFolder")}</p>
  }
  return (
    <>
      {entries.map((entry) => {
        const path = `${dir}/${entry.name}`
        const open = entry.isDir && ctx.expanded.has(path)
        return (
          <React.Fragment key={path}>
            <FileRow entry={entry} path={path} depth={depth} open={open} selected={ctx.selected === path} onPick={ctx.onPick} />
            {open && <Level dir={path} depth={depth + 1} ctx={ctx} />}
          </React.Fragment>
        )
      })}
    </>
  )
}

/**
 * The folder tree of a workspace. Folders load one level at a time, on expand.
 * Mount it with `key={root}` so a different workspace starts clean.
 */
export function FilesPanel({ root, visible, activeFile, onOpen }: {
  root: string
  /** False while the tool is in the background. */
  visible: boolean
  /** Absolute path of the file tab on screen: the tree opens down to it and marks the row. */
  activeFile?: string
  /** Opens a file by absolute path; `external` for a ⌘-click, which bypasses the file tab. */
  onOpen: (abs: string, external: boolean) => void
}) {
  const t = useTranslations("Workspaces")
  const [dirs, setDirs] = React.useState<Record<string, DirEntry[]>>({})
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())
  const [selected, setSelected] = React.useState<{ path: string; isDir: boolean } | null>(null)
  const [sort, setSort] = React.useState<FileSort>("name")
  const [showHidden, setShowHidden] = React.useState(true)
  const [creating, setCreating] = React.useState<"file" | "folder" | null>(null)
  const [draft, setDraft] = React.useState("")
  const [spinning, setSpinning] = React.useState(false)
  const expandedRef = React.useRef(expanded)
  React.useEffect(() => {
    expandedRef.current = expanded
  }, [expanded])

  const load = React.useCallback(
    (dir: string) =>
      terminalListDir(dir).then(
        (list) => setDirs((d) => ({ ...d, [dir]: list })),
        (e: unknown) => {
          // A folder deleted behind our back: fold it away. Only the root's failure is worth a toast.
          setExpanded((x) => {
            if (!x.has(dir)) return x
            const next = new Set(x)
            next.delete(dir)
            return next
          })
          if (dir === root) toast.error(errMsg(e))
        },
      ),
    [root],
  )

  // ponytail: no file watcher — reloads on show, on window focus, and on the refresh button. A
  // real watcher means one Rust FS watch per open workspace; this catches the case that bites
  // (files written by a build or an agent while you were in another app).
  const refresh = React.useCallback(
    () => Promise.all([root, ...expandedRef.current].map(load)).then(() => {}),
    [root, load],
  )
  React.useEffect(() => {
    if (visible) void refresh()
  }, [visible, refresh])
  React.useEffect(() => {
    if (!visible) return
    const onFocus = () => void refresh()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [visible, refresh])

  // Follow the open file tab: every folder down to it counts as open, so its row is on screen to
  // mark. Derived rather than stored — closing the tab folds the tree back the way it was.
  const followed = React.useMemo(() => ancestors(root, activeFile), [root, activeFile])
  React.useEffect(() => {
    if (!visible) return
    followed.filter((d) => !dirs[d]).forEach((d) => void load(d))
  }, [followed, dirs, visible, load])

  const onPick = React.useCallback(
    (path: string, isDir: boolean, external: boolean) => {
      setSelected({ path, isDir })
      if (!isDir) return onOpen(path, external)
      const opening = !expandedRef.current.has(path)
      setExpanded((x) => {
        const next = new Set(x)
        if (!next.delete(path)) next.add(path)
        return next
      })
      if (opening) void load(path)
    },
    [onOpen, load],
  )

  const target = createTarget(root, selected)
  // Enter and the blur that follows it must not both create.
  const submitting = React.useRef(false)
  const submit = async () => {
    if (submitting.current) return
    submitting.current = true
    queueMicrotask(() => (submitting.current = false))
    const name = draft.trim()
    const kind = creating
    setCreating(null)
    setDraft("")
    if (!name || !kind) return
    try {
      await terminalCreateEntry(target, name, kind === "folder")
      if (target !== root) setExpanded((x) => new Set(x).add(target))
      await load(target)
      setSelected({ path: `${target}/${name}`, isDir: kind === "folder" })
    } catch (e) {
      toast.error(errMsg(e))
    }
  }

  // The open file wins over an older click, so the marked row is always the one you are editing.
  const ctx: TreeCtx = {
    dirs,
    expanded: followed.length ? new Set([...expanded, ...followed]) : expanded,
    selected: activeFile ?? selected?.path ?? null,
    sort,
    showHidden,
    onPick,
  }

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 gap-1 px-1.5 text-[12px] text-muted-foreground" aria-label={t("sortBy")}>
              {t(sort === "name" ? "sortName" : "sortModified")}
              <IconChevronDown className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as FileSort)}>
              <DropdownMenuRadioItem value="name">{t("sortName")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="modified">{t("sortModified")}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto flex shrink-0 items-center">
          <Tool label={t("newFile")} icon={IconFilePlus} onClick={() => setCreating("file")} />
          <Tool label={t("newFolder")} icon={IconFolderPlus} onClick={() => setCreating("folder")} />
          <Tool label={t(showHidden ? "hideHidden" : "showHidden")} icon={showHidden ? IconEye : IconEyeOff} onClick={() => setShowHidden((v) => !v)} />
          <Tool
            label={t("refresh")}
            icon={IconRefresh}
            spin={spinning}
            onClick={() => {
              setSpinning(true)
              void refresh().finally(() => setSpinning(false))
            }}
          />
        </span>
      </div>
      {creating && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2 py-1.5">
          {target !== root && (
            <span className="max-w-[40%] shrink-0 truncate font-mono text-[11px] text-muted-foreground" title={target}>
              {target.slice(root.length + 1)}/
            </span>
          )}
          <Input
            autoFocus
            value={draft}
            aria-label={t(creating === "file" ? "newFile" : "newFolder")}
            placeholder={t(creating === "file" ? "newFile" : "newFolder")}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void submit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit()
              if (e.key === "Escape") {
                setDraft("")
                setCreating(null)
              }
            }}
            className="h-7 min-w-0 flex-1 px-1.5 text-[13px]"
          />
        </div>
      )}
      <div role="tree" aria-label={t("filesTab")} className="min-h-0 flex-1 overflow-y-auto p-1">
        <Level dir={root} depth={0} ctx={ctx} />
      </div>
    </>
  )
}
