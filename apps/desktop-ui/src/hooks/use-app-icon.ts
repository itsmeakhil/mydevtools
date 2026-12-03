/**
 * The real icon of an "open in" target's app — Finder's own icon for "Show in Finder" — read from
 * the installed bundle by the desktop shell. One request per app id for the whole session: the
 * icon can't change while the app runs, and the menu asks for the same four every time it opens.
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

/** The app's icon as a data URL, or null while it loads and when there is none. `null` for `id`
 *  is for a target with no app to ask about, such as a web page: it skips the request. */
export function useAppIcon(id: string | null): string | null {
  const [src, setSrc] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!id) return
    let live = true
    void load(id).then((v) => live && setSrc(v))
    return () => {
      live = false
    }
  }, [id])
  return id ? src : null
}
