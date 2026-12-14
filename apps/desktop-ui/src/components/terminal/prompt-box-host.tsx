"use client"

import * as React from "react"
import { onOpenPromptBox, type PromptRequest } from "@/lib/terminal/prompt-open"
import { PromptDialog } from "./prompt-dialog"

/**
 * The app's one prompt box, mounted beside the rest of the shell so any tool can open
 * it. Each opening remounts the dialog (`key`), which is how prefilled text becomes
 * the textarea's initial value without an effect writing over what the user typed.
 * An unsent draft outlives the dialog: Esc or a click outside must not throw away a
 * long prompt, so the next opening starts from it unless a tool brought its own text.
 */
export function PromptBoxHost() {
  const [open, setOpen] = React.useState<{ seq: number; req: PromptRequest; text: string } | null>(null)
  const seq = React.useRef(0)
  const draft = React.useRef("")

  React.useEffect(
    () =>
      onOpenPromptBox((req) => {
        seq.current += 1
        setOpen({ seq: seq.current, req, text: req.text ?? draft.current })
      }),
    [],
  )

  if (!open) return null
  return (
    <PromptDialog
      key={open.seq}
      open
      onOpenChange={(o) => !o && setOpen(null)}
      paneId={open.req.paneId}
      initialText={open.text}
      onDraftChange={(text) => (draft.current = text)}
    />
  )
}
