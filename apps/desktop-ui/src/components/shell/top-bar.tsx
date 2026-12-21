'use client'

import { useEffect } from 'react'
import { TopNavStrip } from '@/components/shell/top-nav-strip'
import { useNativeWindowTheme, useSidebarState } from '@/components/shell/use-mac-chrome'
import { cn } from '@/lib/utils'

/**
 * Window toolbar above the content pane: one Liquid Glass capsule holding the
 * sidebar toggle, the open-tool tabs and the ⌘K open-tool button, floating over
 * the backdrop. The bar itself is a Tauri drag region; the capsule leads with
 * the sidebar toggle, so it sits in the same place expanded or collapsed (the
 * traffic lights stay in the sidebar).
 */
export function TopBar() {
  const toggle = useSidebarState((s) => s.toggle)
  const hydrate = useSidebarState((s) => s.hydrate)

  useEffect(() => hydrate(), [hydrate])
  useNativeWindowTheme()

  // ⌃⌘S — the macOS standard "Show/Hide Sidebar" shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.ctrlKey && e.code === 'KeyS') {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return (
    <header
      data-tauri-drag-region
      className={cn(
        'chrome relative z-30 flex h-10 w-full shrink-0 items-center gap-2 px-2 md:mb-3 md:px-0',
      )}
    >
      <TopNavStrip />
      <div data-tauri-drag-region className="h-full min-w-6 flex-1" />
    </header>
  )
}
