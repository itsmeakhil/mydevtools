/**
 * An agent's read-only view of the user's SQL connections.
 *
 * Three things make this safe to expose, and none of them is reading the SQL:
 *
 * 1. Every call goes through the same `local_api` routes the Data Explorer uses,
 *    with `readOnly: true` set *here* — never taken from the tool arguments or
 *    from the saved connection row. The server opens the session read-only
 *    (`SET default_transaction_read_only`, `SET SESSION TRANSACTION READ ONLY`,
 *    SQLite read-only open flags), so a write cannot execute.
 * 2. Only the connections the user allowed for the project are visible, by id.
 * 3. The agent never sees a host, a port, a user or a password: the config is
 *    decrypted here and sent straight to the local router.
 *
 * Query results are the user's data and do go to the agent, therefore to its
 * model provider. That is the user's choice, made per connection in settings.
 */

import { apiFetch } from "@/lib/desktop/api-fetch"
import { sqlBody } from "@/lib/sql-request"
import { listConnections } from "@/components/data-explorer/connection-service"
import { useMasterKeyStore } from "@/store/master-key-store"
import { normalizeConnectionString } from "@/lib/nosql-dialects"
import { sanitizeError } from "@/lib/nosql-error-sanitizer"
import type { AnySqlConfig } from "@/lib/data-explorer/sql-api"
import type { MongoConfig } from "@/components/data-explorer/adapters/mongodb"
import type { QueryResult, SchemaInfo, TableInfo } from "@/components/data-explorer/sql/types"
import type { UnifiedConnection } from "@/components/data-explorer/types"
import { Refused, type ToolRequest } from "@/lib/agent-tools/tools"
import { oneStatement } from "@/lib/agent-tools/sql-one-statement"

/** Engines whose read-only session the server guarantees. */
export const SQL_SOURCES = ["postgresql", "mysql", "mariadb", "sqlite"] as const
/**
 * Mongo and its wire-compatible dialects all save under this one source id; the
 * dialect lives in the config. `readOnly: true` makes the Rust handler refuse
 * every write route outright, and it already blocks `$where`, `$function`,
 * `$accumulator`, `$out` and `$merge` in a pipeline.
 */
export const MONGO_SOURCES = ["mongodb"] as const
const DB_SOURCES = [...SQL_SOURCES, ...MONGO_SOURCES] as readonly string[]
/** Enough documents to see a shape, few enough to sample quickly. */
const SAMPLE_SIZE = 200

export const ROW_LIMIT = 500
export const DEFAULT_ROWS = 100
/** A cell longer than this is prose or a blob; the agent gets the head of it. */
export const CELL_MAX = 2_000
/** Past this a schema is a list of names, not a shape anyone can read. */
export const TABLE_LIMIT = 300
const TIMEOUT_MS = 30_000

export interface Connection {
  id: string
  name: string
  engine: string
  /** Always true: there is no write path for an agent in this version. */
  readOnly: true
}

/** Which connections this project's agents may see, decrypted here and nowhere else. */
async function allowed(req: ToolRequest): Promise<UnifiedConnection[]> {
  const key = useMasterKeyStore.getState().encryptionKey
  // Fail closed: a locked vault has no key, and a tool call must not unlock it.
  if (!key) throw new Refused("the vault is locked")
  const ids = new Set(req.connections)
  return (await listConnections(key)).filter((c) => ids.has(c.id) && DB_SOURCES.includes(c.sourceId))
}

const isMongo = (conn: UnifiedConnection) => (MONGO_SOURCES as readonly string[]).includes(conn.sourceId)

/** A SQL tool refuses a Mongo connection by name, and the other way round. */
function sql(conn: UnifiedConnection) {
  if (isMongo(conn)) throw new Refused(`${conn.name} is a MongoDB connection; use db_schema or db_find`)
}

