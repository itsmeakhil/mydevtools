"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import { IconGitBranch } from "@tabler/icons-react"
import { usePaletteActions, type PaletteActionGroup } from "@/lib/palette-actions"
import { openTaskSheet } from "@/lib/terminal/task-open"
import { useTabStore } from "@/store/tab-store"
import { useRouter } from "@/lib/nav"

const TOOL_PATH = "/app/workspaces"

/**
 * One ⌘K action that works from any tool: it opens Workspaces, then its new-task
 * sheet. Mounted for the whole app, so starting a task never means finding the
 * tool first.
 */
export function NewTaskAction() {
  const t = useTranslations("Workspaces")
  const router = useRouter()
  const group = React.useMemo(
    (): PaletteActionGroup => ({
      heading: t("title"),
      actions: [
        {
          id: "new-task",
          title: t("taskTitle"),
          Icon: IconGitBranch,
          run: () => {
            useTabStore.getState().openTab(TOOL_PATH)
            router.push(TOOL_PATH)
            openTaskSheet()
          },
        },
      ],
    }),
    [t, router],
  )
  usePaletteActions("new-task", group)
  return null
}
