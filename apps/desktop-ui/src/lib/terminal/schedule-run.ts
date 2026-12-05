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
import { terminalWorktreeAdd } from "@/lib/desktop/terminal-bridge"
import { useTerminalStore, watchSchedulePane } from "@/store/terminal-store"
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
  if (pane) watchSchedulePane(pane, s.id)
}

/**
 * Open a tab for every schedule that is owed a run. The store marks them run first, so a
 * schedule that cannot open (locked vault, missing set, git refusing a branch) loses that
 * turn rather than retrying every tick.
 */
export async function runDueSchedules(key: CryptoKey | null, say: Say, now = Date.now()): Promise<void> {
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
