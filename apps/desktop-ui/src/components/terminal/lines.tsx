"use client"

import { useTranslations } from "use-intl"

/** `+12` / `−3`, hidden when zero so a rename or a binary file stays quiet. */
export function Lines({ added, deleted }: { added: number; deleted: number }) {
  const t = useTranslations("Workspaces")
  if (!added && !deleted) return null
  return (
    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
      {added > 0 && (
        <span className="text-success" aria-label={t("linesAdded", { count: added })}>
          +{added}
        </span>
      )}
      {deleted > 0 && (
        <span className="text-destructive" aria-label={t("linesDeleted", { count: deleted })}>
          −{deleted}
        </span>
      )}
    </span>
  )
}
