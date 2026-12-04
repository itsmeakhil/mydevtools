import { activityEvent, outcomeFor, runLogged, SUMMARY_MAX, type AgentActivity } from "@/lib/agent-tools/activity"
import { Refused } from "@/lib/agent-tools/tools"

jest.mock("@/lib/backend-api", () => ({ apiRequest: jest.fn() }))

const body = { tool: "tasks_list", group: "tasks", projectId: "p1", pane: "pane-1" }
const site = () => ({ tabId: "t1", agent: "claude" })

const logged = () => {
  const rows: AgentActivity[] = []
  return { rows, log: (e: AgentActivity) => rows.push(e) }
}

describe("runLogged", () => {
  it("logs a call that worked, with who and how long", async () => {
    const { rows, log } = logged()
    let clock = 1000
    const run = async () => {
      clock += 25
      return { tasks: [] }
    }
    await expect(runLogged(body, { run, site, log, now: () => clock })).resolves.toEqual({ tasks: [] })
    expect(rows).toEqual([
      {
        projectId: "p1",
        tabId: "t1",
        paneId: "pane-1",
        agent: "claude",
        tool: "tasks_list",
        target: "",
        summary: "",
        outcome: "ok",
        ms: 25,
      },
    ])
  })

  it("logs a tool that threw as an error and a refusal as refused, and still throws", async () => {
    const { rows, log } = logged()
    const boom = async () => {
      throw new Error("connection is gone")
    }
    await expect(runLogged(body, { run: boom, site, log })).rejects.toThrow("connection is gone")
    const refuse = async () => {
      throw new Refused("no such tool: drop_table")
    }
    await expect(runLogged(body, { run: refuse, site, log })).rejects.toThrow("no such tool")
    expect(rows.map((r) => r.outcome)).toEqual(["error", "refused"])
  })

  it("writes no row for a request Rust would not have sent", async () => {
    const { rows, log } = logged()
    const run = jest.fn()
    await expect(runLogged({ tool: "" }, { run, site, log })).rejects.toThrow("no tool named")
    expect(rows).toEqual([])
    expect(run).not.toHaveBeenCalled()
  })

  it("cuts a long summary to what Rust stores", () => {
    const ev = activityEvent(body, { ...site(), summary: "x".repeat(5000), target: "local" }, "ok", 3)
    expect(ev.summary).toHaveLength(SUMMARY_MAX)
    expect(ev.target).toBe("local")
    expect(outcomeFor(new Refused("x"))).toBe("refused")
    expect(outcomeFor(new Error("x"))).toBe("error")
  })
})
