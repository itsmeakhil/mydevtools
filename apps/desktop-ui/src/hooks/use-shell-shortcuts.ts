'use client'

import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}
const getIsApple = () => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)
const getServerIsApple = () => true

export function useShellShortcuts() {
  const isApple = useSyncExternalStore(subscribe, getIsApple, getServerIsApple)
  return {
    openPalette: isApple ? '⌘K' : 'Ctrl+K',
    toggleSidebar: isApple ? '⌃⌘S' : undefined,
  }
}
