'use client'

import React from 'react'
import { History, Globe, FileText, CheckSquare, Database } from 'lucide-react'
import { useLocale, useTranslations } from 'use-intl'
import { Link } from '@/lib/nav'
import type { ContinueItem, ContinueKind } from '@/lib/dashboard-continue'
import { DashboardSectionHeader } from './dashboard-section-header'
import { useVaultGuard } from '@/hooks/use-vault-guard'
import { requestOpenNote } from '@/lib/notes/open-request'

const KINDS: Record<ContinueKind, { href: string; icon: typeof Globe }> = {
  request: { href: '/app/api-client', icon: Globe },
  note: { href: '/app/notes', icon: FileText },
  task: { href: '/app/to-do', icon: CheckSquare },
  connection: { href: '/app/data-explorer', icon: Database },
}

function relativeTime(at: number, locale: string) {
  const mins = Math.round((at - Date.now()) / 60_000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
  if (mins > -60) return rtf.format(mins, 'minute')
  if (mins > -1440) return rtf.format(Math.round(mins / 60), 'hour')
  return rtf.format(Math.round(mins / 1440), 'day')
}

export function DashboardContinue({ items }: { items: ContinueItem[] }) {
  const t = useTranslations('Dashboard.continue')
  const locale = useLocale()
  const { isUnlocked } = useVaultGuard()
  // Notes hides everything while the vault is locked; the home screen must too.
  const shown = isUnlocked ? items : items.filter((i) => i.kind !== 'note')
  if (shown.length === 0) return null

  return (
    <section className="space-y-3">
      <DashboardSectionHeader icon={History} title={t('title')} />
      <ul className="glass-card divide-y divide-border overflow-hidden rounded-xl">
        {shown.map((item) => {
          const { href, icon: Icon } = KINDS[item.kind]
          return (
            <li key={`${item.kind}-${item.id}`}>
              <Link
                href={href}
                onClick={item.kind === 'note' ? () => requestOpenNote(item.id) : undefined}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06] focus-visible:outline-none"
              >
                <Icon size={16} strokeWidth={1.75} className="shrink-0 text-primary" />
                <span
                  className={`min-w-0 flex-1 truncate text-[13px] text-foreground ${item.kind === 'request' ? 'font-mono' : ''}`}
                >
                  {item.label}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{t(item.kind)}</span>
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {item.at ? relativeTime(item.at, locale) : ''}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
