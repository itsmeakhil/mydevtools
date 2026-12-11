import { dropDeadTabs, useTabStore } from '../tab-store'

const paths = ['/app/a', '/app/b', '/app/c']

beforeEach(() => {
  useTabStore.setState({ tabs: paths.map(path => ({ path })), activeTabPath: '/app/a' })
})

const order = () => useTabStore.getState().tabs.map(t => t.path)

describe('moveTab', () => {
  it('moves a tab forward', () => {
    useTabStore.getState().moveTab('/app/a', '/app/c')
    expect(order()).toEqual(['/app/b', '/app/c', '/app/a'])
  })

  it('moves a tab backward', () => {
    useTabStore.getState().moveTab('/app/c', '/app/a')
    expect(order()).toEqual(['/app/c', '/app/a', '/app/b'])
  })

  it('ignores unknown or identical paths', () => {
    useTabStore.getState().moveTab('/app/a', '/app/a')
    useTabStore.getState().moveTab('/app/a', '/app/nope')
    expect(order()).toEqual(paths)
  })
})

describe('ensureTab', () => {
  it('opens a tool behind the current one, once', () => {
    useTabStore.getState().ensureTab('/app/workspaces')
    useTabStore.getState().ensureTab('/app/workspaces')
    expect(order()).toEqual([...paths, '/app/workspaces'])
    expect(useTabStore.getState().activeTabPath).toBe('/app/a')
  })
})

describe('dropDeadTabs', () => {
  it('drops persisted tabs for tools that no longer exist', () => {
    const state = dropDeadTabs({
      tabs: [{ path: '/app/lorem-ipsum' }, { path: '/app/api-client' }],
      activeTabPath: '/app/lorem-ipsum',
    })
    expect(state.tabs).toEqual([{ path: '/app/api-client' }])
    expect(state.activeTabPath).toBe('/app/api-client')
  })

  it('reopens a renamed tool on its new path instead of dropping it', () => {
    const state = dropDeadTabs({
      tabs: [{ path: '/app/terminal' }, { path: '/app/api-client' }],
      activeTabPath: '/app/terminal',
    })
    expect(state.tabs).toEqual([{ path: '/app/workspaces' }, { path: '/app/api-client' }])
    expect(state.activeTabPath).toBe('/app/workspaces')
  })

  it('keeps one tab when both the old and the new path were persisted', () => {
    const state = dropDeadTabs({
      tabs: [{ path: '/app/workspaces' }, { path: '/app/terminal' }],
      activeTabPath: '/app/terminal',
    })
    expect(state.tabs).toEqual([{ path: '/app/workspaces' }])
  })

  it('folds both old JSON tools into one JSON Studio tab', () => {
    const state = dropDeadTabs({
      tabs: [{ path: '/app/json-formatter' }, { path: '/app/json-visualizer' }],
      activeTabPath: '/app/json-visualizer',
    })
    expect(state.tabs).toEqual([{ path: '/app/json-studio' }])
    expect(state.activeTabPath).toBe('/app/json-studio')
  })

  it('leaves an empty tab list with no active tab', () => {
    expect(dropDeadTabs({ tabs: [], activeTabPath: null }).activeTabPath).toBeNull()
  })
})

describe('renamedToolUrl', () => {
  const { renamedToolUrl } = jest.requireActual('@/lib/renamed-tool-paths')

  it('is null for a current path', () => {
    expect(renamedToolUrl('/app/json-studio', '')).toBeNull()
  })

  it('keeps the query when moving an old path', () => {
    expect(renamedToolUrl('/app/json-formatter', 'input=%7B%7D')).toBe('/app/json-studio?input=%7B%7D')
  })

  it('opens the old visualizer on the graph view', () => {
    expect(renamedToolUrl('/app/json-visualizer', '')).toBe('/app/json-studio?lens=graph')
  })
})
