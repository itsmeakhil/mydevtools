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

  it("asks Rust for one statement on every query and plan", async () => {
    ok({ rows: [[1]], columns: ["n"], rowCount: 1, executionTime: 3 })
    await DATA_TOOLS.db_query.run(req())
    expect(sentBody().oneStatement).toBe(true)
    ok({ rows: [["Seq Scan"]], columns: ["QUERY PLAN"], rowCount: 1, executionTime: 1 })
    await DATA_TOOLS.db_explain.run(req())
    expect(sentBody().oneStatement).toBe(true)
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

describe("mongo tools", () => {
  const mongo = conn({
    id: "m1",
    name: "docs",
    sourceId: "mongodb",
    readOnly: false,
    config: { connectionString: "mongodb://u:hunter2@host:27017", dbType: "mongodb" },
  })
  const mreq = (args: Record<string, unknown>, tool = "db_find") =>
    req({ tool, args, connections: ["c1", "m1"] })

  beforeEach(() => mockList.mockResolvedValue([conn(), mongo]))

  it("forces readOnly on every mongo call, whatever the arguments say", async () => {
    ok({ documents: [{ _id: "1" }], total: 1 })
    await DATA_TOOLS.db_find.run(
      mreq({ connection: "m1", database: "app", collection: "users", readOnly: false }),
    )
    expect(mockFetch.mock.calls.at(-1)![0]).toBe("/api/nosql/documents/query")
    expect(sentBody().readOnly).toBe(true)
    expect(sentBody()).toMatchObject({ dbName: "app", collectionName: "users", limit: 100, skip: 0 })
  })

  it("caps the documents it asks for and the ones it returns", async () => {
    ok({ documents: Array.from({ length: 600 }, (_, i) => ({ _id: i })), total: 9_000 })
    const out = (await DATA_TOOLS.db_find.run(
      mreq({ connection: "m1", database: "app", collection: "users", limit: 5_000 }),
    )) as { documents: unknown[]; total: number; truncated?: true }
    expect(sentBody().limit).toBe(ROW_LIMIT)
    expect(out.documents).toHaveLength(ROW_LIMIT)
    expect(out.truncated).toBe(true)
    expect(out.total).toBe(9_000)
  })

  it("keeps a long document inside the cell cap", async () => {
    ok({ documents: [{ blob: "x".repeat(CELL_MAX * 2) }], total: 1 })
    const out = (await DATA_TOOLS.db_find.run(mreq({ connection: "m1", database: "a", collection: "b" }))) as {
      documents: string[]
    }
    expect(out.documents[0]).toHaveLength(CELL_MAX + 1)
  })

  it("passes a pipeline through for the handler to validate", async () => {
    ok({ documents: [], total: 0 })
    await DATA_TOOLS.db_find.run(
      mreq({ connection: "m1", database: "a", collection: "b", query: [{ $match: { x: 1 } }] }),
    )
    expect(sentBody().query).toEqual([{ $match: { x: 1 } }])
  })

  it("will not cross the engines, and needs both names", async () => {
    await expect(DATA_TOOLS.db_find.run(mreq({ connection: "c1", database: "a", collection: "b" }))).rejects.toThrow(
      "use db_query",
    )
    await expect(
      DATA_TOOLS.db_query.run(mreq({ connection: "m1", sql: "select 1" }, "db_query")),
    ).rejects.toThrow("use db_schema or db_find")
    await expect(DATA_TOOLS.db_find.run(mreq({ connection: "m1", database: "a" }))).rejects.toThrow(
      "needs a database and a collection",
    )
  })

  it("never lets a mongo error carry the connection string back", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "failed to connect to mongodb://u:hunter2@host:27017" }),
    })
    await expect(
      DATA_TOOLS.db_find.run(mreq({ connection: "m1", database: "a", collection: "b" })),
    ).rejects.toThrow(/SANITIZED/)
    await expect(
      DATA_TOOLS.db_find.run(mreq({ connection: "m1", database: "a", collection: "b" })),
    ).rejects.not.toThrow(/hunter2/)
  })

  it("walks databases, then collections, then one collection's fields", async () => {
    ok({ databases: [{ name: "app" }, { name: "admin" }] })
    const dbs = (await DATA_TOOLS.db_schema.run(mreq({ connection: "m1" }, "db_schema"))) as {
      databases: string[]
    }
    expect(mockFetch.mock.calls.at(-1)![0]).toBe("/api/nosql/connect")
    expect(dbs.databases).toEqual(["app", "admin"])

    ok({ collections: [{ name: "users", type: "collection", documentCount: 12 }] })
    const colls = (await DATA_TOOLS.db_schema.run(
      mreq({ connection: "m1", database: "app" }, "db_schema"),
    )) as { collections: { name: string }[] }
    expect(mockFetch.mock.calls.at(-1)![0]).toBe("/api/nosql/collections")
    expect(colls.collections.map((c) => c.name)).toEqual(["users"])

    ok({ fields: [{ name: "_id", types: ["objectId"] }], sampleSize: 12 })
    const fields = (await DATA_TOOLS.db_schema.run(
      mreq({ connection: "m1", database: "app", collection: "users" }, "db_schema"),
    )) as { fields: { name: string }[]; sampleSize: number }
    expect(mockFetch.mock.calls.at(-1)![0]).toBe("/api/nosql/schema")
    // A sample, not the whole collection.
    expect(sentBody()).toMatchObject({ sampleMode: "first", sampleSize: 200 })
    expect(fields.fields.map((f) => f.name)).toEqual(["_id"])
    expect(fields.sampleSize).toBe(12)
  })

  it("stays invisible when the project did not grant it, and with the vault locked", async () => {
    await expect(
      DATA_TOOLS.db_find.run(req({ tool: "db_find", args: { connection: "m1", database: "a", collection: "b" } })),
    ).rejects.toThrow("no connection: m1")
    mockKey = null
    await expect(DATA_TOOLS.db_find.run(mreq({ connection: "m1", database: "a", collection: "b" }))).rejects.toThrow(
      "the vault is locked",
    )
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
    // A backslash escapes nothing, as in the splitter: this is three statements.
    expect(oneStatement("select 'x\\'; set x = 1; delete from t --'")).toBe(false)
  })
})
