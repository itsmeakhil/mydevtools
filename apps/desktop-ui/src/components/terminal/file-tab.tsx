"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import type { editor as MEditor } from "monaco-editor"
import { dynamic } from "@/lib/lazy"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { defineMdtThemes, mdtThemeName } from "@/lib/monaco-theme"
import { languageForFile } from "@/lib/terminal/file-tree"
import {
  terminalGitCommittedText, terminalOpenPath, terminalReadFile, terminalWriteFile, type FileText,
} from "@/lib/desktop/terminal-bridge"
import { useTerminalStore } from "@/store/terminal-store"

// monaco-setup first and in the same chunk: it points the loader at the bundled
// Monaco, and must run before the editor module reads its config.
const MonacoEditor = dynamic(
  () => import("@/lib/monaco-setup").then(() => import("@monaco-editor/react")).then((m) => m.Editor),
  { ssr: false },
)
const MonacoDiff = dynamic(
  () => import("@/lib/monaco-setup").then(() => import("@monaco-editor/react")).then((m) => m.DiffEditor),
  { ssr: false },
)

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** `1.2 kB` / `180 B` — the header's size, in the locale's digits. */
function bytesLabel(n: number) {
  const units = ["B", "kB", "MB"]
  let i = 0
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000
    i += 1
  }
  return `${i === 0 ? n : n.toFixed(1)} ${units[i]}`
}

/** Put the cursor on a 1-based line and centre it, the way jumping to a search hit should feel. */
function goTo(ed: MEditor.IStandaloneCodeEditor, line: number) {
  ed.revealLineInCenter(line)
  ed.setPosition({ lineNumber: line, column: 1 })
  ed.focus()
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-muted-foreground">{children}</div>
}

/**
 * One open file: Monaco over the file on disk, saved with ⌘S.
 *
 * The tab stays mounted while hidden, so a file the user switched away from
 * keeps its unsaved edits, cursor and scroll position.
 */
