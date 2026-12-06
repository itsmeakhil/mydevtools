import { accentCssVars, accentHex, accentScale, isAccentColor, isCustomAccent } from '@/lib/accent-color'

describe('accent-color', () => {
  it('resolves presets, custom hex, and garbage', () => {
    expect(accentHex('indigo')).toBe('#6366f1')
    expect(accentHex('#AABBCC')).toBe('#aabbcc')
    expect(accentHex('not-a-color')).toBe('#276044')
  })

  it('validates stored values', () => {
    expect(isAccentColor('blue')).toBe(true)
    expect(isAccentColor('#f0f')).toBe(true)
    expect(isAccentColor('rebeccapurple')).toBe(false)
    expect(isAccentColor(undefined)).toBe(false)
    expect(isCustomAccent('blue')).toBe(false)
    expect(isCustomAccent('#123456')).toBe(true)
  })

  it('lets the exact approved Juniper colors come from the theme', () => {
    expect(accentCssVars('juniper')['--primary-500']).toBe('150.5 42.2% 26.5%')
    expect(accentCssVars('juniper')['--custom-action-dark']).toBeUndefined()
  })

  it('generates a monotonic OKLCH scale with 500 = the chosen color', () => {
    for (const accent of ['indigo', 'yellow', '#000000', '#ffffff', '#ff00ff']) {
      const vars = accentScale(accent)
      expect(vars['--primary-500']).toBeDefined()
      const lightness = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((s) =>
        parseFloat(vars[`--primary-${s}`].split(' ')[2]),
      )
      for (let i = 1; i < lightness.length; i++) {
        expect(lightness[i]).toBeLessThanOrEqual(lightness[i - 1] + 0.5)
      }
    }
  })

  it('adapts light and dark actions even for extreme custom colors', () => {
    const lightness = (hsl: string) => parseFloat(hsl.split(' ')[2])
    for (const accent of ['yellow', 'indigo', '#ffff00', '#000000', '#ffffff', '#ff00ff']) {
      const vars = accentCssVars(accent)
      expect(lightness(vars['--custom-action-light'])).toBeLessThan(lightness(vars['--custom-action-dark']))
      expect(vars['--custom-on-action-light']).toBe('0 0% 100%')
      expect(lightness(vars['--custom-on-action-dark'])).toBeLessThan(20)
      expect(vars['--custom-focus-dark']).toBe(vars['--custom-action-dark'])
    }
  })
})
