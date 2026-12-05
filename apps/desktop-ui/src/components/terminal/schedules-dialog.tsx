"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { IconPlayerPlay, IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTerminalStore, type TerminalProject } from "@/store/terminal-store"
import { dueAt, type Schedule } from "@/lib/terminal/schedules"
import { runScheduleNow } from "@/lib/terminal/schedule-run"
import { envSetName, loadEnvSets, type EnvSet } from "@/lib/terminal/env-sets"
import { useCipherKey } from "@/lib/use-cipher-key"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

const S = () => useTerminalStore.getState()
const NONE = "__none__"

/** Each weekday once, with the locale's own name for it. Sunday first, matching `Date.getDay()`. */
function useWeekdays(locale: string) {
  return React.useMemo(() => {
    const narrow = new Intl.DateTimeFormat(locale, { weekday: "narrow" })
    const full = new Intl.DateTimeFormat(locale, { weekday: "long" })
    // 2026-11-01 was a Sunday, so seven days from it cover the week in order.
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(2026, 10, 1 + i)
      return { day: d.getDay(), narrow: narrow.format(d), full: full.format(d) }
    })
  }, [locale])
}

/** The weekdays a schedule runs on. None picked means every day — the common case needs no clicks. */
function Days({ days, onToggle, hint }: { days: number[]; onToggle: (day: number) => void; hint: string }) {
  const locale = useLocale()
  const week = useWeekdays(locale)
  return (
    <span className="flex items-center gap-0.5">
      {week.map((w) => {
        const on = days.includes(w.day)
        return (
          <button
            key={w.day}
            type="button"
            aria-pressed={on}
            aria-label={w.full}
            title={w.full}
            onClick={() => onToggle(w.day)}
            className={cn(
              "h-6 w-6 rounded-md text-[11px] transition-colors",
              on ? "bg-primary/[0.14] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05]",
            )}
          >
            {w.narrow}
          </button>
        )
      })}
      {days.length === 0 && <span className="pl-1 text-[11px] text-muted-foreground">{hint}</span>}
    </span>
  )
}

/** How the last run ended, when the app was open to see it end. */
function LastRun({ s }: { s: Schedule }) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const last = s.log?.[s.log.length - 1]
  if (!last) return null
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(last.at)
  return (
    <span className={cn("block truncate text-[11px]", last.code ? "text-destructive" : "text-muted-foreground")}>
      {last.code === undefined
        ? t("scheduleRanAt", { when })
        : last.code === 0
          ? t("scheduleRanOk", { when })
          : t("scheduleRanFailed", { when, code: last.code })}
    </span>
  )
}

/**
 * The project's timed tabs. A schedule opens a tab and types its command, at a time of day, on the
 * days you pick — while this tool is open. There is no daemon and no backend: an app that is quit
 * runs nothing, and the dialog says so rather than pretending otherwise.
 */
