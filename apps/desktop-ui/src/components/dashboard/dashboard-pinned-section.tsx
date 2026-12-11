'use client'

import { Link } from '@/lib/nav'
import { useRef, useState } from 'react'
import { ChevronDown, Pin } from 'lucide-react'
import { useTranslations } from 'use-intl'
import { Button } from '@/components/ui/button'
import { usePinnedToolsHydrated } from '@/store/pinned-tools-store'
import { ToolContext, ToolGlyph, ToolPin } from './dashboard-tool-card'
import type { CatalogTool } from './catalog'

const initiallyVisible = 6

export function DashboardPinnedSection({ items, onTogglePin }: {
  items: CatalogTool[]
  onTogglePin: (path: string) => void
}) {
  const t = useTranslations('Dashboard')
  const ready = usePinnedToolsHydrated()
  const [expanded, setExpanded] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const visible = expanded ? items : items.slice(0, initiallyVisible)

  return (
    <section ref={sectionRef} className="library-personal-section" aria-labelledby="library-pins-title">
      <div className="library-section-heading">
        <h2 id="library-pins-title" tabIndex={-1} className="foundation-title">{t('sections.pinned')}</h2>
        {ready && items.length > initiallyVisible && (
          <Button variant="ghost" size="sm" aria-expanded={expanded} aria-controls="library-pins"
            className="library-expander" onClick={() => setExpanded(!expanded)}>
            {t(expanded ? 'showLess' : 'showMore')}
            <ChevronDown className={expanded ? 'rotate-180' : undefined} aria-hidden="true" />
          </Button>
        )}
      </div>
      {!ready ? (
        <div className="library-pins" aria-busy="true">
          {[0, 1, 2].map(key => <div key={key} className="library-shortcut library-placeholder" />)}
        </div>
      ) : visible.length === 0 ? (
        <p className="library-empty-pins">
          <Pin size={17} strokeWidth={1.65} aria-hidden="true" />
          <span>{t('pinnedEmpty')}</span>
        </p>
      ) : (
        <ul id="library-pins" className="library-pins">
          {visible.map((tool, index) => {
            const unpin = () => {
              onTogglePin(tool.path)
              requestAnimationFrame(() => {
                const links = sectionRef.current?.querySelectorAll<HTMLAnchorElement>('li a')
                const next = links?.[index] ?? links?.[index - 1] ?? sectionRef.current?.querySelector('h2')
                next?.focus()
              })
            }
            return (
              <ToolContext key={tool.path} tool={tool} pinned onTogglePin={unpin}>
                <li className="library-shortcut library-pinnable">
                  <Link href={tool.path} className="library-shortcut-link foundation-focus">
                    <ToolGlyph tool={tool} />
                    <span className="library-tool-name">{tool.title}</span>
                  </Link>
                  <ToolPin tool={tool} pinned onTogglePin={unpin} />
                </li>
              </ToolContext>
            )
          })}
        </ul>
      )}
    </section>
  )
}
