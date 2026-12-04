import { CELL_MAX, DATA_TOOLS, ROW_LIMIT, SQL_SOURCES } from "@/lib/agent-tools/data"
import { oneStatement } from "@/lib/agent-tools/sql-one-statement"
import { runTool } from "@/lib/agent-tools/tools"
import type { ToolRequest } from "@/lib/agent-tools/tools"

const mockFetch = jest.fn()
const mockList = jest.fn()
const key = {} as CryptoKey

jest.mock("@/lib/desktop/api-fetch", () => ({ apiFetch: (...a: unknown[]) => mockFetch(...a) }))
jest.mock("@/components/data-explorer/connection-service", () => ({
  listConnections: (...a: unknown[]) => mockList(...a),
}))
jest.mock("@/store/master-key-store", () => ({
  useMasterKeyStore: { getState: () => ({ encryptionKey: mockKey }) },
}))

let mockKey: CryptoKey | null = key

const conn = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  name: "prod",
  sourceId: "postgresql",
  readOnly: false,
  config: { type: "postgresql", host: "db.internal", port: 5432, database: "app", username: "u", password: "p", ssl: true },
  ...over,
})

const req = (over: Partial<ToolRequest> = {}): ToolRequest => ({
  tool: "db_query",
  group: "data",
  args: { connection: "c1", sql: "select 1" },
  projectId: "p1",
  pane: "pane-1",
  maxBytes: 256 * 1024,
  connections: ["c1"],
  ...over,
})

const ok = (body: unknown) => mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => body })
const sentBody = () => JSON.parse(mockFetch.mock.calls.at(-1)![1].body)

beforeEach(() => {
  mockFetch.mockReset()
  mockList.mockReset().mockResolvedValue([conn()])
  mockKey = key
})

describe("db_query", () => {
  it("forces readOnly even when the saved connection says otherwise", async () => {
    mockList.mockResolvedValue([conn({ readOnly: false })])
    ok({ rows: [[1]], columns: ["n"], rowCount: 1, executionTime: 3 })
    await DATA_TOOLS.db_query.run(req())
    expect(mockFetch.mock.calls[0][0]).toBe("/api/sql-client/query")
    expect(sentBody().readOnly).toBe(true)
    // The agent cannot turn it off through its arguments either.
    await DATA_TOOLS.db_query.run(req({ args: { connection: "c1", sql: "select 1", readOnly: false } }))
    expect(sentBody().readOnly).toBe(true)
  })

  it("refuses a connection the project was not given", async () => {
    await expect(DATA_TOOLS.db_query.run(req({ connections: [] }))).rejects.toThrow("no connection: c1")
    await expect(
      DATA_TOOLS.db_query.run(req({ args: { connection: "other", sql: "select 1" } })),
    ).rejects.toThrow("no connection: other")
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("refuses an engine with no read-only session", async () => {
    mockList.mockResolvedValue([conn({ sourceId: "redis" })])
    await expect(DATA_TOOLS.db_query.run(req())).rejects.toThrow("no connection")
    expect(SQL_SOURCES).toEqual(["postgresql", "mysql", "mariadb", "sqlite"])
  })

  it("fails closed when the vault is locked", async () => {
    mockKey = null
    await expect(DATA_TOOLS.db_query.run(req())).rejects.toThrow("the vault is locked")
    expect(mockList).not.toHaveBeenCalled()
  })

  it("refuses more than one statement", async () => {
    await expect(
      DATA_TOOLS.db_query.run(req({ args: { connection: "c1", sql: "select 1; drop table users" } })),
    ).rejects.toThrow("one statement per call")
    await expect(DATA_TOOLS.db_query.run(req({ args: { connection: "c1", sql: "  " } }))).rejects.toThrow("no sql given")
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("caps rows and cell length", async () => {
    const rows = Array.from({ length: 600 }, () => ["x".repeat(5_000)])
    ok({ rows, columns: ["c"], rowCount: 600, executionTime: 1 })
    const out = (await DATA_TOOLS.db_query.run(req({ args: { connection: "c1", sql: "select 1", limit: 9_000 } }))) as {
      rows: string[][]
      truncated: boolean
    }
    expect(sentBody().limit).toBe(ROW_LIMIT)
    expect(out.rows).toHaveLength(ROW_LIMIT)
    expect(out.rows[0][0]).toHaveLength(CELL_MAX + 1) // the ellipsis marks the cut
    expect(out.truncated).toBe(true)
  })

  it("asks for a plan without running the statement", async () => {
    ok({ rows: [["Seq Scan"]], columns: ["plan"], rowCount: 1, executionTime: 1 })
    await DATA_TOOLS.db_explain.run(req({ args: { connection: "c1", sql: "select 1" } }))
    expect(sentBody().query).toBe("EXPLAIN select 1")
    expect(sentBody().query).not.toMatch(/ANALYZE/i)
  })
})

describe("db_list_connections", () => {
  it("names the allowed connections and no host, user or password", async () => {
    mockList.mockResolvedValue([conn(), conn({ id: "c2", name: "staging" })])
    const out = await DATA_TOOLS.db_list_connections.run(req({ connections: ["c1"] }))
    expect(out.connections).toEqual([{ id: "c1", name: "prod", engine: "postgresql", readOnly: true }])
    expect(JSON.stringify(out)).not.toMatch(/db\.internal|password|5432/)
  })

  it("is refused through the registry when the group does not match", async () => {
    await expect(runTool(DATA_TOOLS, { ...req({ group: "tasks" }), tool: "db_list_connections" }, () => false)).rejects.toThrow(
      "no such tool",
    )
  })
})

describe("db_schema", () => {
  it("asks for columns only when a table is named", async () => {
    ok({ tables: [{ schema: "public", name: "users", type: "table", column_count: 3 }], columns: [] })
    await DATA_TOOLS.db_schema.run(req({ args: { connection: "c1" } }))
    expect(mockFetch.mock.calls.at(-1)![0]).toBe("/api/sql-client/tables")
    expect(sentBody().includeColumns).toBe(false)

    ok({
      tables: [{ schema: "public", name: "users", type: "table" }],
      columns: [
        { table_name: "users", column_name: "id" },
        { table_name: "orders", column_name: "id" },
      ],
    })
    const out = (await DATA_TOOLS.db_schema.run(req({ args: { connection: "c1", table: "users" } }))) as {
      columns: { table_name: string }[]
    }
    expect(sentBody().includeColumns).toBe(true)
    expect(out.columns.map((c) => c.table_name)).toEqual(["users"])
  })
})

describe("oneStatement", () => {
  it("counts a boundary the way Rust's splitter does", () => {
    expect(oneStatement("select 1")).toBe(true)
    expect(oneStatement("select 1;")).toBe(true)
    expect(oneStatement("select 1;  \n ")).toBe(true)
    expect(oneStatement("select ';'")).toBe(true)
    expect(oneStatement('select ";" as "a;b"')).toBe(true)
    expect(oneStatement("select 1 -- ; a comment\n")).toBe(true)
    expect(oneStatement("select 1 /* ; */")).toBe(true)
    expect(oneStatement("select 1; select 2")).toBe(false)
    expect(oneStatement("select 1;;select 2")).toBe(false)
    // A comment after the semicolon is not a second statement.
    expect(oneStatement("select 1; -- trailing comment")).toBe(true)
    expect(oneStatement("select 1; /* c */ delete from t")).toBe(false)
  })
})
