/**
 * The webview's side of an agent's tool call. Rust has already checked the pane's
 * token and that the tool's group is enabled for the project; this side resolves
 * what only it can (the app's own data, the vault) and keeps the answer small.
 */

/** What Rust asks for. `connections` is the ids the user allowed, never "all". */
export interface ToolRequest {
  tool: string
  group: string
  args: unknown
  projectId: string
  pane: string
  maxBytes: number
  connections: string[]
}

export type ToolFn = (req: ToolRequest) => unknown | Promise<unknown>

/**
 * A call the app would not make: an unknown tool, a group the project has not
 * enabled, an answer too big for a context. Distinct from a tool that ran and
 * failed, which the activity log calls an error.
 */
export class Refused extends Error {}

/** Fallback cap, for a request that arrives without one. */
export const MAX_BYTES = 256 * 1024

export function parseToolRequest(body: unknown): ToolRequest {
  const b = (body ?? {}) as Partial<ToolRequest>
  if (typeof b.tool !== "string" || !b.tool) throw new Error("no tool named")
  if (typeof b.projectId !== "string" || !b.projectId) throw new Error("no project")
  return {
    tool: b.tool,
    group: typeof b.group === "string" ? b.group : "",
    args: b.args ?? null,
    projectId: b.projectId,
    pane: typeof b.pane === "string" ? b.pane : "",
    maxBytes: typeof b.maxBytes === "number" && b.maxBytes > 0 ? Math.min(b.maxBytes, MAX_BYTES) : MAX_BYTES,
    connections: Array.isArray(b.connections) ? b.connections.filter((c): c is string => typeof c === "string") : [],
  }
}

/**
 * Run one tool call. Throws for the dispatcher to turn into `{ok: false, error}`:
 * an unknown tool, a group that does not match the tool, or an answer too big to
 * put in an agent's context.
 */
export async function runTool(registry: Record<string, { group: string; run: ToolFn }>, body: unknown): Promise<unknown> {
  const req = parseToolRequest(body)
  const entry = registry[req.tool]
  // Rust decides what a project allows; this is the same check on the other side of
  // the socket, so a mismatched request is refused rather than trusted.
  if (!entry || (req.group && entry.group !== req.group)) throw new Refused(`no such tool: ${req.tool}`)
  const value = await entry.run(req)
  if (JSON.stringify(value ?? null).length > req.maxBytes) throw new Refused("result too large")
  return value
}
