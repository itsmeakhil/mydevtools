"use client"

import * as React from "react"
import { isDesktop } from "@/lib/desktop/is-desktop"
import { agentReply, onAgentRequest } from "@/lib/desktop/agent-bridge"
import { agentHandlers, dispatch, registerAgentHandler } from "@/lib/agent-tools/dispatch"
import { AGENT_TOOLS } from "@/lib/agent-tools/registry"
import { runTool } from "@/lib/agent-tools/tools"
import { runLogged } from "@/lib/agent-tools/activity"
import { useMasterKeyStore } from "@/store/master-key-store"
import { useTerminalStore } from "@/store/terminal-store"
import { tabLeafIds } from "@/lib/terminal/layout"

/** Which task the pane belongs to, and which agent is in it. */
function callSite(pane: string) {
  const s = useTerminalStore.getState()
  const tab = s.projects.flatMap((p) => p.tabs).find((t) => tabLeafIds(t).includes(pane))
  return { tabId: tab?.id ?? "", agent: s.agents[pane] ?? "" }
}

const runAndLog = (body: unknown) =>
  runLogged(body, {
    run: (req) => runTool(AGENT_TOOLS, req, () => !useMasterKeyStore.getState().encryptionKey),
    site: callSite,
  })

/**
 * Answers Rust's questions for as long as the app is open. Renders nothing, and is
 * mounted in the app shell rather than in the Workspaces route, so an agent's request
 * is still answered while that tool is closed.
 */
export function AgentRequestHost() {
  // Agent tool calls all arrive as one kind; the tool name is inside the request.
  React.useEffect(() => registerAgentHandler("tool", runAndLog), [])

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
