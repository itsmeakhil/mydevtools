'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { ChevronDown, Download } from 'lucide-react'
import { downloadFile } from '@/lib/desktop/save-file'
import {
  buildChart,
  formatNumber,
  niceTicks,
  numericColumns,
  summarize,
  type ChartData,
  type ChartSort,
} from '@/lib/json-studio/chart'
import { buildTable } from '@/lib/json-studio/table'
import type { ParseResult } from '@/lib/json-studio/stats'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EXPORT_PADDING, serializeGraphSvg, svgToPngBlob } from './graph-canvas'
import { SourcePicker, useTableSource } from './table-lens'

const TYPES = ['bar', 'hbar', 'line', 'area', 'pie', 'donut'] as const
type ChartType = (typeof TYPES)[number]
const SORTS: ChartSort[] = ['original', 'desc', 'asc', 'label']
const TOPS = ['5', '10', '20', '50', 'all']
/** One accent, stepped by opacity: series stay in the user's colour (DESIGN.md). */
const STEPS = [1, 0.6, 0.38, 0.22]
const MAX_SERIES = STEPS.length
const MAX_SLICES = 10
const NO_LABEL = '__row__'

const clip = (label: string, max: number) => (label.length > max ? `${label.slice(0, max - 1)}…` : label)

/** A bar with a rounded data end and a square end on the baseline. */
function barPath(x: number, base: number, end: number, thickness: number, horizontal: boolean): string {
  const r = Math.min(3, thickness / 2, Math.abs(end - base))
  const s = end < base ? 1 : -1 // direction from the data end back to the baseline
  return horizontal
    ? `M${base},${x}H${end + s * r}Q${end},${x} ${end},${x + r}V${x + thickness - r}Q${end},${x + thickness} ${end + s * r},${x + thickness}H${base}Z`
    : `M${x},${base}V${end + s * r}Q${x},${end} ${x + r},${end}H${x + thickness - r}Q${x + thickness},${end} ${x + thickness},${end + s * r}V${base}Z`
}

