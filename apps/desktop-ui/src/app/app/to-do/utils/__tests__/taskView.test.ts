import type { Task } from "../../types/Task";
import { NO_FILTERS, filterTasks, groupByStatus, knownTags, parseViews, sameView, taskKey } from "../taskView";

const task = (over: Partial<Task>): Task => ({
  id: over.id ?? "x",
  text: "task",
  status: "not-started",
  statusOrder: 0,
  createdAt: "",
  created_by: "",
  ...over,
});

const tasks = [
  task({ id: "a", number: 1, text: "Fix login", priority: "high", tags: [{ id: "1", name: "Bug", color: "#f00" }] }),
  task({ id: "b", number: 42, text: "Write docs", status: "ongoing" }),
  task({ id: "c", text: "Old one", status: "gone-custom", priority: "low" }),
];

describe("taskView", () => {
  it("formats keys and finds a task by its key", () => {
    expect(taskKey(tasks[1])).toBe("T-42");
    expect(taskKey(tasks[2])).toBe("");
    expect(filterTasks(tasks, { ...NO_FILTERS, search: "t-42" }).map((t) => t.id)).toEqual(["b"]);
    expect(filterTasks(tasks, { ...NO_FILTERS, search: "T42" }).map((t) => t.id)).toEqual(["b"]);
  });

  it("filters by priority (unset counts as medium), label and text", () => {
    expect(filterTasks(tasks, { ...NO_FILTERS, priority: "medium" }).map((t) => t.id)).toEqual(["b"]);
    expect(filterTasks(tasks, { ...NO_FILTERS, tag: "Bug" }).map((t) => t.id)).toEqual(["a"]);
    expect(filterTasks(tasks, { ...NO_FILTERS, search: "bug" }).map((t) => t.id)).toEqual(["a"]);
    expect(filterTasks(tasks, { ...NO_FILTERS, status: "ongoing" }).map((t) => t.id)).toEqual(["b"]);
  });

  it("groups by status, unknown statuses into the first group, empty groups dropped", () => {
    const groups = groupByStatus(tasks, [{ id: "not-started" }, { id: "ongoing" }, { id: "completed" }]);
    expect(groups.map((g) => [g.status.id, g.items.map((t) => t.id)])).toEqual([
      ["not-started", ["a", "c"]],
      ["ongoing", ["b"]],
    ]);
  });

  it("lists labels in use after the presets, without duplicates", () => {
    expect(knownTags(tasks, [{ name: "Bug", color: "#000" }, { name: "Work", color: "#00f" }])).toEqual([
      { name: "Bug", color: "#000" },
      { name: "Work", color: "#00f" },
    ]);
  });

  it("reads saved views defensively and compares them", () => {
    expect(parseViews("not json")).toEqual([]);
    expect(parseViews('{"a":1}')).toEqual([]);
    const [v] = parseViews('[{"id":"v1","name":"Bugs","filters":{"tag":"Bug"},"view":"weird"}]');
    expect(v).toEqual({
      id: "v1",
      name: "Bugs",
      filters: { ...NO_FILTERS, tag: "Bug" },
      projectId: "all",
      archived: false,
      view: "list",
    });
    expect(sameView(v, { ...v, filters: { ...v.filters, search: "  " } })).toBe(true);
    expect(sameView(v, { ...v, archived: true })).toBe(false);
  });
});
