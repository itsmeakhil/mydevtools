'use client'

import { Link } from '@/lib/nav'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useFormatter, useTranslations } from 'use-intl'
import { Button } from '@/components/ui/button'
import { ToolContext, ToolGlyph } from './dashboard-tool-card'
import type { CatalogTool } from './catalog'

const initiallyVisible = 3

export type RecentTool = CatalogTool & { timestamp: number }

export function DashboardRecentTools({ items, isPinned, onTogglePin }: {
  items: RecentTool[]
  isPinned: (path: string) => boolean
  onTogglePin: (path: string) => void
}) {
  const t = useTranslations('Dashboard')
  const format = useFormatter()
  const [expanded, setExpanded] = useState(false)
  if (items.length === 0) return null

  const visible = expanded ? items : items.slice(0, initiallyVisible)
  const now = new Date()

  return (
    <section className="library-personal-section" aria-labelledby="library-recent-title">
      <div className="library-section-heading">
        <h2 id="library-recent-title" className="foundation-title">{t('sections.recentlyUsed')}</h2>
        {items.length > initiallyVisible && (
          <Button variant="ghost" size="sm" aria-expanded={expanded} aria-controls="library-recent"
            className="library-expander" onClick={() => setExpanded(!expanded)}>
            {t(expanded ? 'showLess' : 'showMore')}
            <ChevronDown className={expanded ? 'rotate-180' : undefined} aria-hidden="true" />
          </Button>
        )}
      </div>
      <ul id="library-recent" className="library-recent">
        {visible.map(tool => {
          const opened = new Date(tool.timestamp)
          return (
            <ToolContext key={tool.path} tool={tool} pinned={isPinned(tool.path)} onTogglePin={() => onTogglePin(tool.path)}>
              <li>
                <Link href={tool.path} className="library-recent-link foundation-focus">
                  <ToolGlyph tool={tool} />
                  <span className="library-tool-name">{tool.title}</span>
                  <time dateTime={opened.toISOString()} title={format.dateTime(opened, { dateStyle: 'medium', timeStyle: 'short' })}>
                    {format.relativeTime(opened, { now, style: 'short' })}
                  </time>
                </Link>
              </li>
            </ToolContext>
          )
        })}
      </ul>
    </section>
  )
}
