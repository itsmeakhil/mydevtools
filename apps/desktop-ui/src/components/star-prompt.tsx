"use client"

import { useState } from "react"
import { useTranslations } from "use-intl"
import { IconBrandGithub, IconStar } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { openExternal } from "@/lib/desktop/external-links"

const SEEN_KEY = "star-prompt-seen"
export const REPO_URL = "https://github.com/itsmeakhil/mydevtools"

/** Asks once for a GitHub star. Any way of closing it counts as the answer. */
export function StarPrompt() {
  const t = useTranslations("StarPrompt")
  const [open, setOpen] = useState(() => window.localStorage.getItem(SEEN_KEY) === null)

  // Marked on close, not on mount: StrictMode's double mount would hide it otherwise.
  const close = () => {
    window.localStorage.setItem(SEEN_KEY, "1")
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <IconBrandGithub className="mb-1 h-7 w-7 text-muted-foreground" aria-hidden />
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("body")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t("later")}
          </Button>
          <Button
            onClick={() => {
              void openExternal(REPO_URL).catch((e) => console.error("open link failed", e))
              close()
            }}
          >
            <IconStar className="mr-2 h-4 w-4" />
            {t("star")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
