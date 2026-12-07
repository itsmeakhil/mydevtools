'use client'

import * as React from 'react'
import { ToolPageHeader } from '@/components/tools/tool-page-header'
import { cn } from '@/lib/utils'

interface ToolShellProps {
  /** Tool glyph shown next to the title. */
  icon?: React.ElementType
  title: string
  description: React.ReactNode
  /** Set false on tools that hit the network (lookups, testers). */
  offline?: boolean
  /** Row between the header and the content: mode switches, primary actions. */
  toolbar?: React.ReactNode
  actions?: React.ReactNode
  ref?: React.Ref<HTMLDivElement>
  children: React.ReactNode
  className?: string
  contentClassName?: string
}

/**
 * Shared page frame for utilities. The workbench supplies the insets around
 * the identity header, optional toolbar, and flexible working surface.
 */
export function ToolShell({
  icon,
  title,
  description,
  offline,
  toolbar,
  actions,
  ref,
  children,
  className,
  contentClassName,
}: ToolShellProps) {
  return (
    <div
      ref={ref}
      className={cn(
        'workbench-page relative flex h-full min-h-0 w-full flex-col overflow-hidden',
        className,
      )}
    >
      <ToolPageHeader
        icon={icon}
        title={title}
        description={description}
        offline={offline}
        actions={actions}
      />
      {toolbar}
      <div className={cn('flex min-h-0 flex-1 flex-col', contentClassName)}>
        {children}
      </div>
    </div>
  )
}
