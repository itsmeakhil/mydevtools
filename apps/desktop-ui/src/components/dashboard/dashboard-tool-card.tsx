'use client'

import React from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { Sparkles, Pin } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TOOL_PATH_TO_MESSAGE_KEY } from '@/lib/tool-i18n'
import { cn } from '@/lib/utils'
import { type ToolCardProps, formatRelativeTime } from './types'

/** Wraps a horizontal scroll row with a right-edge fade affordance. */
export const HScrollFade = ({ children }: { children: React.ReactNode }) => (
  <div className="relative">
    {children}
    <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent" />
  </div>
)

/** Matches ToolCard footprint so layout doesn't shift on hydration. */
export const ToolCardSkeleton = () => (
  <div className="rounded-xl h-full" aria-hidden>
    <div className="block h-full">
      <Card className="h-full overflow-hidden relative">
        <CardContent className="flex items-center gap-3 p-3 sm:p-3">
          <div className="shrink-0 h-9 w-9 rounded-lg bg-muted skeleton-shimmer" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-3.5 w-3/4 rounded bg-muted skeleton-shimmer" />
            <div className="h-2.5 w-1/2 rounded bg-muted/70 skeleton-shimmer" />
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
)

/** A compact tool card: neutral icon tile + title (+ optional description), with hover pin action. */
export const ToolCard = React.memo(function ToolCard({
  item,
  user,
  isPinned,
  togglePin,
  timestamp,
}: ToolCardProps) {
  const tTools = useTranslations('Dashboard.tools')
  const tSidebar = useTranslations('ToolSidebar')
  const pathname = item.url?.toString().split('?')[0] ?? ''
  const toolKey = TOOL_PATH_TO_MESSAGE_KEY[pathname]
  const displayTitle = toolKey
    ? tTools(`${toolKey}.title` as Parameters<typeof tTools>[0])
    : item.title
  const displayDescription = toolKey
    ? (() => {
        try {
          return tTools(`${toolKey}.description` as Parameters<typeof tTools>[0])
        } catch {
          return item.description
        }
      })()
    : item.description

  const url = item.url?.toString()
  const pinned = !!url && isPinned(url)
  const pinLabel = tSidebar(pinned ? 'unpin' : 'pin', { tool: displayTitle })

  return (
    <Card variant="glass" className="dashboard-tool-card group/card h-full">
      <Link
        href={item.url || '#'}
        className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title={displayTitle}
      >
        <CardContent className={cn('dashboard-tool-content flex items-start gap-3 p-3 sm:p-3', url && 'pe-10 sm:pe-10')}>
          <div className="dashboard-tool-icon shrink-0 flex h-9 w-9 items-center justify-center rounded-lg bg-foreground/[0.05] text-primary">
            {item.icon ? (
              <item.icon size={18} strokeWidth={1.75} />
            ) : (
              <Sparkles size={18} strokeWidth={1.75} />
            )}
          </div>
          <div className="dashboard-tool-copy min-w-0 flex-1">
            <div className="dashboard-tool-name flex min-w-0 items-center gap-1.5">
              <h3 className="dashboard-tool-title min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                {displayTitle}
              </h3>
              {item.badge && (
                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">{item.badge}</Badge>
              )}
            </div>
            {displayDescription && (
              <p className="dashboard-tool-description mt-0.5 truncate text-xs text-muted-foreground">
                {displayDescription}
              </p>
            )}
            {timestamp && (
              <p className="dashboard-tool-time mt-0.5 text-[11px] text-muted-foreground/70 tabular-nums">
                {formatRelativeTime(timestamp)}
              </p>
            )}
          </div>
        </CardContent>
      </Link>
      {url && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-pressed={pinned}
              aria-label={pinLabel}
              className={cn(
                'absolute end-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-md transition-opacity',
                'hover:bg-foreground/[0.05]',
                !pinned && 'md:opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 focus-visible:opacity-100',
              )}
              onClick={() => togglePin(url)}
            >
              <motion.span
                key={pinned ? 'pinned' : 'unpinned'}
                initial={{ scale: 0.8 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex"
              >
                <Pin
                  className={cn(
                    'transition-colors',
                    pinned ? 'text-primary fill-primary' : 'text-muted-foreground/70 hover:text-primary',
                  )}
                  size={14}
                  aria-hidden
                />
              </motion.span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4} className="text-xs">
            {pinLabel}
          </TooltipContent>
        </Tooltip>
      )}
    </Card>
  )
})
