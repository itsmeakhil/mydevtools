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

/** A call's arguments as an object; anything else an agent sent reads as none. */
export const args = (req: ToolRequest) => (req.args ?? {}) as Record<string, unknown>

export interface ToolEntry {
  group: string
  run: ToolFn
  /**
   * Overrides the group's vault gate, for a tool that answers part of its question
   * with the vault locked and handles the key itself. The tool then owns the rule
   * the gate enforces: nothing read with the key goes out once the key is gone.
   */
  vault?: boolean
}

/**
 * A call the app would not make: an unknown tool, a group the project has not
 * enabled, an answer too big for a context. Distinct from a tool that ran and
 * failed, which the activity log calls an error.
 */
export class Refused extends Error {}

/** Fallback cap, for a request that arrives without one. */
export const MAX_BYTES = 256 * 1024

/**
 * Groups whose tools read something the master key protects: a connection's
 * config, a vault variable, a note's body. A locked vault refuses them, and refuses
 * them again when the lock happened while the call was in flight — a lock (manual
 * or idle) is the user taking the key away, so an answer computed with it does not
 * go on to the agent. Other groups (tasks) hold nothing the key covers.
 */
const VAULT_GROUPS = new Set(["data", "api", "notes"])
const LOCKED = "the vault is locked"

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
 * an unknown tool, a group that does not match the tool, a locked vault, or an
 * answer too big to put in an agent's context.
 *
 * `vaultLocked` is read twice, not passed as a boolean, so the second read sees a
 * lock that happened during the call.
 */
export async function runTool(
  registry: Record<string, ToolEntry>,
  body: unknown,
  vaultLocked: () => boolean,
): Promise<unknown> {
  const req = parseToolRequest(body)
  const entry = registry[req.tool]
  // Rust decides what a project allows; this is the same check on the other side of
  // the socket, so a mismatched request is refused rather than trusted.
  if (!entry || (req.group && entry.group !== req.group)) throw new Refused(`no such tool: ${req.tool}`)
  const needsVault = entry.vault ?? VAULT_GROUPS.has(entry.group)
  if (needsVault && vaultLocked()) throw new Refused(LOCKED)
  const value = await entry.run(req)
  if (needsVault && vaultLocked()) throw new Refused(LOCKED)
  if (JSON.stringify(value ?? null).length > req.maxBytes) throw new Refused("result too large")
  return value
}
