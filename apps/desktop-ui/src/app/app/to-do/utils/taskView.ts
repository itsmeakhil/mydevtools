import type { Task, TaskPriority } from "../types/Task";

/** Filters applied on the client, on top of the project/archive query. */
export interface TaskFilters {
  status: string; // "all" | status id
  priority: TaskPriority | "all";
  tag: string; // "all" | tag name
  search: string;
}

export const NO_FILTERS: TaskFilters = { status: "all", priority: "all", tag: "all", search: "" };

/** The short id shown on rows: `T-42`. Empty for a task the store hasn't numbered. */
export const taskKey = (task: Pick<Task, "number">): string => (task.number ? `T-${task.number}` : "");

function matchesSearch(task: Task, raw: string): boolean {
  const q = raw.trim().toLowerCase();
  if (!q) return true;
  const key = /^t-?(\d+)$/.exec(q);
  if (key) return task.number === Number(key[1]);
  return (
    task.text.toLowerCase().includes(q) ||
    !!task.description?.toLowerCase().includes(q) ||
    !!task.tags?.some((tag) => tag.name.toLowerCase().includes(q)) ||
    !!task.subTasks?.some((st) => st.text.toLowerCase().includes(q))
  );
}

export function filterTasks(tasks: Task[], f: TaskFilters): Task[] {
  return tasks.filter(
    (task) =>
      (f.status === "all" || task.status === f.status) &&
      (f.priority === "all" || (task.priority ?? "medium") === f.priority) &&
      (f.tag === "all" || !!task.tags?.some((tag) => tag.name === f.tag)) &&
      matchesSearch(task, f.search)
  );
}

/** Status groups in status order; a task with an unknown status joins the first group. */
export function groupByStatus<S extends { id: string }>(
  tasks: Task[],
  statuses: S[]
): { status: S; items: Task[] }[] {
  const known = new Set(statuses.map((s) => s.id));
  return statuses
    .map((status, i) => ({
      status,
      items: tasks.filter((task) => task.status === status.id || (i === 0 && !known.has(task.status))),
    }))
    .filter((g) => g.items.length > 0);
}

/** Every label in use, by name, first colour wins. */
export function knownTags(tasks: Task[], presets: { name: string; color: string }[]): { name: string; color: string }[] {
  const byName = new Map<string, string>();
  for (const p of presets) byName.set(p.name, p.color);
  for (const t of tasks) for (const tag of t.tags ?? []) if (!byName.has(tag.name)) byName.set(tag.name, tag.color);
  return [...byName].map(([name, color]) => ({ name, color }));
}

// ----- Saved views -----

export interface SavedView {
  id: string;
  name: string;
  filters: TaskFilters;
  projectId: string; // "all" | project id
  archived: boolean;
  view: "list" | "kanban";
}

export type ViewState = Omit<SavedView, "id" | "name">;

export function parseViews(raw: string | null): SavedView[] {
  try {
    const data = JSON.parse(raw ?? "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter((v) => v && typeof v.id === "string" && typeof v.name === "string")
      .map((v) => ({
        id: v.id,
        name: v.name,
        filters: { ...NO_FILTERS, ...(v.filters ?? {}) },
        projectId: typeof v.projectId === "string" ? v.projectId : "all",
        archived: v.archived === true,
        view: v.view === "kanban" ? "kanban" : "list",
      }));
  } catch {
    return [];
  }
}

export const sameView = (a: ViewState, b: ViewState): boolean =>
  a.projectId === b.projectId &&
  a.archived === b.archived &&
  a.view === b.view &&
  a.filters.status === b.filters.status &&
  a.filters.priority === b.filters.priority &&
  a.filters.tag === b.filters.tag &&
  a.filters.search.trim() === b.filters.search.trim();
