"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { IconFile, IconGitBranch, IconHistory, IconMessage, IconTerminal2 } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useTerminalStore, type ClosedTab } from "@/store/terminal-store"
import { tabLeafIds } from "@/lib/terminal/layout"
import { matchTabs } from "@/lib/terminal/search-match"
import { ago } from "@/lib/terminal/util"
import { terminalSearch, terminalTranscripts, type SearchHit, type TranscriptHit } from "@/lib/desktop/terminal-bridge"
import { agentName, resumeCommand } from "@/lib/terminal/agents"
import { cn } from "@/lib/utils"

const S = () => useTerminalStore.getState()
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** Long enough that a stray keystroke doesn't spawn an `rg`, short enough to feel live. */
const DEBOUNCE_MS = 250
/** One letter matches everything; find-in-files only starts to mean something at two. */
const MIN_QUERY = 2

function Row({ icon: Icon, title, subtitle, trailing, onSelect }: {
  icon: React.ElementType
  title: string
  subtitle?: string
  trailing?: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-foreground/90 transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {subtitle && <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>}
      </span>
      {trailing && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{trailing}</span>}
    </button>
  )
}

/** One of the two search modifiers, drawn the way editors draw them: the symbol itself, pressed. */
function Toggle({ on, label, text, onClick }: { on: boolean; label: string; text: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn("h-8 w-8 shrink-0 font-mono text-[12px]", on ? "bg-primary/[0.14] text-foreground" : "text-muted-foreground")}
    >
      {text}
    </Button>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <p className="px-2 pb-0.5 pt-2 text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      {children}
    </>
  )
}

/**
 * One dialog for finding your way back to something: open workspaces by name, closed ones
 * (History), and lines inside the active workspace's files.
 *
 * Find-in-files runs through Rust on the folder of the workspace on screen, debounced, with only
 * the latest answer kept — an older `rg` finishing late must not replace a newer result.
 */
