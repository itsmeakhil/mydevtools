/**
 * Real icons for the "open in" targets — Finder's own icon for "Show in Finder", each editor's for
 * its entry — read from the installed bundles by the desktop shell. One request per app id for the
 * whole session: an icon can't change while the app runs, and the menu asks for the same few every
 * time it opens. An id with no icon is an app that isn't installed, which is also the menu's cue to
 * leave it out.
 */
import * as React from "react"

import { isDesktop } from "@/lib/desktop/is-desktop"
import { terminalAppIcon } from "@/lib/desktop/terminal-bridge"

/** id → the app's PNG data URL, or null once we know there is none to show. */
const cache = new Map<string, Promise<string | null>>()

const load = (id: string) => {
  const hit = cache.get(id)
  if (hit) return hit
  // A missing app or a non-macOS host is the normal answer, not a failure worth surfacing.
  const p = isDesktop() ? terminalAppIcon(id).catch(() => null) : Promise.resolve(null)
  cache.set(id, p)
  return p
}

/** Icons for several targets at once, as a data URL each; an id is absent until its icon arrives,
 *  and stays absent when there is none. */
export function useAppIcons(ids: readonly string[]): Record<string, string> {
  const key = ids.join(",")
  const [icons, setIcons] = React.useState<Record<string, string>>({})
  React.useEffect(() => {
    let live = true
    for (const id of key.split(",").filter(Boolean)) {
      void load(id).then((src) => {
        if (live && src) setIcons((prev) => (prev[id] === src ? prev : { ...prev, [id]: src }))
      })
    }
    return () => {
      live = false
    }
  }, [key])
  return icons
}