export function SchedulesDialog({ project, open, onOpenChange }: {
  project: TerminalProject
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const all = useTerminalStore((s) => s.schedules)
  const mine = React.useMemo(() => all.filter((s) => s.projectId === project.id), [all, project.id])

  const [name, setName] = React.useState("")
  const [command, setCommand] = React.useState("")
  const [at, setAt] = React.useState("09:00")
  const [days, setDays] = React.useState<number[]>([])
  const [every, setEvery] = React.useState("")
  const [worktree, setWorktree] = React.useState(false)
  const [envName, setEnvName] = React.useState("")
  const key = useCipherKey()
  const [sets, setSets] = React.useState<EnvSet[]>([])
  const say = React.useCallback(
    (k: string, values?: Record<string, string>) => void toast.error(t(k, values)),
    [t],
  )

  React.useEffect(() => {
    if (!open || !key) return
    let live = true
    loadEnvSets(key).then((x) => live && setSets(x), () => {})
    return () => {
      live = false
    }
  }, [open, key])

  // Minutes, as typed: a blank or 0 means "at a time of day" instead.
  const interval = Math.max(0, Math.floor(Number(every) || 0))

  const toggleDay = (list: number[], day: number) => (list.includes(day) ? list.filter((d) => d !== day) : [...list, day])
  // The row reads the clock the way the input writes it — 10:46 PM where the machine says so.
  const clock = (at: string) => {
    // Any day will do: only the hour and minute are drawn.
    const d = dueAt(at, 0)
    return d === null ? at : new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(d)
  }

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const cmd = command.trim()
    if (!cmd || (!at && !interval)) return
    S().addSchedule({
      projectId: project.id,
      name: name.trim(),
      command: cmd,
      at,
      days,
      ...(interval && { every: interval }),
      ...(worktree && { worktree: true }),
      ...(envName && { envName }),
    })
    setName("")
    setCommand("")
    setDays([])
    setEvery("")
    setWorktree(false)
    setEnvName("")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("schedulesTitle", { name: project.name })}</DialogTitle>
          <DialogDescription>{t("schedulesBody")}</DialogDescription>
        </DialogHeader>
        {mine.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("schedulesEmpty")}</p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {mine.map((s) => (
              <li key={s.id} className="grid gap-1 rounded-md border border-border px-2 py-1.5 text-[13px]">
                <span className="flex items-center gap-2">
                  <span className="shrink-0 tabular-nums">{s.every ? t("scheduleEveryMins", { minutes: s.every }) : clock(s.at)}</span>
                  <span className="min-w-0 flex-1">
                    {s.name && <span className="block truncate">{s.name}</span>}
                    <span className="block truncate font-mono text-[12px] text-muted-foreground">{s.command}</span>
                    <LastRun s={s} />
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label={t("scheduleRunNow")}
                    title={t("scheduleRunNow")}
                    onClick={() => void runScheduleNow(s.id, key, say)}
                  >
                    <IconPlayerPlay className="h-3.5 w-3.5" />
                  </Button>
                  <Switch
                    checked={!s.off}
                    aria-label={t("scheduleToggle", { name: s.name || s.command })}
                    onCheckedChange={(on) => S().updateSchedule(s.id, { off: !on })}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label={t("removeCommand", { name: s.name || s.command })}
                    title={t("removeCommand", { name: s.name || s.command })}
                    onClick={() => S().removeSchedule(s.id)}
                  >
                    <IconTrash className="h-3.5 w-3.5" />
                  </Button>
                </span>
                {!s.every && (
                  <Days
                    days={s.days ?? []}
                    hint={t("scheduleEveryDay")}
                    onToggle={(day) => S().updateSchedule(s.id, { days: toggleDay(s.days ?? [], day) })}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="grid gap-3 border-t border-border pt-3">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sched-name">{t("commandName")}</Label>
              <Input id="sched-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("commandNamePlaceholder")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sched-at">{t("scheduleTime")}</Label>
              <Input
                id="sched-at"
                type="time"
                value={at}
                disabled={!!interval}
                onChange={(e) => setAt(e.target.value)}
                className="w-28 tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sched-every">{t("scheduleEvery")}</Label>
              <Input
                id="sched-every"
                inputMode="numeric"
                value={every}
                onChange={(e) => setEvery(e.target.value.replace(/\D/g, ""))}
                placeholder={t("scheduleEveryPlaceholder")}
                className="w-28 tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-[13px]">
              <Switch checked={worktree} onCheckedChange={setWorktree} aria-label={t("scheduleWorktree")} />
              {t("scheduleWorktree")}
            </label>
          </div>
          {key && sets.length > 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="sched-env">{t("taskEnv")}</Label>
              <Select value={envName || NONE} onValueChange={(v) => setEnvName(v === NONE ? "" : v)}>
                <SelectTrigger id="sched-env"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("taskNone")}</SelectItem>
                  {sets.map((x, i) => (
                    <SelectItem key={i} value={envSetName(x)}>{envSetName(x)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="sched-cmd">{t("commandLine")}</Label>
            <Input id="sched-cmd" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="claude" className="font-mono" />
          </div>
          {!interval && <Days days={days} hint={t("scheduleEveryDay")} onToggle={(day) => setDays((d) => toggleDay(d, day))} />}
          <Button type="submit" size="sm" disabled={!command.trim() || (!at && !interval)} className="justify-self-end">{t("addCommand")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
