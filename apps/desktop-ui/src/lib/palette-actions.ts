import * as React from "react"

/**
 * Commands a component adds to the ⌘K palette (shown above Recent while it is
 * mounted). Keyed by owner: the open tool page registers one group, and a host
 * mounted for the whole app can register another at the same time.
 */
export interface PaletteAction {
    id: string
    title: string
    /** Formatted shortcut shown on the right, e.g. "⌘S". */
    hint?: string
    /** Extra search words (already in the user's language). */
    keywords?: string[]
    Icon?: React.ElementType
    run: () => void
}

export interface PaletteActionGroup {
    heading: string
    actions: PaletteAction[]
    /** Long lists (e.g. notes): show only once something is typed. */
    searchOnly?: boolean
}

const groups = new Map<string, PaletteActionGroup>()
/** Cached so useSyncExternalStore sees the same array until a group changes. */
let snapshot: PaletteActionGroup[] = []
const listeners = new Set<() => void>()
const changed = () => {
    snapshot = [...groups.values()]
    listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

const EMPTY: PaletteActionGroup[] = []

/** Register `group` under `owner`; the returned function takes it away again. */
export function registerPaletteActions(owner: string, group: PaletteActionGroup): () => void {
    groups.set(owner, group)
    changed()
    return () => {
        // A newer group for the same owner has already replaced this one.
        if (groups.get(owner) !== group) return
        groups.delete(owner)
        changed()
    }
}

/** The registered groups, in the order they registered. */
export const paletteGroups = (): PaletteActionGroup[] => snapshot

/** Register `group` under `owner` while the calling component is mounted. Memoize `group`. */
export function usePaletteActions(owner: string, group: PaletteActionGroup | null): void {
    React.useEffect(() => {
        if (!group) return
        return registerPaletteActions(owner, group)
    }, [owner, group])
}

/** The palette's view of the registered groups, in the order they registered. */
export function useRegisteredPaletteActions(): PaletteActionGroup[] {
    return React.useSyncExternalStore(subscribe, () => snapshot, () => EMPTY)
}