async function pick(req: ToolRequest, id: unknown): Promise<{ conn: UnifiedConnection; config: AnySqlConfig }> {
  if (typeof id !== "string" || !id) throw new Refused("no connection named")
  const conn = (await allowed(req)).find((c) => c.id === id || c.name === id)
  // Same message either way: whether an id exists is not the agent's business.
  if (!conn) throw new Refused(`no connection: ${id}`)
  return { conn, config: conn.config as AnySqlConfig }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    const res = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    })
    const data = (await res.json()) as T & { error?: string }
    if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`)
    return data
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("the query took too long")
    throw e
  } finally {
    clearTimeout(timer)
  }
}

const cell = (v: unknown): unknown => {
  if (typeof v === "string" && v.length > CELL_MAX) return `${v.slice(0, CELL_MAX)}…`
  // An object cell (JSON, array) is already text to the agent; keep it bounded too.
  if (v && typeof v === "object") {
    const s = JSON.stringify(v)
    return s.length > CELL_MAX ? `${s.slice(0, CELL_MAX)}…` : v
  }
  return v
}

const rowLimit = (limit: unknown) =>
  typeof limit === "number" && Number.isFinite(limit) && limit > 0
    ? Math.min(Math.floor(limit), ROW_LIMIT)
    : DEFAULT_ROWS

function result(data: QueryResult, limit: number) {
  const rows = (data.rows ?? []).slice(0, limit).map((r) => r.map(cell))
  return {
    columns: data.columns ?? [],
    rows,
    rowCount: data.rowCount ?? rows.length,
    truncated: !!data.truncated || rows.length < (data.rows ?? []).length,
    ms: data.executionTime ?? 0,
  }
}

/**
 * `readOnly: true` is set here, not read from the row or the arguments.
 * `oneStatement` makes Rust refuse a second statement and have the server parse
 * the first: read-only is a session setting a smuggled second command could undo.
 */
const query = (config: AnySqlConfig, sql: string, limit: number) =>
  post<QueryResult>(
    "/api/sql-client/query",
    sqlBody(config, { query: sql, limit, readOnly: true, oneStatement: true }),
  )

const args = (req: ToolRequest) => (req.args ?? {}) as Record<string, unknown>

/**
 * A Mongo body. `readOnly: true` goes in last so no caller and no argument can
 * unset it; the handler then answers 403 to every write route.
 * A Mongo error message quotes the connection string, password and all, so it
 * is sanitised before an agent can see it.
 */
async function mongo<T>(config: MongoConfig, path: string, body: Record<string, unknown>): Promise<T> {
  try {
    return await post<T>(`/api/nosql${path}`, {
      ...body,
      connectionString: normalizeConnectionString(config.dbType ?? "mongodb", config.connectionString),
      readOnly: true,
    })
  } catch (e) {
    throw new Error(sanitizeError(e))
  }
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)

/** Databases, then collections, then one collection's sampled fields. */
async function mongoSchema(config: MongoConfig, a: Record<string, unknown>) {
  const database = text(a.database)
  const collection = text(a.collection) ?? text(a.table)
  if (!database) {
    const { databases } = await mongo<{ databases?: { name: string }[] }>(config, "/connect", {})
    return { databases: (databases ?? []).map((d) => d.name) }
  }
  if (!collection) {
    const { collections } = await mongo<{ collections?: unknown[] }>(config, "/collections", { dbName: database })
    const all = collections ?? []
    return {
      database,
      collections: all.slice(0, TABLE_LIMIT),
      truncated: all.length > TABLE_LIMIT || undefined,
    }
  }
  const data = await mongo<{ fields?: unknown[]; sampleSize?: number; validator?: unknown }>(config, "/schema", {
    dbName: database,
    collectionName: collection,
    sampleMode: "first",
    sampleSize: SAMPLE_SIZE,
  })
  // A field's `examples` are real documents' values, so they get the cell cap too.
  return {
    database,
    collection,
    fields: (data.fields ?? []).map(cell),
    sampleSize: data.sampleSize ?? 0,
    validator: data.validator ?? undefined,
  }
}

function statement(a: Record<string, unknown>): string {
  const sql = typeof a.sql === "string" ? a.sql.trim() : ""
  if (!sql) throw new Refused("no sql given")
  if (!oneStatement(sql)) throw new Refused("one statement per call")
  return sql
}

export const DATA_TOOLS = {
  db_list_connections: {
    group: "data",
    run: async (req: ToolRequest) => ({
      connections: (await allowed(req)).map(
        (c): Connection => ({ id: c.id, name: c.name, engine: c.sourceId, readOnly: true }),
      ),
    }),
  },
  db_schema: {
    group: "data",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const { conn, config } = await pick(req, a.connection)
      if (isMongo(conn)) return mongoSchema(config as unknown as MongoConfig, a)
      const wanted = typeof a.table === "string" ? a.table : undefined
      const data = await post<SchemaInfo>(
        "/api/sql-client/tables",
        // Columns for every table of a large database is the one answer that
        // never fits a context; ask for them only when a table was named.
        sqlBody(config, { includeColumns: !!wanted, readOnly: true }),
      )
      const tables = (data.tables ?? []).filter((t) => !wanted || t.name === wanted)
      const namesOnly = tables.length > TABLE_LIMIT
      return {
        tables: tables.slice(0, TABLE_LIMIT).map((t: TableInfo) =>
          namesOnly ? { name: t.name } : { schema: t.schema, name: t.name, type: t.type, columns: t.column_count },
        ),
        truncated: namesOnly || undefined,
        columns: wanted ? (data.columns ?? []).filter((c) => c.table_name === wanted) : undefined,
      }
    },
  },
  db_query: {
    group: "data",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const { conn, config } = await pick(req, a.connection)
      sql(conn)
      const limit = rowLimit(a.limit)
      return result(await query(config, statement(a), limit), limit)
    },
  },
  db_find: {
    group: "data",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const { conn, config } = await pick(req, a.connection)
      if (!isMongo(conn)) throw new Refused(`${conn.name} is a SQL connection; use db_query`)
      const database = text(a.database)
      const collection = text(a.collection) ?? text(a.table)
      if (!database || !collection) throw new Refused("db_find needs a database and a collection")
      const limit = rowLimit(a.limit)
      const data = await mongo<{ documents?: unknown[]; total?: number }>(
        config as unknown as MongoConfig,
        "/documents/query",
        {
          dbName: database,
          collectionName: collection,
          // A string is parsed as JSON by the handler, an array is a pipeline it
          // validates; anything else is a filter document.
          query: a.query ?? a.filter ?? {},
          limit,
          skip: typeof a.skip === "number" && a.skip > 0 ? Math.floor(a.skip) : 0,
          sortField: text(a.sort) ?? text(a.sortField) ?? "",
          sortDirection: a.direction === "desc" || a.sortDirection === "desc" ? "desc" : "asc",
        },
      )
      const documents = (data.documents ?? []).slice(0, limit).map(cell)
      return {
        documents,
        total: data.total ?? documents.length,
        truncated: documents.length < (data.documents ?? []).length || undefined,
      }
    },
  },
  db_explain: {
    group: "data",
    run: async (req: ToolRequest) => {
      const a = args(req)
      const { conn, config } = await pick(req, a.connection)
      sql(conn)
      // EXPLAIN only — ANALYZE runs the statement, which is the thing a plan is for avoiding.
      return result(await query(config, `EXPLAIN ${statement(a)}`, ROW_LIMIT), ROW_LIMIT)
    },
  },
}
