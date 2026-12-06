import { dispatch, registerAgentHandler, agentHandlers, type AgentHandler } from "@/lib/agent-tools/dispatch"

const req = (kind: string, body: unknown = null) => ({ id: "r1", kind, body })

describe("dispatch", () => {
  it("answers with the handler's value", async () => {
    const reg = new Map<string, AgentHandler>([["echo", (b) => b]])
    await expect(dispatch(reg, req("echo", { a: 1 }))).resolves.toEqual({ ok: true, value: { a: 1 } })
  })

  it("answers an unknown kind instead of leaving Rust waiting", async () => {
    await expect(dispatch(new Map(), req("nope"))).resolves.toEqual({ ok: false, error: "unknown request: nope" })
  })

  it("does not start a request Rust has already given up on", async () => {
    const ran = jest.fn((b: unknown) => b)
    const reg = new Map<string, AgentHandler>([["todo_add", ran]])
    const late = { ...req("todo_add", 1), deadline: 1_000 }
    await expect(dispatch(reg, late, () => 1_000)).resolves.toEqual({ ok: false, error: "timed out before it started" })
    expect(ran).not.toHaveBeenCalled()
    await expect(dispatch(reg, late, () => 999)).resolves.toEqual({ ok: true, value: 1 })
  })

  it("turns a handler's throw and rejection into a result", async () => {
    const reg = new Map<string, AgentHandler>([
      ["boom", () => { throw new Error("vault locked") }],
      ["late", () => Promise.reject(new Error("no connection"))],
      ["odd", () => { throw "plain string" }],
    ])
    await expect(dispatch(reg, req("boom"))).resolves.toEqual({ ok: false, error: "vault locked" })
    await expect(dispatch(reg, req("late"))).resolves.toEqual({ ok: false, error: "no connection" })
    await expect(dispatch(reg, req("odd"))).resolves.toEqual({ ok: false, error: "plain string" })
  })

  it("registers and unregisters a kind", async () => {
    const off = registerAgentHandler("tasks_list", () => [1])
    await expect(dispatch(agentHandlers(), req("tasks_list"))).resolves.toEqual({ ok: true, value: [1] })
    off()
    await expect(dispatch(agentHandlers(), req("tasks_list"))).resolves.toEqual({ ok: false, error: "unknown request: tasks_list" })
    // A stale unregister leaves a newer handler for the same kind alone.
    registerAgentHandler("tasks_list", () => [2])
    off()
    await expect(dispatch(agentHandlers(), req("tasks_list"))).resolves.toEqual({ ok: true, value: [2] })
  })
})
