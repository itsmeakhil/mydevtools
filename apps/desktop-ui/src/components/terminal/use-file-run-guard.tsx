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
export function useFileRunGuard(project: TerminalProject | undefined) {
  const [pending, setPending] = React.useState<{ text: string; config: ProjectConfigV1; run: () => void } | null>(null)
  const files = useTerminalStore((s) => s.projectFiles)
  const fromFile = !!project && projectView(project, files).fromFile
  const renderedText = project && files[project.id]?.text
  const projectId = project?.id

  const guarded = React.useCallback(
    (run: () => void, needed = true) => {
      if (!projectId) return
      if (!fromFile || !needed) return run()
      const f = S().projectFiles[projectId]
      // The file changed or went away since this rendered: run nothing from the old one.
      if (!f || f.text !== renderedText) return
      if (S().fileRunAllowed(projectId)) return run()
      setPending({ text: f.text, config: f.config, run })
    },
    [projectId, fromFile, renderedText],
  )

  const dialog = project && pending && files[project.id]?.text === pending.text && (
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
