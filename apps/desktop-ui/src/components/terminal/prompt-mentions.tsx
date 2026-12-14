"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { IconDatabase, IconFile, IconFolder, IconTerminal2, IconWorld } from "@tabler/icons-react"
import { apiRequest } from "@/lib/backend-api"
import { walkRequests } from "@/lib/runner/runner"
import type { Collection, CollectionRequest } from "@/components/api-client/types"
import { DATA_TOOLS } from "@/lib/agent-tools/data"
import { MAX_BYTES } from "@/lib/agent-tools/tools"
import { lastFailedBlock } from "@/lib/terminal/failed-block"
import { blockMention, fileMention, matches, pathParts, requestMention, tableMention } from "@/lib/terminal/mentions"
import { terminalListDir, type DirEntry } from "@/lib/desktop/terminal-bridge"
import { cn } from "@/lib/utils"

/** What one row of the picker offers. `insert` may need a round trip, so it is async. */
export interface Suggestion {
  key: string
  icon: React.ElementType
  label: string
  detail?: string
  /** Kept open for a folder: the user is still typing a path. */
  keepOpen?: boolean
  insert: () => string | Promise<string>
}

const MAX_ROWS = 8

/** A tool call the user is making for themselves, through the same code an agent uses. */
const schemaRequest = (projectId: string, connections: string[], args: Record<string, unknown>) => ({
  tool: "db_schema",
  group: "data",
  args,
  projectId,
  pane: "",
  maxBytes: MAX_BYTES,
  connections,
})

type Tables = { connection: string; name: string }[]

/**
 * The `@` picker. Files are completed one folder at a time (there is no index of every
 * path in a checkout), and the other three kinds are loaded once per opening, on the
 * first `@` typed, and filtered here. Not on open: reading every allowed database's
 * schema opens connections, which a prompt with no `@` never needed.
 *
 * Tables are offered only for the connections this project already lets its agents
 * read: mentioning a table the agent cannot query would promise something the gate
 * then refuses.
 */
