"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"

import { useGlassPreference } from "./use-glass-preference"

export type ThemePreset = "default" | "monochrome"

const THEME_PRESET_KEY = "app-theme-preset"

type ThemePresetContextValue = {
  preset: ThemePreset
  setPreset: (preset: ThemePreset) => void
  mounted: boolean
}

const ThemePresetContext = createContext<ThemePresetContextValue | null>(null)

function applyThemePreset(preset: ThemePreset) {
  document.documentElement.dataset.themePreset = preset

  try {
    localStorage.setItem(THEME_PRESET_KEY, preset)
  } catch {}
}

export function ThemePresetProvider({ children }: { children: ReactNode }) {
  const [preset, setPresetState] = useState<ThemePreset>("default")
  const [mounted, setMounted] = useState(false)
  const { preference: glassPreference, setPreference: setGlassPreference } =
    useGlassPreference()

  useEffect(() => {
    setMounted(true)
    const stored = localStorage.getItem(THEME_PRESET_KEY)
    if (stored === "monochrome" || stored === "default") {
      setPresetState(stored)
      applyThemePreset(stored)
    } else {
      applyThemePreset("default")
    }
  }, [])

  const setPreset = useCallback(
    (newPreset: ThemePreset) => {
      setPresetState(newPreset)
      applyThemePreset(newPreset)

      // Monochrome preset automatically sets glass to off
      if (newPreset === "monochrome" && glassPreference !== "off") {
        setGlassPreference("off")
      }
    },
    [glassPreference, setGlassPreference]
  )

  const value = useMemo(
    () => ({ preset, setPreset, mounted }),
    [preset, setPreset, mounted]
  )

  return (
    <ThemePresetContext.Provider value={value}>
      {children}
    </ThemePresetContext.Provider>
  )
}

export function useThemePreset(): ThemePresetContextValue {
  const ctx = useContext(ThemePresetContext)
  if (!ctx) {
    throw new Error("useThemePreset must be used within ThemePresetProvider")
  }
  return ctx
}
