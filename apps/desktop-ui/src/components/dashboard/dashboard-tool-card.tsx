'use client'

import { Link } from '@/lib/nav'
import { memo, type ReactElement } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { useTranslations } from 'use-intl'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { CatalogTool } from './catalog'

const toolFamily: Record<string, string> = {
  '/app/json-formatter': 'code',
  '/app/json-visualizer': 'code',
  '/app/snippet-manager': 'code',
  '/app/api-client': 'request',
  '/app/email-validator': 'request',
  '/app/notes': 'writing',
  '/app/to-do': 'writing',
  '/app/terminal': 'system',
  '/app/data-explorer': 'data',
  '/app/s3-drive': 'data',
  '/app/password-manager': 'vault',
  '/app/environment-manager': 'vault',
  '/app/api-keys': 'vault',
  '/app/secure-files': 'vault',
}

export type ToolPinProps = {
  tool: CatalogTool
  pinned: boolean
  onTogglePin: () => void
}

export function ToolGlyph({ tool }: { tool: CatalogTool }) {
  const Icon = tool.icon
  return (
    <span className="library-glyph" data-family={toolFamily[tool.path]} aria-hidden="true">
      <Icon strokeWidth={1.65} />
    </span>
  )
}

export function ToolPin({ tool, pinned, onTogglePin }: ToolPinProps) {
  const t = useTranslations('ToolSidebar')
  const label = t(pinned ? 'unpin' : 'pin', { tool: tool.title })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="library-pin foundation-focus" aria-label={label}
          aria-pressed={pinned} onClick={onTogglePin}>
          <Pin size={15} strokeWidth={1.65} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function ToolContext({ tool, pinned, onTogglePin, children }: ToolPinProps & { children: ReactElement }) {
  const t = useTranslations('ToolSidebar')
  const Icon = pinned ? PinOff : Pin
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={onTogglePin}>
          <Icon size={16} strokeWidth={1.65} aria-hidden="true" />
          {t(pinned ? 'unpin' : 'pin', { tool: tool.title })}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export const ToolCard = memo(function ToolCard(props: ToolPinProps) {
  const { tool } = props
  return (
    <ToolContext {...props}>
      <li className="library-card library-pinnable">
        <Link href={tool.path} className="library-card-link foundation-focus">
          <ToolGlyph tool={tool} />
          <span className="library-card-copy">
            <span className="library-tool-name">{tool.title}</span>
            {tool.description && <span className="library-description">{tool.description}</span>}
          </span>
        </Link>
        <ToolPin {...props} />
      </li>
    </ToolContext>
  )
})
