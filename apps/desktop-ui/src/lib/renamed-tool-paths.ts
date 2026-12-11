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
  // JSON Formatter and JSON Visualizer merged into JSON Studio.
  '/app/json-formatter': '/app/json-studio',
  '/app/json-visualizer': '/app/json-studio',
}

/** `path` itself, or its new path when the tool has been renamed. */
export const currentToolPath = (path: string): string => RENAMED_TOOL_PATHS[path] ?? path

/** Query a renamed path carries to its new home (the old visualizer was the graph view). */
const RENAMED_TOOL_QUERY: Record<string, string> = { '/app/json-visualizer': 'lens=graph' }

/**
 * Where a URL on a renamed tool's old path should go, keeping its query
 * (`?input=`); null when `path` is current. Shipped builds and saved links
 * still open the old paths.
 */
export function renamedToolUrl(path: string, search: string): string | null {
  const next = RENAMED_TOOL_PATHS[path]
  if (!next) return null
  const params = new URLSearchParams(search)
  new URLSearchParams(RENAMED_TOOL_QUERY[path]).forEach((v, k) => params.set(k, v))
  const query = params.toString()
  return query ? `${next}?${query}` : next
}
