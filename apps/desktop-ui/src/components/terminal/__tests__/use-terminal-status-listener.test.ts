const mockHandlers: Record<string, (p: never) => void> = {}
const mockOff = jest.fn()
const mockListen = (name: string) => (cb: (p: never) => void) => {
  mockHandlers[name] = cb
  return Promise.resolve(mockOff)
}
const mockStatuses = jest.fn()
const mockFacts = jest.fn()
const mockLoad = jest.fn()
const mockConfirmed = jest.fn()
const mockCancelled = jest.fn()
jest.mock("@/lib/desktop/terminal-bridge", () => ({
  onTerminalStatus: (cb: never) => mockListen("status")(cb),
  onTerminalFocus: (cb: never) => mockListen("focus")(cb),
  onTerminalAgent: (cb: never) => mockListen("agent")(cb),
  onTerminalAgentFact: (cb: never) => mockListen("fact")(cb),
  terminalAgentFacts: () => mockFacts(),
  onTerminalPorts: (cb: never) => mockListen("ports")(cb),
  onTerminalSpawnChild: (cb: never) => mockListen("spawn")(cb),
  onTerminalChildClosed: (cb: never) => mockListen("childClosed")(cb),
  terminalSetProjectPrefs: () => Promise.resolve(),
  onQuitRequested: (cb: never) => mockListen("quit")(cb),
  terminalStatuses: () => mockStatuses(),
  loadTerminalState: () => mockLoad(),
  saveTerminalState: () => Promise.resolve(),
  terminalKill: () => Promise.resolve(),
  appQuitConfirmed: () => mockConfirmed(),
  appQuitCancelled: () => mockCancelled(),
}))
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }))
jest.mock("use-intl", () => ({ useTranslations: () => (k: string) => k }))
jest.mock("@/lib/nav", () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock("@/components/confirm-dialog", () => ({ useConfirm: () => ({ confirm: jest.fn(), dialog: null }) }))

import { toast } from "sonner"
import { useTerminalStore, resetTerminalSaveState } from "@/store/terminal-store"
import { leaf } from "@/lib/terminal/layout"
import { subscribeTerminalAttention, finishQuit } from "../use-terminal-status-listener"

const S = () => useTerminalStore.getState()
const project = {
  id: "p", path: "/x", name: "x", collapsed: false, activeTabId: "t",
  tabs: [{ id: "t", name: "T", terminalNames: {}, layout: leaf("a") }],
}

beforeEach(() => {
  resetTerminalSaveState()
  mockOff.mockReset()
  mockStatuses.mockReset().mockResolvedValue({ a: "waiting" })
  mockFacts.mockReset().mockResolvedValue({})
  mockLoad.mockReset().mockResolvedValue({ projects: [project], activeProjectId: "p" })
  mockConfirmed.mockReset().mockResolvedValue(undefined)
  mockCancelled.mockReset().mockResolvedValue(undefined)
  ;(toast.error as jest.Mock).mockClear()
  useTerminalStore.setState({ projects: [], activeProjectId: null, statuses: {}, titles: {}, prompts: {}, tools: {}, focusedTerminalId: null, dirty: false, loaded: false })
})
afterEach(() => jest.useRealTimers())

const settle = () => new Promise((r) => setTimeout(r, 0))

describe("subscribeTerminalAttention", () => {
  it("names an unnamed pane from its first prompt and keeps its last tool", async () => {
    mockFacts.mockResolvedValue({ a: { prompt: "fix the login bug", tool: { name: "Bash", detail: "npm test" } } })
    const off = subscribeTerminalAttention(jest.fn(), jest.fn())
    await S().load()
    await settle()
    expect(S().titles.a).toBe("fix the login bug")
    expect(S().tools.a).toEqual({ name: "Bash", detail: "npm test" })
    // A later prompt is recorded but never renames the pane.
    mockHandlers.fact({ id: "a", kind: "prompt", text: "now add a test" } as never)
    expect(S().prompts.a).toBe("now add a test")
    expect(S().titles.a).toBe("fix the login bug")
    off()
  })

  it("leaves a pane the user named alone", async () => {
    const off = subscribeTerminalAttention(jest.fn(), jest.fn())
    await S().load()
    await settle()
    S().renameTerminal("a", "db")
    mockHandlers.fact({ id: "a", kind: "prompt", text: "fix the login bug" } as never)
    expect(S().titles.a).toBeUndefined()
    off()
  })

  it("drops facts for unknown panes", async () => {
    const off = subscribeTerminalAttention(jest.fn(), jest.fn())
    await S().load()
    await settle()
    mockHandlers.fact({ id: "gone", kind: "tool", name: "Bash" } as never)
    expect(S().tools.gone).toBeUndefined()
    off()
  })

  it("puts a pane's listening ports in the store", async () => {
    const off = subscribeTerminalAttention(jest.fn(), jest.fn())
    mockHandlers.ports({ id: "a", ports: [{ port: 3000, url: "http://localhost:3000" }] } as never)
    expect(S().ports.a).toEqual([{ port: 3000, url: "http://localhost:3000" }])
    off()
  })

  it("loads, then replays Rust's status snapshot (events before load are dropped)", async () => {
    const off = subscribeTerminalAttention(jest.fn(), jest.fn())
    mockHandlers.status({ id: "a", status: "running" } as never) // before load: unknown id
    expect(S().statuses).toEqual({})
    await settle()
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(S().statuses).toEqual({ a: "waiting" })
    mockHandlers.status({ id: "a", status: "idle" } as never)
    expect(S().statuses).toEqual({})
    off()
    expect(mockOff).toHaveBeenCalledTimes(8) // status, agent, agent-fact, ports, spawn-child, child-closed, focus, quit
  })

  it("replays when a later load (e.g. retry) succeeds", async () => {
    mockLoad.mockRejectedValueOnce(new Error("locked"))
    subscribeTerminalAttention(jest.fn(), jest.fn())
    await settle()
    expect(S().loaded).toBe(false)
    expect(mockStatuses).not.toHaveBeenCalled()
    await S().load()
    await settle()
    expect(S().statuses).toEqual({ a: "waiting" })
  })

  it("forwards focus and quit requests, flushing pending saves on quit", async () => {
    const onFocus = jest.fn()
    const onQuit = jest.fn()
    subscribeTerminalAttention(onFocus, onQuit)
    await settle()
    const flush = jest.spyOn(S(), "flushNow")
    mockHandlers.focus({ id: "a" } as never)
    mockHandlers.quit({ count: 2 } as never)
    expect(onFocus).toHaveBeenCalledWith("a")
    expect(onQuit).toHaveBeenCalledWith(2)
    expect(flush).toHaveBeenCalled()
  })
})

describe("finishQuit", () => {
  it("confirm waits for the save at most 1.5 s, then quits", async () => {
    jest.useFakeTimers()
    useTerminalStore.setState({ dirty: true, flushNow: () => new Promise<void>(() => {}) })
    const p = finishQuit(true)
    await jest.advanceTimersByTimeAsync(1499)
    expect(mockConfirmed).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(1)
    await p
    expect(mockConfirmed).toHaveBeenCalledTimes(1)
  })

  it("confirm quits after a clean save", async () => {
    useTerminalStore.setState({ dirty: false, flushNow: () => Promise.resolve() })
    await finishQuit(true)
    expect(mockConfirmed).toHaveBeenCalledTimes(1)
    expect(mockCancelled).not.toHaveBeenCalled()
  })

  it("confirm keeps the app open and always says why when the save settled but failed", async () => {
    useTerminalStore.setState({ loaded: true, dirty: true, flushNow: () => Promise.resolve() })
    // Repeat failure: the store already toasted once and stays silent now.
    await finishQuit(true, "save failed")
    await finishQuit(true, "save failed")
    expect(mockConfirmed).not.toHaveBeenCalled()
    expect(mockCancelled).toHaveBeenCalledTimes(2)
    expect(toast.error).toHaveBeenCalledTimes(2)
    expect(toast.error).toHaveBeenCalledWith("save failed")
  })

  it("confirm quits when the store never loaded (nothing can be saved)", async () => {
    useTerminalStore.setState({ loaded: false, dirty: true, flushNow: () => Promise.resolve() })
    await finishQuit(true, "save failed")
    expect(mockConfirmed).toHaveBeenCalledTimes(1)
    expect(mockCancelled).not.toHaveBeenCalled()
  })

  it("cancel tells Rust; failures become a toast", async () => {
    await finishQuit(false)
    expect(mockCancelled).toHaveBeenCalledTimes(1)
    mockCancelled.mockRejectedValueOnce(new Error("nope"))
    await finishQuit(false)
    expect(toast.error).toHaveBeenCalledWith("nope")
  })
})