export function SearchDialog({ folder, projectId, open, onOpenChange }: {
  /** The folder find-in-files searches: the active workspace's checkout. */
  folder: string
  /** Which project a file hit opens in. */
  projectId: string | null
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const projects = useTerminalStore((s) => s.projects)
  const closed = useTerminalStore((s) => s.closed)
  const [query, setQuery] = React.useState("")
  const [ignoreCase, setIgnoreCase] = React.useState(false)
  const [regex, setRegex] = React.useState(false)
  // The answer is kept with the question it answers, so a slow `rg` finishing after the query
  // moved on is simply ignored — and clearing the box needs no state change at all.
  const [got, setGot] = React.useState<{ key: string; hits: SearchHit[]; said: TranscriptHit[]; error: string | null } | null>(null)
  // Fixed for one visit: the layout mounts this only while it is open, so each open is fresh.
  const [now] = React.useState(() => Date.now())

  const q = query.trim()
  const tabs = React.useMemo(() => matchTabs(projects, q), [projects, q])
  const history = React.useMemo(
    () => (q ? closed.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())) : closed).slice(0, 20),
    [closed, q],
  )

  const searching = open && !!folder && q.length >= MIN_QUERY
  // One key for the whole question — query, folder and both toggles — so an answer is only ever
  // shown for the question that is still on screen.
  const key = `${+ignoreCase}${+regex}\u0000${folder}\u0000${q}`
  React.useEffect(() => {
    if (!searching) return
    let live = true
    const h = setTimeout(() => {
      // Transcripts never fail the whole answer: an unreadable session log is no hits, so a
      // missing `rg` is the only thing that puts an error on screen.
      Promise.all([
        terminalSearch(folder, q, { ignoreCase, regex }).then((r) => ({ hits: r, error: null as string | null }), (e: unknown) => ({ hits: [] as SearchHit[], error: errMsg(e) })),
        terminalTranscripts(folder, q).catch(() => [] as TranscriptHit[]),
      ]).then(([files, said]) => live && setGot({ key, hits: files.hits, said, error: files.error }))
    }, DEBOUNCE_MS)
    return () => {
      live = false
      clearTimeout(h)
    }
  }, [searching, folder, q, ignoreCase, regex, key])

  const answer = searching && got?.key === key ? got : null
  const hits = answer?.hits ?? []
  // Only prompts we can actually act on: an agent with no resume command would be a dead row.
  const said = (answer?.said ?? []).filter((h) => resumeCommand(h))
  const error = answer?.error ?? null
  const busy = searching && !answer

  const close = () => onOpenChange(false)
  const openHit = (hit: SearchHit) => {
    if (!projectId) return
    S().openFile(projectId, `${folder}/${hit.path}`, false, hit.line)
    close()
  }
  const reopen = (entry: ClosedTab) => {
    S().reopenClosed(entry)
    close()
  }
  const showTab = (projectId: string, tabId: string) => {
    const tab = projects.find((p) => p.id === projectId)?.tabs.find((x) => x.id === tabId)
    if (!tab) return
    const pane = tabLeafIds(tab)[0]
    if (pane) S().focusTerminal(pane)
    else S().selectTab(projectId, tab.id)
    close()
  }

  const resume = (hit: TranscriptHit) => {
    const cmd = resumeCommand(hit)
    if (!projectId || !cmd) return
    S().newTab(projectId, agentName(hit.agent), { run: cmd })
    close()
  }

  const empty = !tabs.length && !history.length && !hits.length && !said.length && !busy && !error

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("searchTitle")}</DialogTitle>
          <DialogDescription>{t("searchBody")}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-1">
          <Input
            autoFocus
            value={query}
            aria-label={t("searchTitle")}
            placeholder={t("searchPlaceholder")}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Toggle on={ignoreCase} label={t("searchIgnoreCase")} text="Aa" onClick={() => setIgnoreCase((v) => !v)} />
          <Toggle on={regex} label={t("searchRegex")} text=".*" onClick={() => setRegex((v) => !v)} />
        </div>
        <div className="max-h-96 min-h-24 overflow-y-auto">
          {tabs.length > 0 && (
            <Section label={t("searchWorkspaces")}>
              {tabs.map((m) => (
                <Row
                  key={m.tabId}
                  icon={m.file ? IconFile : m.worktree ? IconGitBranch : IconTerminal2}
                  title={m.name}
                  subtitle={m.projectName}
                  onSelect={() => showTab(m.projectId, m.tabId)}
                />
              ))}
            </Section>
          )}
          {history.length > 0 && (
            <Section label={t("historySection")}>
              {history.map((c) => (
                <Row
                  key={`${c.closedAt}-${c.name}`}
                  icon={IconHistory}
                  title={c.name}
                  subtitle={projects.find((p) => p.id === c.projectId)?.name}
                  trailing={ago(c.closedAt, now, locale)}
                  onSelect={() => reopen(c)}
                />
              ))}
            </Section>
          )}
          {said.length > 0 && (
            <Section label={t("searchTranscripts")}>
              {said.map((h, i) => (
                <Row
                  key={`${h.agent}-${h.session ?? i}-${h.ts}-${i}`}
                  icon={IconMessage}
                  title={h.text}
                  subtitle={agentName(h.agent)}
                  trailing={Number.isNaN(Date.parse(h.ts)) ? undefined : ago(Date.parse(h.ts), now, locale)}
                  onSelect={() => resume(h)}
                />
              ))}
            </Section>
          )}
          {error ? (
            <p className="px-2 py-3 text-[13px] text-muted-foreground">{error}</p>
          ) : hits.length > 0 ? (
            <Section label={t("searchFiles")}>
              {hits.map((h, i) => (
                <Row
                  key={`${h.path}:${h.line}:${i}`}
                  icon={IconFile}
                  title={h.text}
                  subtitle={`${h.path}:${h.line}`}
                  onSelect={() => openHit(h)}
                />
              ))}
            </Section>
          ) : null}
          {empty && (
            <p className={cn("px-2 py-3 text-[13px] text-muted-foreground")}>
              {q ? t("searchNoResults") : t("searchHint")}
            </p>
          )}
        </div>
        {closed.length > 0 && (
          <Button variant="ghost" size="sm" className="h-7 justify-self-start px-2 text-[12px] text-muted-foreground" onClick={() => S().clearClosed()}>
            {t("clearHistory")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
