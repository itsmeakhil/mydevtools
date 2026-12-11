'use client'

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import type { editor } from 'monaco-editor'
import type { Content, Mode } from 'vanilla-jsoneditor'
import {
  IconArrowsMinimize,
  IconBraces,
  IconChevronDown,
  IconCopy,
  IconDeviceFloppy,
  IconDownload,
  IconFileImport,
  IconFoldDown,
  IconFoldUp,
  IconFolderOpen,
  IconJson,
  IconLayoutSidebarRight,
  IconLock,
  IconLockOpen,
  IconPlus,
  IconSearch,
  IconSortAscendingLetters,
  IconSparkles,
  IconTextWrap,
  IconWand,
  IconX,
} from '@tabler/icons-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useSearchParams } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { apiFetch } from '@/lib/desktop/api-fetch'
import { downloadFile } from '@/lib/desktop/save-file'
import { fetchAllPages } from '@/lib/fetch-all-pages'
import { docTime, formatDocDate } from '@/lib/json-formatter-docs'
import { repairJSON } from '@/lib/json-utils/repair'
import { sortKeysDeep } from '@/lib/json-utils/sort'
import { defineMdtThemes, mdtThemeName } from '@/lib/monaco-theme'
import { usePaletteActions } from '@/lib/palette-actions'
import { collectSpans } from '@/lib/json-visualizer'
import { detectFormat, toJsonValue } from '@/lib/json-studio/convert'
import { nearestSpan, pathOf } from '@/lib/json-studio/diff'
import { parsePath, pathAtOffset } from '@/lib/json-studio/select'
import { generateSample, SAMPLE_KINDS, type SampleKind } from '@/lib/json-studio/sample'
import { docStats, formatBytes, gzipSize, parseDocument } from '@/lib/json-studio/stats'
import { useTabStore } from '@/store/tab-store'
import MonacoEditor from '@/components/lazy/LazyMonaco'
import { RevealItem } from '@/components/dashboard/dashboard-reveal'
import { ToolPageHeader } from '@/components/tools/tool-page-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import {
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
} from '@/components/ui/responsive-modal'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ChartLens } from './chart-lens'
import { CompareLens } from './compare-lens'
import { ConvertLens } from './convert-lens'
import { GraphLens } from './graph-lens'
import { INITIAL_QUERY, QueryLens, type QueryState } from './query-lens'
import { SchemaLens, useSchemaValidation } from './schema-lens'
import { SidePanel, type SideTab } from './side-panel'
import { TableLens } from './table-lens'
import { VanillaEditor, type VanillaEditorInstance } from './vanilla-editor'

/** Saved documents keep the store the JSON Formatter used, so older saves still open. */
const DOCS_API = '/api/backend/json-formatter/documents'

/**
 * Open documents are kept in the same encrypted store as one hidden record, so
 * unsaved work survives a restart.
 * ponytail: the whole session is rewritten on each change; split per document if sessions grow past a few MB.
 */
const SESSION_PANE = 'session'
/** Above this the source is not scanned for ranges, so views cannot point into it. */
const MAX_SPAN_TEXT = 4_000_000
/** Below this width the panes stack instead of sitting side by side. */
const NARROW = 760

interface SavedDoc {
  id: string
  title: string
  content: string
  pane?: string
  createdAt?: string | number
  updatedAt?: string | number
}

interface Doc {
  id: string
  name: string
  text: string
  savedId: string | null
  /** Text as last saved or opened; anything else is unsaved work. */
  baseline: string
}

const LENSES = ['tree', 'graph', 'table', 'chart', 'query', 'convert', 'compare', 'schema'] as const
type Lens = (typeof LENSES)[number]
type Indent = '2' | '4' | 'tab'
const INDENT: Record<Indent, number | string> = { '2': 2, '4': 4, tab: '\t' }

const SAMPLE = `{
  "product": "mydevtools",
  "version": 2,
  "openSource": true,
  "maintainer": { "name": "Akhil", "location": "Earth" },
  "features": ["graph view", "search", "export"],
  "tools": [
    { "name": "JSON Studio", "category": "Formatters", "local": true },
    { "name": "API Client", "category": "Network & API", "local": true }
  ]
}`

const newDoc = (name: string, text = '', savedId: string | null = null): Doc => ({
  id: `doc-${crypto.randomUUID()}`,
  name,
  text,
  savedId,
  baseline: text,
})

