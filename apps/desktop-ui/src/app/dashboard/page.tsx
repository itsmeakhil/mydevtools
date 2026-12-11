'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useRouter } from '@/lib/nav'
import { AppLoadingScreen } from '@/components/app-loading-screen'
import { ActivityLogDrawer } from '@/components/dashboard/activity/activity-log-drawer'
import { catalog, searchCatalog } from '@/components/dashboard/catalog'
import { DashboardContinue } from '@/components/dashboard/dashboard-continue'
import { loadContinueItems, type ContinueItem } from '@/lib/dashboard-continue'
import { DashboardPinnedSection } from '@/components/dashboard/dashboard-pinned-section'
import { DashboardRecentTools, type RecentTool } from '@/components/dashboard/dashboard-recent-tools'
import { DashboardSearchBar, filterInputId, searchRowId } from '@/components/dashboard/dashboard-search-bar'
import { DashboardSearchResults, DashboardToolGrid } from '@/components/dashboard/dashboard-tool-grid'
import { POPULAR_TOOL_URLS } from '@/components/dashboard/types'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useToolUsage } from '@/hooks/use-tool-usage'
import { normalizePinnedToolPath } from '@/lib/pinned-tools-path'
import { TOOL_PATH_TO_MESSAGE_KEY } from '@/lib/tool-i18n'
import { usePinnedToolsForActiveWorkspace, usePinnedToolsStore, usePinWorkspaceId } from '@/store/pinned-tools-store'
import useAuth from '@/utils/useAuth'
import './dashboard.css'

const subscribe = () => () => {}
const isClient = () => true
const isServer = () => false

const categoryKeys: Record<string, string> = {
  Developer: 'developer',
  Productivity: 'productivity',
  Security: 'security',
  Formatters: 'formatters',
  'Network & API': 'network',
  Database: 'database',
}
const categories = Array.from(new Set(catalog.map(tool => tool.category)))
const popularPaths = new Set(POPULAR_TOOL_URLS)

