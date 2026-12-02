/**
 * Tool paths that have changed, old → new.
 *
 * A renamed tool's old path survives in things saved before the rename:
 * persisted app tabs, local pins, and `toolFavorites` in the server-side user
 * preferences. Without a rewrite those entries simply vanish (unknown paths are
 * dropped on rehydrate), so a user who had the tool open or pinned would find it
 * gone after updating.
 *
 * Entries stay forever: there is no "all clients migrated" moment for a local
 * database the user owns.
 */
export const RENAMED_TOOL_PATHS: Record<string, string> = {
  '/app/terminal': '/app/workspaces',
}

/** `path` itself, or its new path when the tool has been renamed. */
export const currentToolPath = (path: string): string => RENAMED_TOOL_PATHS[path] ?? path
