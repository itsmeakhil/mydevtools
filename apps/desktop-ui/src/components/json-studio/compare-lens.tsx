'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useTheme } from 'next-themes'
import { IconArrowsExchange, IconBraces, IconChevronDown, IconChevronUp, IconCopy } from '@tabler/icons-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { dynamic } from '@/lib/lazy'
import { sortKeysDeep } from '@/lib/json-utils/sort'
import { defineMdtThemes, mdtThemeName } from '@/lib/monaco-theme'
import { diffCounts, diffValues, type DiffEntry } from '@/lib/json-studio/diff'
import { parseDocument, type ParseResult } from '@/lib/json-studio/stats'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

// monaco-setup first: it points the loader at the bundled Monaco (see LazyMonaco).
const DiffEditor = dynamic(
  () => import('@/lib/monaco-setup').then(() => import('@monaco-editor/react')).then((m) => m.DiffEditor),
  { ssr: false },
)

const MAX_LISTED = 300
const KINDS = ['added', 'removed', 'changed'] as const
const MARK = { added: '+', removed: '−', changed: '~' } as const
const TONE = { added: 'text-primary', removed: 'text-destructive', changed: 'text-foreground' } as const

interface CompareLensProps {
  text: string
  parsed: ParseResult
  /** The other open documents, offered as the right side. */
  others: { id: string; name: string; text: string }[]
  other: string
  onOther: (text: string) => void
  onSetText: (text: string) => void
  onSelect: (path: string) => void
  /** The left side is the active document; when it is locked, nothing here may rewrite it. */
  readOnly: boolean
}

const brief = (value: unknown) => {
  const text = JSON.stringify(value) ?? ''
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}
const summaryLine = (e: DiffEntry) =>
  `${MARK[e.kind]} ${e.path}` +
  (e.kind === 'changed' ? `: ${brief(e.before)} → ${brief(e.after)}` : `: ${brief(e.kind === 'added' ? e.after : e.before)}`)

