"use client"

import * as React from "react"
import { isDesktop } from "@/lib/desktop/is-desktop"
import { terminalAgentsInstalled } from "@/lib/desktop/terminal-bridge"
import { AGENT_CLIS, launchAgents } from "@/lib/terminal/agents"

/**
 * The probe's answer for this session. Rust caches it too; this keeps the menu from
 * invoking on every open. `null` means nothing has answered yet, so the static list is
 * offered; `[]` means the probe ran and found no agent CLI at all.
 */
let cached: string[] | null = null

/**
 * The agents to offer in the new-tab menu and the palette: those whose CLI the user's
 * login shell can find. An empty result means the probe answered and found none.
 */
export function useInstalledAgents(): { cmd: string; id: string }[] {
  const [installed, setInstalled] = React.useState(cached)
  React.useEffect(() => {
    if (cached !== null || !isDesktop()) return
    let live = true
    terminalAgentsInstalled(AGENT_CLIS.map((a) => a.cmd)).then(
      (found) => {
        cached = found
        if (live) setInstalled(found)
      },
      () => {}, // no answer: the static list stays
    )
    return () => void (live = false)
  }, [])
  return React.useMemo(() => launchAgents(installed), [installed])
}
