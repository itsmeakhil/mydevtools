'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { toast } from 'sonner'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp, ChevronDown, Columns3, Download, Search } from 'lucide-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { downloadFile } from '@/lib/desktop/save-file'
import { rowsToCSV, rowsToXlsxFile } from '@/lib/csv-excel-json-utils'
import {
  applyView,
  buildTable,
  cellText,
  pickColumns,
  tableSources,
  toMarkdown,
  transpose,
  valueAt,
  type TableSource,
  type TableView,
} from '@/lib/json-studio/table'
import { pathOf } from '@/lib/json-studio/diff'
import { parsePath } from '@/lib/json-studio/select'
import type { ParseResult } from '@/lib/json-studio/stats'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const ROW_HEIGHT = 30

/** The array a Table or Chart view reads, with a picker when the document holds several. */
export function useTableSource(parsed: ParseResult) {
  const [chosen, setChosen] = useState<string | null>(null)
  const sources = useMemo(() => (parsed.ok ? tableSources(parsed.value) : []), [parsed])
  const source: TableSource | undefined = sources.find((s) => s.path === chosen) ?? sources[0]
  const value = useMemo(
    () => (parsed.ok && source ? valueAt(parsed.value, source.keys) : undefined),
    [parsed, source],
  )
  return { sources, source, value, setSource: setChosen }
}

