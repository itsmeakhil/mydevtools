import { queueStep, sendable } from "@/lib/terminal/prompt-queue"
import type { TermStatus } from "@/lib/terminal/status"

const live = (...ids: string[]) => new Set(ids)

describe("sendable", () => {
  it("is true between turns and false while a turn is running", () => {
    // No status at all is the idle case: the store deletes the key.
    expect(sendable(undefined)).toBe(true)
    expect(sendable("done")).toBe(true)
    expect(sendable("running")).toBe(false)
    // Blocked on a question of its own: a prompt now would answer that question.
    expect(sendable("waiting")).toBe(false)
  })
})

describe("queueStep", () => {
  it("sends what is between turns and keeps what is busy", () => {
    const queue = { a: "ship it", b: "and this", c: "later" }
    const statuses: Record<string, TermStatus> = { b: "running", c: "waiting" }
    const step = queueStep(queue, statuses, live("a", "b", "c"))
    expect(step.send).toEqual([["a", "ship it"]])
    expect(step.queue).toEqual({ b: "and this", c: "later" })
    expect(step.dropped).toEqual([])
  })

  it("drops a prompt whose pane is gone, and never sends it", () => {
    const step = queueStep({ a: "ship it" }, {}, live("b"))
    expect(step.send).toEqual([])
    expect(step.dropped).toEqual(["a"])
    expect(step.queue).toEqual({})
  })

  it("is a no-op for an empty queue and leaves nothing behind when all are due", () => {
    expect(queueStep({}, {}, live("a"))).toEqual({ queue: {}, send: [], dropped: [] })
    const all = queueStep({ a: "one", b: "two" }, { b: "done" }, live("a", "b"))
    expect(all.send).toEqual([["a", "one"], ["b", "two"]])
    expect(all.queue).toEqual({})
  })
})