export function useMentionSuggestions({
  active, query, projectId, projectPath, paneId, connections,
}: {
  /** An `@` is being typed; nothing loads until the first one. */
  active: boolean
  query: string
  projectId: string
  projectPath: string
  paneId: string
  connections: string[]
}): Suggestion[] {
  const t = useTranslations("Workspaces")
  const [dir, setDir] = React.useState<{ path: string; entries: DirEntry[] }>({ path: "", entries: [] })
  const [reqs, setReqs] = React.useState<{ request: CollectionRequest; collection: Collection }[]>([])
  const [tables, setTables] = React.useState<Tables>([])

  const { dir: wantDir, prefix } = pathParts(query)
  // Latches on: once the list has been wanted, it stays loaded for this opening.
  // (State adjusted during render — React's documented alternative to a sync effect.)
  const [wanted, setWanted] = React.useState(false)
  if (active && !wanted) setWanted(true)

  // One listing per folder the user walks into.
  React.useEffect(() => {
    if (!wanted || !projectPath) return
    let live = true
    terminalListDir(`${projectPath}/${wantDir}`.replace(/\/+$/, "")).then(
      (entries) => live && setDir({ path: wantDir, entries }),
      () => live && setDir({ path: wantDir, entries: [] }),
    )
    return () => {
      live = false
    }
  }, [wanted, projectPath, wantDir])

  React.useEffect(() => {
    if (!wanted) return
    let live = true
    apiRequest<Collection[]>("GET", "/api/v1/api-client/collections").then(
      (cols) =>
        live &&
        setReqs(
          (cols ?? []).flatMap((c) => {
            const out: CollectionRequest[] = []
            walkRequests(c.items, out)
            return out.map((request) => ({ request, collection: c }))
          }),
        ),
      () => {},
    )
    return () => {
      live = false
    }
  }, [wanted])

  const connKey = connections.join(",")
  React.useEffect(() => {
    if (!wanted || !connKey) return
    let live = true
    Promise.all(
      connKey.split(",").map(async (id) => {
        try {
          const r = (await DATA_TOOLS.db_schema.run(schemaRequest(projectId, connKey.split(","), { connection: id }))) as {
            tables?: { name: string }[]
          }
          return (r.tables ?? []).map((x) => ({ connection: id, name: x.name }))
        } catch {
          // A locked vault or a connection that will not open: no tables to offer.
          return []
        }
      }),
    ).then((all) => live && setTables(all.flat()), () => {})
    return () => {
      live = false
    }
  }, [wanted, projectId, connKey])

  return React.useMemo(() => {
    const out: Suggestion[] = []
    const failed = lastFailedBlock(paneId)
    if (failed && (query === "" || matches(failed.command, query) || matches(t("mentionFailed"), query)))
      out.push({
        key: "block",
        icon: IconTerminal2,
        label: t("mentionFailed"),
        detail: failed.command,
        insert: () => blockMention(failed),
      })

    for (const e of dir.entries) {
      if (prefix && !matches(e.name, prefix)) continue
      const rel = `${dir.path}${e.name}`
      out.push({
        key: `file:${rel}`,
        icon: e.isDir ? IconFolder : IconFile,
        label: rel,
        keepOpen: e.isDir,
        insert: () => (e.isDir ? `@${rel}/` : fileMention(rel)),
      })
    }

    for (const { request, collection } of reqs) {
      if (query && !matches(request.name, query) && !matches(collection.name, query)) continue
      out.push({
        key: `req:${request.id}`,
        icon: IconWorld,
        label: request.name,
        detail: `${collection.name} · ${request.method.toUpperCase()} ${request.url}`,
        insert: () => requestMention(request),
      })
    }

    for (const tb of tables) {
      if (query && !matches(tb.name, query) && !matches(tb.connection, query)) continue
      out.push({
        key: `tbl:${tb.connection}.${tb.name}`,
        icon: IconDatabase,
        label: `${tb.connection}.${tb.name}`,
        insert: async () => {
          try {
            const r = (await DATA_TOOLS.db_schema.run(
              schemaRequest(projectId, connections, { connection: tb.connection, table: tb.name }),
            )) as { columns?: { column_name?: string }[] }
            const columns = (r.columns ?? []).map((c) => c.column_name).filter((c): c is string => !!c)
            return tableMention({ connection: tb.connection, table: tb.name, columns })
          } catch {
            // Columns are a nicety; the table itself is still worth mentioning.
            return tableMention({ connection: tb.connection, table: tb.name })
          }
        },
      })
    }
    return out.slice(0, MAX_ROWS)
  }, [paneId, query, prefix, dir, reqs, tables, projectId, connections, t])
}

/**
 * The rows themselves: a plain list under the textarea, not a floating menu. Focus stays
 * in the textarea; ↑/↓ move `active` there and it points at a row by id
 * (aria-activedescendant), the combobox pattern.
 */
export function MentionList({ items, onPick, active, idPrefix }: {
  items: Suggestion[]
  onPick: (s: Suggestion) => void
  active: number
  idPrefix: string
}) {
  const t = useTranslations("Workspaces")
  const list = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(`${idPrefix}-${active}`)}`)?.scrollIntoView({ block: "nearest" })
  }, [active, idPrefix])
  if (items.length === 0) return <p className="text-[12px] text-muted-foreground">{t("mentionNone")}</p>
  return (
    <div ref={list} id={`${idPrefix}-list`} role="listbox" aria-label={t("mentionHint")} className="max-h-48 overflow-y-auto rounded-lg border border-border">
      {items.map((s, i) => (
        <button
          key={s.key}
          id={`${idPrefix}-${i}`}
          type="button"
          role="option"
          aria-selected={i === active}
          tabIndex={-1}
          onClick={() => onPick(s)}
          className={cn(
            "flex w-full items-center gap-2 px-2 py-1.5 text-left text-[12px] transition-colors hover:bg-foreground/[0.05]",
            i > 0 && "border-t border-border",
            i === active && "bg-foreground/[0.06]",
          )}
        >
          <s.icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{s.label}</span>
          {s.detail && <span className="min-w-0 max-w-[55%] shrink truncate text-[11px] text-muted-foreground">{s.detail}</span>}
        </button>
      ))}
    </div>
  )
}
