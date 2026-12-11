"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useCipherKey } from "@/lib/use-cipher-key"
import { envSetName, loadEnvSets, type EnvSet } from "@/lib/terminal/env-sets"
import { toPaneEnv } from "@/lib/terminal/env-vars"
import { maskEntries } from "@/lib/terminal/secrets"
import { agentName } from "@/lib/terminal/agents"
import { planTask, slug, taskReady, type TaskForm } from "@/lib/terminal/task"
import { LAYOUT_PRESETS, leafIds, type SplitNode } from "@/lib/terminal/layout"
import {
  terminalFreePort, terminalGhPr, terminalGitBranches, terminalWorktreeAdd,
} from "@/lib/desktop/terminal-bridge"
import { useMasterKeyStore } from "@/store/master-key-store"
import { projectView, useTerminalStore, type TerminalProject } from "@/store/terminal-store"
import { useInstalledAgents } from "./use-installed-agents"
import { useFileRunGuard } from "./use-file-run-guard"

const S = () => useTerminalStore.getState()
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const NONE = "__none__"

const WHERE = [
  ["folder", "whereFolder"],
  ["newBranch", "whereNewBranch"],
  ["existingBranch", "whereExistingBranch"],
  ["pr", "wherePr"],
] as const

const PRESETS = [
  ["layoutSingle", undefined],
  ["layoutColumns2", LAYOUT_PRESETS.columns2],
  ["layoutRows2", LAYOUT_PRESETS.rows2],
  ["layoutColumns3", LAYOUT_PRESETS.columns3],
  ["layoutGrid", LAYOUT_PRESETS.grid],
] as const

type TaskDialogProps = {
  project: TerminalProject
  open: boolean
  onOpenChange: (o: boolean) => void
  /** Only a repo can have branches, so the worktree choices need it. */
  isRepo?: boolean
}

/**
 * One place to start a task: where it runs, which agent, with what environment, in what
 * layout, and what to ask first. Replaces the worktree-name prompt.
 *
 * The form exists only while open, keyed by project, so each opening starts from that
 * project as it is now. Mounted for good, its state was set once at app start — before the
 * first git read said the folder is a repo — so "New worktree task" opened on "Project
 * folder", and a project switch kept the last project's choices and branches.
 */
/**
 * Name and first prompt typed into a dismissed sheet, per project, until a task is created.
 * Esc or a click outside closes the sheet; it must not take a long prompt with it.
 * In memory only: a draft from before a restart is not something anyone is waiting on.
 */
const drafts = new Map<string, { name: string; prompt: string }>()

export function TaskDialog(props: TaskDialogProps) {
  return props.open ? <TaskSheet key={props.project.id} {...props} /> : null
}

