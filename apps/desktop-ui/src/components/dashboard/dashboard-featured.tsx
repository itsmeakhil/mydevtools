'use client'

import React from 'react'
import { TrendingUp } from 'lucide-react'
import { useTranslations } from 'use-intl'
import { type RenderToolItem, type ToolCardProps } from './types'
import { ToolCard } from './dashboard-tool-card'
import { DashboardSectionHeader } from './dashboard-section-header'

interface DashboardFeaturedProps {
  items: RenderToolItem[]
  toolCardProps: Omit<ToolCardProps, 'item' | 'id' | 'index'>
}

/**
 * "Start here" section — suggested tools for an empty home screen.
 */
export function DashboardFeatured({
  items,
  toolCardProps,
}: DashboardFeaturedProps) {
  const t = useTranslations('Dashboard')

  if (items.length === 0) return null

  return (
    <section className="space-y-3">
      <DashboardSectionHeader icon={TrendingUp} title={t('startHere')} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {items.map((item, index) => (
          <ToolCard
            key={`featured-${item.originalId}`}
            item={item}
            id={item.originalId!}
            index={index}
            {...toolCardProps}
          />
        ))}
      </div>
    </section>
  )
}
