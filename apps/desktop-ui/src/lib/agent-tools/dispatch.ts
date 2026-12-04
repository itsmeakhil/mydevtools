import type { AgentRequest, AgentResult } from "@/lib/desktop/agent-bridge"

/** A handler for one `kind` of request. Its return value is the answer. */
export type AgentHandler = (body: unknown) => unknown | Promise<unknown>

/** Handlers by `kind`, filled in by whatever feature owns each one. */
const handlers = new Map<string, AgentHandler>()

/** Register `kind`'s handler; returns the unregister, so a mount can undo itself. */
export function registerAgentHandler(kind: string, fn: AgentHandler): () => void {
  handlers.set(kind, fn)
  return () => void (handlers.get(kind) === fn && handlers.delete(kind))
}

export const agentHandlers = () => handlers

/**
 * Answer one request. Always resolves: an unknown kind and a handler that throws both
 * come back as a result, because Rust is waiting and a dropped request is a hung caller.
 */
export async function dispatch(reg: Map<string, AgentHandler>, req: AgentRequest): Promise<AgentResult> {
  const fn = reg.get(req.kind)
  if (!fn) return { ok: false, error: `unknown request: ${req.kind}` }
  try {
    return { ok: true, value: await fn(req.body) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