export default function DashboardPage() {
  const { loading } = useAuth(false)
  const t = useTranslations('Dashboard')
  const tTools = useTranslations('Dashboard.tools')
  const locale = useLocale()
  const router = useRouter()
  const pinnedPaths = usePinnedToolsForActiveWorkspace()
  const workspaceId = usePinWorkspaceId()
  const togglePin = usePinnedToolsStore(state => state.togglePin)
  const { getRecentlyUsedTools } = useToolUsage()
  const ready = useSyncExternalStore(subscribe, isClient, isServer)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [continueItems, setContinueItems] = useState<ContinueItem[]>([])
  useEffect(() => {
    void loadContinueItems().then(setContinueItems)
  }, [])

  const categoryNames = useMemo(() => new Map(categories.map(name => [
    name, categoryKeys[name] ? t(`groups.${categoryKeys[name]}`) : name,
  ])), [t])
  const tools = useMemo(() => catalog.map(tool => {
    const key = TOOL_PATH_TO_MESSAGE_KEY[tool.path]
    return {
      ...tool,
      categoryId: tool.category,
      category: categoryNames.get(tool.category) ?? tool.category,
      title: key && tTools.has(`${key}.title`) ? tTools(`${key}.title`) : tool.title,
      description: key && tTools.has(`${key}.catalogDescription`)
        ? tTools(`${key}.catalogDescription`)
        : key && tTools.has(`${key}.description`) ? tTools(`${key}.description`) : tool.description,
    }
  }), [categoryNames, tTools])
  const byPath = useMemo(() => new Map(tools.map(tool => [tool.path, tool])), [tools])
  const recent = useMemo<RecentTool[]>(() => {
    if (!ready) return []
    const seen = new Set<string>()
    return getRecentlyUsedTools(8).flatMap(visit => {
      const tool = byPath.get(normalizePinnedToolPath(visit.toolId)) ?? byPath.get(normalizePinnedToolPath(visit.url))
      if (!tool || seen.has(tool.path)) return []
      seen.add(tool.path)
      return [{ ...tool, timestamp: visit.timestamp }]
    })
  }, [byPath, getRecentlyUsedTools, ready])
  const pinned = pinnedPaths.flatMap(path => byPath.get(path) ?? [])
  const popular = POPULAR_TOOL_URLS.flatMap(path => byPath.get(path) ?? [])
  const newTools = tools.filter(tool => tool.badge)
  const categoryTools = category ? tools.filter(tool => tool.categoryId === category) : tools
  const matches = searchCatalog(categoryTools, query, locale)
  const searching = query.trim().length > 0
  const filtered = searching || category !== null
  const activePath = searching
    ? matches.find(tool => tool.path === cursor)?.path ?? matches[0]?.path
    : undefined

  const catalogActions = {
    isPinned: (path: string) => pinnedPaths.includes(normalizePinnedToolPath(path)),
    onTogglePin: (path: string) => togglePin(workspaceId, path),
  }

  function changeQuery(value: string) {
    setCursor(null)
    setQuery(value)
  }

  function changeCategory(value: string | null) {
    setCursor(null)
    setCategory(value)
  }

  function clearFilters() {
    changeQuery('')
    changeCategory(null)
    document.getElementById(filterInputId)?.focus()
  }

  function handleSearchKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      changeQuery('')
      return
    }
    if (!activePath || event.metaKey || event.ctrlKey || event.altKey) return

    if (event.key === 'Enter') {
      event.preventDefault()
      router.push(activePath)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const current = matches.findIndex(tool => tool.path === activePath)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = matches[(current + step + matches.length) % matches.length]
      setCursor(next.path)
      document.getElementById(searchRowId(next.path))?.scrollIntoView({ block: 'nearest' })
    }
  }

  if (loading) return <AppLoadingScreen />

  return (
    <TooltipProvider delayDuration={300} disableHoverableContent>
      <div className="library">
        <header className="library-header">
          <h1 className="foundation-page-title">{t('toolLibrary')}</h1>
          <ActivityLogDrawer />
        </header>

        <div className="library-personal" data-has-recents={recent.length > 0}>
          <DashboardPinnedSection items={pinned} onTogglePin={catalogActions.onTogglePin} />
          <DashboardRecentTools items={recent} {...catalogActions} />
        </div>

        {continueItems.length > 0 && (
          <div className="library-personal">
            <DashboardContinue items={continueItems} />
          </div>
        )}

        <section id="browse-tools" aria-labelledby="browse-tools-title" className="library-browse">
          <div className="library-browse-header">
            <h2 id="browse-tools-title" tabIndex={-1} className="foundation-title">{t('browseTools')}</h2>
            <DashboardSearchBar query={query} onQueryChange={changeQuery} onKeyDown={handleSearchKeys} activePath={activePath} />
          </div>

          <div className="library-categories" role="group" aria-label={t('filterTools')}>
            <button type="button" className="library-category foundation-focus"
              aria-pressed={category === null} onClick={() => changeCategory(null)}>{t('filterAll')}</button>
            {categories.map(name => (
              <button key={name} type="button" className="library-category foundation-focus"
                aria-pressed={category === name} onClick={() => changeCategory(category === name ? null : name)}>
                {categoryNames.get(name)}
              </button>
            ))}
          </div>

          <div role="status" aria-atomic="true" className={filtered && matches.length ? 'library-result-count' : 'sr-only'}>
            {filtered ? t('results', { count: matches.length }) : ''}
          </div>

          {filtered ? (
            matches.length === 0 ? (
              <div className="library-collections">
                <div className="library-no-results">
                  <p className="library-tool-name">{t('noResults')}</p>
                  <p>{t('noResultsHint')}</p>
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    {t('clearFilter')}
                  </Button>
                </div>
                {popular.length > 0 && (
                  <section aria-labelledby="library-popular-title">
                    <h3 id="library-popular-title" className="library-collection-title">{t('popularTools')}</h3>
                    <DashboardToolGrid items={popular} {...catalogActions} />
                  </section>
                )}
              </div>
            ) : activePath ? (
              <DashboardSearchResults items={matches} activePath={activePath} {...catalogActions} />
            ) : (
              <DashboardToolGrid items={matches} {...catalogActions} />
            )
          ) : (
            <div className="library-collections">
              {popular.length > 0 && (
                <section aria-labelledby="library-popular-title">
                  <h3 id="library-popular-title" className="library-collection-title">{t('popularTools')}</h3>
                  <DashboardToolGrid items={popular} {...catalogActions} />
                </section>
              )}
              {newTools.length > 0 && (
                <section aria-labelledby="library-new-title">
                  <h3 id="library-new-title" className="library-collection-title">{t('sections.whatsNew')}</h3>
                  <DashboardToolGrid items={newTools} {...catalogActions} />
                </section>
              )}
              <section aria-labelledby="library-more-title">
                <h3 id="library-more-title" className="library-collection-title">{t('moreTools')}</h3>
                <DashboardToolGrid items={tools.filter(tool => !popularPaths.has(tool.path))} {...catalogActions} />
              </section>
            </div>
          )}
        </section>
      </div>
    </TooltipProvider>
  )
}