function TaskSheet({ project, open, onOpenChange, isRepo }: TaskDialogProps) {
  const t = useTranslations("Workspaces")
  const key = useCipherKey()
  const agents = useInstalledAgents()
  const files = useTerminalStore((s) => s.projectFiles)
  const { workspaces: saved, worktree: hooks } = projectView(project, files)
  // Setup comes out of the repo file, so it waits on trust for that file's exact text.
  const { guarded, dialog: trustDialog } = useFileRunGuard(project)

  const [name, setNameState] = React.useState(() => drafts.get(project.id)?.name ?? "")
  const [where, setWhere] = React.useState<TaskForm["where"]>(isRepo ? "newBranch" : "folder")
  const [base, setBase] = React.useState("")
  const [branch, setBranch] = React.useState("")
  const [pr, setPr] = React.useState("")
  // Starts on the agent last used; only one still installed counts (the probe may answer later).
  const lastAgent = useTerminalStore((s) => s.prefs.lastAgent)
  const [picked, setAgent] = React.useState<string | null>(null)
  const agent = picked ?? (agents.some((a) => a.cmd === lastAgent) ? lastAgent : "")
  const [envName, setEnvName] = React.useState("")
  const [layoutName, setLayoutName] = React.useState<string>("layoutSingle")
  const [prompt, setPromptState] = React.useState(() => drafts.get(project.id)?.prompt ?? "")
  const keep = (next: Partial<{ name: string; prompt: string }>) =>
    drafts.set(project.id, { name, prompt, ...next })
  const setName = (v: string) => {
    setNameState(v)
    keep({ name: v })
  }
  const setPrompt = (v: string) => {
    setPromptState(v)
    keep({ prompt: v })
  }
  const [busy, setBusy] = React.useState(false)

  const [branches, setBranches] = React.useState<{ current: string | null; all: string[] }>({ current: null, all: [] })
  const [hasGh, setHasGh] = React.useState(false)
  const [sets, setSets] = React.useState<EnvSet[]>([])

  React.useEffect(() => {
    if (!open || !isRepo) return
    let live = true
    terminalGitBranches(project.path).then((b) => live && setBranches(b), () => {})
    terminalGhPr(project.path).then((r) => live && setHasGh(r.available), () => {})
    return () => {
      live = false
    }
  }, [open, isRepo, project.path])

  // Vault locked or re-keyed: drop the decrypted sets now, in render, not when the dialog closes.
  const [loadedFor, setLoadedFor] = React.useState(key)
  if (key !== loadedFor) {
    setLoadedFor(key)
    setSets([])
    setEnvName("")
  }

  React.useEffect(() => {
    if (!open || !key) return
    let live = true
    loadEnvSets(key).then((s) => live && setSets(s), (e) => toast.error(errMsg(e)))
    return () => {
      live = false
    }
  }, [open, key])

  const layout: SplitNode | undefined =
    PRESETS.find(([k]) => k === layoutName)?.[1] ?? saved.find((w) => w.name === layoutName)?.layout
  const form: TaskForm = {
    name,
    where,
    base: where === "newBranch" ? base : undefined,
    branch: where === "existingBranch" ? branch : undefined,
    pr: where === "pr" ? Number(pr) || undefined : undefined,
    agent: agent || undefined,
    envName: envName || undefined,
    prompt,
    setup: hooks?.setup,
  }
  const ready = taskReady(form) && !busy
  const setupRuns = where !== "folder" && !!hooks?.setup

  const create = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready) return
    guarded(() => void launch(), setupRuns)
  }

  const launch = async () => {
    setBusy(true)
    try {
      const set = envName ? sets.find((s) => envSetName(s) === envName) : undefined
      if (envName && !set) throw new Error(t("envSetMissing", { name: envName }))
      let env: Record<string, string> = {}
      if (set) {
        const resolved = toPaneEnv(set.variables)
        if (resolved.skipped.length) toast.warning(t("envSkipped", { names: resolved.skipped.join(", ") }))
        env = resolved.env
      }
      const port = await terminalFreePort().catch(() => undefined)
      const paneCount = layout ? leafIds(layout).length : 1
      const plan = planTask({ ...form, env, port, paneCount })
      const worktree = plan.worktree ? await terminalWorktreeAdd(project.path, plan.name, plan.worktree) : undefined
      // The set's values are masked in the pane's output; the prompt and port are not secret.
      const { mask, tooShort, tooLong, tooMany } = maskEntries(env, { all: false })
      const names = [...tooShort, ...tooLong, ...tooMany]
      if (names.length) toast.warning(t("secretsNotMasked", { names: names.join(", ") }))
      S().newTab(project.id, plan.name, {
        layout,
        worktree,
        task: plan.task,
        panes: plan.panes.map((p) => ({ ...p, mask })),
      })
      drafts.delete(project.id)
      if (agent) useTerminalStore.getState().setPrefs({ lastAgent: agent })
      setNameState("")
      setPromptState("")
      onOpenChange(false)
    } catch (err) {
      toast.error(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  const places = WHERE.filter(([k]) => (k === "folder" ? true : isRepo && (k !== "pr" || hasGh)))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("taskTitle")}</DialogTitle>
          <DialogDescription>{t("taskBody")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={create} className="grid max-h-[70vh] gap-3 overflow-y-auto">
          <div className="grid gap-1.5">
            <Label htmlFor="task-name">{t("taskName")}</Label>
            <Input id="task-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("taskNamePlaceholder")} />
            {where !== "folder" && name.trim() && (
              <p className="font-mono text-[11px] text-muted-foreground">{slug(name)}</p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="task-where">{t("taskWhere")}</Label>
            <Select value={where} onValueChange={(v) => setWhere(v as TaskForm["where"])}>
              <SelectTrigger id="task-where"><SelectValue /></SelectTrigger>
              <SelectContent>
                {places.map(([k, label]) => (
                  <SelectItem key={k} value={k}>{t(label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {where === "newBranch" && (
            <div className="grid gap-1.5">
              <Label htmlFor="task-base">{t("taskBase")}</Label>
              <Select value={base || NONE} onValueChange={(v) => setBase(v === NONE ? "" : v)}>
                <SelectTrigger id="task-base"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("taskBaseCurrent", { branch: branches.current ?? "HEAD" })}</SelectItem>
                  {branches.all.map((b) => (
                    <SelectItem key={b} value={b} className="font-mono">{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {where === "existingBranch" && (
            <div className="grid gap-1.5">
              <Label htmlFor="task-branch">{t("taskBranch")}</Label>
              <Select value={branch} onValueChange={setBranch}>
                <SelectTrigger id="task-branch"><SelectValue placeholder={t("taskBranchPick")} /></SelectTrigger>
                <SelectContent>
                  {branches.all.map((b) => (
                    <SelectItem key={b} value={b} className="font-mono">{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {where === "pr" && (
            <div className="grid gap-1.5">
              <Label htmlFor="task-pr">{t("taskPr")}</Label>
              <Input id="task-pr" inputMode="numeric" value={pr} onChange={(e) => setPr(e.target.value.replace(/\D/g, ""))} placeholder="1234" />
            </div>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="task-agent">{t("taskAgent")}</Label>
            <Select value={agent || NONE} onValueChange={(v) => setAgent(v === NONE ? "" : v)}>
              <SelectTrigger id="task-agent"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("taskNone")}</SelectItem>
                {agents.map(({ cmd, id }) => (
                  <SelectItem key={cmd} value={cmd}>{agentName(id)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="task-env">{t("taskEnv")}</Label>
            {!key ? (
              <div className="flex items-center gap-2">
                <p className="text-[12px] text-muted-foreground">{t("envLocked")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => useMasterKeyStore.getState().openVaultGate()}>
                  {t("unlockVault")}
                </Button>
              </div>
            ) : (
              <Select value={envName || NONE} onValueChange={(v) => setEnvName(v === NONE ? "" : v)}>
                <SelectTrigger id="task-env"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("taskNone")}</SelectItem>
                  {sets.map((s, i) => (
                    <SelectItem key={i} value={envSetName(s)}>{envSetName(s)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="task-layout">{t("taskLayout")}</Label>
            <Select value={layoutName} onValueChange={setLayoutName}>
              <SelectTrigger id="task-layout"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PRESETS.map(([k]) => (
                  <SelectItem key={k} value={k}>{t(k)}</SelectItem>
                ))}
                {saved.map((w, i) => (
                  <SelectItem key={`saved-${i}`} value={w.name}>{w.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="task-prompt">{t("taskPrompt")}</Label>
            <Textarea
              id="task-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("taskPromptPlaceholder")}
            />
            <p className="text-[11px] text-muted-foreground">{t("taskEnvHint")}</p>
          </div>

          {setupRuns && (
            <p className="text-[11px] text-muted-foreground">
              {t("taskSetupHint")} <code className="font-mono break-all">{hooks!.setup}</code>
            </p>
          )}

          <Button type="submit" size="sm" disabled={!ready} className="justify-self-end">{t("createTask")}</Button>
        </form>
      </DialogContent>
      {trustDialog}
    </Dialog>
  )
}
