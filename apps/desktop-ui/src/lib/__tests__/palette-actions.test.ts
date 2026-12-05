import { paletteGroups, registerPaletteActions, type PaletteActionGroup } from '../palette-actions'

const group = (heading: string): PaletteActionGroup => ({
  heading,
  actions: [{ id: heading, title: heading, run: () => {} }],
})
const headings = () => paletteGroups().map((g) => g.heading)

describe('palette action registry', () => {
  test('two owners register at once, in registration order', () => {
    const offApp = registerPaletteActions('app', group('App'))
    const offTool = registerPaletteActions('tool', group('Tool'))
    expect(headings()).toEqual(['App', 'Tool'])

    // Taking one away leaves the other registered.
    offTool()
    expect(headings()).toEqual(['App'])
    offApp()
    expect(headings()).toEqual([])
  })

  test('an owner replaces its own group, and a stale cleanup does not remove the new one', () => {
    const offFirst = registerPaletteActions('tool', group('One'))
    const offSecond = registerPaletteActions('tool', group('Two'))
    expect(headings()).toEqual(['Two'])
    offFirst()
    expect(headings()).toEqual(['Two'])
    offSecond()
    expect(headings()).toEqual([])
  })
})
