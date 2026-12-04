import { TODO_TOOLS, AGENT_TAG } from "@/lib/agent-tools/todos"
import { NOTES_TOOLS } from "@/lib/agent-tools/notes"
import { setNoteUnsaved } from "@/lib/notes/unsaved"
import type { ToolRequest } from "@/lib/agent-tools/tools"

const mockApi = jest.fn()
let mockKey: CryptoKey | null = {} as CryptoKey

jest.mock("@/lib/backend-api", () => ({ apiRequest: (...a: unknown[]) => mockApi(...a) }))
jest.mock("@/store/master-key-store", () => ({
  useMasterKeyStore: { getState: () => ({ encryptionKey: mockKey }) },
}))
// The envelope is the UI's own crypto; the tools' contract is that a body goes
// through it, which a reversible stand-in shows without a WebCrypto key.
jest.mock("@/lib/content-envelope", () => ({
  isEnvelope: (v: unknown) => !!v && typeof v === "object" && "encrypted" in (v as object),
  encryptField: async (_k: unknown, v: unknown) => ({ encrypted: JSON.stringify(v), iv: "iv" }),
  decryptField: async (_k: unknown, e: { encrypted: string }) => JSON.parse(e.encrypted),
}))

const req = (over: Partial<ToolRequest> = {}): ToolRequest => ({
  tool: "todo_list",
  group: "tasks",
  args: {},
  projectId: "p1",
  pane: "pane-1",
  maxBytes: 256 * 1024,
  connections: [],
  ...over,
})

const sealed = (text: string) => ({ encrypted: JSON.stringify(text), iv: "iv" })

/** Routes reads by path so one mock serves the list and the single-note fetch. */
const routes = (map: Record<string, unknown>) =>
  mockApi.mockImplementation((method: string, path: string, body?: unknown) => {
    for (const [prefix, value] of Object.entries(map)) {
      if (path.startsWith(prefix)) return Promise.resolve(typeof value === "function" ? value(method, body) : value)
    }
    throw new Error(`unexpected ${method} ${path}`)
  })

beforeEach(() => {
  mockApi.mockReset()
  mockKey = {} as CryptoKey
  setNoteUnsaved(null, false)
})

describe("todo tools", () => {
  it("lists the user's to-dos, filtered by status, and marks its own", async () => {
    routes({
      "/api/v1/tasks": {
        items: [
          { id: "t1", text: "ship", status: "ongoing", tags: [] },
          { id: "t2", text: "write up", status: "completed", tags: ["agent"] },
        ],
      },
    })
    const all = (await TODO_TOOLS.todo_list.run(req())) as { tasks: { id: string; fromAgent?: true }[] }
    expect(all.tasks.map((t) => t.id)).toEqual(["t1", "t2"])
    expect(all.tasks[1].fromAgent).toBe(true)

    const open = (await TODO_TOOLS.todo_list.run(req({ args: { status: "ongoing" } }))) as { tasks: unknown[] }
    expect(open.tasks).toHaveLength(1)
  })

  it("tags what it adds as the agent's own, whatever the arguments say", async () => {
    routes({ "/api/v1/tasks": (_m: string, body: { tags: string[]; text: string }) => ({ id: "new", ...body }) })
    const out = (await TODO_TOOLS.todo_add.run(
      req({ tool: "todo_add", args: { text: " ship it ", tags: ["mine", "agent"] } }),
    )) as { task: { text: string; tags: string[]; fromAgent?: true } }
    expect(out.task.text).toBe("ship it")
    // The tag is added once, by the tool, and cannot be left off.
    expect(out.task.tags).toEqual(["mine", AGENT_TAG])
    expect(out.task.fromAgent).toBe(true)
  })

  it("refuses empty text, a status it does not know and an update that changes nothing", async () => {
    routes({ "/api/v1/tasks": {} })
    await expect(TODO_TOOLS.todo_add.run(req({ tool: "todo_add", args: { text: "  " } }))).rejects.toThrow("needs text")
    await expect(
      TODO_TOOLS.todo_add.run(req({ tool: "todo_add", args: { text: "x", status: "done" } })),
    ).rejects.toThrow("status must be one of")
    await expect(
      TODO_TOOLS.todo_update.run(req({ tool: "todo_update", args: { task: "t1" } })),
    ).rejects.toThrow("nothing to change")
    await expect(TODO_TOOLS.todo_update.run(req({ tool: "todo_update", args: {} }))).rejects.toThrow("no task named")
  })
})

