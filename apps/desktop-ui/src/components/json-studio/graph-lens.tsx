'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Maximize,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { GraphCanvas, type GraphCanvasHandle } from './graph-canvas'
import { NodeTableDialog } from './node-table-dialog'
import {
  ancestorIds,
  jsonToGraph,
  searchGraph,
  tableFromValue,
  HARD_NODE_CAP,
  type JsonGraph,
} from '@/lib/json-visualizer'
import { nearestSpan } from '@/lib/json-studio/diff'

interface GraphLensProps {
  text: string
  /** Path selected in any view. A primitive selects the node that holds it. */
  selected: string | null
  onSelect: (path: string | null) => void
  /** Opens the inspector on the selected node. */
  onInspect: () => void
}

const collapsible = (graph: JsonGraph) =>
  new Set(graph.nodes.filter((n) => n.depth >= 1 && n.childIds.length > 0).map((n) => n.id))

function IconBtn({ label, Icon, onClick, disabled }: { label: string; Icon: typeof ZoomIn; onClick: () => void; disabled?: boolean }) {
  return (
    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      <Icon className="h-3.5 w-3.5" />
    </Button>
  )
}

export function GraphLens({ text, selected, onSelect, onInspect }: GraphLensProps) {
  const t = useTranslations('JsonStudio.graph')
  const { copyToClipboard } = useCopyToClipboard()
  const canvasRef = useRef<GraphCanvasHandle>(null)

  const [graph, setGraph] = useState<JsonGraph | null>(null)
  const [tooLarge, setTooLarge] = useState(false)
  const [largeNotice, setLargeNotice] = useState(false)
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const [activeHit, setActiveHit] = useState(0)
  const [tableOpen, setTableOpen] = useState(false)

  // Debounced: laying out a graph on every keystroke is wasted work.
  useEffect(() => {
    const timer = setTimeout(() => {
      setActiveHit(0)
      if (!text.trim()) {
        setGraph(null)
        setTooLarge(false)
        setLargeNotice(false)
        return
      }
      const result = jsonToGraph(text)
      if (result.ok) {
        setGraph(result.graph)
        setTooLarge(false)
        setLargeNotice(result.collapseByDefault)
        setCollapsedIds(result.collapseByDefault ? collapsible(result.graph) : new Set())
      } else if (result.tooLarge) {
        setGraph(null)
        setTooLarge(true)
      }
      // A parse error keeps the last valid graph; the status bar reports it.
    }, 300)
    return () => clearTimeout(timer)
  }, [text])

  const hits = useMemo(() => (graph ? searchGraph(graph, query) : []), [graph, query])
  const hitSet = useMemo(() => new Set(hits), [hits])
  const activeHitId = hits.length > 0 ? hits[Math.min(activeHit, hits.length - 1)] : null

  /** Expands the path to a node and pans the canvas to it. */
  const navigateTo = useCallback(
    (id: string) => {
      if (!graph) return
      setCollapsedIds((prev) => {
        const ancestors = ancestorIds(graph, id)
        if (!ancestors.some((a) => prev.has(a))) return prev
        const next = new Set(prev)
        ancestors.forEach((a) => next.delete(a))
        return next
      })
      // wait for the expanded layout to commit before centering
      requestAnimationFrame(() => requestAnimationFrame(() => canvasRef.current?.centerOn(id)))
    },
    [graph],
  )

  const goToHit = (index: number) => {
    if (hits.length === 0) return
    const idx = (index + hits.length) % hits.length
    setActiveHit(idx)
    navigateTo(hits[idx])
  }

  const onQueryChange = (value: string) => {
    setQuery(value)
    setActiveHit(0)
    if (!value.trim() || !graph) return
    const newHits = searchGraph(graph, value)
    if (newHits.length > 0) navigateTo(newHits[0])
  }

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const byPath = useMemo(() => new Map(graph?.nodes.map((n) => [n.path, n])), [graph])
  const selectedNode = useMemo(() => (selected ? nearestSpan(byPath, selected) : null), [byPath, selected])
  const selectedId = selectedNode?.id

  /** The node last clicked here: the canvas only pans to selections made somewhere else. */
  const clicked = useRef<string | null>(null)
  const menuOnNode = useRef(false)
  const pick = (id: string | null) => {
    clicked.current = id
    onSelect(id === null ? null : graph?.nodes.find((n) => n.id === id)?.path ?? null)
  }
  // Runs once per selection, not on every edit: a new graph must not re-centre the canvas.
  const followed = useRef<string | null>(null)
  useEffect(() => {
    if (!graph || followed.current === selected) return
    followed.current = selected
    if (selectedId && selectedId !== clicked.current) navigateTo(selectedId)
    clicked.current = null
  }, [graph, selected, selectedId, navigateTo])
  const selectedTable = useMemo(
    () => (selectedNode ? tableFromValue(selectedNode.value) : null),
    [selectedNode],
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') goToHit(activeHit + (e.shiftKey ? -1 : 1))
            }}
            placeholder={t('searchPlaceholder')}
            className="h-8 w-[170px] pl-7 text-xs"
            aria-label={t('searchPlaceholder')}
          />
        </div>
        {query && (
          <>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {hits.length === 0 ? '0/0' : `${(activeHit % hits.length) + 1}/${hits.length}`}
            </span>
            <IconBtn label={t('prevMatch')} Icon={ChevronLeft} onClick={() => goToHit(activeHit - 1)} disabled={!hits.length} />
            <IconBtn label={t('nextMatch')} Icon={ChevronRight} onClick={() => goToHit(activeHit + 1)} disabled={!hits.length} />
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {graph && (
            <span className="mr-1 hidden text-[11px] tabular-nums text-muted-foreground sm:inline">
              {t('nodeCount', { count: graph.nodeCount })}
            </span>
          )}
          <IconBtn label={t('zoomIn')} Icon={ZoomIn} onClick={() => canvasRef.current?.zoomBy(1.25)} />
          <IconBtn label={t('zoomOut')} Icon={ZoomOut} onClick={() => canvasRef.current?.zoomBy(0.8)} />
          <IconBtn label={t('fitView')} Icon={Maximize} onClick={() => canvasRef.current?.fitView()} />
          <IconBtn label={t('expandAll')} Icon={ChevronsUpDown} onClick={() => setCollapsedIds(new Set())} disabled={!graph} />
          <IconBtn label={t('collapseAll')} Icon={ChevronsDownUp} onClick={() => graph && setCollapsedIds(collapsible(graph))} disabled={!graph} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" className="h-7 px-2 text-xs" disabled={!graph}>
                <Download className="mr-1 h-3.5 w-3.5" />
                {t('export')}
                <ChevronDown className="ml-1 h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void canvasRef.current?.exportImage('png', 'json-graph')}>
                {t('exportPng')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void canvasRef.current?.exportImage('svg', 'json-graph')}>
                {t('exportSvg')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {largeNotice && graph && (
        <div className="border-b border-border bg-muted/50 px-4 py-1.5 text-xs text-muted-foreground">
          {t('largeDocNotice', { count: graph.nodeCount })}
        </div>
      )}

      <ContextMenu>
        <ContextMenuTrigger
          asChild
          // Only a node opens the menu; the empty canvas has nothing to act on.
          onContextMenu={(e) => {
            if (!menuOnNode.current) e.preventDefault()
            menuOnNode.current = false
          }}
        >
          <div className="relative min-h-0 flex-1 bg-muted/40">
            {graph ? (
              <GraphCanvas
                ref={canvasRef}
                label={t('panels.graph')}
                graph={graph}
                collapsedIds={collapsedIds}
                onToggleCollapse={toggleCollapse}
                selectedId={selectedNode?.id ?? null}
                onSelect={pick}
                onNodeMenu={(id) => {
                  menuOnNode.current = true
                  pick(id)
                }}
                searchHits={hitSet}
                activeHitId={query ? activeHitId : null}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
                {tooLarge ? t('tooLarge', { cap: HARD_NODE_CAP.toLocaleString() }) : t('emptyState')}
              </div>
            )}
          </div>
        </ContextMenuTrigger>
        {selectedNode && (
          <ContextMenuContent>
            <ContextMenuItem onClick={onInspect}>{t('inspect')}</ContextMenuItem>
            <ContextMenuItem onClick={() => void copyToClipboard(selectedNode.path, { successMessage: t('pathCopied') })}>
              {t('copyPath')}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() =>
                void copyToClipboard(JSON.stringify(selectedNode.value, null, 2), { successMessage: t('valueCopied') })
              }
            >
              {t('copyValue')}
            </ContextMenuItem>
            {(selectedNode.childIds.length > 0 || selectedTable) && <ContextMenuSeparator />}
            {selectedNode.childIds.length > 0 && (
              <ContextMenuItem onClick={() => toggleCollapse(selectedNode.id)}>
                {collapsedIds.has(selectedNode.id) ? t('expand') : t('collapse')}
              </ContextMenuItem>
            )}
            {selectedTable && <ContextMenuItem onClick={() => setTableOpen(true)}>{t('viewTable')}</ContextMenuItem>}
          </ContextMenuContent>
        )}
      </ContextMenu>

      {selectedNode && (
        <NodeTableDialog
          open={tableOpen}
          onOpenChange={setTableOpen}
          path={selectedNode.path}
          table={selectedTable}
          title={t('tableTitle')}
        />
      )}
    </div>
  )
}
