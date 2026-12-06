/**
 * The webview's side of Rust's request/response broker (`terminal/broker.rs`): Rust
 * emits a question with an id, the webview answers it with that id.
 */

/** A question from Rust. `kind` picks the handler; `body` is that handler's input. */
export interface AgentRequest {
  id: string
  kind: string
  body: unknown
  /** When Rust stops waiting for the answer, unix ms. */
  deadline?: number
}

/** Every answer is one of these: a handler's value, or why it has none. */
export type AgentResult = { ok: true; value: unknown } | { ok: false; error: string }

export async function onAgentRequest(cb: (r: AgentRequest) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event")
  return listen<AgentRequest>("agent://request", (e) => cb(e.payload))
}

export async function agentReply(id: string, result: AgentResult): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core")
  await invoke("agent_reply", { id, result })
}
