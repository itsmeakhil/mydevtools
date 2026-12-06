'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TopNavStrip, NavIcon } from '@/components/shell/top-nav-strip'
import { SidebarToggle } from '@/components/shell/app-sidebar'
import { useNativeWindowTheme, useSidebarState } from '@/components/shell/use-mac-chrome'
import { useShellShortcuts } from '@/hooks/use-shell-shortcuts'

/** App tabs and launcher above the tool's own work area. */
export function TopBar() {
  const t = useTranslations('Shell')
  const { openPalette: paletteShortcut } = useShellShortcuts()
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
      className="desktop-toolbar chrome relative z-30 flex h-[var(--toolbar-height)] w-full shrink-0 items-center gap-1.5 px-2"
    >
      {/* Same spot whether the sidebar is expanded or collapsed. */}
      <SidebarToggle />
      <TopNavStrip />
      <div data-tauri-drag-region className="h-full min-w-1 flex-1" />
      <TooltipProvider delayDuration={300}>
        <NavIcon
          label={`${t('openTool')} (${paletteShortcut})`}
          icon={Search}
          text={t('openTool')}
          shortcut={paletteShortcut}
          onClick={() => document.dispatchEvent(new CustomEvent('open-command-palette'))}
        />
      </TooltipProvider>
    </header>
  )
}
