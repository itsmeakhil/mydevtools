"use client"

import * as React from "react"
import { useLocale, useTranslations } from "use-intl"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { terminalInstallSkills, terminalMcpConfig } from "@/lib/desktop/terminal-bridge"
import { useConfirm } from "@/components/confirm-dialog"
import { SKILL_DIRS } from "@/lib/terminal/skills"
import { apiRequestRaw } from "@/lib/backend-api"
import { SQL_SOURCES } from "@/lib/agent-tools/data"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTerminalStore } from "@/store/terminal-store"
import { editorLabel, FILE_EDITORS, FONT_SIZE, LINE_HEIGHTS, SCROLLBACK_SIZES, type CursorStyle, type Editor, type TerminalPrefs } from "@/lib/terminal/util"

function Row({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="text-[13px]">{label}</Label>
        {hint && <p className="text-[12px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Toggle({ id, label, hint, k }: { id: string; label: string; hint?: string; k: keyof TerminalPrefs }) {
  const on = useTerminalStore((s) => s.prefs[k] as boolean)
  return (
    <Row label={label} htmlFor={id} hint={hint}>
      <Switch id={id} checked={on} onCheckedChange={(v) => useTerminalStore.getState().setPrefs({ [k]: v })} />
    </Row>
  )
}

/**
 * Which of the user's SQL connections this project's agents may read. One switch
 * per connection, because "the agent can read a database" is not a decision that
 * generalises: rows from a connection turned on here leave the device.
 *
 * Names and engines are stored unencrypted, so the list needs no vault; the config
 * is only decrypted when a tool actually runs.
 */
function DataConnections({ projectId, allowed }: { projectId: string; allowed: string[] }) {
  const t = useTranslations("Workspaces")
  const [rows, setRows] = React.useState<{ id: string; name: string; sourceId: string }[] | null>(null)

  React.useEffect(() => {
    apiRequestRaw<{ id: string; name: string; sourceId: string }[]>("GET", "/api/v1/data-explorer/connections").then(
      ({ data }) =>
        setRows(
          (data ?? []).filter(
            (c) => c && typeof c.id === "string" && (SQL_SOURCES as readonly string[]).includes(c.sourceId),
          ),
        ),
      () => setRows([]),
    )
  }, [])

  const toggle = (id: string, on: boolean) => {
    const next = on ? [...new Set([...allowed, id])] : allowed.filter((c) => c !== id)
    const project = useTerminalStore.getState().projects.find((p) => p.id === projectId)
    useTerminalStore.getState().setAgentTools(projectId, { ...project?.agentTools, data: next })
  }

  if (!rows) return null
  return (
    <>
      <h4 className="pt-1 text-[11px] font-semibold text-muted-foreground">{t("agentToolData")}</h4>
      <p className="text-[12px] text-muted-foreground">{t("agentToolDataHint")}</p>
      {rows.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">{t("agentToolDataNone")}</p>
      ) : (
        rows.map((c) => (
          <Row key={c.id} label={c.name} htmlFor={`term-tool-db-${c.id}`} hint={c.sourceId}>
            <Switch
              id={`term-tool-db-${c.id}`}
              checked={allowed.includes(c.id)}
              onCheckedChange={(v) => toggle(c.id, v)}
            />
          </Row>
        ))
      )}
    </>
  )
}

/** Appearance and notification settings shared by every pane. */
export function TerminalSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("Workspaces")
  const locale = useLocale()
  const prefs = useTerminalStore((s) => s.prefs)
  const fontSize = useTerminalStore((s) => s.fontSize)
  const optionAsMeta = useTerminalStore((s) => s.optionAsMeta)
  const project = useTerminalStore((s) => s.projects.find((p) => p.id === s.activeProjectId) ?? s.projects[0])
  const st = useTerminalStore.getState
  const num = (n: number) => new Intl.NumberFormat(locale).format(n)
  // Font name commits on blur/Enter so every keystroke doesn't re-render all panes, and on
  // close: Esc or ✕ unmounts the field without a blur, which used to drop the typed name.
  const [font, setFont] = React.useState(prefs.fontFamily)
  const commitFont = () => font !== st().prefs.fontFamily && st().setPrefs({ fontFamily: font })
  const setOpen = (o: boolean) => {
    if (!o) commitFont()
    onOpenChange(o)
  }
  const { confirm, dialog: confirmDialog } = useConfirm()

  // Writing into someone's repo, so the exact paths are on screen before anything is written.
  const installSkills = async (path: string) => {
    const where = `${path}/.claude/skills/{${SKILL_DIRS.join(", ")}}/SKILL.md`
    const ok = await confirm({
      title: t("installSkills"),
      description: `${t("installSkillsBody")} ${where}`,
      confirmLabel: t("installSkills"),
      cancelLabel: t("cancel"),
    })
    if (!ok) return
    try {
      const written = await terminalInstallSkills(path)
      toast.success(t("installedSkills", { count: written.length }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings")}</DialogTitle>
        </DialogHeader>
        <section className="grid gap-3">
          <h3 className="text-[11px] font-semibold text-muted-foreground">{t("settingsAppearance")}</h3>
          <Row label={t("fontFamily")} htmlFor="term-font" hint={t("fontFamilyHint")}>
            <Input
              id="term-font"
              value={font}
              onChange={(e) => setFont(e.target.value)}
              onBlur={commitFont}
              onKeyDown={(e) => e.key === "Enter" && commitFont()}
              placeholder="SF Mono"
              className="h-8 w-40 font-mono text-[13px]"
            />
          </Row>
          <Row label={t("fontSize")} htmlFor="term-size">
            <Select value={String(fontSize)} onValueChange={(v) => st().setFontSize(Number(v))}>
              <SelectTrigger id="term-size" className="h-8 w-24"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from({ length: FONT_SIZE.max - FONT_SIZE.min + 1 }, (_, i) => FONT_SIZE.min + i).map((n) => (
                  <SelectItem key={n} value={String(n)}>{num(n)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row label={t("lineHeight")} htmlFor="term-lh">
            <Select value={String(prefs.lineHeight)} onValueChange={(v) => st().setPrefs({ lineHeight: Number(v) })}>
              <SelectTrigger id="term-lh" className="h-8 w-24"><SelectValue /></SelectTrigger>
              <SelectContent>
                {LINE_HEIGHTS.map((n) => <SelectItem key={n} value={String(n)}>{num(n)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
          <Row label={t("cursorStyle")} htmlFor="term-cursor">
            <Select value={prefs.cursorStyle} onValueChange={(v) => st().setPrefs({ cursorStyle: v as CursorStyle })}>
              <SelectTrigger id="term-cursor" className="h-8 w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="block">{t("cursorBlock")}</SelectItem>
                <SelectItem value="bar">{t("cursorBar")}</SelectItem>
                <SelectItem value="underline">{t("cursorUnderline")}</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Toggle id="term-blink" k="cursorBlink" label={t("cursorBlink")} />
          <Row label={t("scrollbackLines")} htmlFor="term-sb">
            <Select value={String(prefs.scrollback)} onValueChange={(v) => st().setPrefs({ scrollback: Number(v) })}>
              <SelectTrigger id="term-sb" className="h-8 w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SCROLLBACK_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{num(n)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
          <Toggle id="term-copy" k="copyOnSelect" label={t("copyOnSelect")} />
          <Row label={t("openFilesIn")} htmlFor="term-editor" hint={t("openFilesInHint")}>
            <Select value={prefs.editor} onValueChange={(v) => st().setPrefs({ editor: v as Editor })}>
              <SelectTrigger id="term-editor" className="h-8 w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FILE_EDITORS.map((e) => (
                  <SelectItem key={e} value={e}>{editorLabel(e, t("editorSystem"))}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Toggle id="term-sr" k="screenReader" label={t("screenReader")} hint={t("screenReaderHint")} />
          <Row label={t("optionAsMeta")} htmlFor="term-meta">
            <Switch id="term-meta" checked={optionAsMeta} onCheckedChange={(v) => st().setOptionAsMeta(v)} />
          </Row>
        </section>
        <section className="grid gap-3 border-t border-border pt-3">
          <h3 className="text-[11px] font-semibold text-muted-foreground">{t("settingsNotifications")}</h3>
          <Toggle id="term-nb" k="notifyBlocked" label={t("notifyBlocked")} />
          <Toggle id="term-nd" k="notifyDone" label={t("notifyDone")} />
          <Toggle id="term-ns" k="notifySound" label={t("notifySound")} />
        </section>
        {project && (
          <section className="grid gap-3 border-t border-border pt-3">
            <h3 className="text-[11px] font-semibold text-muted-foreground">{project.name}</h3>
            <Row label={t("runChecksOnDone")} htmlFor="term-checks-done" hint={t("runChecksOnDoneHint")}>
              <Switch
                id="term-checks-done"
                checked={project.runChecksOnDone === true}
                onCheckedChange={(v) => st().setRunChecksOnDone(project.id, v)}
              />
            </Row>
            <Row label={t("agentsCanSpawn")} htmlFor="term-spawn" hint={t("agentsCanSpawnHint")}>
              <Switch
                id="term-spawn"
                checked={project.agentsCanSpawn === true}
                onCheckedChange={(v) => st().setAgentsCanSpawn(project.id, v)}
              />
            </Row>
            <Row label={t("agentToolTasks")} htmlFor="term-tool-tasks" hint={t("agentToolsHint")}>
              <Switch
                id="term-tool-tasks"
                checked={project.agentTools?.tasks === true}
                onCheckedChange={(v) => st().setAgentTools(project.id, { ...project.agentTools, tasks: v })}
              />
            </Row>
            <Row label={t("agentToolNotes")} htmlFor="term-tool-notes" hint={t("agentToolNotesHint")}>
              <Switch
                id="term-tool-notes"
                checked={project.agentTools?.notes === true}
                onCheckedChange={(v) => st().setAgentTools(project.id, { ...project.agentTools, notes: v })}
              />
            </Row>
            <Row label={t("agentToolApi")} htmlFor="term-tool-api" hint={t("agentToolApiHint")}>
              <Switch
                id="term-tool-api"
                checked={project.agentTools?.api === true}
                onCheckedChange={(v) => st().setAgentTools(project.id, { ...project.agentTools, api: v })}
              />
            </Row>
            <DataConnections projectId={project.id} allowed={project.agentTools?.data ?? []} />
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() =>
                terminalMcpConfig()
                  .then((json) => navigator.clipboard.writeText(json))
                  .then(
                    () => toast.success(t("copiedMcpConfig")),
                    (e) => toast.error(e instanceof Error ? e.message : String(e)),
                  )
              }
            >
              {t("copyMcpConfig")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              title={`${project.path}/.claude/skills/mdt-*/SKILL.md`}
              onClick={() => void installSkills(project.path)}
            >
              {t("installSkills")}
            </Button>
            <p className="text-[11px] text-muted-foreground">{t("installSkillsHint")}</p>
          </section>
        )}
      </DialogContent>
      {confirmDialog}
    </Dialog>
  )
}
