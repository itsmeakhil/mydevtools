import { useTerminalStore } from "@/store/terminal-store"
import { taskList } from "./tasks"
import { DATA_TOOLS } from "./data"
import { API_TOOLS } from "./api"
import { TODO_TOOLS } from "./todos"
import { NOTES_TOOLS } from "./notes"
import { ENV_TOOLS } from "./env"
import type { ToolFn } from "./tools"

/**
 * Every tool the webview can answer, by the name Rust offers in `tools/list`
 * (`terminal/mcp.rs`). Keep the two lists in step: a name here with no spec there is
 * never called, and a spec there with nothing here is refused as unknown.
 */
export const AGENT_TOOLS: Record<string, { group: string; run: ToolFn }> = {
  tasks_list: {
    group: "tasks",
    run: ({ projectId }) => {
      const s = useTerminalStore.getState()
      const project = s.projects.find((p) => p.id === projectId)
      if (!project) throw new Error("that project is not open")
      return { tasks: taskList(project, s.statuses) }
    },
  },
  ...TODO_TOOLS,
  ...NOTES_TOOLS,
  ...DATA_TOOLS,
  ...API_TOOLS,
  ...ENV_TOOLS,
}
