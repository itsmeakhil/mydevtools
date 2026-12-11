jest.mock("@/lib/terminal/pane-input", () => ({ submitToPane: jest.fn() }))
jest.mock("@/store/terminal-store", () => ({
  // Busy pane: everything queued stays queued.
  useTerminalStore: { getState: () => ({ projects: [{ tabs: [{ layout: { kind: "leaf", id: "p1" } }] }], statuses: { p1: "running" } }) },
}))
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }))

import { cancelPrompt, queuePrompt, queuedFor } from "@/lib/terminal/prompt-queue"

it("a second queued prompt follows the first instead of replacing it", () => {
  queuePrompt("p1", "run the tests")
  queuePrompt("p1", "then fix lint")
  expect(queuedFor("p1")).toBe("run the tests\n\nthen fix lint")
  cancelPrompt("p1")
  expect(queuedFor("p1")).toBeUndefined()
})
