'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { Star } from 'lucide-react'
import { usePinnedToolsForActiveWorkspace } from '@/store/pinned-tools-store'
import {
  CATEGORY_ORDER, RECENT_STORAGE_KEY, STATIC_ENTRIES_WITH_SEARCH,
  getToolEntries, paletteFilter, type PaletteEntry,
} from './palette-entries'
import { useRegisteredPaletteActions, type PaletteAction } from '@/lib/palette-actions'
import { useTranslations } from 'next-intl'
import { getFoundationToolIcon } from '@/components/shell/tool-icons'
import { useShellShortcuts } from '@/hooks/use-shell-shortcuts'
import { TerminalPaletteGroup } from './terminal/terminal-palette'

function readRecentEntries(entries: PaletteEntry[]): PaletteEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(stored)) return []
    const routes = new Set(stored)
    const byRoute = new Map(entries.map(entry => [entry.url, entry]))
    return Array.from(routes).flatMap(route => byRoute.get(route) ?? [])
  } catch {
    return []
  }
}

export function GlobalCommandPalette() {
  const [open, setOpen] = React.useState(false)
  const { openPalette: shortcut } = useShellShortcuts()
  const [query, setQuery] = React.useState('')
  // Every close clears the search, so the next open starts from the default view.
  const closePalette = React.useCallback(() => {
    setOpen(false)
    setQuery('')
  }, [])
  const router = useRouter()
  const pathname = usePathname()
  const t = useTranslations('Shell')
  const tDashboard = useTranslations('Dashboard')
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const routeToOpen = React.useRef<string | null>(null)
  const pendingPath = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (pendingPath.current !== pathname) return
    // The shell registers the active tab after the route commits. Wait for that
    // render so focus lands on content that will stay mounted.
    const frame = requestAnimationFrame(() => {
      pendingPath.current = null
      const main = document.querySelector<HTMLElement>('.desktop-content')
      const heading = main && Array.from(main.querySelectorAll('h1')).find(node => node.getClientRects().length)
      if (heading) {
        heading.tabIndex = -1
        heading.focus()
      } else {
        main?.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [pathname])
  const pinnedTools = usePinnedToolsForActiveWorkspace()
  const toolActions = useRegisteredPaletteActions()
  // Run after the dialog hands focus back (onCloseAutoFocus), so an action
  // that moves focus (e.g. "Focus URL") isn't immediately undone.
  const pendingActionRef = React.useRef<PaletteAction | null>(null)

  const entries = React.useMemo((): PaletteEntry[] => {
    return [...new Map([...STATIC_ENTRIES_WITH_SEARCH, ...getToolEntries()].map(entry => [entry.url, entry])).values()]
  }, [])
  const [recentEntries, setRecentEntries] = React.useState(() => readRecentEntries(entries))

  const pinnedEntries = React.useMemo(() => {
    const urlSet = new Set(pinnedTools)
    return entries
      .filter((e) => urlSet.has(e.url))
      .sort((a, b) => pinnedTools.indexOf(a.url) - pinnedTools.indexOf(b.url))
  }, [entries, pinnedTools])

  const pinnedRoutes = React.useMemo(() => new Set(pinnedEntries.map(entry => entry.url)), [pinnedEntries])
  const visibleRecent = recentEntries.filter(entry => !pinnedRoutes.has(entry.url))

  const grouped = React.useMemo(() => {
    const recentRoutes = new Set(recentEntries.map(entry => entry.url))
    const map = new Map<string, PaletteEntry[]>()
    for (const e of entries) {
      if (pinnedRoutes.has(e.url) || recentRoutes.has(e.url)) continue
      const list = map.get(e.category) ?? []
      list.push(e)
      map.set(e.category, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.title.localeCompare(b.title))
    }
    const keys = Array.from(map.keys()).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a as (typeof CATEGORY_ORDER)[number])
      const ib = CATEGORY_ORDER.indexOf(b as (typeof CATEGORY_ORDER)[number])
      const sa = ia === -1 ? CATEGORY_ORDER.length : ia
      const sb = ib === -1 ? CATEGORY_ORDER.length : ib
      if (sa !== sb) return sa - sb
      return a.localeCompare(b)
    })
    return keys.map((k) => ({ category: k, items: map.get(k)! }))
  }, [entries, pinnedRoutes, recentEntries])

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'k' && e.key !== 'K') return
      if (!(e.metaKey || e.ctrlKey)) return
      if (document.querySelector('[data-onboarding]')) {
        e.preventDefault()
        return
      }

      if (open) {
        e.preventDefault()
        e.stopPropagation()
        closePalette()
        return
      }

      const t = e.target as HTMLElement | null
      if (t) {
        const tag = t.tagName
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          t.isContentEditable
        ) {
          return
        }
      }
      e.preventDefault()
      e.stopPropagation()
      openPalette()
    }
    const openPalette = () => {
      if (open || document.querySelector('[data-onboarding]')) return
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setOpen(true)
    }
    document.addEventListener('keydown', down)
    document.addEventListener('open-command-palette', openPalette)
    document.addEventListener('onboarding-opened', closePalette)
    return () => {
      document.removeEventListener('keydown', down)
      document.removeEventListener('open-command-palette', openPalette)
      document.removeEventListener('onboarding-opened', closePalette)
    }
  }, [open, closePalette])

  const run = React.useCallback(
    (entry: PaletteEntry) => {
      setRecentEntries((prev) => {
        const nextUrls = [entry.url, ...prev.map((e) => e.url).filter((u) => u !== entry.url)].slice(0, 8)
        const mapped = nextUrls
          .map((url) => entries.find((e) => e.url === url))
          .filter(Boolean) as PaletteEntry[]
        try {
          localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(nextUrls))
        } catch {
          // ignore storage errors
        }
        return mapped
      })
      routeToOpen.current = entry.url === pathname ? null : entry.url
      closePalette()
    },
    [entries, closePalette, pathname]
  )

  const commandSurfaceClass =
    '[&_[cmdk-input-wrapper]]:px-4 [&_[cmdk-input]]:h-[50px] [&_[cmdk-input]]:text-[15px]'
  const itemClass =
    'group mx-1 min-h-10 aria-selected:[&_.palette-detail]:text-[hsl(var(--text-selected))]'
  const chipClass =
    'flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground group-aria-selected:text-foreground'

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : closePalette())}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const action = pendingActionRef.current
          const route = routeToOpen.current
          pendingActionRef.current = null
          routeToOpen.current = null
          if (action) {
            action.run()
          } else if (route) {
            pendingPath.current = route
            router.push(route)
          } else if (returnFocus.current?.isConnected) {
            returnFocus.current.focus()
          }
        }}
        className={cn(
          'overflow-hidden p-0 sm:p-0 gap-0 max-w-[536px]',
          'max-h-[min(85vh,640px)] flex flex-col',
          'rounded-[var(--radius-overlay)]'
        )}
      >
        <DialogTitle className="sr-only">{t('openTool')}</DialogTitle>
        <Command
          className={cn(
            'rounded-none border-none bg-transparent shadow-none',
            commandSurfaceClass
          )}
          shouldFilter
          filter={paletteFilter}
          loop
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={t('searchTools')}
            aria-label={t('searchTools')}
            className="focus-visible:outline-none"
          />
          <CommandList className="max-h-[min(60vh,480px)] overflow-y-auto">
            <CommandEmpty>{tDashboard('noResults')}</CommandEmpty>
            {toolActions && toolActions.actions.length > 0 && (
              <React.Fragment>
                <CommandGroup heading={toolActions.heading}>
                  {toolActions.actions.map((action) => {
                    const ItemIcon = action.Icon
                    return (
                      <CommandItem
                        key={`action-${action.id}`}
                        value={`action-${action.id}`}
                        keywords={[action.title.toLowerCase(), [action.title, ...(action.keywords ?? [])].join(' ').toLowerCase()]}
                        onSelect={() => {
                          pendingActionRef.current = action
                          closePalette()
                        }}
                        className={itemClass}
                      >
                        <span className={chipClass}>
                          {ItemIcon ? <ItemIcon className="h-4 w-4" aria-hidden /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{action.title}</span>
                        {action.hint ? (
                          <kbd className="pointer-events-none shrink-0 rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
                            {action.hint}
                          </kbd>
                        ) : null}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
                <CommandSeparator />
              </React.Fragment>
            )}
            <TerminalPaletteGroup
              query={query}
              itemClass={itemClass}
              chipClass={chipClass}
              onPick={(run) => {
                pendingActionRef.current = { id: 'terminal-pane', title: '', run }
                closePalette()
              }}
            />
            {visibleRecent.length > 0 && (
              <React.Fragment>
                <CommandGroup heading={tDashboard('sections.recentlyUsed')}>
                  {visibleRecent.map((entry) => {
                    const ItemIcon = getFoundationToolIcon(entry.url) ?? entry.Icon
                    return (
                      <CommandItem
                        key={`recent-${entry.url}`}
                        value={`recent-${entry.url}`}
                        keywords={[entry.title.toLowerCase(), entry.searchValue]}
                        onSelect={() => run(entry)}
                        className={itemClass}
                      >
                        <span className={chipClass}>
                          <ItemIcon className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate font-medium leading-none">
                            {entry.title}
                          </span>
                          {entry.description ? (
                            <span className="palette-detail line-clamp-1 text-xs text-muted-foreground">
                              {entry.description}
                            </span>
                          ) : null}
                        </span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
                <CommandSeparator />
              </React.Fragment>
            )}
            {pinnedEntries.length > 0 && (
              <React.Fragment>
                <CommandGroup heading={tDashboard('sections.pinned')}>
                  {pinnedEntries.map((entry) => {
                    const ItemIcon = getFoundationToolIcon(entry.url) ?? entry.Icon
                    return (
                      <CommandItem
                        key={`pinned-${entry.url}`}
                        value={`pinned-${entry.url}`}
                        keywords={[entry.title.toLowerCase(), entry.searchValue]}
                        onSelect={() => run(entry)}
                        className={itemClass}
                      >
                        <span className={chipClass}>
                          <ItemIcon className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate font-medium leading-none">
                            {entry.title}
                          </span>
                          {entry.description ? (
                            <span className="palette-detail line-clamp-1 text-xs text-muted-foreground">
                              {entry.description}
                            </span>
                          ) : null}
                        </span>
                        <Star
                          className="h-3.5 w-3.5 shrink-0 fill-primary text-primary"
                          aria-hidden
                        />
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
                <CommandSeparator />
              </React.Fragment>
            )}
            {grouped.map(({ category, items }, i) => (
              <React.Fragment key={category}>
                {i > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading={category}>
                  {items.map((entry) => {
                    const ItemIcon = getFoundationToolIcon(entry.url) ?? entry.Icon
                    return (
                    <CommandItem
                      key={entry.url}
                      value={entry.url}
                      keywords={[entry.title.toLowerCase(), entry.searchValue]}
                      onSelect={() => run(entry)}
                      className={itemClass}
                    >
                      <span className={chipClass}>
                        <ItemIcon className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate font-medium leading-none">
                          {entry.title}
                        </span>
                        {entry.description ? (
                          <span className="palette-detail line-clamp-1 text-xs text-muted-foreground">
                            {entry.description}
                          </span>
                        ) : null}
                      </span>
                    </CommandItem>
                    )
                  })}
                </CommandGroup>
              </React.Fragment>
            ))}
          </CommandList>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="pointer-events-none rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
                ↑↓
              </kbd>
              navigate
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="pointer-events-none rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
                ↵
              </kbd>
              open
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="pointer-events-none rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
                esc
              </kbd>
              close
            </span>
            <span className="ml-auto inline-flex items-center gap-1.5">
              <kbd className="pointer-events-none rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
                {shortcut}
              </kbd>
              toggle
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
