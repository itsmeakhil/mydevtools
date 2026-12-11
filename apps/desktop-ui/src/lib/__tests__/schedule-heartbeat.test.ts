const mockSubmit = jest.fn()
jest.mock("@/lib/terminal/pane-input", () => ({
  submitToPane: (...a: unknown[]) => mockSubmit(...a),
  typeInPane: jest.fn(),
}))
jest.mock("@/lib/desktop/terminal-bridge", () => ({
  saveTerminalState: jest.fn().mockResolvedValue(undefined),
  loadTerminalState: jest.fn().mockResolvedValue(null),
  terminalKill: jest.fn().mockResolvedValue(undefined),
  terminalSetProjectPrefs: jest.fn().mockResolvedValue(undefined),
  terminalProjectFileRead: jest.fn().mockResolvedValue(null),
  terminalProjectFileWrite: jest.fn().mockResolvedValue(undefined),
  terminalRunCheck: jest.fn(),
  terminalWorktreeAdd: jest.fn(),
}))
jest.mock("sonner", () => ({ toast: { error: jest.fn(), warning: jest.fn() } }))

import { toast } from "sonner"
import { runDueSchedules } from "@/lib/terminal/schedule-run"
import { tabLeafIds } from "@/lib/terminal/layout"
import { useTerminalStore } from "@/store/terminal-store"

const S = () => useTerminalStore.getState()
const say = () => {}

/** A project with one tab, and that tab's pane id. */
function pane(): { projectId: string; paneId: string } {
  S().addProject("/x/app")
  const p = S().projects[0]
  const paneId = tabLeafIds(p.tabs[0])[0]
  useTerminalStore.setState({ agents: { [paneId]: "claude" } })
  return { projectId: p.id, paneId }
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date(2026, 11, 1, 9, 0, 0))
  mockSubmit.mockReset().mockResolvedValue(undefined)
  useTerminalStore.setState({ projects: [], schedules: [], statuses: {}, agents: {}, loaded: true, dirty: false })
})

afterEach(() => jest.useRealTimers())

describe("heartbeats", () => {
  it("sends its prompt to the pane between turns, and skips a beat mid-turn", async () => {
    const { projectId, paneId } = pane()
    S().addSchedule({
      projectId, name: "Nudge", command: "status?", at: "",
      every: 15, pane: paneId, prompt: "status?", until: Date.now() + 3_600_000,
    })

    await runDueSchedules(null, say)
    expect(mockSubmit).toHaveBeenCalledWith(paneId, "status?")
    expect(S().schedules[0].log).toHaveLength(1)
    // No tab was opened: a heartbeat goes into the pane it was made for.
    expect(S().projects[0].tabs).toHaveLength(1)

    // Mid-turn: this beat is dropped rather than queued for whenever the turn ends.
    mockSubmit.mockClear()
    S().setStatus(paneId, "running")
    jest.setSystemTime(Date.now() + 16 * 60_000)
    await runDueSchedules(null, say)
    expect(mockSubmit).not.toHaveBeenCalled()

    // Back between turns, a later beat lands.
    S().setStatus(paneId, "done")
    jest.setSystemTime(Date.now() + 16 * 60_000)
    await runDueSchedules(null, say)
    expect(mockSubmit).toHaveBeenCalledWith(paneId, "status?")
  })

  it("never types into a pane whose agent has quit, where the prompt would run as a command", async () => {
    const { projectId, paneId } = pane()
    useTerminalStore.setState({ agents: {} })
    S().addSchedule({
      projectId, name: "Nudge", command: "rm -rf build", at: "",
      every: 15, pane: paneId, prompt: "rm -rf build", until: Date.now() + 3_600_000,
    })
    await runDueSchedules(null, say)
    expect(mockSubmit).not.toHaveBeenCalled()
  })

  it("says so when the pane refuses the prompt, and logs no run", async () => {
    const { projectId, paneId } = pane()
    S().addSchedule({
      projectId, name: "Nudge", command: "status?", at: "",
      every: 15, pane: paneId, prompt: "status?", until: Date.now() + 3_600_000,
    })
    mockSubmit.mockRejectedValue(new Error("no such pane"))
    ;(toast.error as jest.Mock).mockClear()
    await runDueSchedules(null, say)
    await Promise.resolve()
    expect(toast.error).toHaveBeenCalledWith("no such pane")
    expect(S().schedules[0].log ?? []).toHaveLength(0)
  })

  it("is deleted once its time is up, or as soon as its pane is gone", async () => {
    const { projectId, paneId } = pane()
    S().addSchedule({
      projectId, name: "Nudge", command: "go", at: "",
      every: 5, pane: paneId, prompt: "go", until: Date.now() + 600_000,
    })
    jest.setSystemTime(Date.now() + 700_000)
    await runDueSchedules(null, say)
    expect(S().schedules).toHaveLength(0)
    expect(mockSubmit).not.toHaveBeenCalled()

    S().addSchedule({
      projectId, name: "Nudge", command: "go", at: "",
      every: 5, pane: "no-such-pane", prompt: "go", until: Date.now() + 3_600_000,
    })
    await runDueSchedules(null, say)
    expect(S().schedules).toHaveLength(0)
  })
})
