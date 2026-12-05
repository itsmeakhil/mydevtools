"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { IconCircleCheck, IconCircleX, IconClock, IconListCheck, IconSparkles } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { projectView, useTerminalStore, type CheckRun, type TerminalProject } from "@/store/terminal-store"
import { askAboutCheck } from "@/lib/terminal/ask-agent"
import { openPromptBox } from "@/lib/terminal/prompt-open"
import { duration } from "@/lib/terminal/util"
import { cn } from "@/lib/utils"

const S = () => useTerminalStore.getState()

export const failed = (runs: CheckRun[] | undefined) => (runs ?? []).filter((r) => r.code !== 0).length

/**
 * The project's checks for the tab on screen: run them, read the last result,
 * and hand a failing one to an agent.
 *
 * Absent until the project marks a command as a check, so a project that has
 * none never sees it. Running is `guarded` by the caller, because a command out
 * of the repo file needs that file trusted first.
 */
export function ChecksMenu({
  project, tabId, guarded,
}: {
  project: TerminalProject
  /** The tab whose folder the checks run in; absent while the project has no tab. */
  tabId: string | undefined
  guarded: (run: () => void) => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const files = useTerminalStore((s) => s.projectFiles)
  const runs = useTerminalStore((s) => (tabId ? s.checks[tabId] : undefined))
  const running = useTerminalStore((s) => (tabId ? !!s.checksRunning[tabId] : false))
  const checks = projectView(project, files).commands.filter((c) => c.check)
  if (!checks.length || !tabId) return null

  const bad = failed(runs)
  const run = () => guarded(() => void S().runChecks(project.id, tabId))
  const ask = (r: CheckRun) =>
    openPromptBox({
      text: askAboutCheck({
        name: r.name,
        command: checks.find((c) => c.name === r.name)?.command,
        code: r.code,
        timedOut: r.timedOut,
        tail: r.tail,
      }),
    })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 px-2 text-[12px]", bad > 0 && "text-destructive", !bad && runs?.length && "text-success")}
          aria-label={t("checks")}
          title={t("checks")}
        >
          {running
            ? <IconClock className="h-4 w-4 animate-pulse" aria-hidden />
            : bad > 0
              ? <IconCircleX className="h-4 w-4" aria-hidden />
              : runs?.length
                ? <IconCircleCheck className="h-4 w-4" aria-hidden />
                : <IconListCheck className="h-4 w-4" aria-hidden />}
          {!running && runs?.length ? (bad > 0 ? t("checksFailedCount", { count: bad }) : t("checksPassed")) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuItem onSelect={run} disabled={running}>
          <IconListCheck className="h-4 w-4" aria-hidden />
          {t("runChecks")}
        </DropdownMenuItem>
        {runs?.length ? (
          <>
            <DropdownMenuSeparator />
            {runs.map((r) => (
              <React.Fragment key={r.name}>
                <DropdownMenuLabel className="flex items-baseline gap-2 font-normal">
                  <span className={cn("min-w-0 flex-1 truncate", r.code === 0 ? "text-success" : "text-destructive")}>
                    {r.name}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                    {r.timedOut ? t("checkTimedOut") : duration(r.ms, locale)}
                  </span>
                </DropdownMenuLabel>
                {r.code !== 0 && (
                  <>
                    {/* The tail as it was printed: a check's output is the answer, not a summary of it. */}
                    <pre className="mx-2 max-h-40 overflow-auto rounded bg-foreground/[0.04] p-2 font-mono text-[11px] leading-4 text-muted-foreground">
                      {r.tail || t("checkNoOutput")}
                    </pre>
                    <DropdownMenuItem onSelect={() => ask(r)}>
                      <IconSparkles className="h-4 w-4" aria-hidden />
                      {t("askAgent")}
                    </DropdownMenuItem>
                  </>
                )}
              </React.Fragment>
            ))}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