describe("notes tools", () => {
  const notes = [
    { id: "n1", title: "Design", updatedAt: "2026-01-01" },
    { id: "n2", title: "Design review", updatedAt: "2026-01-02" },
  ]

  it("lists titles only, never bodies", async () => {
    routes({ "/api/v1/notes": notes })
    const out = (await NOTES_TOOLS.notes_list.run()) as {
      notes: Record<string, unknown>[]
    }
    expect(out.notes).toEqual([
      { id: "n1", title: "Design", updatedAt: "2026-01-01" },
      { id: "n2", title: "Design review", updatedAt: "2026-01-02" },
    ])
    expect(JSON.stringify(out)).not.toContain("content")
  })

  it("reads a note by exact title even when another title contains it", async () => {
    routes({
      "/api/v1/notes/n1": { id: "n1", title: "Design", content: sealed("the body") },
      "/api/v1/notes": notes,
    })
    const out = (await NOTES_TOOLS.notes_read.run(
      req({ tool: "notes_read", group: "notes", args: { note: "Design" } }),
    )) as { content: string }
    expect(out.content).toBe("the body")
  })

  it("refuses an ambiguous title and a name that matches nothing", async () => {
    routes({ "/api/v1/notes": notes })
    await expect(
      NOTES_TOOLS.notes_read.run(req({ tool: "notes_read", group: "notes", args: { note: "Desi" } })),
    ).rejects.toThrow("more than one note")
    await expect(
      NOTES_TOOLS.notes_read.run(req({ tool: "notes_read", group: "notes", args: { note: "nope" } })),
    ).rejects.toThrow("no note: nope")
  })

  it("appends below what is already there and never replaces it", async () => {
    let saved: { content: { encrypted: string } } | null = null
    routes({
      "/api/v1/notes/n1": (method: string, body: { content: { encrypted: string } }) => {
        if (method === "PATCH") {
          saved = body
          return { id: "n1" }
        }
        return { id: "n1", title: "Design", content: sealed("first line\n") }
      },
      "/api/v1/notes": notes,
    })
    await NOTES_TOOLS.notes_append.run(
      req({ tool: "notes_append", group: "notes", args: { note: "n1", text: " second line " } }),
    )
    expect(JSON.parse(saved!.content.encrypted)).toBe("first line\n\nsecond line\n")
  })

  it("will not race the editor's autosave, and fails closed with the vault locked", async () => {
    routes({
      "/api/v1/notes/n1": { id: "n1", title: "Design", content: sealed("body") },
      "/api/v1/notes": notes,
    })
    setNoteUnsaved("n1", true)
    await expect(
      NOTES_TOOLS.notes_append.run(req({ tool: "notes_append", group: "notes", args: { note: "n1", text: "x" } })),
    ).rejects.toThrow("unsaved edits")

    setNoteUnsaved("n1", false)
    mockKey = null
    await expect(
      NOTES_TOOLS.notes_read.run(req({ tool: "notes_read", group: "notes", args: { note: "n1" } })),
    ).rejects.toThrow("the vault is locked")
  })

  it("refuses an empty append", async () => {
    routes({ "/api/v1/notes": notes })
    await expect(
      NOTES_TOOLS.notes_append.run(req({ tool: "notes_append", group: "notes", args: { note: "n1", text: " \n" } })),
    ).rejects.toThrow("nothing to append")
  })
})
