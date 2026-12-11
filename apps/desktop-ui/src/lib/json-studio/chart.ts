/** Chart model for JSON Studio: series from table rows, summary stats, axis ticks. */
import { cellText, type Row } from './table'

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Columns with at least one finite number. */
export const numericColumns = (columns: string[], rows: Row[]): string[] =>
  columns.filter((c) => rows.some((row) => isNumber(row[c])))

export type ChartSort = 'original' | 'desc' | 'asc' | 'label'
export interface Series {
  name: string
  values: number[]
}
export interface ChartData {
  labels: string[]
  series: Series[]
}

/** One point per row; a non-numeric cell counts as 0. Sorting uses the first value column. */
export function buildChart(
  rows: Row[],
  labelColumn: string | null,
  valueColumns: string[],
  sort: ChartSort,
  top: number | null,
): ChartData {
  let points = rows.map((row, i) => ({
    label: labelColumn ? cellText(row[labelColumn]) : String(i + 1),
    values: valueColumns.map((c) => (isNumber(row[c]) ? row[c] : 0)),
  }))
  if (sort === 'desc') points = [...points].sort((a, b) => b.values[0] - a.values[0])
  if (sort === 'asc') points = [...points].sort((a, b) => a.values[0] - b.values[0])
  if (sort === 'label') points = [...points].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  if (top) points = points.slice(0, top)
  return {
    labels: points.map((p) => p.label),
    series: valueColumns.map((name, i) => ({ name, values: points.map((p) => p.values[i]) })),
  }
}

export function summarize(values: number[]): { sum: number; avg: number; min: number; max: number } | null {
  if (values.length === 0) return null
  const sum = values.reduce((a, b) => a + b, 0)
  return { sum, avg: sum / values.length, min: Math.min(...values), max: Math.max(...values) }
}

/** Round axis ticks covering [min, max] and always including 0. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  const lo = Math.min(0, min)
  const hi = Math.max(0, max)
  if (lo === hi) return [0, 1]
  const rough = (hi - lo) / target
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power
  const ticks: number[] = []
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)))
  if (ticks[ticks.length - 1] < hi) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)))
  return ticks
}

export function formatNumber(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1e9) return `${+(n / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${+(n / 1e6).toFixed(1)}M`
  if (abs >= 1e4) return `${+(n / 1e3).toFixed(1)}K`
  return String(+n.toFixed(2))
}
