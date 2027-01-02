# Phase plan

The working plan behind [ROADMAP.md](../../ROADMAP.md): what is built, what is
left, and in what order. Like the roadmap, it is a direction and carries no
dates.

**The goal.** Data Explorer, API Client and Workspaces should each be the tool
you would pick on its own, and an agent working in Workspaces should be able to
use the other two without ever seeing a credential.

Statuses were checked against the code on 2026-12-22 (`1e80e988`), not carried
over from an earlier plan.

## Status

| Status | Meaning |
|---|---|
| `done` | Built, and checked against the code |
| `partial` | Some of it ships today; the row says what is left |
| `needs_verification` | Built, but nothing yet proves it does what it should |
| `not_started` | Nothing in the code |
| `deferred` | Deliberately not now; the row says why |

Sizes are relative: **S** is one focused change, **M** is a few, **L** should be
split before it is started.

## Order

```
M0 baseline (done) ──► M1 safe connections ──► M2 Data Explorer ──► M4 agent reach
                                           └─► M3 API Client ─────┘
```

M2 and M3 do not depend on each other. In M4, only WS-C13 has to wait for M1.

**Start with:** DE-A13, QA-01, DE-A3, DE-A4, DE-A15, API-B4, WS-C12.

---

## M1: Safe connections

Read-only has to mean the same thing on every engine before anything else is
built on it.

**Finished when** a connection marked read-only refuses a write on all supported
engines below the UI, CI proves it for each engine it can run, and a long query
can be stopped on the server.

| ID | Item | Status | Size | Built today | Left to do |
|---|---|---|---|---|---|
| DE-A13 | Read-only connections | `partial` | M | PostgreSQL, MySQL, MariaDB and SQLite open a read-only session; MongoDB refuses write routes | Enforce below the UI for Elasticsearch and Firestore; add it to Redis, which has no switch; add a production mark that turns it on by default |
| QA-01 | Database guard tests in CI | `not_started` | S | The PostgreSQL, MySQL, MongoDB and Redis tests exist but are `#[ignore]`d, so only SQLite runs in CI | Run them against service containers |
| DE-A15 | Cancel a running query on the server | `not_started` | M | Stop only abandons the result; the statement keeps running | Cancel through the driver for each SQL engine |
| SH-D2 | Locked-vault behaviour | `partial` | S | Agent tools that need the vault refuse while it is locked, and again if it locks mid-call | Check Data Explorer and API Client on the same footing; add tests |
| SH-D1 | One credential model | `partial` | M | Data Explorer configs are encrypted with the master key; collections saved as folders strip literal secrets | Literal secrets typed into API Client auth stay in the local database unless moved to the vault: make the vault the default path |

## M2: Data Explorer

SQL first, because it is the most used and the shallowest. Then bring the same
workflow to every engine, without forcing them into one query language.

**Finished when** you can browse a SQL schema down to its indexes and foreign
keys, and history, saved queries and export work the same way on every engine.

### Step 1: SQL depth

| ID | Item | Status | Size | Built today | Left to do |
|---|---|---|---|---|---|
| DE-A3 | Schema browser | `partial` | M | Tables and views with their columns and types | Indexes, foreign keys, nullability and defaults in the tree |
| DE-A4 | Table quick actions | `partial` | S | Opening a table selects its first 100 rows | Describe, row count, copy DDL |
| DE-A6 | Query plan viewer | `not_started` | M | MongoDB has one; agents can already ask for a SQL plan | A plan tree for PostgreSQL and MySQL |
| DE-A5 | Row editing | `partial` | M | Cell edits when the table has a primary key, accepted only if exactly one row changed | Insert, delete, and the generated SQL shown before it runs |
| DE-A12 | Large results | `partial` | S | Virtualised grid; rows are streamed and capped at 5,000 | Load more past the cap, and a performance guard test |

### Step 2: The same workflow on every engine

| ID | Item | Status | Size | Built today | Left to do |
|---|---|---|---|---|---|
| DE-A1 | Saved queries | `partial` | M | SQL, MongoDB and Redis each have their own store | One store, added to Elasticsearch and Firestore, keyed by connection id: SQL and MongoDB key by name, so renaming a connection loses them |
| DE-A2 | Query history | `partial` | S | Last 10 queries for SQL; MongoDB has its own | Same store and key as DE-A1; pinning; Elasticsearch and Firestore |
| DE-A7 | Export | `partial` | M | SQL exports CSV; MongoDB exports XLSX, CSV, TSV and JSON | One exporter for every engine, adding NDJSON and SQL INSERT |
| DE-A8 | Import | `not_started` | M | MongoDB and Redis only | CSV and JSON into SQL and Elasticsearch |
| DE-A10 | Elasticsearch depth | `not_started` | M | Index list, search and document editing | Mappings tree and an aggregation helper |
| DE-A11 | Firestore depth | `not_started` | M | Collection browsing, filters and document editing | Collection group queries and index hints |
| DE-A9 | Code from a SQL query | `not_started` | S | MongoDB only | Python, JavaScript and Go |

DE-A14 (a consistent query experience across engines) is this milestone's finish
line rather than a separate item.

## M3: API Client

The client is broad already. What is missing is the loop around a request: run it
from anywhere, pass a value on, compare the answer.

**Finished when** a saved request runs without opening the editor, a value from
one response reaches the next request without a script, and a response can be
compared with a saved example.

