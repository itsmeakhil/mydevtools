"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { IconRefresh, IconTrash } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { clearActivity, listActivity, type AgentActivity, type Outcome } from "@/lib/agent-tools/activity"
import { ago } from "@/lib/terminal/util"
import { cn } from "@/lib/utils"

const LIMIT = 200
const OUTCOME_CLASS: Record<Outcome, string> = {
  ok: "text-muted-foreground",
  error: "text-destructive",
  refused: "text-warning",
}

/**
 * What the project's agents asked the app to do, newest first. The log holds the
 * request only, so there is nothing here to expand into a result.
 */
export function ActivityPanel({ projectId, tabId, visible }: {
  projectId: string
  /** Only this task's calls; undefined shows the whole project's. */
  tabId?: string
  visible: boolean
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const [rows, setRows] = React.useState<AgentActivity[] | null>(null)
  const [tool, setTool] = React.useState<string>("")
  const [busy, setBusy] = React.useState(false)
  const [now, setNow] = React.useState(() => Date.now())
  const { confirm, dialog } = useConfirm()

  const load = React.useCallback(
    () =>
      listActivity({ project: projectId, tab: tabId, limit: LIMIT }).then(
        (list) => {
          setRows(list)
          setNow(Date.now())
        },
        // An empty log and an unreachable one read the same here: nothing to show.
        () => setRows([]),
      ),
    [projectId, tabId],
  )

  React.useEffect(() => {
    if (!visible) return
    void load()
  }, [visible, load])

  const tools = React.useMemo(
    () => Array.from(new Set((rows ?? []).map((r) => r.tool))).sort(),
    [rows],
  )
  const shown = React.useMemo(
    () => (tool ? (rows ?? []).filter((r) => r.tool === tool) : rows ?? []),
    [rows, tool],
  )

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 min-w-0 gap-1.5 px-1.5" disabled={!tools.length}>
              <span className="min-w-0 truncate text-[12px]">{tool || t("activityAllTools")}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            <DropdownMenuItem onSelect={() => setTool("")} className="text-[12px]">
              {t("activityAllTools")}
            </DropdownMenuItem>
            {tools.map((name) => (
              <DropdownMenuItem key={name} onSelect={() => setTool(name)} className="font-mono text-[12px]">
                {name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={busy || !(rows ?? []).length}
            onClick={async () => {
              // The log is one table for every project: say so before it goes.
              const ok = await confirm({
                title: t("clearActivity"),
                description: t("clearActivityBody"),
                confirmLabel: t("clearActivity"),
                cancelLabel: t("cancel"),
                destructive: true,
              })
              if (!ok) return
              setBusy(true)
              try {
                await clearActivity()
                await load()
              } catch (e) {
                toast.error(e instanceof Error ? e.message : String(e))
              } finally {
                setBusy(false)
              }
            }}
            aria-label={t("clearActivity")}
            title={t("clearActivity")}
          >
            <IconTrash className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => void load()}
            aria-label={t("refresh")}
            title={t("refresh")}
          >
            <IconRefresh className="h-4 w-4" />
          </Button>
        </span>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto p-1">
        {shown.length === 0 ? (
          <p className="p-3 text-[13px] text-muted-foreground">{t("noActivity")}</p>
        ) : (
          shown.map((r) => (
            <li key={r.id ?? `${r.ts}-${r.tool}`} className="flex items-start gap-1.5 rounded-md px-1.5 py-1.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 truncate font-mono text-[12px]">{r.tool}</span>
                  {r.target && <span className="min-w-0 truncate text-[12px] text-muted-foreground">{r.target}</span>}
                  <span className={cn("ml-auto shrink-0 text-[11px]", OUTCOME_CLASS[r.outcome])}>
                    {t(r.outcome === "ok" ? "activityOk" : r.outcome === "refused" ? "activityRefused" : "activityError")}
                  </span>
                </span>
                {r.summary && (
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground" title={r.summary}>
                    {r.summary}
                  </span>
                )}
                <span className="block truncate text-[11px] text-muted-foreground">
                  {[r.agent, r.ms ? new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond" }).format(r.ms) : null, r.ts ? ago(r.ts, now, locale) : null].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))
        )}
      </ul>
      {dialog}
    </>
  )
}
