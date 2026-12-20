"use client"

import { useCallback, useEffect, useState } from "react"

export type GlassPreference = "auto" | "on" | "off"

const GLASS_PREFERENCE_KEY = "app-glass"

function applyGlassPreference(pref: GlassPreference) {
  const { dataset } = document.documentElement
  if (pref === "auto") {
    delete dataset.glass
  } else {
    dataset.glass = pref
  }
}

export function useGlassPreference() {
  const [preference, setPreferenceState] = useState<GlassPreference>("auto")
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const stored = localStorage.getItem(GLASS_PREFERENCE_KEY) as GlassPreference | null
    if (stored === "on" || stored === "off") {
      setPreferenceState(stored)
      applyGlassPreference(stored)
    } else {
      applyGlassPreference("auto")
    }
  }, [])

  const setPreference = useCallback((pref: GlassPreference) => {
    setPreferenceState(pref)
    localStorage.setItem(GLASS_PREFERENCE_KEY, pref)
    applyGlassPreference(pref)
  }, [])

  return { preference, setPreference, mounted }
}
