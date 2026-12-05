"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { useCipherKey } from "@/lib/use-cipher-key"
import { runDueSchedules } from "@/lib/terminal/schedule-run"
import { useTerminalStore } from "@/store/terminal-store"

/** A minute is fine: the grace window is ten, and a tick only reads the store. */
const TICK_MS = 60_000

/**
 * Schedules fire while the app runs, not only while Workspaces is on screen — looking at
 * another tool, or sitting in the tray, should not hold back a tab asked for at 09:00.
 * Mounted once, app-wide. Still nothing after the app is quit: there is no daemon.
 */
export function ScheduleHost() {
  const t = useTranslations("Workspaces")
  const key = useCipherKey()

  React.useEffect(() => {
    let live = true
    const say = (k: string, values?: Record<string, string>) => void toast.error(t(k, values))
    const tick = async () => {
      // The store may not be loaded yet (no tool has mounted); load is idempotent.
      await useTerminalStore.getState().load()
      if (live) await runDueSchedules(key, say)
    }
    void tick()
    const h = setInterval(() => void tick(), TICK_MS)
    return () => {
      live = false
      clearInterval(h)
    }
  }, [key, t])

  return null
}