async function storeFetch(path: string, init?: RequestInit) {
  const res = await apiFetch(path, { ...init, headers: { 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `Request failed (${res.status})`)
  return res
}

interface TreeLensProps {
  text: string
  onChange: (text: string) => void
  selected: string | null
  onSelect: (path: string) => void
  readOnly: boolean
}

/**
 * Tree view of the active document. The text stays the source of truth: edits
 * made here are written back as text, and text typed in the source editor
 * replaces the tree. `state.text` tells the two apart so the tree does not
 * reset its own selection on every edit.
 */
function TreeLens({ text, onChange, selected, onSelect, readOnly }: TreeLensProps) {
  const t = useTranslations('JsonStudio')
  const [state, setState] = useState<{ text: string | null; content: Content }>({ text: null, content: { text: '' } })
  const [editor, setEditor] = useState<VanillaEditorInstance | null>(null)
  /** Last path this tree showed or reported, so a selection is not echoed back to where it came from. */
  const shown = useRef<string | null>(null)

  // Text that did not come from this tree (typing, formatting) replaces it.
  if (state.text !== text) {
    const parsed = parseDocument(text)
    setState({
      text,
      // Invalid text keeps the last valid tree.
      content: parsed.ok ? { json: parsed.value } : parsed.ok === null ? { text: '' } : state.content,
    })
  }

  // A selection made in another view is revealed here.
  useEffect(() => {
    if (!editor || !selected || selected === shown.current) return
    shown.current = selected
    const path = parsePath(selected).map(String)
    void import('vanilla-jsoneditor').then(({ createValueSelection }) => {
      try {
        editor.select(createValueSelection(path))
        void editor.scrollTo(path)
      } catch {
        // The path is not in the tree (yet): nothing to reveal.
      }
    })
  }, [editor, selected])

  const root = 'json' in state.content ? state.content.json : undefined

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 items-center gap-1 border-b border-border px-2 py-1">
        <ToolButton label={t('graph.expandAll')} Icon={IconFoldDown} onClick={() => editor?.expand([], () => true)} />
        <ToolButton label={t('graph.collapseAll')} Icon={IconFoldUp} onClick={() => editor?.collapse([], true)} />
      </div>
      <div className="min-h-0 flex-1">
        <VanillaEditor
          mode={'tree' as Mode}
          content={state.content}
          readOnly={readOnly}
          onEditorReady={setEditor}
          onChange={(updated) => {
            const next =
              'json' in updated && updated.json !== undefined
                ? JSON.stringify(updated.json, null, 2)
                : (updated as { text: string }).text
            setState({ text: next, content: updated })
            onChange(next)
          }}
          onSelect={(selection) => {
            const keys =
              selection && 'path' in selection
                ? selection.path
                : selection && 'focusPath' in selection
                  ? selection.focusPath
                  : null
            if (!keys || root === undefined) return
            const path = pathOf(root, keys)
            if (path === shown.current) return
            shown.current = path
            onSelect(path)
          }}
          mainMenuBar={false}
          navigationBar
        />
      </div>
    </div>
  )
}

interface ToolButtonProps {
  label: string
  Icon: typeof IconBraces
  onClick: () => void
  disabled?: boolean
  /** Keyboard shortcut shown in the tooltip. */
  hint?: string
  pressed?: boolean
}

function ToolButton({ label, Icon, onClick, disabled, hint, pressed }: ToolButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={pressed ? 'secondary' : 'ghost'}
          size="icon"
          className="h-8 w-8"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed}
        >
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {hint && <kbd className="ml-2 text-[10px] opacity-70">{hint}</kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

export function JsonStudioLayout() {
  const t = useTranslations('JsonStudio')
  const { resolvedTheme } = useTheme()
  const { copyToClipboard } = useCopyToClipboard()
  const searchParams = useSearchParams()
  const toolActive = useTabStore((s) => s.activeTabPath === '/app/json-studio')

  const nameCount = useRef(1)
  const [docs, setDocs] = useState<Doc[]>(() => [
    newDoc(t('documentName', { n: 1 }), searchParams.get('input') ?? ''),
  ])
  const [activeId, setActiveId] = useState(() => docs[0].id)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [lens, setLens] = useState<Lens>(() => LENSES.find((l) => l === searchParams.get('lens')) ?? 'tree')
  const [indent, setIndent] = useState<Indent>('2')
  const [saving, setSaving] = useState(false)
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [gzip, setGzip] = useState<number | null>(null)
  const [savedOpen, setSavedOpen] = useState(false)
  const [saved, setSaved] = useState<SavedDoc[] | null>(null)

  // Lens inputs that should survive switching lenses.
  const [query, setQuery] = useState<QueryState>(INITIAL_QUERY)
  const [compareOther, setCompareOther] = useState('')
  const [schemaDocId, setSchemaDocId] = useState<string | null>(null)

  /** Path of the value selected in any view; every view and the inspector follow it. */
  const [selected, setSelected] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [sideTab, setSideTab] = useState<SideTab>('inspect')
  const [wrap, setWrap] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const [narrow, setNarrow] = useState(false)

  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<typeof import('monaco-editor') | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const doc = docs.find((d) => d.id === activeId) ?? docs[0]
  const text = doc.text
  const others = useMemo(() => docs.filter((d) => d.id !== doc.id), [docs, doc.id])
  // ponytail: parsing stays on the main thread, deferred so typing is never blocked by it.
  // A worker would pay the same cost again copying the parsed value back.
  const parsedText = useDeferredValue(text)
  const parsed = useMemo(() => parseDocument(parsedText), [parsedText])
  const stats = useMemo(() => docStats(text, parsed), [text, parsed])
  /** Source range of every value, so a path can be shown in the editor and a cursor mapped to a path. */
  const spans = useMemo(
    () => (parsed.ok && parsedText.length <= MAX_SPAN_TEXT ? collectSpans(parsedText) : null),
    [parsed, parsedText],
  )
  const validation = useSchemaValidation(parsed, others.find((d) => d.id === schemaDocId)?.text)
  /** YAML, XML or CSV sitting in the editor instead of JSON. */
  const foreign = useMemo(() => {
    const format = parsed.ok === false ? detectFormat(text) : null
    return format && format !== 'json' ? format : null
  }, [text, parsed])

  useEffect(() => {
    let stale = false
    const timer = setTimeout(() => {
      void gzipSize(text).then((n) => !stale && setGzip(n))
    }, 300)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [text])

  const patchDoc = (id: string, patch: Partial<Doc>) =>
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))
  const setText = (next: string) => patchDoc(doc.id, { text: next })

  const openDoc = (name: string, content = '', savedId: string | null = null) => {
    const created = newDoc(name, content, savedId)
    setDocs((prev) => [...prev, created])
    setActiveId(created.id)
  }
  const addDoc = () => openDoc(t('documentName', { n: ++nameCount.current }))

  const closeDoc = (id: string) => {
    const index = docs.findIndex((d) => d.id === id)
    const closing = docs[index]
    if (!closing) return
    const rest = docs.filter((d) => d.id !== id)
    const next = rest.length ? rest : [newDoc(t('documentName', { n: ++nameCount.current }))]
    setDocs(next)
    if (id === activeId) setActiveId(next[Math.min(index, next.length - 1)].id)
    // Unsaved work comes back with one click rather than a blocking prompt.
    if (closing.text !== closing.baseline) {
      toast(t('closedToast', { name: closing.name }), {
        duration: 10_000,
        action: {
          label: t('undo'),
          onClick: () => {
            setDocs((prev) => [...prev, closing])
            setActiveId(closing.id)
          },
        },
      })
    }
  }

  /** Parsed value of the active document, or a toast when it does not parse. */
  const requireValue = (): { value: unknown } | null => {
    if (readOnly) return null
    // `parsed` can trail the text by a keystroke; never format from a stale value.
    const now = parsedText === text ? parsed : parseDocument(text)
    if (now.ok) return { value: now.value }
    toast.error(t('toastInvalidJson'))
    return null
  }
  const stringify = (value: unknown) => JSON.stringify(value, null, INDENT[indent])

  const format = () => {
    const v = requireValue()
    if (v) setText(stringify(v.value))
  }
  const minify = () => {
    const v = requireValue()
    if (v) setText(JSON.stringify(v.value))
  }
  const sortKeys = () => {
    const v = requireValue()
    if (v) setText(stringify(sortKeysDeep(v.value)))
  }
  const repair = () => {
    if (readOnly) return
    try {
      const { repaired, wasRepaired, changes } = repairJSON(text)
      if (!wasRepaired) {
        toast.message(t('toastAlreadyValid'))
        return
      }
      setText(repaired)
      toast.success(changes.length ? `${t('toastRepaired')}: ${changes.join(', ')}` : t('toastRepaired'))
    } catch {
      toast.error(t('toastRepairFailed'))
    }
  }
  const convertToJson = () => {
    if (!foreign || readOnly) return
    try {
      setText(stringify(toJsonValue(text, foreign)))
    } catch (e) {
      toast.error(`${t('convert.failed')}: ${e instanceof Error ? e.message : e}`)
    }
  }
  const copy = () =>
    void copyToClipboard(text, { successMessage: t('toastCopied'), errorMessage: t('toastCopyFailed') })

  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      const res = await storeFetch(doc.savedId ? `${DOCS_API}/${doc.savedId}` : DOCS_API, {
        method: doc.savedId ? 'PATCH' : 'POST',
        body: JSON.stringify({ title: doc.name, pane: 'left', content: text }),
      })
      const { id } = (await res.json()) as { id: string }
      patchDoc(doc.id, { savedId: id, baseline: text })
      toast.success(t('toastSaved'))
    } catch (error) {
      console.error('Failed to save JSON document:', error)
      toast.error(t('toastSaveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const showSaved = async () => {
    setSavedOpen(true)
    setSaved(null)
    try {
      const all = await fetchAllPages<SavedDoc>({
        pageSize: 500,
        fetchPage: async (skip, limit) =>
          (await (await storeFetch(`${DOCS_API}?skip=${skip}&limit=${limit}`)).json()) as SavedDoc[],
      })
      // Newest first: the local router lists oldest first.
      setSaved(
        all.filter((d) => d.pane !== SESSION_PANE).sort((a, b) => docTime(b.updatedAt || b.createdAt) - docTime(a.updatedAt || a.createdAt)),
      )
    } catch (error) {
      console.error('Failed to list JSON documents:', error)
      toast.error(t('toastOpenFailed'))
      setSaved([])
    }
  }

  const openSaved = async (item: SavedDoc) => {
    setSavedOpen(false)
    const already = docs.find((d) => d.savedId === item.id)
    if (already) return setActiveId(already.id)
    try {
      const full = (await (await storeFetch(`${DOCS_API}/${item.id}`)).json()) as SavedDoc
      openDoc(full.title || t('documentName', { n: ++nameCount.current }), full.content ?? '', item.id)
    } catch (error) {
      console.error('Failed to load JSON document:', error)
      toast.error(t('toastOpenFailed'))
    }
  }

  const openFile = async (file: File | undefined) => {
    if (!file) return
    try {
      openDoc(file.name.replace(/\.(json|ya?ml|xml|csv|txt)$/i, ''), await file.text())
    } catch {
      toast.error(t('toastOpenFailed'))
    }
  }

  const locate = (span: { start: number; end: number }) => {
    const ed = editorRef.current
    const model = ed?.getModel()
    if (!ed || !model) return
    const a = model.getPositionAt(span.start)
    const b = model.getPositionAt(span.end)
    const range = { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }
    ed.setSelection(range)
    ed.revealRangeInCenterIfOutsideViewport(range)
  }

  /** Set after an edit made outside the source editor: the new text is not scanned yet. */
  const locatePending = useRef(false)

  /** A view picked a value: remember it and show it in the source. */
  const select = (path: string | null) => {
    setSelected(path)
    const span = path && nearestSpan(spans, path)
    if (span) locate(span)
  }

  useEffect(() => {
    if (!locatePending.current || !spans) return
    locatePending.current = false
    const span = selected && nearestSpan(spans, selected)
    if (span) locate(span)
  }, [spans, selected])

  /** An edit made in the inspector: the document is rewritten and the edited value stays selected. */
  const applyEdit = (root: unknown, path: string | null) => {
    if (readOnly || parsedText !== text) return // `root` was built from text that has since changed
    const before = text
    setText(stringify(root))
    setSelected(path)
    locatePending.current = true
    if (path === null || path !== selected) {
      // Deleting and duplicating are easy to do by accident; offer the way back.
      toast(t('inspect.edited'), { action: { label: t('undo'), onClick: () => patchDoc(doc.id, { text: before }) } })
    }
  }

  // The caret moving in the source selects the value under it.
  const spansRef = useRef(spans)
  useEffect(() => {
    spansRef.current = spans
  })
  const caretTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCaret = (offset: number) => {
    if (caretTimer.current) clearTimeout(caretTimer.current)
    caretTimer.current = setTimeout(() => {
      const path = spansRef.current && pathAtOffset(spansRef.current, offset)
      if (path) setSelected(path)
    }, 150)
  }

  // Schema problems stay underlined in the source while a schema is chosen.
  useEffect(() => {
    const model = editorRef.current?.getModel()
    const monaco = monacoRef.current
    if (!model || !monaco) return
    monaco.editor.setModelMarkers(
      model,
      'json-studio-schema',
      (validation.problems ?? []).flatMap((p) => {
        const span = nearestSpan(spans, p.at)
        if (!span) return []
        const a = model.getPositionAt(span.start)
        const b = model.getPositionAt(span.end)
        return [
          {
            severity: monaco.MarkerSeverity.Warning,
            message: p.message,
            startLineNumber: a.lineNumber,
            startColumn: a.column,
            // An object or array is marked on its first line only, not all the way down.
            endLineNumber: a.lineNumber,
            endColumn: b.lineNumber === a.lineNumber ? b.column : model.getLineMaxColumn(a.lineNumber),
          },
        ]
      }),
    )
  }, [validation, spans, doc.id])

  const generate = (kind: SampleKind) =>
    openDoc(t(`sampleKinds.${kind}`), JSON.stringify(generateSample(kind, 25), null, 2))

  const goToError = () => {
    const ed = editorRef.current
    if (!ed || parsed.ok !== false || !parsed.error.line) return
    ed.setPosition({ lineNumber: parsed.error.line, column: parsed.error.column ?? 1 })
    ed.revealLineInCenter(parsed.error.line)
    ed.focus()
  }

  const openSearch = () => {
    setSideTab('search')
    setPanelOpen(true)
  }

  // Shortcuts work anywhere in the tool, not only while the source editor has focus.
  useEffect(() => {
    if (!toolActive) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const run = e.shiftKey
        ? { f: format, m: minify }[key]
        : { s: () => void save(), o: () => fileInputRef.current?.click() }[key]
      if (!run) return
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  // ---- Session: open documents come back after a restart --------------------
  const session = useRef<{ id: string | null; ready: boolean; queue: Promise<void> }>({
    id: null,
    ready: false,
    queue: Promise.resolve(),
  })
  const docsRef = useRef(docs)
  const writeSession = useRef(() => {})

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const all = (await (await storeFetch(DOCS_API)).json()) as SavedDoc[]
        const stored = all.find((d) => d.pane === SESSION_PANE)
        if (!stored || !live) return
        session.current.id = stored.id
        const { docs: kept, active } = JSON.parse(stored.content) as { docs: Omit<Doc, 'id'>[]; active: number }
        const restored = kept.map((d) => ({ ...newDoc(d.name, d.text, d.savedId), baseline: d.baseline }))
        if (!restored.length) return
        nameCount.current += restored.length
        // Anything typed, or passed in by another tool, before the session loaded stays open and in front.
        const typed = docsRef.current.filter((d) => d.text)
        setDocs([...restored, ...typed])
        setActiveId((typed[0] ?? restored[active] ?? restored[0]).id)
      } catch (error) {
        console.error('Failed to restore the JSON Studio session:', error)
      } finally {
        session.current.ready = true
      }
    })()
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    docsRef.current = docs
    writeSession.current = () => {
      // Nothing is written until the stored session has been read, or a first write could replace it.
      if (!session.current.ready) return
      const content = JSON.stringify({
        docs: docs.map(({ name, text, savedId, baseline }) => ({ name, text, savedId, baseline })),
        active: docs.findIndex((d) => d.id === activeId),
      })
      // One write at a time, so a slow first write cannot create two session records.
      session.current.queue = session.current.queue.then(async () => {
        const { id } = session.current
        try {
          const res = await storeFetch(id ? `${DOCS_API}/${id}` : DOCS_API, {
            method: id ? 'PATCH' : 'POST',
            body: JSON.stringify({ title: '', pane: SESSION_PANE, content }),
          })
          session.current.id = ((await res.json()) as { id: string }).id
        } catch (error) {
          // The next change writes the whole session again, so nothing is dropped for good.
          session.current.id = null
          console.error('Failed to store the JSON Studio session:', error)
        }
      })
    }
  })

  useEffect(() => {
    const timer = setTimeout(() => writeSession.current(), 800)
    return () => clearTimeout(timer)
  }, [docs, activeId])

  // Closing the tool writes whatever the timer had not got to yet.
  useEffect(() => () => writeSession.current(), [])

  usePaletteActions(
    'json-studio',
    toolActive
      ? {
          heading: t('title'),
          actions: [
            { id: 'json-format', title: t('format'), hint: '⌘⇧F', Icon: IconBraces, run: format },
            { id: 'json-minify', title: t('compact'), hint: '⌘⇧M', Icon: IconArrowsMinimize, run: minify },
            { id: 'json-search', title: t('side.search'), Icon: IconSearch, run: openSearch },
            { id: 'json-sort', title: t('sortKeys'), Icon: IconSortAscendingLetters, run: sortKeys },
            { id: 'json-repair', title: t('repair'), Icon: IconWand, run: repair },
            { id: 'json-new', title: t('newDocument'), Icon: IconPlus, run: addDoc },
            { id: 'json-save', title: t('save'), hint: '⌘S', Icon: IconDeviceFloppy, run: () => void save() },
            { id: 'json-open', title: t('savedDocuments'), Icon: IconFolderOpen, run: () => void showSaved() },
          ],
        }
      : null,
  )

  const stat = (label: string) => <span className="whitespace-nowrap tabular-nums">{label}</span>

  return (
    <TooltipProvider delayDuration={300}>
      <div className="relative flex h-full min-h-0 w-full flex-col gap-4 overflow-hidden">
        <RevealItem index={0}>
          <ToolPageHeader icon={IconJson} title={t('title')} description={t('description')} />
        </RevealItem>

        <div
          ref={boxRef}
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-elev-1"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void openFile(e.dataTransfer.files[0])
          }}
        >
          {/* Document tabs */}
          <div className="flex min-h-10 items-center gap-1 border-b border-border px-2 py-1">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" role="tablist">
              {docs.map((d) => {
                const active = d.id === doc.id
                return (
                  <div
                    key={d.id}
                    className={cn(
                      'group flex h-8 shrink-0 items-center rounded-md pl-2.5 pr-1 text-xs',
                      active ? 'bg-foreground/[0.07] font-medium text-foreground' : 'text-muted-foreground hover:bg-foreground/[0.04]',
                    )}
                  >
                    {renamingId === d.id ? (
                      <input
                        autoFocus
                        defaultValue={d.name}
                        aria-label={t('rename')}
                        className="h-6 w-32 rounded border border-input bg-background px-1.5 text-xs outline-none focus-visible:border-primary/50"
                        onBlur={(e) => {
                          patchDoc(d.id, { name: e.target.value.trim() || d.name })
                          setRenamingId(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                          if (e.key === 'Escape') setRenamingId(null)
                        }}
                      />
                    ) : (
                      <button
                        role="tab"
                        aria-selected={active}
                        className="max-w-[180px] truncate"
                        title={t('rename')}
                        onClick={() => setActiveId(d.id)}
                        onDoubleClick={() => setRenamingId(d.id)}
                      >
                        {d.name}
                        {d.text !== d.baseline && <span className="ml-1 text-primary">•</span>}
                      </button>
                    )}
                    <button
                      className="ml-1 rounded p-0.5 text-muted-foreground opacity-60 hover:bg-foreground/10 hover:opacity-100"
                      aria-label={`${t('closeDocument')}: ${d.name}`}
                      onClick={() => closeDoc(d.id)}
                    >
                      <IconX className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
              <ToolButton label={t('newDocument')} Icon={IconPlus} onClick={addDoc} />
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('generate')}>
                        <IconSparkles className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{t('generate')}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="start">
                  {SAMPLE_KINDS.map((kind) => (
                    <DropdownMenuItem key={kind} onClick={() => generate(kind)}>
                      {t(`sampleKinds.${kind}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <ToolButton label={t('savedDocuments')} Icon={IconFolderOpen} onClick={() => void showSaved()} />
              <ToolButton label={t('openFile')} hint="⌘O" Icon={IconFileImport} onClick={() => fileInputRef.current?.click()} />
              <ToolButton label={t('saveFile')} Icon={IconDownload} onClick={() => downloadFile(text, `${doc.name}.json`, 'application/json')} disabled={!text} />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="icon" className="h-8 w-8" onClick={() => void save()} disabled={saving} aria-label={saving ? t('saving') : t('save')}>
                    <IconDeviceFloppy className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {saving ? t('saving') : t('save')}
                  <kbd className="ml-2 text-[10px] opacity-70">⌘S</kbd>
                </TooltipContent>
              </Tooltip>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.yaml,.yml,.xml,.csv,.txt,application/json,text/plain"
              className="hidden"
              onChange={(e) => {
                void openFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>

          <ResizablePanelGroup direction={narrow ? 'vertical' : 'horizontal'} className="min-h-0 flex-1">
            <ResizablePanel id="source" defaultSize={38} minSize={15} className="min-h-0">
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex min-h-10 items-center gap-1 border-b border-border px-2 py-1">
                  <ToolButton label={t('format')} hint="⌘⇧F" Icon={IconBraces} onClick={format} disabled={readOnly} />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="-ml-1 h-8 w-5" aria-label={t('indent')}>
                        <IconChevronDown className="h-3 w-3" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuRadioGroup value={indent} onValueChange={(v) => setIndent(v as Indent)}>
                        <DropdownMenuRadioItem value="2">{t('indent2')}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="4">{t('indent4')}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="tab">{t('indentTab')}</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <ToolButton label={t('compact')} hint="⌘⇧M" Icon={IconArrowsMinimize} onClick={minify} disabled={readOnly} />
                  <ToolButton label={t('sortKeys')} Icon={IconSortAscendingLetters} onClick={sortKeys} disabled={readOnly} />
                  <ToolButton label={t('repair')} Icon={IconWand} onClick={repair} disabled={readOnly} />
                  <div className="ml-auto flex items-center gap-1">
                    <ToolButton label={t('wordWrap')} Icon={IconTextWrap} onClick={() => setWrap((v) => !v)} pressed={wrap} />
                    <ToolButton
                      label={t('readOnly')}
                      Icon={readOnly ? IconLock : IconLockOpen}
                      onClick={() => setReadOnly((v) => !v)}
                      pressed={readOnly}
                    />
                    {!text && !readOnly && (
                      <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setText(SAMPLE)}>
                        {t('sample')}
                      </Button>
                    )}
                    <ToolButton label={t('copy')} Icon={IconCopy} onClick={copy} disabled={!text} />
                  </div>
                </div>
                {foreign && (
                  <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
                    <span>{t('convert.detected', { format: foreign.toUpperCase() })}</span>
                    <Button variant="secondary" size="sm" className="ml-auto h-7 px-2 text-xs" onClick={convertToJson} disabled={readOnly}>
                      {t('convert.toJson')}
                    </Button>
                  </div>
                )}
                <div className="min-h-0 flex-1">
                  <MonacoEditor
                    height="100%"
                    language={foreign === 'csv' ? 'plaintext' : foreign ?? 'json'}
                    path={doc.id}
                    value={text}
                    onChange={(value) => setText(value ?? '')}
                    theme={mdtThemeName(resolvedTheme)}
                    beforeMount={defineMdtThemes}
                    onMount={(ed, monaco) => {
                      editorRef.current = ed
                      monacoRef.current = monaco
                      ed.onDidChangeCursorPosition((e) => {
                        setCursor({ line: e.position.lineNumber, column: e.position.column })
                        // Only a caret the user moved: selections made by other views arrive as 'api'.
                        if (e.source !== 'keyboard' && e.source !== 'mouse') return
                        const offset = ed.getModel()?.getOffsetAt(e.position)
                        if (offset !== undefined) onCaret(offset)
                      })
                    }}
                    options={{
                      minimap: { enabled: false },
                      fontSize: 13,
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      tabSize: 2,
                      folding: true,
                      wordWrap: wrap ? 'on' : 'off',
                      readOnly,
                      padding: { top: 10, bottom: 10 },
                    }}
                  />
                </div>
              </div>
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel id="view" defaultSize={panelOpen ? 40 : 62} minSize={20} className="min-h-0">
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex min-h-10 items-center gap-1 overflow-x-auto border-b border-border px-2 py-1">
                  <div className="flex shrink-0 items-center rounded-lg bg-foreground/[0.05] p-0.5" role="tablist">
                    {LENSES.map((l) => (
                      <Button
                        key={l}
                        role="tab"
                        aria-selected={lens === l}
                        variant={lens === l ? 'secondary' : 'ghost'}
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setLens(l)}
                      >
                        {t(`lens.${l}`)}
                      </Button>
                    ))}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <ToolButton label={t('side.search')} Icon={IconSearch} onClick={openSearch} pressed={panelOpen && sideTab === 'search'} />
                    <ToolButton
                      label={t('side.toggle')}
                      Icon={IconLayoutSidebarRight}
                      onClick={() => setPanelOpen((v) => !v)}
                      pressed={panelOpen}
                    />
                  </div>
                </div>
                <div className="min-h-0 flex-1">
                  {lens === 'tree' ? (
                    <TreeLens key={doc.id} text={text} onChange={setText} selected={selected} onSelect={select} readOnly={readOnly} />
                  ) : lens === 'graph' ? (
                    <GraphLens
                      key={doc.id}
                      text={text}
                      selected={selected}
                      onSelect={select}
                      onInspect={() => {
                        setSideTab('inspect')
                        setPanelOpen(true)
                      }}
                    />
                  ) : lens === 'table' ? (
                    <TableLens key={doc.id} parsed={parsed} docName={doc.name} selected={selected} onSelect={select} />
                  ) : lens === 'chart' ? (
                    <ChartLens key={doc.id} parsed={parsed} docName={doc.name} />
                  ) : lens === 'query' ? (
                    <QueryLens parsed={parsed} docName={doc.name} state={query} onState={setQuery} onOpenDoc={openDoc} />
                  ) : lens === 'convert' ? (
                    <ConvertLens parsed={parsed} docName={doc.name} onOpenDoc={openDoc} />
                  ) : lens === 'compare' ? (
                    <CompareLens
                      text={text}
                      parsed={parsed}
                      others={others}
                      other={compareOther}
                      onOther={setCompareOther}
                      onSetText={setText}
                      onSelect={select}
                      readOnly={readOnly}
                    />
                  ) : (
                    <SchemaLens
                      key={doc.id}
                      parsed={parsed}
                      docName={doc.name}
                      others={others}
                      schemaDocId={schemaDocId}
                      onSchemaDocId={setSchemaDocId}
                      onOpenDoc={openDoc}
                      validation={validation}
                      onSelect={select}
                    />
                  )}
                </div>
              </div>
            </ResizablePanel>

            {panelOpen && (
              <>
                <ResizableHandle withHandle />
                <ResizablePanel id="side" defaultSize={22} minSize={14} className="min-h-0">
                  <SidePanel
                    tab={sideTab}
                    onTab={setSideTab}
                    onClose={() => setPanelOpen(false)}
                    root={parsed.ok ? parsed.value : undefined}
                    selected={selected}
                    onSelect={select}
                    problems={validation.problems}
                    readOnly={readOnly}
                    onEdit={applyEdit}
                  />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>

          {/* Status bar */}
          <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-border px-3 py-1 text-[11px] text-muted-foreground">
            {foreign ? (
              <span>{foreign.toUpperCase()}</span>
            ) : parsed.ok === false ? (
              <button className="max-w-[45%] truncate text-left text-destructive" title={parsed.error.message} onClick={goToError}>
                {t('status.invalid')}
                {parsed.error.line ? ` · ${t('status.cursor', { line: parsed.error.line, column: parsed.error.column ?? 1 })}` : ''}
                {` · ${parsed.error.message}`}
              </button>
            ) : (
              <span className={parsed.ok ? 'text-primary' : undefined}>
                {parsed.ok ? t('status.valid') : t('status.empty')}
              </span>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-x-4">
              {parsedText !== text && stat(t('status.processing'))}
              {readOnly && stat(t('readOnly'))}
              {stat(t('status.cursor', cursor))}
              {spans && stat(t('status.nodes', { count: spans.size }))}
              {stat(t('status.lines', { count: stats.lines }))}
              {stat(t('status.size', { size: formatBytes(stats.bytes) }))}
              {stats.minifiedBytes !== null && stat(t('status.minified', { size: formatBytes(stats.minifiedBytes) }))}
              {gzip !== null && !!text && stat(t('status.gzip', { size: formatBytes(gzip) }))}
              {stat(t('status.tokens', { count: stats.tokens }))}
            </div>
          </div>
        </div>

        <ResponsiveModal open={savedOpen} onOpenChange={setSavedOpen}>
          <ResponsiveModalHeader>
            <ResponsiveModalTitle>{t('savedDocuments')}</ResponsiveModalTitle>
          </ResponsiveModalHeader>
          <ResponsiveModalBody>
            <ScrollArea className="h-[320px] rounded-md border border-border">
              <div className="space-y-1 p-2">
                {saved === null ? (
                  <div className="p-4 text-sm text-muted-foreground">{t('loading')}</div>
                ) : saved.length === 0 ? (
                  <div className="p-4 text-sm text-muted-foreground">{t('savedEmpty')}</div>
                ) : (
                  saved.map((item) => (
                    <button
                      key={item.id}
                      className="w-full rounded-md px-3 py-2 text-left transition-colors hover:bg-muted"
                      onClick={() => void openSaved(item)}
                    >
                      <div className="truncate text-sm font-medium">{item.title}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {formatDocDate(item.updatedAt || item.createdAt)}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </ResponsiveModalBody>
        </ResponsiveModal>
      </div>
    </TooltipProvider>
  )
}
