"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import {
  DEFAULT_ACCENT,
  accentCssVars,
  isAccentColor,
  type AccentColor,
} from "@/lib/accent-color"

/** Preset id (see ACCENT_PRESETS) or a custom `#rrggbb` from the color picker. */
export type ColorTheme = AccentColor

const COLOR_THEME_KEY = "app-color-theme"
/** Resolved vars cached for the pre-paint script in app/layout.tsx (no accent flash). */
export const COLOR_THEME_VARS_KEY = "app-color-theme-vars-v2"

type ColorThemeContextValue = {
  colorTheme: ColorTheme
  setColorTheme: (theme: ColorTheme) => void
  mounted: boolean
}

const ColorThemeContext = createContext<ColorThemeContextValue | null>(null)
const subscribe = () => () => {}
const serverColorTheme = () => null

function readColorTheme(): ColorTheme {
  try {
    const stored = localStorage.getItem(COLOR_THEME_KEY)
    return isAccentColor(stored) ? stored : DEFAULT_ACCENT
  } catch {
    return DEFAULT_ACCENT
  }
}

/** Accent vars go inline on <html> so custom hex picks work without new CSS. */
function applyColorTheme(theme: ColorTheme) {
  const { style } = document.documentElement
  const vars = accentCssVars(theme)
  for (const name of Array.from(style)) {
    if (/^--custom-(action|on-action|hover|pressed|focus)-(light|dark)$/.test(name) && !(name in vars)) {
      style.removeProperty(name)
    }
  }
  for (const [name, value] of Object.entries(vars)) {
    style.setProperty(name, value)
  }
  try {
    localStorage.setItem(COLOR_THEME_VARS_KEY, JSON.stringify(vars))
  } catch {}
}

export function ColorThemeProvider({ children }: { children: ReactNode }) {
  const stored = useSyncExternalStore(subscribe, readColorTheme, serverColorTheme)
  const [selected, setSelected] = useState<ColorTheme | null>(null)
  const colorTheme = selected ?? stored ?? DEFAULT_ACCENT
  const mounted = stored !== null

  useEffect(() => {
    if (mounted) applyColorTheme(colorTheme)
  }, [mounted, colorTheme])

  const setColorTheme = useCallback((theme: ColorTheme) => {
    setSelected(theme)
    try {
      localStorage.setItem(COLOR_THEME_KEY, theme)
    } catch {}
  }, [])

  const value = useMemo(
    () => ({ colorTheme, setColorTheme, mounted }),
    [colorTheme, setColorTheme, mounted]
  )

  return <ColorThemeContext.Provider value={value}>{children}</ColorThemeContext.Provider>
}

export function useColorTheme(): ColorThemeContextValue {
  const ctx = useContext(ColorThemeContext)
  if (!ctx) {
    throw new Error("useColorTheme must be used within ColorThemeProvider")
  }
  return ctx
}
