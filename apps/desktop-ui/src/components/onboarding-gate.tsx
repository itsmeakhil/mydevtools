"use client"

import { useEffect, useState } from "react"
import { getUserPreferences } from "@/lib/user-preferences-api"
import { OnboardingModal } from "@/components/onboarding-modal"
import { StarPrompt } from "@/components/star-prompt"

type State = "loading" | "show" | "done"

/**
 * First-run walkthrough, then a one-time ask for a GitHub star. Whether the
 * walkthrough has run is local preference state.
 */
export function OnboardingGate() {
  const [state, setState] = useState<State>("loading")

  useEffect(() => {
    let cancelled = false
    void getUserPreferences()
      .then((prefs) => {
        if (!cancelled) setState(prefs.onboardingCompleted ? "done" : "show")
      })
      .catch(() => {
        // Store unavailable — never block the app on the walkthrough.
        if (!cancelled) setState("done")
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (state === "loading") return null
  if (state === "done") return <StarPrompt />

  return <OnboardingModal onComplete={() => setState("done")} />
}
