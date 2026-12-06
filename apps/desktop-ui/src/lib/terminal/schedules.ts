/**
 * Schedules: "open a tab at 09:00 and run this". No daemon — they fire while the app is open
 * (`ScheduleHost`, whichever tool is on screen), which is the honest version of a timer in an
 * offline app with no background service.
 */
/** One finished run of a schedule: when it started, and how the command ended if it was seen. */
export interface ScheduleRun {
  at: number
  /** Exit code, when the pane reported one. */
  code?: number
  ms?: number
}

/** Runs kept per schedule. Enough to see a pattern, small enough to carry in saved state. */
export const LOG_KEEP = 20

export interface Schedule {
  id: string
  projectId: string
  /** Name of the tab it opens. */
  name: string
  /** Typed into that tab's shell once it starts (a command, or an agent's own command). */
  command: string
  /** Local time of day, `HH:MM`. Ignored when `every` is set. */
  at: string
  /** Minutes between runs. Set instead of a time of day; the first tick after it is saved fires. */
  every?: number
  /** Open the tab as a task in a worktree of its own, branch named after the schedule. */
  worktree?: boolean
  /** Environment Manager set name; its values are loaded when the schedule fires. */
  envName?: string
  /** What the last runs did, oldest first, at most [`LOG_KEEP`]. */
  log?: ScheduleRun[]
  /**
   * Heartbeat: send `prompt` to this pane every `every` minutes instead of opening a tab.
   * A beat where the pane is mid-turn is skipped, not queued — the point is a nudge now.
   */
  pane?: string
  prompt?: string
  /** Heartbeats stop at this time (ms) and are then deleted. Required for one. */
  until?: number
  /** Weekdays it runs on, 0 = Sunday. Missing or empty means every day. */
  days?: number[]
  /** Kept in the list but never fired. */
  off?: boolean
  /** When it last fired (ms), so a tick a second later doesn't fire it twice. */
  lastRun?: number
}

/**
 * How late a schedule may still fire. The machine sleeps, the tool gets closed, a tick is missed;
 * minutes later the tab is still what you wanted. Hours later it is a surprise, so the moment is
 * allowed to pass — and opening the app at night never replays the whole day.
 */
export const GRACE_MS = 10 * 60_000

/** Today's `HH:MM` as a timestamp, in the machine's own timezone. Null for anything unparseable. */
export function dueAt(at: string, now: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(at.trim())
  if (!m) return null
  const [h, min] = [Number(m[1]), Number(m[2])]
  if (h > 23 || min > 59) return null
  const d = new Date(now)
  d.setHours(h, min, 0, 0)
  return d.getTime()
}

/** Whether `s` is owed a run right now. */
export function isDue(s: Schedule, now: number): boolean {
  if (s.off) return false
  // A heartbeat past its end beats no more; the runner deletes it on the next tick.
  if (s.until && now > s.until) return false
  // An interval counts from the last run, so a machine that slept wakes up owing one run,
  // not one per interval it was asleep for. A schedule that has never run fires on the next tick.
  if (s.every && s.every > 0) return now - (s.lastRun ?? 0) >= s.every * 60_000
  const due = dueAt(s.at, now)
  if (due === null) return false
  if (s.days?.length && !s.days.includes(new Date(due).getDay())) return false
  return now >= due && now - due < GRACE_MS && (s.lastRun ?? 0) < due
}
