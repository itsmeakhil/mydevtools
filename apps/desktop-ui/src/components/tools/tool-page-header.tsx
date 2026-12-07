'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

interface ToolPageHeaderProps {
  icon?: React.ElementType
  title: string
  /** Shown as the title's tooltip. */
  description: React.ReactNode
  /** Kept for call sites; no longer rendered. */
  accent?: { bg: string; text: string }
  /** Kept for call sites; no longer rendered. */
  offline?: boolean
  actions?: React.ReactNode
  className?: string
}

/**
 * Compact tool title — same icon + 13px semibold label as the Notes /
 * Password Manager sidebar header (ToolSidebarLayout).
 */
export function ToolPageHeader({ icon: Icon, title, description, actions, className }: ToolPageHeaderProps) {
  return (
    <header className={cn('desktop-tool-heading flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1', className)}>
      <div className="foundation-title flex min-w-0 items-center gap-2">
        {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.65} aria-hidden /> : null}
        <h1 title={typeof description === 'string' ? description : title} className="truncate">{title}</h1>
      </div>
      {actions && <div className="ms-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
