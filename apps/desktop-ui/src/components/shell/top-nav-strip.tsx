'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { LayoutDashboard, MoreHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { getFoundationToolIcon } from '@/components/shell/tool-icons'
import { useTabStore } from '@/store/tab-store'
import { getRouteConfig } from '@/lib/route-config'
import { getSidebarToolMeta } from '@/components/sidebar/app-sidebar.helpers'
import { getToolMessageKey } from '@/lib/tool-i18n'

/**
 * Toolbar tab strip — one chip per open tool (opened tools dock here; ⌥1–9
 * jumps, ⌥W closes, drag to reorder). Navigation lives in the sidebar.
 */

/** Icon-only entry (Dashboard, ⌘K) with a hover tooltip. */
export function NavIcon({
  label,
  icon: Icon,
  active,
  onClick,
  text,
  shortcut,
}: {
  label: string
  icon: React.ElementType
  active?: boolean
  onClick: () => void
  text?: string
  shortcut?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'foundation-focus flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] px-2 text-[length:var(--type-body)] transition-colors motion-reduce:transition-none',
            active ? 'foundation-selected' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <Icon className="h-[17px] w-[17px]" strokeWidth={1.65} aria-hidden />
          {text && <span className="hidden sm:inline">{text}</span>}
          {shortcut && <kbd className="hidden rounded border border-border px-1 text-[length:var(--type-metadata)] lg:inline">{shortcut}</kbd>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function TopNavStrip() {
  const router = useRouter()
  const pathname = usePathname()
  const tNav = useTranslations('Navigation')
  const tShell = useTranslations('Shell')
  const { tabs, closeTab, moveTab } = useTabStore()

  // Drag-to-reorder (native HTML5 DnD, same as the API-client tab bar).
  const [draggedPath, setDraggedPath] = useState<string | null>(null)
  const [dragOverPath, setDragOverPath] = useState<string | null>(null)
  const closeTabAndNavigate = useCallback(
    (path: string) => {
      const { tabs, activeTabPath } = useTabStore.getState()
      const idx = tabs.findIndex((t) => t.path === path)
      const newTabs = tabs.filter((t) => t.path !== path)
      if (activeTabPath === path) {
        const next = newTabs[idx]?.path ?? newTabs[Math.max(0, idx - 1)]?.path ?? null
        router.push(next ?? '/dashboard')
      }
      closeTab(path)
    },
    [router, closeTab],
  )

  // Keyboard shortcuts: ⌥1–9 jump to tab, ⌥W close active tab.
  // (⌘W / ⌘1–9 are browser-reserved and cannot be intercepted.)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      // e.code is layout-independent — on macOS ⌥ changes e.key ('w' → '∑').
      if (e.code === 'KeyW') {
        const { activeTabPath } = useTabStore.getState()
        if (!activeTabPath) return
        e.preventDefault()
        closeTabAndNavigate(activeTabPath)
        return
      }
      const digit = /^Digit([1-9])$/.exec(e.code)
      if (digit) {
        const { tabs, activeTabPath } = useTabStore.getState()
        const tab = tabs[Number(digit[1]) - 1]
        if (!tab) return
        e.preventDefault()
        if (tab.path !== activeTabPath) router.push(tab.path)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [router, closeTabAndNavigate])

  const scrollRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)

  useEffect(() => {
    const scroll = scrollRef.current
    const list = tabListRef.current
    if (!scroll || !list) return
    const fit = () => {
      const viewport = scroll.getBoundingClientRect()
      const active = activeTabRef.current?.getBoundingClientRect()
      if (active && active.left < viewport.left) scroll.scrollLeft += active.left - viewport.left - 2
      else if (active && active.right > viewport.right) scroll.scrollLeft += active.right - viewport.right + 2
      setOverflow(list.offsetWidth > scroll.clientWidth + 1)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(scroll)
    observer.observe(list)
    return () => observer.disconnect()
  }, [pathname])

  const tabLabel = (path: string) => {
    const key = getToolMessageKey(path)
    return (key ? tNav(key as never) : getRouteConfig(path)?.title) ?? path.split('/').pop() ?? path
  }

  return (
    <TooltipProvider delayDuration={300}>
      <nav aria-label={tShell('openTabs')} className="desktop-tabs flex h-10 min-w-0 items-center gap-1">
        <NavIcon
          label={tNav('dashboard')}
          text={tNav('dashboard')}
          icon={LayoutDashboard}
          active={pathname === '/dashboard'}
          onClick={() => router.push('/dashboard')}
        />
        <div ref={scrollRef} className="no-scrollbar relative min-w-0 overflow-x-auto px-0.5 py-1">
          <div ref={tabListRef} className="flex w-max items-center gap-1">
            {tabs.map((tab, i) => {
              const title = tabLabel(tab.path)
              const Icon = getFoundationToolIcon(tab.path) ?? getSidebarToolMeta(tab.path)?.icon ?? getRouteConfig(tab.path)?.icon
              const isActive = pathname === tab.path
              return (
                <div key={tab.path} ref={isActive ? activeTabRef : undefined} className={cn(
                  'group relative flex min-w-0 items-center rounded-[var(--radius-control)]',
                  isActive ? 'foundation-selected' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  draggedPath === tab.path && 'opacity-40',
                  dragOverPath === tab.path && draggedPath !== tab.path && 'outline outline-1 outline-ring',
                )}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      {/* div, not <button>: WebKit/Firefox refuse to start a
                          native drag from a form control. */}
                      <div
                        role="button"
                        tabIndex={0}
                        aria-current={isActive ? 'page' : undefined}
                        draggable
                        onDragStart={(e) => {
                          setDraggedPath(tab.path)
                          e.dataTransfer.effectAllowed = 'move'
                          // Firefox refuses to start a drag without payload.
                          e.dataTransfer.setData('text/plain', tab.path)
                        }}
                        onDragOver={(e) => {
                          if (!draggedPath) return
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          if (tab.path !== draggedPath) setDragOverPath(tab.path)
                        }}
                        onDragLeave={() => setDragOverPath((p) => (p === tab.path ? null : p))}
                        onDrop={(e) => {
                          e.preventDefault()
                          if (draggedPath) moveTab(draggedPath, tab.path)
                          setDraggedPath(null)
                          setDragOverPath(null)
                        }}
                        onDragEnd={() => {
                          setDraggedPath(null)
                          setDragOverPath(null)
                        }}
                        onClick={() => {
                          if (tab.path !== pathname) router.push(tab.path)
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return
                          e.preventDefault()
                          if (tab.path !== pathname) router.push(tab.path)
                        }}
                        className="foundation-focus foundation-focus-inset flex h-8 min-w-0 max-w-[11rem] shrink-0 select-none items-center gap-1.5 rounded-[var(--radius-control)] ps-2 pe-0.5 text-[length:var(--type-body)] font-[560]"
                      >
                        {Icon ? (
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              isActive ? 'text-primary' : 'text-current',
                            )}
                            strokeWidth={1.65}
                            aria-hidden
                          />
                        ) : null}
                        <span className="min-w-0 flex-1 truncate text-left">{title}</span>

                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" sideOffset={8} className="flex items-center gap-1.5 text-xs">
                      {title}
                      {i < 9 ? (
                        <kbd className="font-sans text-[11px] text-muted-foreground">
                          ⌥{i + 1}
                        </kbd>
                      ) : null}
                    </TooltipContent>
                  </Tooltip>
                  <button
                    type="button"
                    aria-label={tShell('closeTab', { title })}
                    title={tShell('closeTab', { title })}
                    onClick={() => closeTabAndNavigate(tab.path)}
                    className={cn(
                      'foundation-focus foundation-focus-inset mx-0.5 flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-control)] hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100',
                      !isActive && 'opacity-0',
                    )}
                  >
                    <X className="size-3.5" strokeWidth={1.65} aria-hidden />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
        {overflow && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="foundation-focus flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={tShell('openTabs')} title={tShell('openTabs')}>
                <MoreHorizontal className="size-4" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {tabs.map(({ path }) => (
                <DropdownMenuItem key={path} onSelect={() => router.push(path)} aria-current={pathname === path ? 'page' : undefined}>
                  {tabLabel(path)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </nav>
    </TooltipProvider>
  )
}
