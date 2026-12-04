"use client"

import * as React from "react"
import { onOpenPromptBox, type PromptRequest } from "@/lib/terminal/prompt-open"
import { PromptDialog } from "./prompt-dialog"

/**
 * The app's one prompt box, mounted beside the rest of the shell so any tool can open
 * it. Each opening remounts the dialog (`key`), which is how prefilled text becomes
 * the textarea's initial value without an effect writing over what the user typed.
 */
export function PromptBoxHost() {
  const [open, setOpen] = React.useState<{ seq: number; req: PromptRequest } | null>(null)
  const seq = React.useRef(0)

  React.useEffect(
    () =>
      onOpenPromptBox((req) => {
        seq.current += 1
        setOpen({ seq: seq.current, req })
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
      initialText={open.req.text}
    />
  )
}
