"use client"

import * as React from "react"
import { isDesktop } from "@/lib/desktop/is-desktop"
import { agentReply, onAgentRequest } from "@/lib/desktop/agent-bridge"
import { agentHandlers, dispatch } from "@/lib/agent-tools/dispatch"

/**
 * Answers Rust's questions for as long as the app is open. Renders nothing, and is
 * mounted in the app shell rather than in the Workspaces route, so an agent's request
 * is still answered while that tool is closed.
 */
export function AgentRequestHost() {
  React.useEffect(() => {
    if (!isDesktop()) return
    let disposed = false
    let off: (() => void) | undefined
    onAgentRequest((req) => {
      void dispatch(agentHandlers(), req).then((result) => agentReply(req.id, result).catch(() => {}))
    }).then(
      (fn) => (disposed ? fn() : void (off = fn)),
      () => {},
    )
    return () => {
      disposed = true
      off?.()
    }
  }, [])
  return null
}
