"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { promptTitle } from "@/lib/terminal/agent-facts"
import { tabLeafIds } from "@/lib/terminal/layout"
import { useTerminalStore } from "@/store/terminal-store"

const S = () => useTerminalStore.getState()
/** A heartbeat is a nudge for the next while, not a cron job: a day is the most it can last. */
const MAX_HOURS = 24

/**
 * "Repeat a prompt…": send the same prompt to this pane every few minutes, until a time
 * you set. A beat where the agent is mid-turn is skipped, and the whole thing ends when
 * the pane closes — nothing survives that pane.
 */
export function HeartbeatDialog({ paneId, open, onOpenChange }: {
  paneId: string
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const t = useTranslations("Workspaces")
  const projectId = useTerminalStore(
    (s) => s.projects.find((p) => p.tabs.some((tab) => tabLeafIds(tab).includes(paneId)))?.id,
  )
  const [prompt, setPrompt] = React.useState("")
  const [every, setEvery] = React.useState("15")
  const [hours, setHours] = React.useState("2")

  const minutes = Math.max(1, Math.floor(Number(every) || 0))
  const span = Math.min(MAX_HOURS, Math.max(1, Math.floor(Number(hours) || 0)))
  const ready = !!prompt.trim() && !!projectId && minutes > 0

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready || !projectId) return
    const text = prompt.trim()
    S().addSchedule({
      projectId,
      name: promptTitle(text, 32),
      command: text,
      at: "",
      every: minutes,
      pane: paneId,
      prompt: text,
      until: Date.now() + span * 3_600_000,
    })
    setPrompt("")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("repeatPrompt")}</DialogTitle>
          <DialogDescription>{t("repeatPromptBody")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={add} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="beat-prompt">{t("promptTitle")}</Label>
            <Textarea
              id="beat-prompt"
              rows={3}
              autoFocus
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("promptPlaceholder")}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="beat-every">{t("scheduleEvery")}</Label>
              <Input
                id="beat-every"
                inputMode="numeric"
                value={every}
                onChange={(e) => setEvery(e.target.value.replace(/\D/g, ""))}
                className="tabular-nums"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="beat-until">{t("repeatUntil")}</Label>
              <Input
                id="beat-until"
                inputMode="numeric"
                value={hours}
                onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))}
                className="tabular-nums"
              />
            </div>
          </div>
          <Button type="submit" size="sm" disabled={!ready} className="justify-self-end">{t("addCommand")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
