'use client'

import { Link } from '@/lib/nav'
import { useTranslations } from 'use-intl'
import { cn } from '@/lib/utils'
import { searchGridId, searchRowId } from './dashboard-search-bar'
import { ToolCard, ToolGlyph, ToolPin } from './dashboard-tool-card'
import type { CatalogTool } from './catalog'

type GridProps = {
  items: CatalogTool[]
  isPinned: (path: string) => boolean
  onTogglePin: (path: string) => void
}

export function DashboardToolGrid({ items, isPinned, onTogglePin }: GridProps) {
  return (
    <ul className="library-grid">
      {items.map(tool => (
        <ToolCard key={tool.path} tool={tool} pinned={isPinned(tool.path)} onTogglePin={() => onTogglePin(tool.path)} />
      ))}
    </ul>
  )
}

export function DashboardSearchResults({ items, isPinned, onTogglePin, activePath }: GridProps & {
  activePath: string
}) {
  const t = useTranslations('Dashboard')
  return (
    <div role="grid" id={searchGridId} className="library-results" aria-label={t('results', { count: items.length })}>
      {items.map(tool => (
        <div role="row" key={tool.path} id={searchRowId(tool.path)} aria-selected={activePath === tool.path}
          className={cn('library-result library-pinnable', activePath === tool.path && 'foundation-selected')}>
          <div role="gridcell" className="min-w-0">
            <Link href={tool.path} className="library-result-link foundation-focus">
              <ToolGlyph tool={tool} />
              <span className="library-result-copy">
                <span className="library-tool-name">{tool.title}</span>
                {tool.description && <span className="library-description">{tool.description}</span>}
              </span>
              <span className="library-result-category">{tool.category}</span>
            </Link>
          </div>
          <div role="gridcell" className="library-result-pin">
            <ToolPin tool={tool} pinned={isPinned(tool.path)} onTogglePin={() => onTogglePin(tool.path)} />
          </div>
        </div>
      ))}
    </div>
  )
}
