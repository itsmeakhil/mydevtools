import { apiRequest } from "@/lib/backend-api"
import { parseToolRequest, Refused, type ToolRequest } from "@/lib/agent-tools/tools"

/**
 * What an agent asked the app to do. One row per tool call, refusals included.
 * It records the request, never the result: `summary` is the SQL text or URL the
 * agent sent, `target` the connection or request it named.
 */
export interface AgentActivity {
  id?: string
  ts?: number
  projectId: string
  tabId: string
  paneId: string
  agent: string
  tool: string
  target: string
  summary: string
  outcome: Outcome
  ms: number
}

export type Outcome = "ok" | "error" | "refused"

/** Rust's cap too; clamped here so the log shows what was stored. */
export const SUMMARY_MAX = 2_000

export const outcomeFor = (err: unknown): Outcome => (err instanceof Refused ? "refused" : "error")

/** Who the call is about, as the webview can see it. */
export interface CallSite {
  tabId: string
  agent: string
  /** Set by tools that name something: a connection, a saved request. */
  target?: string
  /** The request the agent sent, not what came back. */
  summary?: string
}

export function activityEvent(
  req: Pick<ToolRequest, "tool" | "projectId" | "pane">,
  site: CallSite,
  outcome: Outcome,
  ms: number,
): AgentActivity {
  return {
    projectId: req.projectId,
    tabId: site.tabId,
    paneId: req.pane,
    agent: site.agent,
    tool: req.tool,
    target: site.target ?? "",
    summary: (site.summary ?? "").slice(0, SUMMARY_MAX),
    outcome,
    ms: Math.max(0, Math.round(ms)),
  }
}

/**
 * Run one tool call and log it either way, refusals included. The deps are
 * injected so this stays testable without a window: `site` answers who the
 * pane belongs to, `log` writes the row.
 */
export async function runLogged(
  body: unknown,
  deps: {
    run: (req: ToolRequest) => Promise<unknown>
    site: (pane: string) => CallSite
    log?: (event: AgentActivity) => void
    now?: () => number
  },
): Promise<unknown> {
  const now = deps.now ?? Date.now
  const log = deps.log ?? ((e: AgentActivity) => void logActivity(e))
  // A body Rust would not have sent is not worth a log row.
  const req = parseToolRequest(body)
  const site = deps.site(req.pane)
  const started = now()
  try {
    const value = await deps.run(req)
    log(activityEvent(req, site, "ok", now() - started))
    return value
  } catch (e) {
    log(activityEvent(req, site, outcomeFor(e), now() - started))
    throw e
  }
}

/** Log one call. A log that cannot be written must not fail the tool call. */
export async function logActivity(event: AgentActivity): Promise<void> {
  try {
    await apiRequest("POST", "/api/v1/agent-activity", event)
  } catch (e) {
    console.error("agent activity not logged", e)
  }
}

export const clearActivity = () => apiRequest<void>("DELETE", "/api/v1/agent-activity/clear")

export const listActivity = (params: { project?: string; tab?: string; limit?: number }) => {
  const q = new URLSearchParams()
  if (params.project) q.set("project", params.project)
  if (params.tab) q.set("tab", params.tab)
  if (params.limit) q.set("limit", String(params.limit))
  const query = q.toString()
  return apiRequest<AgentActivity[]>("GET", `/api/v1/agent-activity${query ? `?${query}` : ""}`)
}