export function CompareLens({ text, parsed, others, other, onOther, onSetText, onSelect, readOnly }: CompareLensProps) {
  const t = useTranslations('JsonStudio')
  const { copyToClipboard } = useCopyToClipboard()
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<DiffEntry['kind']>>(new Set())
  const [at, setAt] = useState(-1)
  const { resolvedTheme } = useTheme()
  const [normalize, setNormalize] = useState(false)
  // Read by the editor's change listener, which must not mistake the normalised text for typing.
  const normalizeRef = useRef(false)
  const [ignoreOrder, setIgnoreOrder] = useState(false)
  const [ignoreSpace, setIgnoreSpace] = useState(true)

  const otherParsed = useMemo(() => parseDocument(other), [other])
  const both = useMemo(
    () => (parsed.ok && otherParsed.ok ? { a: parsed.value, b: otherParsed.value } : null),
    [parsed, otherParsed],
  )
  const entries = useMemo(() => (both ? diffValues(both.a, both.b, ignoreOrder) : null), [both, ignoreOrder])
  const counts = entries && diffCounts(entries)
  const listed = useMemo(() => entries?.filter((e) => !hiddenKinds.has(e.kind)) ?? [], [entries, hiddenKinds])

  const go = (index: number) => {
    if (!listed.length) return
    const next = (index + listed.length) % listed.length
    setAt(next)
    onSelect(listed[next].path)
  }

  // Normalised view: both sides formatted with sorted keys, so only real changes show as lines.
  const pretty = (value: unknown) => JSON.stringify(sortKeysDeep(value), null, 2)
  const normalized = normalize && both
  const left = normalized ? pretty(both.a) : text
  const right = normalized ? pretty(both.b) : other

  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <Button variant={on ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2 text-xs" aria-pressed={on} onClick={onClick}>
      {label}
    </Button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <Select value="" onValueChange={(id) => onOther(others.find((d) => d.id === id)?.text ?? '')}>
          <SelectTrigger className="h-8 w-auto max-w-[190px] gap-1 text-xs" disabled={!others.length} aria-label={t('compare.pick')}>
            <SelectValue placeholder={t('compare.pick')} />
          </SelectTrigger>
          <SelectContent>
            {others.map((d) => (
              <SelectItem key={d.id} value={d.id} className="text-xs">
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant={normalize ? 'secondary' : 'ghost'}
          size="sm"
          className="h-8 px-2 text-xs"
          aria-pressed={normalize}
          disabled={!both}
          onClick={() => {
            normalizeRef.current = !normalize
            setNormalize(!normalize)
          }}
        >
          {t('compare.normalize')}
        </Button>
        {toggle(t('compare.ignoreOrder'), ignoreOrder, () => setIgnoreOrder((v) => !v))}
        {toggle(t('compare.ignoreSpace'), ignoreSpace, () => setIgnoreSpace((v) => !v))}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={!both || readOnly}
            aria-label={t('compare.formatBoth')}
            title={t('compare.formatBoth')}
            onClick={() => {
              if (!both) return
              onSetText(JSON.stringify(both.a, null, 2))
              onOther(JSON.stringify(both.b, null, 2))
            }}
          >
            <IconBraces className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={!other || readOnly}
            aria-label={t('compare.swap')}
            title={t('compare.swap')}
            onClick={() => {
              onSetText(other)
              onOther(text)
            }}
          >
            <IconArrowsExchange className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
        {counts ? (
          entries?.length === 0 ? (
            <span className="text-primary">{t('compare.identical')}</span>
          ) : (
            <>
              {/* Each count is also a filter for the list below. */}
              {KINDS.map((kind) => (
                <button
                  key={kind}
                  aria-pressed={!hiddenKinds.has(kind)}
                  title={t('compare.filter')}
                  className={`${TONE[kind]} rounded px-1 hover:bg-foreground/[0.06] ${hiddenKinds.has(kind) ? 'line-through opacity-50' : ''}`}
                  onClick={() => {
                    setAt(-1)
                    setHiddenKinds((prev) => {
                      const next = new Set(prev)
                      if (next.has(kind)) next.delete(kind)
                      else next.add(kind)
                      return next
                    })
                  }}
                >
                  {t(`compare.${kind}`, { count: counts[kind] })}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-0.5">
                <span className="mr-1 tabular-nums">{listed.length ? `${at + 1}/${listed.length}` : '0/0'}</span>
                {(
                  [
                    ['previous', IconChevronUp, () => go(at - 1)],
                    ['next', IconChevronDown, () => go(at + 1)],
                    ['copySummary', IconCopy, () => void copyToClipboard(listed.map(summaryLine).join('\n'), { successMessage: t('toastCopied'), errorMessage: t('toastCopyFailed') })],
                  ] as const
                ).map(([id, Icon, run]) => (
                  <Button
                    key={id}
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    disabled={!listed.length}
                    aria-label={t(`compare.${id}`)}
                    title={t(`compare.${id}`)}
                    onClick={run}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </Button>
                ))}
              </div>
            </>
          )
        ) : (
          <span>{other.trim() ? t('compare.needValid') : t('compare.hint')}</span>
        )}
      </div>

      <div className="min-h-0 flex-1">
        <DiffEditor
          height="100%"
          language="json"
          original={left}
          modified={right}
          theme={mdtThemeName(resolvedTheme)}
          beforeMount={defineMdtThemes}
          onMount={(editor) => {
            const model = editor.getModifiedEditor()
            // Typing or pasting on the right side is how "the other document" is supplied.
            model.onDidChangeModelContent(() => {
              if (!normalizeRef.current) onOther(model.getValue())
            })
          }}
          options={{
            readOnly: normalize,
            originalEditable: false,
            renderSideBySide: true,
            ignoreTrimWhitespace: ignoreSpace,
            minimap: { enabled: false },
            fontSize: 12,
            scrollBeyondLastLine: false,
            automaticLayout: true,
          }}
        />
      </div>

      {listed.length > 0 && (
        <ul className="max-h-[30%] shrink-0 overflow-y-auto border-t border-border py-1">
          {listed.slice(0, MAX_LISTED).map((entry, i) => (
            <li key={`${entry.kind}:${entry.path}`}>
              <button
                aria-current={i === at ? 'true' : undefined}
                className={`flex w-full items-center gap-2 px-3 py-0.5 text-left font-mono text-[11px] hover:bg-foreground/[0.04] ${i === at ? 'bg-primary/10' : ''}`}
                onClick={() => go(i)}
              >
                <span className={`w-3 shrink-0 text-center ${TONE[entry.kind]}`}>{MARK[entry.kind]}</span>
                <span className="truncate">{entry.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