| ID | Item | Status | Size | Built today | Left to do |
|---|---|---|---|---|---|
| API-B4 | Run a saved request from anywhere | `partial` | S | The runner can already run one request on its own; agents use it | Actions in the command palette and the collection sidebar |
| API-B3 | Chain requests without a script | `not_started` | M | JSONPath and variables exist | A capture row: this path, into this variable |
| API-B2 | Compare a response with a saved example | `not_started` | M | Saved examples exist | Status, header and JSON body diff |
| API-B10 | Environment-aware sending | `not_started` | S | | Mark an environment as production and confirm before sending a write to it. Shares its mark with DE-A13 |
| API-B7 | Large responses | `needs_verification` | S | Worker formatting, truncation and a test | Prove the main thread is never blocked |
| API-B5 | GraphQL subscriptions | `needs_verification` | S | Built over WebSocket | Test the client against a server |
| API-B1 | Data-driven runs | `done` | | CSV or JSON rows, in the app and in `mdt run --data` | |
| API-B6 | gRPC server reflection | `done` | | Loads services from the server | |

## M4: Agent reach

Most of this milestone has shipped: an agent can read allowed databases, run
saved requests, and have its last turn undone. What is left is reaching more
agents and more engines.

**Finished when** the tools are available to more than one coding agent without
hand-written config, and every engine that supports read-only can be read.

| ID | Item | Status | Size | Built today | Left to do |
|---|---|---|---|---|---|
| WS-C12 | Tools for more agents | `partial` | M | Automatic for Claude Code; others need the copied MCP config | Check each agent's launch flags and wire those that allow it. Never edit a user's global config |
| WS-C13 | Read Redis, Elasticsearch and Firestore | `not_started` | M | SQL and MongoDB | The other engines, after DE-A13 |
| WS-C14 | A port for each task | `not_started` | S | | A free port in `MDT_PORT`, so two tasks can run the same dev server |
| WS-C10 | Permissions for each task | `partial` | M | Tool groups and database connections are allowed per project | Narrow them per task. Includes WS-C11 |
| WS-C9 | Mention more things | `partial` | S | Files, failed commands, saved requests and tables | Saved queries and environments |
| WS-C1 | Read-only database tools | `done` | | List, schema, query, find and explain, for connections the user allowed; 500 rows and 30 seconds at most | |
| WS-C3 | API tools | `done` | | List, run, last response and save; secrets masked | |
| WS-C4 | Activity log | `done` | | Every call with its outcome and duration, refusals included; never the result | |
| WS-C5 | Undo last turn | `done` | | A snapshot before each turn, untracked files included, with a preview; the undo can be undone | |
| WS-C6 | `@` mentions | `done` | | See WS-C9 | |
| WS-C7 | Ask agent | `done` | | From a query, response, diff, failed check or failed command | |
| WS-C8 | Checks | `done` | | Run by hand or when an agent finishes; result on the task row | |
| WS-C2 | Agent writes | `deferred` | | No write path exists, on purpose | Revisit after M1, and only if people ask for it |

## Every milestone

| ID | Item | Status | Built today | Left to do |
|---|---|---|---|---|
| PERF-01 | Performance baseline | `not_started` | | Measure cold start, a 5,000-row result and a large response before setting any target |
| QA-02 | Launch smoke test | `not_started` | Unit tests only | Start the app, unlock the vault, send one request |
| QA-03 | Crash diagnostics | `not_started` | A UI error boundary; Rust failures print and carry on | A panic hook that records where it broke, and a first run after a crash that says so |
| SH-D4 | Translations | `partial` | 27 locales | Some Data Explorer text is still hardcoded in English |
| SH-D3 | Design system | `needs_verification` | Lint covers glass materials | Sweep the SQL, Elasticsearch and Firestore panes; extend the lint to raw colours and `dark:` pairs, which `DESIGN.md` bans but nothing enforces |
| SH-D5 | Telemetry | `needs_verification` | Two opt-in events | A test that no query text, path or host can be sent |
| SH-D6 | Palette ranking | `partial` | ⌘K searches every tool, with recents and categories | Rank matches instead of filtering on substrings, so a short query finds the obvious tool first |
| DATA-01 | Validate against a schema | `not_started` | JSON Studio writes a schema from your data | Check a document against a schema and point at the path that failed |

## Later, not committed

Nothing here is scheduled. Each needs a real workflow behind it first.

- **Shared resource ids and one event model** (PLAT-01, PLAT-02, API-B8, API-B9).
  Connections and requests already have stable ids and agent calls already have a
  log. Extract a shared layer when a second feature needs it, not before.
- **Project context** (F1), **cross-tool workflows** (F2), **local observability**
  (F3), **local intelligence** (F4) and **extension points** (F5). Neither the
  collection runner nor the schedules version what they run; if F2 is ever picked
  up, that is where to start.

Not planned: a daemon or relay, a mobile or web client, a built-in agent browser,
voice, or calling a model API directly from the app.

## Keeping this current

1. An item becomes `done` in the pull request that finishes it, along with the
   test or check that proves it.
2. Ids are never renumbered or reused.
3. Work on databases, secrets or agent tools needs a test that tries to break the
   rule, and that test has to run in CI.
4. New ideas start under "Later". Moving one into a milestone is its own decision.