export function FileTab({ path, tabId, repo, startInDiff, line, paneId }: {
  path: string
  tabId: string
  /** The project folder, so the diff baseline can be read from its repo. */
  repo: string
  /** Opened from the Changes list: start on the diff rather than the file. */
  startInDiff: boolean
  /** Opened from a search hit: scroll to this 1-based line and put the cursor there. */
  line?: number
  /** A pane to open the file through in the external editor; null when the project has none. */
  paneId: string | null
}) {
  const t = useTranslations("Workspaces")
  const { resolvedTheme } = useTheme()
  const setTabDirty = useTerminalStore((s) => s.setTabDirty)
  const [file, setFile] = React.useState<FileText | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [text, setText] = React.useState("")
  const [pos, setPos] = React.useState({ line: 1, col: 1 })
  const [saving, setSaving] = React.useState(false)
  const [diff, setDiff] = React.useState(startInDiff)
  // The committed text, read once the diff is first asked for; "" is a real value
  // (a file HEAD doesn't have), so `null` means "not read yet".
  const [committed, setCommitted] = React.useState<string | null>(null)
  // Repo-relative, which is what git takes. A file outside the project has no
  // baseline to read, so it diffs against nothing.
  const rel = path.startsWith(`${repo}/`) ? path.slice(repo.length + 1) : null
  const baseline = rel === null ? "" : committed
  const editorRef = React.useRef<MEditor.IStandaloneCodeEditor | null>(null)
  // Monaco's ⌘S command closes over its first render, so the live save goes through a ref.
  const saveRef = React.useRef<(overwrite?: boolean) => void>(() => {})

  const dirty = !!file && text !== file.text
  React.useEffect(() => {
    setTabDirty(tabId, dirty)
  }, [tabId, dirty, setTabDirty])
  // The tab is going away: its unsaved mark must not outlive it.
  React.useEffect(() => () => setTabDirty(tabId, false), [tabId, setTabDirty])

  React.useEffect(() => {
    let live = true
    terminalReadFile(path).then(
      (f) => {
        if (!live) return
        setFile(f)
        setText(f.text)
        setError(null)
      },
      (e: unknown) => live && setError(errMsg(e)),
    )
    return () => {
      live = false
    }
  }, [path])

  React.useEffect(() => {
    if (!diff || rel === null) return
    let live = true
    terminalGitCommittedText(repo, rel).then(
      (text) => live && setCommitted(text),
      // No repo, or git refused: show the file against an empty baseline rather than an error.
      () => live && setCommitted(""),
    )
    return () => {
      live = false
    }
  }, [diff, repo, rel])

  // Saves only over the version this tab read, unless `overwrite` replaces whatever is on disk.
  const save = React.useCallback(async (overwrite = false) => {
    if (!file || saving) return
    const next = editorRef.current?.getValue() ?? text
    setSaving(true)
    try {
      const mtime = await terminalWriteFile(path, next, overwrite ? null : file.mtime)
      // The saved text becomes the new baseline, so the dirty mark clears.
      setFile((f) => (f ? { ...f, text: next, bytes: new TextEncoder().encode(next).length, mtime } : f))
    } catch (e) {
      // The edits stay in the buffer and dirty stays set: nothing the user typed is dropped.
      // A conflict never clears on its own (the stale mtime is sent again), so the toast
      // carries the way out: overwrite what is on disk with what is in the tab.
      if (errMsg(e) === "changed on disk")
        toast.error(t("fileChangedOnDisk"), {
          action: { label: t("overwriteFile"), onClick: () => saveRef.current(true) },
        })
      else toast.error(errMsg(e))
    } finally {
      setSaving(false)
    }
  }, [file, saving, text, path, t])
  React.useEffect(() => {
    saveRef.current = (overwrite?: boolean) => void save(overwrite)
  }, [save])

  const onMount = React.useCallback((ed: MEditor.IStandaloneCodeEditor, monaco: typeof import("monaco-editor")) => {
    editorRef.current = ed
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current())
    ed.onDidChangeCursorPosition((e) => setPos({ line: e.position.lineNumber, col: e.position.column }))
    if (line) goTo(ed, line)
  }, [line])

  // Opened from a search hit, or sent to another hit in a file that is already open.
  React.useEffect(() => {
    const ed = editorRef.current
    if (line && ed) goTo(ed, line)
  }, [line])

  const openExternally = paneId
    ? () => {
      terminalOpenPath(paneId, path, undefined, undefined, "system").catch((e) => toast.error(errMsg(e)))
    }
    : null

  const options = React.useMemo(
    () =>
      ({
        ariaLabel: path,
        minimap: { enabled: false },
        fontSize: 13,
        lineNumbers: "on",
        scrollBeyondLastLine: false,
        automaticLayout: true,
        detectIndentation: true,
        wordWrap: "off",
        folding: true,
        padding: { top: 8, bottom: 8 },
        renderLineHighlight: "line",
        smoothScrolling: true,
        overviewRulerLanes: 0,
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      }) satisfies MEditor.IStandaloneEditorConstructionOptions,
    [path],
  )

  const unopenable = file && (file.binary || file.tooLarge)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-7 shrink-0 items-center gap-3 border-b border-border px-3 text-[12px] text-muted-foreground">
        {file && <span className="shrink-0 tabular-nums">{bytesLabel(file.bytes)}</span>}
        {file && !unopenable && <span className="shrink-0 tabular-nums">{t("lineCount", { count: text ? text.split("\n").length : 0 })}</span>}
        {dirty && <span className="shrink-0 text-warning">{t("unsaved")}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-3">
          {!unopenable && (
            <button
              type="button"
              onClick={() => setDiff((v) => !v)}
              aria-pressed={diff}
              className={cn("rounded px-1.5 py-0.5 transition-colors hover:bg-foreground/[0.06]", diff && "bg-primary/[0.12] text-foreground")}
            >
              {t("diffView")}
            </button>
          )}
          {dirty && (
            <Button size="sm" variant="ghost" className="h-5 px-1.5 text-[12px]" disabled={saving} onClick={() => void save()}>
              {t("save")}
            </Button>
          )}
          {!unopenable && <span className="tabular-nums">{t("lineCol", { line: pos.line, col: pos.col })}</span>}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {error ? (
          <Centered>{error}</Centered>
        ) : unopenable ? (
          <Centered>
            <span className="flex flex-col items-center gap-3">
              {t(file.tooLarge ? "fileTooLarge" : "fileBinary")}
              {openExternally && <Button size="sm" variant="ghost" onClick={openExternally}>{t("openExternally")}</Button>}
            </span>
          </Centered>
        ) : !file ? (
          <Centered>{t("fileLoading")}</Centered>
        ) : (
          diff ? (
            baseline === null ? (
              <Centered>{t("fileLoading")}</Centered>
            ) : (
              // Read-only: edits belong in the file view, where ⌘S knows what to write.
              <MonacoDiff
                height="100%"
                language={languageForFile(path)}
                theme={mdtThemeName(resolvedTheme)}
                original={baseline}
                modified={text}
                beforeMount={(monaco) => defineMdtThemes(monaco)}
                options={{ ...options, readOnly: true, renderSideBySide: false }}
                loading={<Centered>{t("fileLoading")}</Centered>}
              />
            )
          ) : (
          // Mounted only once the read resolved, so Monaco never starts on an empty
          // buffer and then swaps the text underneath the cursor.
          <MonacoEditor
            height="100%"
            language={languageForFile(path)}
            theme={mdtThemeName(resolvedTheme)}
            value={text}
            onChange={(v) => setText(v ?? "")}
            beforeMount={(monaco) => defineMdtThemes(monaco)}
            onMount={onMount}
            options={options}
            loading={<Centered>{t("fileLoading")}</Centered>}
          />
          )
        )}
      </div>
    </div>
  )
}
