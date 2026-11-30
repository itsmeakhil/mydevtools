'use client'

import { dynamic } from "@/lib/lazy"
import React from 'react'

const loading = () => (
  <div className="h-full w-full min-h-0">
    <div className="h-full min-h-[8rem] w-full bg-muted/20 animate-pulse rounded-lg" />
  </div>
)

// Registry maps route paths to their dynamically-imported page components.
// Each entry is created once at module level so React never sees a new component
// type on re-render (which would cause unwanted remounts).
const TAB_REGISTRY: Record<string, React.ComponentType> = {
  '/app/workspaces': dynamic(() => import('@/app/app/workspaces/page'), { ssr: false, loading }),
  '/app/to-do': dynamic(() => import('@/app/app/to-do/page'), { ssr: false, loading }),
  '/app/notes': dynamic(
    () =>
      Promise.all([
        import('@/app/app/notes/notes-client-layout'),
        import('@/app/app/notes/page'),
      ]).then(([{ default: NotesClientLayout }, { default: NotesPage }]) =>
        function NotesTab() {
          return <NotesClientLayout><NotesPage /></NotesClientLayout>
        }
      ),
    { ssr: false, loading }
  ),
  '/app/password-manager': dynamic(() => import('@/app/app/password-manager/page'), { ssr: false, loading }),
  '/app/secure-files': dynamic(() => import('@/app/app/secure-files/page'), { ssr: false, loading }),
  '/app/environment-manager': dynamic(() => import('@/app/app/environment-manager/page'), { ssr: false, loading }),
  '/app/api-keys': dynamic(() => import('@/app/app/api-keys/page'), { ssr: false, loading }),
  '/app/json-formatter': dynamic(() => import('@/app/app/json-formatter/page'), { ssr: false, loading }),
  '/app/api-client': dynamic(() => import('@/app/app/api-client/page'), { ssr: false, loading }),
  '/app/data-explorer': dynamic(() => import('@/app/app/data-explorer/page'), { ssr: false, loading }),
  '/app/email-validator': dynamic(() => import('@/app/app/email-validator/page'), { ssr: false, loading }),
  '/app/snippet-manager': dynamic(() => import('@/app/app/snippet-manager/page'), { ssr: false, loading }),
  '/app/s3-drive': dynamic(() => import('@/app/app/s3-drive/page'), { ssr: false, loading }),
  '/app/json-visualizer': dynamic(() => import('@/app/app/json-visualizer/page'), { ssr: false, loading }),
}

export function getTabComponent(path: string): React.ComponentType | null {
  return TAB_REGISTRY[path] ?? null
}

export function isRegisteredTab(path: string): boolean {
  return path in TAB_REGISTRY
}