function Cartesian({ data, type, grid, width, height }: { data: ChartData; type: ChartType; grid: boolean; width: number; height: number }) {
  const horizontal = type === 'hbar'
  const all = data.series.flatMap((s) => s.values)
  const ticks = niceTicks(Math.min(...all), Math.max(...all))
  const [t0, t1] = [ticks[0], ticks[ticks.length - 1]]
  const n = data.labels.length
  const m = horizontal ? { l: 96, r: 16, t: 8, b: 24 } : { l: 48, r: 12, t: 10, b: 36 }
  const plotW = Math.max(10, width - m.l - m.r)
  const plotH = Math.max(10, height - m.t - m.b)
  // value axis: vertical charts grow upward, horizontal ones to the right
  const scale = (v: number) =>
    horizontal ? m.l + ((v - t0) / (t1 - t0)) * plotW : m.t + (1 - (v - t0) / (t1 - t0)) * plotH
  const band = (horizontal ? plotH : plotW) / Math.max(1, n)
  const bandStart = (i: number) => (horizontal ? m.t : m.l) + i * band
  const every = Math.ceil(n / Math.max(1, Math.floor((horizontal ? plotH : plotW) / (horizontal ? 16 : 56))))
  const bars = type === 'bar' || horizontal
  const thickness = Math.max(1, Math.min(28, (band * 0.72 - (data.series.length - 1) * 2) / data.series.length))
  const group = thickness * data.series.length + (data.series.length - 1) * 2

  return (
    <>
      {ticks.map((tick) => {
        const at = scale(tick)
        return (
          <g key={tick}>
            {(grid || tick === 0) && (
              <line
                x1={horizontal ? at : m.l}
                x2={horizontal ? at : m.l + plotW}
                y1={horizontal ? m.t : at}
                y2={horizontal ? m.t + plotH : at}
                className={tick === 0 ? 'stroke-muted-foreground/60' : 'stroke-border'}
                strokeWidth={1}
              />
            )}
            <text
              x={horizontal ? at : m.l - 6}
              y={horizontal ? m.t + plotH + 14 : at + 3}
              textAnchor={horizontal ? 'middle' : 'end'}
              className="fill-muted-foreground text-[10px] tabular-nums"
            >
              {formatNumber(tick)}
            </text>
          </g>
        )
      })}

      {data.labels.map((label, i) =>
        i % every === 0 ? (
          <text
            key={i}
            x={horizontal ? m.l - 6 : bandStart(i) + band / 2}
            y={horizontal ? bandStart(i) + band / 2 + 3 : m.t + plotH + 14}
            textAnchor={horizontal ? 'end' : 'middle'}
            className="fill-muted-foreground text-[10px]"
          >
            {clip(label, horizontal ? 14 : Math.max(4, Math.floor((band * every) / 6)))}
          </text>
        ) : null,
      )}

      {data.series.map((series, si) => {
        if (bars) {
          return series.values.map((v, i) => (
            <path
              key={`${si}-${i}`}
              d={barPath(bandStart(i) + (band - group) / 2 + si * (thickness + 2), scale(0), scale(v), thickness, horizontal)}
              className="fill-primary"
              fillOpacity={STEPS[si]}
            >
              <title>{`${data.labels[i]} · ${series.name}: ${v}`}</title>
            </path>
          ))
        }
        const points = series.values.map((v, i) => [bandStart(i) + band / 2, scale(v)] as const)
        const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('')
        return (
          <g key={si}>
            {type === 'area' && points.length > 0 && (
              <path
                d={`${line}L${points[points.length - 1][0]},${scale(0)}L${points[0][0]},${scale(0)}Z`}
                className="fill-primary"
                fillOpacity={0.14}
              />
            )}
            <path d={line} fill="none" className="stroke-primary" strokeOpacity={STEPS[si]} strokeWidth={2} strokeLinejoin="round" />
            {points.map(([x, y], i) => (
              // The visible dot is small; the transparent ring makes it easy to hover.
              <g key={i}>
                {n <= 40 && <circle cx={x} cy={y} r={3} className="fill-primary" fillOpacity={STEPS[si]} />}
                <circle cx={x} cy={y} r={9} fill="transparent" stroke="none">
                  <title>{`${data.labels[i]} · ${series.name}: ${series.values[i]}`}</title>
                </circle>
              </g>
            ))}
          </g>
        )
      })}
    </>
  )
}

function Pie({ data, donut, other, width, height }: { data: ChartData; donut: boolean; other: string; width: number; height: number }) {
  // Positive values only, largest first; the tail folds into one "Other" slice.
  const all = data.labels
    .map((label, i) => ({ label, value: data.series[0].values[i] }))
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value)
  const head = all.slice(0, MAX_SLICES - 1)
  const tail = all.slice(MAX_SLICES - 1)
  const slices = tail.length > 1 ? [...head, { label: other, value: tail.reduce((a, s) => a + s.value, 0) }] : all
  const total = slices.reduce((a, s) => a + s.value, 0)
  const cx = width / 2
  const cy = height / 2
  const r = Math.max(10, Math.min(width / 2 - 90, height / 2 - 24))
  const inner = donut ? r * 0.58 : 0
  const point = (angle: number, radius: number) => [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)] as const
  // Where each slice starts: the running total of the ones before it.
  const starts = slices.map((_, i) => (slices.slice(0, i).reduce((a, s) => a + s.value, 0) / total) * Math.PI * 2)

  return (
    <>
      {slices.map((slice, i) => {
        const start = starts[i]
        const sweep = (slice.value / total) * Math.PI * 2
        const end = start + sweep
        const mid = start + sweep / 2
        const large = sweep > Math.PI ? 1 : 0
        const [x0, y0] = point(start, r)
        const [x1, y1] = point(Math.min(end, start + Math.PI * 2 - 1e-4), r)
        const [x2, y2] = point(Math.min(end, start + Math.PI * 2 - 1e-4), inner)
        const [x3, y3] = point(start, inner)
        const [lx, ly] = point(mid, r + 12)
        return (
          <g key={i}>
            <path
              d={`M${x0},${y0}A${r},${r} 0 ${large} 1 ${x1},${y1}L${x2},${y2}${inner ? `A${inner},${inner} 0 ${large} 0 ${x3},${y3}` : ''}Z`}
              className="fill-primary stroke-card"
              strokeWidth={2}
              fillOpacity={1 - (i / Math.max(1, slices.length)) * 0.82}
            >
              <title>{`${slice.label}: ${slice.value} (${((slice.value / total) * 100).toFixed(1)}%)`}</title>
            </path>
            {sweep > 0.22 && (
              <text x={lx} y={ly + 3} textAnchor={Math.sin(mid) >= 0 ? 'start' : 'end'} className="fill-muted-foreground text-[10px]">
                {`${clip(slice.label, 16)} ${((slice.value / total) * 100).toFixed(0)}%`}
              </text>
            )}
          </g>
        )
      })}
      {donut && (
        <text x={cx} y={cy + 5} textAnchor="middle" className="fill-foreground text-sm font-medium tabular-nums">
          {formatNumber(total)}
        </text>
      )}
    </>
  )
}

