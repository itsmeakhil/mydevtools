"use client"

import { useEffect } from "react"
import { useRouter } from "@/lib/nav"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { useConfirm } from "@/components/confirm-dialog"
import { isDesktop } from "@/lib/desktop/is-desktop"
import {
  appQuitCancelled,
  appQuitConfirmed,
  onQuitRequested,
  onTerminalChildClosed,
  onTerminalSpawnChild,
  onTerminalAgent,
  onTerminalAgentFact,
  terminalAgentFacts,
  onTerminalPorts,
  onTerminalFocus,
  onTerminalStatus,
  terminalSetNotify,
  terminalSetStrings,
  terminalStatuses,
} from "@/lib/desktop/terminal-bridge"
import { useTabStore } from "@/store/tab-store"
import { setTerminalSay, useTerminalStore } from "@/store/terminal-store"

const S = () => useTerminalStore.getState()
const TERMINAL_PATH = "/app/workspaces"
const QUIT_FLUSH_MAX_MS = 1500
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Wires Rust terminal events into the store, app-wide. `setStatus` drops ids
 * that aren't in a loaded project, so Rust's status snapshot is replayed every
 * time the store becomes loaded. Returns the unsubscribe.
 */
export function subscribeTerminalAttention(onFocus: (id: string) => void, onQuit: (count: number) => void) {
  let disposed = false
  const offs: (() => void)[] = []
  const keep = (p: Promise<() => void>) =>
    p.then((off) => (disposed ? off() : void offs.push(off)), () => {})

  keep(onTerminalStatus(({ id, status, message, command, source }) =>
      S().setStatus(id, status, message ?? undefined, command ?? undefined, source),
    ))
  keep(onTerminalAgent(({ id, agent }) => S().setAgent(id, agent)))
  keep(onTerminalAgentFact(({ id, ...fact }) => S().setAgentFact(id, fact)))
  keep(onTerminalPorts(({ id, ports }) => S().setPorts(id, ports)))
  keep(onTerminalSpawnChild(({ parent, id, name }) => S().addHelper(parent, id, name)))
  keep(onTerminalChildClosed(({ id, reason }) => S().helperClosed(id, reason)))
  keep(onTerminalFocus(({ id }) => onFocus(id)))
  keep(onQuitRequested(({ count }) => {
    // Start saving now so an edit made just before ⌘Q lands while the dialog is up.
    void S().flushNow()
    onQuit(count)
  }))

  // ponytail: an event landing between Rust's snapshot and its replay can be overwritten; the next event corrects it.
  const replay = () => {
    terminalStatuses().then(
      (st) => {
        if (!disposed) for (const [id, s] of Object.entries(st)) S().setStatus(id, s)
      },
      () => {},
    )
    // Hook facts outlive a webview reload the same way, so a restored pane keeps its title.
    return terminalAgentFacts().then(
      (facts) => {
        if (disposed) return
        for (const [id, f] of Object.entries(facts)) {
          if (f.prompt) S().setAgentFact(id, { kind: "prompt", text: f.prompt })
          if (f.tool) S().setAgentFact(id, { kind: "tool", ...f.tool })
        }
      },
      () => {},
    )
  }
  offs.push(useTerminalStore.subscribe((s, prev) => void (s.loaded && !prev.loaded && replay())))
  if (S().loaded) void replay()
  else void S().load()

  return () => {
    disposed = true
    offs.forEach((off) => off())
  }
}

/**
 * Confirm: give the pending save up to 1.5 s, then quit. If the save finished
 * but failed (still dirty), stay open so the edit isn't lost and toast
 * `saveFailedMsg` every time (the store only toasts the first failure); a
 * second ⌘Q force-quits in Rust. A hung save doesn't block quitting past the
 * bound, and a never-loaded store has nothing to save. Cancel: clear Rust's
 * pending flag.
 */
export async function finishQuit(ok: boolean, saveFailedMsg = "") {
  try {
    if (ok) {
      const settled = await Promise.race([
        S().flushNow().then(() => true),
        new Promise<false>((r) => setTimeout(r, QUIT_FLUSH_MAX_MS, false)),
      ])
      if (settled && S().loaded && S().dirty) {
        toast.error(saveFailedMsg)
        await appQuitCancelled()
      } else {
        await appQuitConfirmed()
      }
    } else {
      await appQuitCancelled()
    }
  } catch (e) {
    toast.error(errMsg(e))
  }
}

/** Mount once in the app shell. Returns the quit-confirm dialog to render. */
export function useTerminalStatusListener() {
  const t = useTranslations("Workspaces")
  const router = useRouter()
  const { confirm, dialog } = useConfirm()

  const notifyBlocked = useTerminalStore((s) => s.prefs.notifyBlocked)
  const notifyDone = useTerminalStore((s) => s.prefs.notifyDone)
  const notifySound = useTerminalStore((s) => s.prefs.notifySound)
  useEffect(() => {
    if (!isDesktop()) return
    terminalSetNotify(notifyBlocked, notifyDone, notifySound).catch(() => {}) // best effort: only affects notifications
  }, [notifyBlocked, notifyDone, notifySound])

  // The store toasts repo-config problems; it has no `t` of its own.
  useEffect(() => setTerminalSay((key, values) => t(key, values)), [t])

  useEffect(() => {
    if (!isDesktop()) return
    terminalSetStrings(t("waitingBody"), t("doneBody"), t("failedBody"), t("quitTitle", { count: 2 })).catch(() => {})
  }, [t])

  useEffect(() => {
    if (!isDesktop()) return
    return subscribeTerminalAttention(
      (id) => {
        S().focusTerminal(id)
        useTabStore.getState().openTab(TERMINAL_PATH)
        router.push(TERMINAL_PATH)
      },
      (count) =>
        void confirm({
          title: t("quitTitle", { count }),
          description: t("quitBody"),
          confirmLabel: t("quitConfirm"),
          cancelLabel: t("cancel"),
          destructive: true,
        }).then((ok) => finishQuit(ok, t("quitSaveFailed"))),
    )
  }, [router, confirm, t])

  return dialog
}
