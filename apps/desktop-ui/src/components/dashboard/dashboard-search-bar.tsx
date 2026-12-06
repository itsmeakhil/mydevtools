'use client'

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export const searchGridId = 'library-search-results'
export const filterInputId = 'library-tool-filter'

export function searchRowId(path: string) {
  return `${searchGridId}-${encodeURIComponent(path)}`
}

export function DashboardSearchBar({ query, onQueryChange, onKeyDown, activePath }: {
  query: string
  onQueryChange: (query: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  activePath?: string
}) {
  const t = useTranslations('Dashboard')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function focusFilter(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (!input.current?.offsetParent || document.querySelector('[data-onboarding], [role="dialog"][data-state="open"], [role="menu"][data-state="open"]')) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return
      event.preventDefault()
      input.current.focus()
    }

    document.addEventListener('keydown', focusFilter)
    return () => document.removeEventListener('keydown', focusFilter)
  }, [])

  return (
    <div className="library-filter">
      <Search size={16} strokeWidth={1.65} aria-hidden="true" />
      <Input ref={input} id={filterInputId} role="combobox" aria-autocomplete="list" aria-haspopup="grid"
        aria-label={t('filterTools')} placeholder={t('filterTools')} aria-keyshortcuts="/"
        aria-expanded={Boolean(activePath)} aria-controls={activePath ? searchGridId : undefined}
        aria-activedescendant={activePath ? searchRowId(activePath) : undefined}
        value={query} onChange={event => onQueryChange(event.target.value)} onKeyDown={onKeyDown}
        className="library-filter-input" />
      {query ? (
        <Button variant="ghost" size="icon" className="library-filter-clear" aria-label={t('clearFilter')}
          onClick={() => { onQueryChange(''); input.current?.focus() }}>
          <X size={15} strokeWidth={1.65} aria-hidden="true" />
        </Button>
      ) : <kbd className="library-filter-key" aria-hidden="true">/</kbd>}
    </div>
  )
}
