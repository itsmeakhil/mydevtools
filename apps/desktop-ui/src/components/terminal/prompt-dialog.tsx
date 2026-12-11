"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTerminalStore } from "@/store/terminal-store"
import { tabLeafIds } from "@/lib/terminal/layout"
import { submitToPane } from "@/lib/terminal/pane-input"
import { cancelPrompt, queuePrompt, queuedFor, onQueueChange, sendable } from "@/lib/terminal/prompt-queue"
import { activeMention, replaceMention } from "@/lib/terminal/mentions"
import { MentionList, useMentionSuggestions, type Suggestion } from "./prompt-mentions"
import { terminalLabel } from "./terminal-sidebar"

/**
 * Write a prompt for an agent and send it, without clicking into its pane. A pane
 * mid-turn is not interrupted: the text is held and goes out when the turn ends.
 *
 * Only panes running an agent are offered. A shell would read the text as a command,
 * and a prompt sent to a shell is a command nobody reviewed.
 */
export function PromptDialog({
  open, onOpenChange, paneId, initialText, onDraftChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  /** Pane to start on; the focused agent pane when absent. */
  paneId?: string
  /** Text to start from, when a tool built a question for the user to check and send. */
  initialText?: string
  /** Every edit of the text, and "" once it is sent, so a closed box can reopen with the draft. */
  onDraftChange?: (text: string) => void
}) {
  const t = useTranslations("Workspaces")
  const projects = useTerminalStore((s) => s.projects)
  const agents = useTerminalStore((s) => s.agents)
  const statuses = useTerminalStore((s) => s.statuses)
  const titles = useTerminalStore((s) => s.titles)
  const focused = useTerminalStore((s) => s.focusedTerminalId)

  const targets = React.useMemo(
    () =>
      projects.flatMap((p) =>
        p.tabs.flatMap((tab) =>
          tabLeafIds(tab)
            .filter((id) => agents[id])
            .map((id) => ({
              id,
              agent: agents[id],
              label: `${p.name} · ${terminalLabel(tab, id, titles)}`,
              projectId: p.id,
              // A task tab works in its own worktree; its files are the ones to offer.
              path: tab.worktree?.path ?? p.path,
              connections: p.agentTools?.data ?? [],
            })),
        ),
      ),
    [projects, agents, titles],
  )

  // What the user picked, if anything; the target itself is derived, so a pane that
  // closes while the box is open falls back rather than leaving a dead selection.
  const [picked, setPicked] = React.useState("")
  const [text, setTextState] = React.useState(initialText ?? "")
  const setText = (v: string) => {
    setTextState(v)
    onDraftChange?.(v)
  }
  // Re-render when the queue changes, so "waiting" turns back into "send" once it goes out.
  const [, bump] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => onQueueChange(bump), [])

  // With nothing picked: the pane asked for, else the focused agent, else the first.
  const preferred = paneId ?? (focused && agents[focused] ? focused : targets[0]?.id) ?? ""
  const target = targets.some((x) => x.id === picked) ? picked : preferred
  // Closing forgets the pick, so the next opening starts from the caller's pane again.
  const setOpen = (o: boolean) => {
    if (!o) setPicked("")
    onOpenChange(o)
  }

  const chosen = targets.find((x) => x.id === target)
  const ready = chosen ? sendable(statuses[chosen.id]) : false
  const waiting = chosen ? queuedFor(chosen.id) : undefined

  // The `@…` the caret is in, if any. Caret state rather than a ref read, so the list
  // follows the arrow keys as well as typing.
  const [caret, setCaret] = React.useState(0)
  const box = React.useRef<HTMLTextAreaElement>(null)
  const mention = activeMention(text, caret)
  const suggestions = useMentionSuggestions({
    active: mention !== null,
    query: mention?.query ?? "",
    projectId: chosen?.projectId ?? "",
    projectPath: chosen?.path ?? "",
    paneId: chosen?.id ?? "",
    connections: chosen?.connections ?? [],
  })

  const pick = async (s: Suggestion) => {
    if (!mention) return
    const insert = await s.insert()
    const next = replaceMention(text, mention, insert)
    setText(next.text)
    setCaret(next.caret)
    // A folder leaves the mention open so the next segment can be typed.
    box.current?.focus()
    requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret))
  }

  const track = (e: React.SyntheticEvent<HTMLTextAreaElement>) => setCaret(e.currentTarget.selectionStart ?? 0)

  // The highlighted suggestion; back to the first whenever the query changes.
  const listId = React.useId()
  const [sel, setSel] = React.useState({ q: "", i: 0 })
  const q = mention?.query ?? ""
  const activeIndex = sel.q === q ? Math.min(sel.i, Math.max(0, suggestions.length - 1)) : 0
  const listOpen = !!mention && suggestions.length > 0

  const send = async () => {
    if (!chosen || !text.trim()) return
    if (ready) {
      try {
        await submitToPane(chosen.id, text)
      } catch (e) {
        // The text stays in the box and the box stays open, so nothing typed is lost.
        toast.error(e instanceof Error ? e.message : String(e))
        return
      }
    } else {
      queuePrompt(chosen.id, text)
      toast.success(t("promptQueued"))
    }
    setText("")
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("promptTitle")}</DialogTitle>
          <DialogDescription>{t("promptHint")}</DialogDescription>
        </DialogHeader>
        {targets.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("promptNoAgents")}</p>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="prompt-target" className="text-[13px]">{t("promptTarget")}</Label>
              <Select value={target} onValueChange={setPicked}>
                <SelectTrigger id="prompt-target" className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {targets.map((x) => (
                    <SelectItem key={x.id} value={x.id} className="text-[13px]">
                      {x.label} · {x.agent}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Textarea
              autoFocus
              ref={box}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setCaret(e.target.selectionStart ?? 0)
              }}
              onSelect={track}
              onClick={track}
              aria-label={t("promptTitle")}
              role="combobox"
              aria-expanded={listOpen}
              aria-controls={listOpen ? `${listId}-list` : undefined}
              aria-activedescendant={listOpen ? `${listId}-${activeIndex}` : undefined}
              placeholder={t("promptPlaceholder")}
              rows={6}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void send()
                  return
                }
                if (!listOpen) return
                // ↑/↓ walk the list; Enter or Tab (the way a shell completes a path) takes the highlighted row.
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  const n = suggestions.length
                  setSel({ q, i: (activeIndex + (e.key === "ArrowDown" ? 1 : n - 1)) % n })
                } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                  e.preventDefault()
                  void pick(suggestions[activeIndex])
                }
              }}
              className="text-[13px]"
            />
            {mention ? (
              <MentionList items={suggestions} onPick={(s) => void pick(s)} active={activeIndex} idPrefix={listId} />
            ) : (
              <p className="text-[12px] text-muted-foreground">{t("mentionHint")}</p>
            )}
            {waiting !== undefined && (
              <p className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                {t("promptWaiting")}
                <Button type="button" variant="ghost" size="sm" onClick={() => chosen && cancelPrompt(chosen.id)}>
                  {t("promptCancelQueued")}
                </Button>
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" onClick={() => void send()} disabled={!chosen || !text.trim()}>
            {ready ? t("promptSend") : t("promptSendWhenIdle")}
            <kbd className="ml-2 font-sans text-[11px] opacity-70">⌘↵</kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