export function SourcePicker({
  sources,
  source,
  onChange,
  label,
}: {
  sources: TableSource[]
  source: TableSource | undefined
  onChange: (path: string) => void
  label: string
}) {
  if (sources.length < 2 || !source) return null
  return (
    <Select value={source.path} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-auto max-w-[200px] gap-1 text-xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sources.map((s) => (
          <SelectItem key={s.path} value={s.path} className="font-mono text-xs">
            {s.path} ({s.count})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

interface TableLensProps {
  parsed: ParseResult
  docName: string
  selected: string | null
  onSelect: (path: string) => void
}

export function TableLens({ parsed, docName, selected, onSelect }: TableLensProps) {
  const t = useTranslations('JsonStudio')
  const { copyToClipboard } = useCopyToClipboard()
  const { sources, source, value, setSource } = useTableSource(parsed)
  const [flatten, setFlatten] = useState(true)
  const [transposed, setTransposed] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [view, setView] = useState<TableView>({ search: '', filters: {}, sort: null })
  const [widths, setWidths] = useState<Record<string, number>>({})
  const scrollRef = useRef<HTMLDivElement>(null)

  const table = useMemo(() => buildTable(value, flatten), [value, flatten])
  const columns = useMemo(() => table.columns.filter((c) => !hidden.has(c)), [table, hidden])
  const rows = useMemo(() => applyView(table, view), [table, view])
  const shown = useMemo(
    () => (transposed ? transpose({ columns, rows }, t('table.field')) : { columns, rows }),
    [transposed, columns, rows, t],
  )

  const virtualizer = useVirtualizer({
    count: shown.rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })
  // Rows keep their place in the document through sorting and filtering, so a row maps to a path.
  const origin = useMemo(() => new Map(table.rows.map((row, i) => [row, i])), [table])
  const isList = Array.isArray(value)
  const rowKeys = (row: (typeof rows)[number]) => (isList ? [...(source?.keys ?? []), origin.get(row) ?? 0] : source?.keys ?? [])
  const selectedRow = useMemo(() => {
    if (!selected || !source || !isList || transposed) return -1
    const keys = parsePath(selected)
    const at = keys[source.keys.length]
    if (typeof at !== 'number' || source.keys.some((k, i) => keys[i] !== k)) return -1
    return rows.findIndex((row) => origin.get(row) === at)
  }, [selected, source, isList, transposed, rows, origin])

  // A row selected in another view is scrolled into sight.
  useEffect(() => {
    if (selectedRow >= 0) virtualizer.scrollToIndex(selectedRow, { align: 'auto' })
    // The virtualizer is a new object every render; the row is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRow])

  const pickCell = (row: (typeof rows)[number], column: string) => {
    if (transposed || !parsed.ok) return
    const keys = rowKeys(row)
    const item = valueAt(parsed.value, keys)
    // Flattened columns ("a.b") are not keys of the row itself; those select the row.
    const own = item !== null && typeof item === 'object' && !Array.isArray(item) && column in item
    onSelect(pathOf(parsed.value, own ? [...keys, column] : keys))
  }

  const resize = (column: string, e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault()
    const handle = e.currentTarget
    const startX = e.clientX
    const startWidth = handle.parentElement?.offsetWidth ?? 120
    handle.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) =>
      setWidths((w) => ({ ...w, [column]: Math.max(48, Math.round(startWidth + ev.clientX - startX)) }))
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
  }
  const sized = (column: string) =>
    widths[column] ? { width: widths[column], minWidth: widths[column], maxWidth: widths[column] } : undefined

  const items = virtualizer.getVirtualItems()
  const padTop = items[0]?.start ?? 0
  const padBottom = virtualizer.getTotalSize() - (items[items.length - 1]?.end ?? 0)

  if (!parsed.ok || value === undefined) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        {parsed.ok === false ? t('toastInvalidJson') : t('table.empty')}
      </div>
    )
  }

  const toggleSort = (column: string) =>
    setView((v) => ({
      ...v,
      sort:
        v.sort?.column !== column
          ? { column, dir: 'asc' }
          : v.sort.dir === 'asc'
            ? { column, dir: 'desc' }
            : null,
    }))

  const exportAs = async (kind: 'csv' | 'xlsx' | 'md') => {
    const out = pickColumns(shown.rows, shown.columns)
    try {
      if (kind === 'csv') downloadFile(rowsToCSV(out), `${docName}.csv`, 'text/csv')
      else if (kind === 'md') downloadFile(toMarkdown(shown.columns, out), `${docName}.md`, 'text/markdown')
      else await rowsToXlsxFile(out, 'Sheet1', `${docName}.xlsx`)
    } catch {
      toast.error(t('convert.failed'))
    }
  }

  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <Button variant={on ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2 text-xs" aria-pressed={on} onClick={onClick}>
      {label}
    </Button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <SourcePicker sources={sources} source={source} onChange={setSource} label={t('table.source')} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={view.search}
            onChange={(e) => setView((v) => ({ ...v, search: e.target.value }))}
            placeholder={t('table.search')}
            aria-label={t('table.search')}
            className="h-8 w-[150px] pl-7 text-xs"
          />
        </div>
        {toggle(t('table.flatten'), flatten, () => setFlatten((f) => !f))}
        {toggle(t('table.transpose'), transposed, () => setTransposed((f) => !f))}
        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
            {t('table.rows', { count: rows.length })}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs">
                <Columns3 className="mr-1 h-3.5 w-3.5" />
                {columns.length}/{table.columns.length}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[320px] overflow-y-auto">
              {table.columns.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c}
                  checked={!hidden.has(c)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(on) =>
                    setHidden((prev) => {
                      const next = new Set(prev)
                      if (on) next.delete(c)
                      else next.add(c)
                      return next
                    })
                  }
                  className="font-mono text-xs"
                >
                  {c}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" className="h-8 px-2 text-xs">
                <Download className="mr-1 h-3.5 w-3.5" />
                {t('graph.export')}
                <ChevronDown className="ml-1 h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportAs('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportAs('xlsx')}>Excel</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportAs('md')}>Markdown</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-card">
        {/* Stretching to the pane would hand a narrowed column its width straight back. */}
        <table className={`w-max border-separate border-spacing-0 text-xs ${Object.keys(widths).length ? '' : 'min-w-full'}`}>
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              <th className="w-10 border-b border-r border-border px-2 py-1.5 text-right font-normal text-muted-foreground">#</th>
              {shown.columns.map((c) => {
                const dir = !transposed && view.sort?.column === c ? view.sort.dir : null
                return (
                  <th
                    key={c}
                    aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}
                    style={sized(c)}
                    className="relative border-b border-r border-border p-0 text-left font-medium"
                  >
                    <button
                      className="flex w-full items-center gap-1 px-2 py-1.5 font-mono hover:bg-foreground/[0.04] disabled:hover:bg-transparent"
                      disabled={transposed}
                      onClick={() => toggleSort(c)}
                    >
                      <span className={widths[c] ? 'truncate' : 'max-w-[240px] truncate'}>{c}</span>
                      {dir === 'asc' && <ArrowUp className="h-3 w-3 text-primary" />}
                      {dir === 'desc' && <ArrowDown className="h-3 w-3 text-primary" />}
                    </button>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`${t('table.resize')}: ${c}`}
                      className="absolute -right-0.5 top-0 z-10 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/40"
                      onPointerDown={(e) => resize(c, e)}
                      onDoubleClick={() => setWidths((w) => Object.fromEntries(Object.entries(w).filter(([k]) => k !== c)))}
                    />
                  </th>
                )
              })}
            </tr>
            {!transposed && (
              <tr>
                <th className="border-b border-r border-border" />
                {shown.columns.map((c) => (
                  <th key={c} className="border-b border-r border-border p-0.5 font-normal">
                    <input
                      value={view.filters[c] ?? ''}
                      onChange={(e) => setView((v) => ({ ...v, filters: { ...v.filters, [c]: e.target.value } }))}
                      placeholder={t('table.filter')}
                      aria-label={`${t('table.filter')}: ${c}`}
                      className="h-6 w-full min-w-[70px] rounded border border-transparent bg-transparent px-1.5 font-mono text-[11px] outline-none placeholder:text-muted-foreground/50 hover:border-border focus-visible:border-primary/50"
                    />
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {padTop > 0 && <tr style={{ height: padTop }} />}
            {items.map((item) => {
              const row = shown.rows[item.index]
              return (
                <tr
                  key={item.index}
                  style={{ height: ROW_HEIGHT }}
                  aria-selected={item.index === selectedRow}
                  className={item.index === selectedRow ? 'bg-primary/10' : 'hover:bg-foreground/[0.03]'}
                >
                  <td className="border-b border-r border-border px-2 text-right tabular-nums text-muted-foreground">
                    {item.index + 1}
                  </td>
                  {shown.columns.map((c) => {
                    const text = cellText(row[c])
                    return (
                      <td
                        key={c}
                        title={text}
                        style={sized(c)}
                        onClick={() => pickCell(row, c)}
                        onDoubleClick={() => void copyToClipboard(text, { successMessage: t('toastCopied') })}
                        className={
                          'max-w-[320px] truncate border-b border-r border-border px-2 font-mono' +
                          (typeof row[c] === 'number' ? ' text-right tabular-nums' : '')
                        }
                      >
                        {/* A null is data; a missing property is an empty cell. */}
                        {row[c] === null ? <span className="italic text-muted-foreground">null</span> : text}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {padBottom > 0 && <tr style={{ height: padBottom }} />}
          </tbody>
        </table>
      </div>
    </div>
  )
}
