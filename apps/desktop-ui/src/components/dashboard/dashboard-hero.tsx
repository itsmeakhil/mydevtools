'use client'

import React from 'react'
import { Link } from "@/lib/nav"
import { Zap, History } from 'lucide-react'
import { useTranslations } from 'use-intl'
import { dashboardGreeting, greetingFirstName } from './types'
import { useAppUser } from '@/hooks/use-app-user'

interface DashboardHeroProps {
  /** Render only the mobile sticky header. */
  mobileOnly?: boolean
  /** Render only the desktop section. */
  desktopOnly?: boolean
}

/**
 * Dashboard greeting. `mobileOnly` / `desktopOnly` split the two halves because
 * the mobile header sits outside the padded container for full-bleed.
 */
export function DashboardHero({ mobileOnly, desktopOnly }: DashboardHeroProps) {
  const t = useTranslations('Dashboard')
  // The editable profile name lives in local preferences. `useAuth` is identity
  // only — its displayName is a hardcoded null, so greeting off it never named
  // anyone.
  const firstName = greetingFirstName(useAppUser().name)

  return (
    <>
      {/* ── Mobile Sticky Header ────────────────────────────────────────── */}
      {!desktopOnly && (
        <div className="sticky top-0 z-40 md:hidden glass-bar border-b border-border">
          <div className="px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-foreground/[0.05] flex items-center justify-center">
                <Zap className="h-5 w-5 text-primary" strokeWidth={2} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-[15px] font-semibold">{t('brandName')}</h1>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {dashboardGreeting(t)}
                  {firstName ? t('commaName', { name: firstName }) : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/dashboard/activity"
                aria-label={t('viewActivity')}
                className="flex items-center justify-center h-8 w-8 rounded-lg bg-foreground/[0.05] text-muted-foreground hover:text-foreground"
              >
                <History size={16} />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ── Desktop Header Section ──────────────────────────────────────── */}
      {!mobileOnly && (
        <h1 className="hidden md:block text-2xl font-semibold tracking-[-0.01em] leading-tight text-foreground">
          {dashboardGreeting(t)}
          {firstName ? t('commaName', { name: firstName }) : ''}
        </h1>
      )}
    </>
  )
}
