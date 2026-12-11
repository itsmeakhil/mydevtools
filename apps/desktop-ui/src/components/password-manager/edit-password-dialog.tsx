"use client"

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { useIsMobile } from "@/components/hooks/use-mobile"
import type { PasswordEntry } from "@/store/password-store"
import { toFields } from "@/lib/password-entry"
import { PasswordForm } from "./password-form"
import { useVaultActions } from "./use-vault-actions"
import { useTranslations } from "use-intl"

interface EditPasswordDialogProps {
    entry: PasswordEntry
    open: boolean
    onOpenChange: (open: boolean) => void
}

/** Mobile edit sheet. On desktop the detail panel edits in place. */
export function EditPasswordDialog({ entry, open, onOpenChange }: EditPasswordDialogProps) {
    const t = useTranslations("PasswordManager.form")
    const { update } = useVaultActions()
    const isMobile = useIsMobile()

    const form = (
        <PasswordForm
            // Re-seed when a different entry is opened.
            key={entry.id}
            initial={toFields(entry)}
            mode="edit"
            idPrefix="edit"
            autoFocus={!isMobile}
            wideSubmit={isMobile}
            onCancel={isMobile ? undefined : () => onOpenChange(false)}
            onSubmit={async (fields) => {
                if (await update(entry, fields)) onOpenChange(false)
            }}
        />
    )

    if (isMobile) {
        return (
            <Drawer open={open} onOpenChange={onOpenChange}>
                <DrawerContent>
                    <div className="mx-auto w-full max-w-sm max-h-[90vh] overflow-y-auto">
                        <DrawerHeader>
                            <DrawerTitle>{t("editTitle")}</DrawerTitle>
                        </DrawerHeader>
                        <div className="px-4 pb-4">{form}</div>
                    </div>
                </DrawerContent>
            </Drawer>
        )
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>{t("editTitle")}</DialogTitle>
                </DialogHeader>
                {form}
            </DialogContent>
        </Dialog>
    )
}
