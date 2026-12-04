"use client"

import * as React from "react"
import { projectView, useTerminalStore, type TerminalProject } from "@/store/terminal-store"
import { TrustDialog } from "@/components/terminal/trust-dialog"
import type { ProjectConfigV1 } from "@/lib/terminal/project-config"

const S = () => useTerminalStore.getState()

/**
 * Running something that came out of the repo file: nothing runs until the user
 * has trusted that file's exact text.
 *
 * `guarded(run)` runs straight away when the project's commands are the user's
 * own, or when the file is already trusted; otherwise it shows the trust dialog
 * and runs only after they agree, and only if the file has not changed since.
 * Render `dialog` somewhere in the component that uses this.
 */
export function useFileRunGuard(project: TerminalProject) {
  const [pending, setPending] = React.useState<{ text: string; config: ProjectConfigV1; run: () => void } | null>(null)
  const files = useTerminalStore((s) => s.projectFiles)
  const fromFile = projectView(project, files).fromFile
  const renderedText = files[project.id]?.text

  const guarded = (run: () => void, needed = true) => {
    if (!fromFile || !needed) return run()
    const f = S().projectFiles[project.id]
    // The file changed or went away since this rendered: run nothing from the old one.
    if (!f || f.text !== renderedText) return
    if (S().fileRunAllowed(project.id)) return run()
    setPending({ text: f.text, config: f.config, run })
  }

  const dialog = pending && files[project.id]?.text === pending.text && (
    <TrustDialog
      path={`${project.path}/.mydevtools/terminal.json`}
      config={pending.config}
      onCancel={() => setPending(null)}
      onTrust={async () => {
        const { text, run } = pending
        setPending(null)
        const trusted = await S().trustProjectFile(project.id, text)
        if (trusted && S().projectFiles[project.id]?.text === text && S().fileRunAllowed(project.id)) run()
      }}
    />
  )

  return { guarded, dialog }
}
