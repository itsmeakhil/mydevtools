/**
 * Firing schedules: the part that opens tabs, which the store cannot do on its own
 * because a schedule may ask for an environment set (vault key) or a worktree (Rust).
 *
 * Still no daemon: this runs on a timer while the app is open, and a schedule whose
 * moment passed while the app was quit does not catch up (see `GRACE_MS`).
 */

import { toast } from "sonner"
import { envSetName, loadEnvSets } from "./env-sets"
import { toPaneEnv } from "./env-vars"
import { maskEntries } from "./secrets"
import { livePanes, sendable } from "./prompt-queue"
import { submitToPane } from "./pane-input"
import { terminalWorktreeAdd } from "@/lib/desktop/terminal-bridge"
import { useTerminalStore, watchSchedulePane } from "@/store/terminal-store"
import { useTabStore } from "@/store/tab-store"

const WORKSPACES = "/app/workspaces"
import type { Schedule } from "./schedules"

const S = () => useTerminalStore.getState()
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Translate-and-toast, so this module holds no English. */
export type Say = (key: string, values?: Record<string, string>) => void

/**
 * Open one schedule's tab: its environment loaded, its worktree made, its command queued,
 * and its pane watched so the run's result lands in the schedule's log. Opens nothing when
 * the vault is locked, the set is gone or the project was removed.
 */
async function open(s: Schedule, key: CryptoKey | null, say: Say): Promise<void> {
  const project = S().projects.find((p) => p.id === s.projectId)
  if (!project) return
  if (s.pane) return beat(s)
  let env: Record<string, string> = {}
  if (s.envName) {
    // Its command expects that environment; running without it could hit the wrong target.
    if (!key) return say("envLocked")
    const set = (await loadEnvSets(key)).find((x) => envSetName(x) === s.envName)
    if (!set) return say("envSetMissing", { name: s.envName })
    const resolved = toPaneEnv(set.variables)
    if (resolved.skipped.length) say("envSkipped", { names: resolved.skipped.join(", ") })
    env = resolved.env
  }
  const { mask, tooShort, tooLong, tooMany } = maskEntries(env, { all: false })
  const names = [...tooShort, ...tooLong, ...tooMany]
  if (names.length) say("secretsNotMasked", { names: names.join(", ") })
  const worktree = s.worktree ? await terminalWorktreeAdd(project.path, s.name || s.command) : undefined
  const pane = S().newTab(s.projectId, s.name || undefined, { run: s.command, env, mask, worktree })
  if (!pane) return
  watchSchedulePane(pane, s.id)
  // A pane's shell starts when Workspaces renders it, so Workspaces has to be among the
  // open tools — behind whatever the user is in, not in their face.
  useTabStore.getState().ensureTab(WORKSPACES)
}

/**
 * A heartbeat's beat: the prompt goes to its pane when the pane is between turns. A pane
 * mid-turn skips this beat rather than queueing it — a nudge that lands an hour late is
 * not the nudge the user asked for. A pane that is gone takes its heartbeat with it.
 */
function beat(s: Schedule): void {
  if (!s.pane || !s.prompt) return
  if (!livePanes(S().projects).has(s.pane)) return S().removeSchedule(s.id)
  // The agent quit and left a shell: typing the prompt there would run it as a command.
  if (!S().agents[s.pane]) return
  if (!sendable(S().statuses[s.pane])) return
  // Logged as a run only once the pane took it; a refused write says so instead.
  submitToPane(s.pane, s.prompt).then(
    () => S().appendScheduleRun(s.id, { at: Date.now() }),
    (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  )
}

/** Heartbeats whose time is up, and those whose pane is gone, are dropped, not kept off. */
function prune(now: number): void {
  for (const s of S().schedules) {
    if (!s.until) continue
    if (now > s.until || (s.pane && !livePanes(S().projects).has(s.pane))) S().removeSchedule(s.id)
  }
}

/**
 * Open a tab for every schedule that is owed a run. The store marks them run first, so a
 * schedule that cannot open (locked vault, missing set, git refusing a branch) loses that
 * turn rather than retrying every tick.
 */
export async function runDueSchedules(key: CryptoKey | null, say: Say, now = Date.now()): Promise<void> {
  prune(now)
  for (const s of S().takeDueSchedules(now)) {
    try {
      await open(s, key, say)
    } catch (e) {
      toast.error(errMsg(e))
    }
  }
}

/** "Run now" from the dialog: the same path, without waiting for the schedule to be due. */
export async function runScheduleNow(id: string, key: CryptoKey | null, say: Say): Promise<void> {
  const s = S().schedules.find((x) => x.id === id)
  if (!s) return
  // Counts as this interval's run, so "every 30 minutes" does not fire again straight after.
  S().updateSchedule(id, { lastRun: Date.now() })
  try {
    await open(s, key, say)
  } catch (e) {
    toast.error(errMsg(e))
  }
}
