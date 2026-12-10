/** "Continue where you left off": the user's latest requests, notes, tasks and connections. */
import { apiRequest } from "@/lib/backend-api"

export type ContinueKind = "request" | "note" | "task" | "connection"

export interface ContinueItem {
  kind: ContinueKind
  id: string
  label: string
  /** Unix ms; 0 when the record carries no date. */
  at: number
}

export interface ContinueSources {
  requests?: { id: string; method: string; url: string; timestamp: number }[]
  notes?: { id: string; title: string; updatedAt: string }[]
  tasks?: { id: string; text: string; status: string; createdAt: string }[]
  connections?: { id: string; name: string; updatedAt?: string; createdAt?: string }[]
}

const toMs = (iso?: string) => Date.parse(iso ?? "") || 0

export function buildContinueItems(src: ContinueSources, limit = 6, perKind = 3): ContinueItem[] {
  const groups: ContinueItem[][] = [
    (src.requests ?? []).map((r) => ({
      kind: "request",
      id: r.id,
      // Query strings and userinfo can carry tokens; the home screen never shows them.
      label: `${r.method} ${r.url.split("?")[0].replace(/\/\/[^/@]*@/, "//")}`,
      at: r.timestamp,
    })),
    (src.notes ?? []).map((n) => ({ kind: "note", id: n.id, label: n.title, at: toMs(n.updatedAt) })),
    (src.tasks ?? [])
      .filter((t) => t.status !== "completed")
      .map((t) => ({ kind: "task", id: t.id, label: t.text, at: toMs(t.createdAt) })),
    (src.connections ?? []).map((c) => ({
      kind: "connection",
      id: c.id,
      label: c.name,
      at: toMs(c.updatedAt ?? c.createdAt),
    })),
  ]
  const newest = (a: ContinueItem, b: ContinueItem) => b.at - a.at
  // Capped per kind so a burst of requests cannot push everything else off.
  return groups
    .flatMap((g) => g.filter((i) => i.label?.trim()).sort(newest).slice(0, perKind))
    .sort(newest)
    .slice(0, limit)
}

export async function loadContinueItems(): Promise<ContinueItem[]> {
  // A source that fails (locked, empty, outside the desktop window) is left out.
  const get = <T,>(path: string) => apiRequest<T>("GET", path).catch(() => undefined)
  const [requests, notes, tasks, connections] = await Promise.all([
    get<ContinueSources["requests"]>("/api/backend/api-client/history?limit=3"),
    // ponytail: newest 500 notes only; ask the router for an updatedAt sort if that is ever short.
    get<ContinueSources["notes"]>("/api/v1/notes?skip=0&limit=500"),
    get<{ items?: ContinueSources["tasks"] }>(
      "/api/backend/tasks?status=all&projectId=all&assignee=all&page=1&pageSize=50&archived=false",
    ),
    get<ContinueSources["connections"]>("/api/v1/data-explorer/connections"),
  ])
  const list = <T,>(v: T[] | undefined) => (Array.isArray(v) ? v : [])
  return buildContinueItems({
    requests: list(requests),
    notes: list(notes),
    tasks: list(tasks?.items),
    connections: list(connections),
  })
}
