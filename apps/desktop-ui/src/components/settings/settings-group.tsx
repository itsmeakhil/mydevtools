import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * macOS System-Settings-style group: a muted section title above a solid
 * rounded card whose children are hairline-divided rows, with an optional
 * footnote below.
 */
export function SettingsGroup({
  title,
  footer,
  className,
  children,
}: {
  title?: React.ReactNode
  footer?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className="space-y-2">
      {title ? (
        <h2 className="foundation-title">{title}</h2>
      ) : null}
      <div
        className={cn(
          'workbench-frame divide-y divide-border',
          className,
        )}
      >
        {children}
      </div>
      {footer ? <p className="text-xs text-muted-foreground">{footer}</p> : null}
    </section>
  )
}

/** One row in a SettingsGroup: label (+ help text) left, control right. */
export function SettingsRow({
  label,
  description,
  className,
  children,
}: {
  label: React.ReactNode
  description?: React.ReactNode
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'flex min-h-12 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-2.5',
        className,
      )}
    >
      <div className="min-w-0 flex-1 basis-48 space-y-0.5">
        <div className="text-[13px] font-medium text-foreground">{label}</div>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children ? <div className="min-w-0 max-w-full">{children}</div> : null}
    </div>
  )
}
