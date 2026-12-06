import { Blocks } from 'lucide-react'
import { sidebarData } from '@/components/sidebar/data/sidebar-data'
import { getToolEntries } from '@/components/palette-entries'
import { getFoundationToolIcon } from '@/components/shell/tool-icons'
import { normalizePinnedToolPath } from '@/lib/pinned-tools-path'

export type CatalogTool = {
  path: string
  title: string
  description?: string
  category: string
  icon: React.ElementType
  badge?: string
  searchText: string
}

const aliases = new Map(getToolEntries().map(entry => [entry.url, entry.searchValue]))

export const catalog = Array.from(new Map(sidebarData.navGroups.flatMap(group =>
  group.items.flatMap(item => (item.items?.length ? item.items : [item]).flatMap(tool => {
    if (typeof tool.url !== 'string' || !tool.url) return []
    const path = normalizePinnedToolPath(tool.url)
    const entry: CatalogTool = {
      path,
      title: tool.title,
      description: tool.description,
      icon: getFoundationToolIcon(path) ?? tool.icon ?? item.icon ?? Blocks,
      badge: tool.badge,
      category: group.title,
      searchText: [tool.title, tool.description, group.title, aliases.get(path)].join(' '),
    }
    return [[path, entry] as const]
  })),
)).values())

export function searchCatalog(tools: CatalogTool[], query: string, locale: string) {
  const term = query.trim().toLocaleLowerCase(locale)
  if (!term) return tools
  const words = term.split(/\s+/)

  return tools.flatMap(tool => {
    const title = tool.title.toLocaleLowerCase(locale)
    const text = [title, tool.description, tool.category, tool.path, tool.searchText]
      .join(' ').toLocaleLowerCase(locale)
    const score = title === term ? 0 : title.startsWith(term) ? 1 : title.includes(term) ? 2 : 3
    return words.every(word => text.includes(word)) ? [{ tool, score }] : []
  }).sort((a, b) => a.score - b.score).map(({ tool }) => tool)
}
