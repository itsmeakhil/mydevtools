'use client'

import React, { useEffect, useRef, useMemo } from 'react'
import { Search, X, SlidersHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { sidebarData } from '@/components/sidebar/data/sidebar-data'
import { cn } from '@/lib/utils'
import { groupDisplayTitle } from './types'
import { useShellShortcuts } from '@/hooks/use-shell-shortcuts'

interface DashboardSearchBarProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  filterGroup: string | null
  onFilterGroupChange: (group: string | null) => void
  showFilters: boolean
  onShowFiltersChange: (show: boolean) => void
  totalTools: number
}

/**
 * Sticky search bar with category filter chips.
 * Supports Cmd/Ctrl+K to focus from anywhere on the page.
 */
export function DashboardSearchBar({
  searchQuery,
  onSearchChange,
  filterGroup,
  onFilterGroupChange,
  showFilters,
  onShowFiltersChange,
  totalTools,
}: DashboardSearchBarProps) {
  const t = useTranslations('Dashboard')
  const { openPalette } = useShellShortcuts()
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Cmd/Ctrl + K focuses search
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Inactive tool tabs stay mounted under display:none — ignore global shortcuts there.
      if (!searchInputRef.current || searchInputRef.current.offsetParent === null) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('[data-onboarding]')) return
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Groups for category filter chips
  const filterGroups = useMemo(
    () => sidebarData.navGroups.map((g) => ({ title: g.title, icon: g.icon })),
    [],
  )

  return (
    <div className="dashboard-search sticky top-[56px] md:top-0 z-30 space-y-2 glass-card rounded-xl px-2 py-1.5 transition-[border-color,box-shadow] duration-150 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/25">
      <div className="relative flex items-center gap-1">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          ref={searchInputRef}
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={`Search or jump to any of ${totalTools}+ tools…`}
          className="h-10 pl-9 pr-28 text-sm border-transparent bg-transparent shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-0 focus-visible:border-transparent"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {searchQuery && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onSearchChange('')}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              'h-7 w-7',
              (showFilters || filterGroup) && 'text-primary bg-primary/[0.12]',
            )}
            onClick={() => onShowFiltersChange(!showFilters)}
            aria-label="Toggle category filters"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </Button>
          <kbd className="hidden md:inline-flex items-center rounded-md border border-border px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
            {openPalette}
          </kbd>
        </div>
      </div>
      {/* Category filter chips — hidden until toggled */}
      {(showFilters || filterGroup !== null) && (
        <div className="flex gap-1.5 overflow-x-auto px-1 pb-1 mobile-scrollbar-hide">
          <button
            type="button"
            onClick={() => onFilterGroupChange(null)}
            className={cn(
              'shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition-colors',
              filterGroup === null
                ? 'bg-primary/[0.12] text-primary border-transparent'
                : 'bg-transparent text-muted-foreground border-border hover:bg-foreground/[0.05] hover:text-foreground',
            )}
          >
            {t('filterAll')}
          </button>
          {filterGroups.map(({ title, icon: GroupIcon }) => (
            <button
              key={title}
              type="button"
              onClick={() => onFilterGroupChange(filterGroup === title ? null : title)}
              className={cn(
                'shrink-0 inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border transition-colors',
                filterGroup === title
                  ? 'bg-primary/[0.12] text-primary border-transparent'
                  : 'bg-transparent text-muted-foreground border-border hover:bg-foreground/[0.05] hover:text-foreground',
              )}
            >
              {GroupIcon && <GroupIcon className="w-3 h-3 shrink-0" />}
              {groupDisplayTitle(title, t)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
