'use client'

import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslations } from 'use-intl'
import {
  IconArrowUp,
  IconCopy,
  IconCopyPlus,
  IconPlus,
  IconRoute,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { cn } from '@/lib/utils'
import { pathOf } from '@/lib/json-studio/diff'
import {
  addChild,
  deleteAt,
  describeNode,
  duplicateAt,
  parsePath,
  searchDocument,
  setAt,
  type SearchOptions,
} from '@/lib/json-studio/select'
import { byteLength, formatBytes } from '@/lib/json-studio/stats'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { SchemaProblem } from './schema-lens'

export type SideTab = 'inspect' | 'search'

interface SidePanelProps {
  tab: SideTab
  onTab: (tab: SideTab) => void
  onClose: () => void
  /** Parsed document, or undefined while it does not parse. */
  root: unknown
  selected: string | null
  onSelect: (path: string) => void
  problems: SchemaProblem[] | null
  readOnly: boolean
  /** Replaces the document with an edited copy, then selects `select`. */
  onEdit: (root: unknown, select: string | null) => void
}

/** ponytail: values above this are shown cut and cannot be edited here; edit them in the source. */
const MAX_EDIT = 100_000

export function SidePanel({ tab, onTab, onClose, root, selected, onSelect, problems, readOnly, onEdit }: SidePanelProps) {
  const t = useTranslations('JsonStudio')
  // Search state lives here so it survives switching to Inspect and back.
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<SearchOptions>({ caseSensitive: false, regex: false, exact: false })

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 items-center gap-1 border-b border-border px-2 py-1">
        <div className="flex items-center rounded-lg bg-foreground/[0.05] p-0.5" role="tablist">
          {(['inspect', 'search'] as const).map((id) => (
            <Button
              key={id}
              role="tab"
              aria-selected={tab === id}
              variant={tab === id ? 'secondary' : 'ghost'}
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => onTab(id)}
            >
              {t(`side.${id}`)}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="ml-auto h-8 w-8" onClick={onClose} aria-label={t('side.close')} title={t('side.close')}>
          <IconX className="h-4 w-4" />
        </Button>
      </div>
      {tab === 'inspect' ? (
        <Inspector root={root} selected={selected} onSelect={onSelect} problems={problems} readOnly={readOnly} onEdit={onEdit} />
      ) : (
        <SearchPane
          root={root}
          selected={selected}
          onSelect={onSelect}
          query={query}
          onQuery={setQuery}
          options={options}
          onOptions={setOptions}
        />
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right">{children}</span>
    </div>
  )
}

type InspectorProps = Pick<SidePanelProps, 'root' | 'selected' | 'onSelect' | 'problems' | 'readOnly' | 'onEdit'>

function Inspector({ root, selected, onSelect, problems, readOnly, onEdit }: InspectorProps) {
  const t = useTranslations('JsonStudio')
  const { copyToClipboard } = useCopyToClipboard()
  const node = useMemo(
    () => (root !== undefined && selected ? describeNode(root, selected) : null),
    [root, selected],
  )
  const json = useMemo(() => (node ? JSON.stringify(node.value, null, 2) : ''), [node])

  if (!node) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
        {root === undefined ? t('inspect.noDocument') : t('inspect.empty')}
      </div>
    )
  }

  const keys = parsePath(node.path)
  const container = node.type === 'object' || node.type === 'array'
  const here = problems?.filter((p) => p.at === node.path) ?? []
  const act = (run: () => { root: unknown; select: string | null }) => {
    try {
      const { root: next, select } = run()
      onEdit(next, select)
    } catch {
      // The path went stale between render and click; the next render drops the node.
    }
  }

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <div className="flex items-start gap-1.5">
        <IconRoute className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <code className="min-w-0 break-all font-mono text-xs">{node.path}</code>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button variant="secondary" size="sm" className="h-7 px-2 text-xs" onClick={() => void copyToClipboard(node.path, { successMessage: t('graph.pathCopied') })}>
          <IconCopy className="mr-1 h-3 w-3" />
          {t('graph.copyPath')}
        </Button>
        <Button variant="secondary" size="sm" className="h-7 px-2 text-xs" onClick={() => void copyToClipboard(json, { successMessage: t('graph.valueCopied') })}>
          <IconCopy className="mr-1 h-3 w-3" />
          {t('graph.copyValue')}
        </Button>
        {node.parent && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onSelect(node.parent!)}>
            <IconArrowUp className="mr-1 h-3 w-3" />
            {t('inspect.parent')}
          </Button>
        )}
      </div>

      <div className="space-y-1.5 rounded-md border border-border p-2.5">
        <Field label={t('inspect.key')}>
          <span className="font-mono">{node.key}</span>
        </Field>
        <Field label={t('inspect.type')}>{t(`inspect.types.${node.type}`)}</Field>
        {node.count !== null && (
          <Field label={node.type === 'string' ? t('inspect.length') : t('inspect.children')}>
            <span className="tabular-nums">{node.count}</span>
          </Field>
        )}
        <Field label={t('inspect.size')}>
          <span className="tabular-nums">{formatBytes(byteLength(JSON.stringify(node.value)))}</span>
        </Field>
        {node.parent && (
          <Field label={t('inspect.parent')}>
            <span className="font-mono">{node.parent}</span>
          </Field>
        )}
        {problems && (
          <Field label={t('inspect.validation')}>
            <span className={here.length ? 'text-destructive' : 'text-primary'}>
              {here.length ? t('schema.errors', { count: here.length }) : t('status.valid')}
            </span>
          </Field>
        )}
      </div>

      {here.length > 0 && (
        <ul className="space-y-1 text-xs text-destructive">
          {here.map((p, i) => (
            <li key={i}>{p.message}</li>
          ))}
        </ul>
      )}

      <ValueEditor
        // A new node or a new value discards any half-typed edit.
        key={`${node.path}\n${json.length > MAX_EDIT ? json.length : json}`}
        json={json}
        readOnly={readOnly}
        onApply={(value) => act(() => ({ root: setAt(root, keys, value), select: node.path }))}
      />

      {!readOnly && (
        <div className="flex flex-wrap gap-1.5">
          {container && (
            <Button
              variant="secondary"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() =>
                act(() => {
                  const added = addChild(root, keys, 'newKey')
                  return { root: added.root, select: pathOf(added.root, added.keys) }
                })
              }
            >
              <IconPlus className="mr-1 h-3 w-3" />
              {node.type === 'array' ? t('inspect.addItem') : t('inspect.addProperty')}
            </Button>
          )}
          {keys.length > 0 && (
            <>
              <Button
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() =>
                  act(() => {
                    const copy = duplicateAt(root, keys)
                    return { root: copy.root, select: pathOf(copy.root, copy.keys) }
                  })
                }
              >
                <IconCopyPlus className="mr-1 h-3 w-3" />
                {t('inspect.duplicate')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                onClick={() => act(() => ({ root: deleteAt(root, keys), select: node.parent }))}
              >
                <IconTrash className="mr-1 h-3 w-3" />
                {t('inspect.delete')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function ValueEditor({ json, readOnly, onApply }: { json: string; readOnly: boolean; onApply: (value: unknown) => void }) {
  const t = useTranslations('JsonStudio')
  const tooLarge = json.length > MAX_EDIT
  const [draft, setDraft] = useState(tooLarge ? `${json.slice(0, 2000)}\n…` : json)
  const [error, setError] = useState<string | null>(null)
  const locked = readOnly || tooLarge
  const dirty = !locked && draft !== json

  const apply = () => {
    try {
      onApply(JSON.parse(draft))
    } catch (e) {
      // A bad edit never reaches the document.
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-1.5">
      <label className="text-xs text-muted-foreground" htmlFor="json-studio-value">
        {t('inspect.value')}
      </label>
      <textarea
        id="json-studio-value"
        value={draft}
        readOnly={locked}
        spellCheck={false}
        rows={Math.min(12, Math.max(2, draft.split('\n').length))}
        onChange={(e) => {
          setDraft(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && dirty) {
            e.preventDefault()
            apply()
          }
          if (e.key === 'Escape' && dirty) {
            e.stopPropagation()
            setDraft(json)
            setError(null)
          }
        }}
        className="w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-xs outline-none focus-visible:border-primary/50"
      />
      {tooLarge && <p className="text-[11px] text-muted-foreground">{t('inspect.tooLarge')}</p>}
      {error && <p className="break-words text-[11px] text-destructive">{error}</p>}
      {dirty && (
        <div className="flex items-center gap-1.5">
          <Button size="sm" className="h-7 px-2 text-xs" onClick={apply}>
            {t('inspect.apply')}
            <kbd className="ml-1.5 text-[10px] opacity-70">⌘↵</kbd>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setDraft(json)
              setError(null)
            }}
          >
            {t('inspect.revert')}
          </Button>
        </div>
      )}
    </div>
  )
}

interface SearchPaneProps {
  root: unknown
  selected: string | null
  onSelect: (path: string) => void
  query: string
  onQuery: (query: string) => void
  options: SearchOptions
  onOptions: (options: SearchOptions) => void
}

const TOGGLES = [
  ['caseSensitive', 'Aa'],
  ['exact', '“ ”'],
  ['regex', '.*'],
] as const

function SearchPane({ root, selected, onSelect, query, onQuery, options, onOptions }: SearchPaneProps) {
  const t = useTranslations('JsonStudio')
  const deferredQuery = useDeferredValue(query)
  const result = useMemo(() => searchDocument(root, deferredQuery, options), [root, deferredQuery, options])
  const { hits } = result
  const at = hits.findIndex((h) => h.path === selected)

  const step = (by: number) => {
    if (hits.length) onSelect(hits[(at + by + hits.length) % hits.length].path)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-1.5 border-b border-border p-2">
        <Input
          autoFocus
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') step(e.shiftKey ? -1 : 1)
          }}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          className="h-8 font-mono text-xs"
        />
        <div className="flex items-center gap-1">
          {TOGGLES.map(([id, glyph]) => (
            <Button
              key={id}
              variant={options[id] ? 'secondary' : 'ghost'}
              size="sm"
              className="h-6 px-1.5 font-mono text-[11px]"
              aria-pressed={options[id]}
              aria-label={t(`search.${id}`)}
              title={t(`search.${id}`)}
              onClick={() => onOptions({ ...options, [id]: !options[id] })}
            >
              {glyph}
            </Button>
          ))}
          {query && !result.error && (
            <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
              {t('search.results', { count: result.total })}
            </span>
          )}
        </div>
        {result.error && <p className="break-words text-[11px] text-destructive">{result.error}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!query ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {root === undefined ? t('inspect.noDocument') : t('search.hint')}
          </div>
        ) : (
          <ul className="py-1">
            {hits.map((hit, i) => (
              <li key={`${hit.on}:${hit.path}`}>
                <button
                  aria-current={i === at ? 'true' : undefined}
                  className={cn(
                    'flex w-full flex-col gap-0.5 px-3 py-1 text-left hover:bg-foreground/[0.04]',
                    i === at && 'bg-primary/10',
                  )}
                  onClick={() => onSelect(hit.path)}
                >
                  <span className="truncate font-mono text-[11px]">{hit.path}</span>
                  {hit.preview && <span className="truncate font-mono text-[11px] text-muted-foreground">{hit.preview}</span>}
                </button>
              </li>
            ))}
            {result.total > hits.length && (
              <li className="px-3 py-2 text-[11px] text-muted-foreground">
                {t('search.capped', { count: hits.length })}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