export function ChartLens({ parsed, docName }: { parsed: ParseResult; docName: string }) {
  const t = useTranslations('JsonStudio')
  const { sources, source, value, setSource } = useTableSource(parsed)
  const [type, setType] = useState<ChartType>('bar')
  const [labelChoice, setLabelChoice] = useState<string | null>(null)
  const [valueChoice, setValueChoice] = useState<string[] | null>(null)
  const [sort, setSort] = useState<ChartSort>('original')
  const [top, setTop] = useState('20')
  const [legend, setLegend] = useState(true)
  const [grid, setGrid] = useState(true)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const boxRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const contentRef = useRef<SVGGElement>(null)

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }),
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const table = useMemo(() => buildTable(value, true), [value])
  const numeric = useMemo(() => numericColumns(table.columns, table.rows), [table])
  // Defaults: first text column as the label, first number column as the value.
  const labelColumn =
    labelChoice === NO_LABEL
      ? null
      : labelChoice && table.columns.includes(labelChoice)
        ? labelChoice
        : table.columns.find((c) => !numeric.includes(c)) ?? null
  const chosen = valueChoice?.filter((c) => numeric.includes(c)) ?? []
  // An id column is numeric but rarely what anyone wants to chart first.
  const valueColumns = chosen.length ? chosen : [numeric.find((c) => !/(^|[._])_?id$/i.test(c)) ?? numeric[0]].filter(Boolean)
  const single = type === 'pie' || type === 'donut'

  const data = useMemo(
    () => buildChart(table.rows, labelColumn, single ? valueColumns.slice(0, 1) : valueColumns, sort, top === 'all' ? null : Number(top)),
    [table, labelColumn, valueColumns, single, sort, top],
  )
  const stats = useMemo(() => (data.series[0] ? summarize(data.series[0].values) : null), [data])

  const exportAs = async (format: 'svg' | 'png') => {
    if (!svgRef.current || !contentRef.current) return
    const serialized = serializeGraphSvg(svgRef.current, contentRef.current, size)
    if (format === 'svg') return downloadFile(new Blob([serialized], { type: 'image/svg+xml' }), `${docName}-chart.svg`)
    const blob = await svgToPngBlob(serialized, size.width + EXPORT_PADDING * 2, size.height + EXPORT_PADDING * 2)
    if (blob) downloadFile(blob, `${docName}-chart.png`)
  }

  const ready = parsed.ok && valueColumns.length > 0 && data.labels.length > 0
  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <Button variant={on ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2 text-xs" aria-pressed={on} onClick={onClick}>
      {label}
    </Button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <SourcePicker sources={sources} source={source} onChange={setSource} label={t('table.source')} />
        <Select value={type} onValueChange={(v) => setType(v as ChartType)}>
          <SelectTrigger className="h-8 w-auto gap-1 text-xs" aria-label={t('chart.type')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPES.map((id) => (
              <SelectItem key={id} value={id} className="text-xs">
                {t(`chart.types.${id}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={labelColumn ?? NO_LABEL} onValueChange={setLabelChoice}>
          <SelectTrigger className="h-8 w-auto max-w-[150px] gap-1 text-xs" aria-label={t('chart.label')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_LABEL} className="text-xs">
              {t('chart.rowNumber')}
            </SelectItem>
            {table.columns.map((c) => (
              <SelectItem key={c} value={c} className="font-mono text-xs">
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 max-w-[170px] gap-1 px-2 text-xs" disabled={!numeric.length}>
              <span className="truncate font-mono">{valueColumns.join(', ') || t('chart.values')}</span>
              <ChevronDown className="h-3 w-3 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[320px] overflow-y-auto">
            {numeric.map((c) => {
              const on = valueColumns.includes(c)
              return (
                <DropdownMenuCheckboxItem
                  key={c}
                  checked={on}
                  // One axis only, so a handful of series at most; the last one cannot be removed.
                  disabled={on ? valueColumns.length === 1 : valueColumns.length >= MAX_SERIES}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(next) =>
                    setValueChoice(next ? [...valueColumns, c] : valueColumns.filter((v) => v !== c))
                  }
                  className="font-mono text-xs"
                >
                  {c}
                </DropdownMenuCheckboxItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select value={sort} onValueChange={(v) => setSort(v as ChartSort)}>
          <SelectTrigger className="h-8 w-auto gap-1 text-xs" aria-label={t('chart.sort')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((id) => (
              <SelectItem key={id} value={id} className="text-xs">
                {t(`chart.sorts.${id}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={top} onValueChange={setTop}>
          <SelectTrigger className="h-8 w-auto gap-1 text-xs" aria-label={t('chart.top')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TOPS.map((id) => (
              <SelectItem key={id} value={id} className="text-xs">
                {id === 'all' ? t('chart.all') : t('chart.topN', { count: Number(id) })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!single && valueColumns.length > 1 && toggle(t('chart.legend'), legend, () => setLegend((v) => !v))}
        {!single && toggle(t('chart.grid'), grid, () => setGrid((v) => !v))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="ml-auto h-8 px-2 text-xs" disabled={!ready}>
              <Download className="mr-1 h-3.5 w-3.5" />
              {t('graph.export')}
              <ChevronDown className="ml-1 h-3 w-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => void exportAs('png')}>{t('graph.exportPng')}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void exportAs('svg')}>{t('graph.exportSvg')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {ready && (legend || stats) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          {legend &&
            !single &&
            data.series.length > 1 &&
            data.series.map((s, i) => (
              <span key={s.name} className="flex items-center gap-1.5 font-mono text-foreground">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" style={{ opacity: STEPS[i] }} />
                {s.name}
              </span>
            ))}
          {stats && (
            <span className="ml-auto flex flex-wrap gap-x-3 tabular-nums">
              {single || data.series.length === 1 ? null : <span className="font-mono">{data.series[0].name}</span>}
              <span>{t('chart.sum', { value: formatNumber(stats.sum) })}</span>
              <span>{t('chart.avg', { value: formatNumber(stats.avg) })}</span>
              <span>{t('chart.min', { value: formatNumber(stats.min) })}</span>
              <span>{t('chart.max', { value: formatNumber(stats.max) })}</span>
            </span>
          )}
        </div>
      )}

      <div ref={boxRef} className="relative min-h-0 flex-1 bg-card">
        {!ready ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            {parsed.ok === false ? t('toastInvalidJson') : parsed.ok && !numeric.length ? t('chart.noNumbers') : t('table.empty')}
          </div>
        ) : (
          size.width > 0 && (
            <svg ref={svgRef} width={size.width} height={size.height} role="img" aria-label={t('lens.chart')} className="absolute inset-0 bg-card">
              <g ref={contentRef}>
                {single ? (
                  <Pie data={data} donut={type === 'donut'} other={t('chart.other')} width={size.width} height={size.height} />
                ) : (
                  <Cartesian data={data} type={type} grid={grid} width={size.width} height={size.height} />
                )}
              </g>
            </svg>
          )
        )}
      </div>
    </div>
  )
}
