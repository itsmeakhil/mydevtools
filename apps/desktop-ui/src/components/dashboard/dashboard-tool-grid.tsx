'use client'

import React from 'react'
import { motion } from 'framer-motion'
import { Sparkles } from 'lucide-react'
import { useTranslations } from 'use-intl'
import {
  type RenderGroup,
  type ToolItem,
  type ToolCardProps,
  createItemId,
  groupDisplayTitle,
} from './types'
import { ToolCard } from './dashboard-tool-card'
import { DashboardSectionHeader } from './dashboard-section-header'

interface DashboardToolGridProps {
  filteredGroups: RenderGroup[]
  toolCardProps: Omit<ToolCardProps, 'item' | 'id' | 'index'>
}

/** Every tool, grouped as in the sidebar — the browse-all catalog. */
export function DashboardToolGrid({ filteredGroups, toolCardProps }: DashboardToolGridProps) {
  const t = useTranslations('Dashboard')

  return (
    <div className="space-y-6">
      {filteredGroups.map((group, groupIndex) => {
        return (
        <section key={`${group.title}-${group.originalGroupIndex}`} className="space-y-3">
          <DashboardSectionHeader
            icon={group.icon ?? Sparkles}
            title={groupDisplayTitle(group.title, t)}
            count={group.items.reduce(
              (acc, item) => acc + (item.items ? item.items.length : 1),
              0,
            )}
          />
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {group.items.map((item: any, itemIndex: number) => (
              <React.Fragment key={`${groupIndex}-${itemIndex}`}>
                {/* Render search result items (flattened) */}
                {item.originalId && (
                  <motion.div layout="position" className="h-full">
                    <ToolCard
                      item={item}
                      id={item.originalId}
                      index={itemIndex}
                      showDescription
                                {...toolCardProps}
                    />
                  </motion.div>
                )}

                {/* Render nested items directly in the grid (only when not searching) */}
                {item.items &&
                  item.items.map((subItem: ToolItem, subIndex: number) => (
                    <motion.div
                      key={`${groupIndex}-${itemIndex}-${subIndex}`}
                      layout="position"
                      className="h-full"
                    >
                      <ToolCard
                        item={{ ...subItem, icon: subItem.icon ?? item.icon }}
                        id={createItemId(group.originalGroupIndex, itemIndex, subIndex)}
                        index={subIndex}
                        showDescription
                                    {...toolCardProps}
                      />
                    </motion.div>
                  ))}
              </React.Fragment>
            ))}
          </div>
        </section>
        )
      })}
    </div>
  )
}
