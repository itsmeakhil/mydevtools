/**
 * The agent's side of the Tasks tool: the user's to-do list (`/api/v1/tasks`), not
 * the terminal's task tabs, which `tasks_list` already reports.
 *
 * Plaintext, so Rust could answer these itself; they go through the webview anyway so
 * that every tool call takes one path, one gate and one log row.
 *
 * Anything an agent creates carries the tag `agent`, so the user can find all of it
 * and remove it in bulk. Nothing here deletes or archives: an agent that misreads a
 * list should not be able to make the user's own items disappear.
 */

import { apiRequest } from "@/lib/backend-api"
import { Refused, type ToolRequest } from "@/lib/agent-tools/tools"

export const AGENT_TAG = "agent"
/** A to-do list an agent needs to see, not the user's whole archive. */
export const PAGE = 100
const TEXT_MAX = 2_000

/** The statuses the Tasks tool itself uses. */
export const STATUSES = ["not-started", "ongoing", "completed"] as const
export type Status = (typeof STATUSES)[number]

interface TaskDoc {
  id: string
  text?: string
  status?: string
  tags?: string[]
  archived?: boolean
  dueDate?: string
  createdAt?: string
}

const args = (req: ToolRequest) => (req.args ?? {}) as Record<string, unknown>

const text = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim() : ""
  if (!s) throw new Refused("a task needs text")
  if (s.length > TEXT_MAX) throw new Refused(`text is longer than ${TEXT_MAX} characters`)
  return s
}

const status = (v: unknown): Status | undefined => {
  if (v === undefined || v === null) return undefined
  if (typeof v !== "string" || !(STATUSES as readonly string[]).includes(v))
    throw new Refused(`status must be one of ${STATUSES.join(", ")}`)
  return v as Status
}

/** What an agent sees of a task: no internal ordering, no creator, no sub-task tree. */
const view = (d: TaskDoc) => ({
  id: d.id,
  text: d.text ?? "",
  status: d.status ?? "not-started",
  tags: d.tags ?? [],
  dueDate: d.dueDate,
  fromAgent: (d.tags ?? []).includes(AGENT_TAG) || undefined,
})

export const TODO_TOOLS = {
  todo_list: {
    group: "tasks",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const want = status(a.status)
      const page = await apiRequest<{ items?: TaskDoc[] }>(
        "GET",
        `/api/v1/tasks?page=1&pageSize=${PAGE}&archived=false`,
      )
      const items = (page.items ?? []).filter((d) => !want || (d.status ?? "not-started") === want)
      return { tasks: items.map(view) }
    },
  },
  todo_add: {
    group: "tasks",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const tags = Array.isArray(a.tags) ? a.tags.filter((t): t is string => typeof t === "string") : []
      const created = await apiRequest<TaskDoc>("POST", "/api/v1/tasks", {
        text: text(a.text),
        status: status(a.status) ?? "not-started",
        // The tag is added here, not taken from the arguments: an agent cannot
        // save an item that looks like the user's own.
        tags: [...new Set([...tags.filter((t) => t !== AGENT_TAG), AGENT_TAG])],
        ...(typeof a.dueDate === "string" ? { dueDate: a.dueDate } : {}),
      })
      return { task: view(created) }
    },
  },
  todo_update: {
    group: "tasks",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const id = typeof a.task === "string" ? a.task.trim() : ""
      if (!id) throw new Refused("no task named")
      const next = status(a.status)
      const patch = {
        ...(next ? { status: next } : {}),
        ...(a.text !== undefined ? { text: text(a.text) } : {}),
      }
      if (Object.keys(patch).length === 0) throw new Refused("nothing to change")
      try {
        return { task: view(await apiRequest<TaskDoc>("PATCH", `/api/v1/tasks/${encodeURIComponent(id)}`, patch)) }
      } catch (e) {
        // The router answers 404 for an id that is not there; an agent gets the
        // same message whether it guessed an id or lost a race with a deletion.
        throw new Refused(`no task: ${id}${e instanceof Error && !/404/.test(e.message) ? ` (${e.message})` : ""}`)
      }
    },
  },
}
