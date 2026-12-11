"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Button } from "@/components/ui/button"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { Plus } from "lucide-react"
import type { PasswordEntry } from "@/store/password-store"
import { useActiveToolPermissions } from "@/lib/workspace-rbac"
import { EMPTY_FIELDS } from "@/lib/password-entry"
import { PasswordForm } from "./password-form"
import { useVaultActions } from "./use-vault-actions"
import { useTranslations } from "use-intl"

interface AddPasswordDialogProps {
    children?: React.ReactNode
    /** Controlled: open from a shortcut. Leave out to let the trigger open it. */
    open?: boolean
    onOpenChange?: (open: boolean) => void
    onCreated?: (entry: PasswordEntry) => void
}

export function AddPasswordDialog({ children, open: openProp, onOpenChange, onCreated }: AddPasswordDialogProps) {
    const t = useTranslations("PasswordManager.form")
    const { create } = useVaultActions()
    const { canWrite } = useActiveToolPermissions()
    const isMobile = useIsMobile()
    const [openState, setOpenState] = useState(false)
    const open = openProp ?? openState
    const setOpen = onOpenChange ?? setOpenState
    if (!canWrite) return null

    const form = (
        <PasswordForm
            initial={EMPTY_FIELDS}
            mode="add"
            idPrefix="add"
            autoFocus={!isMobile}
            wideSubmit={isMobile}
            onCancel={isMobile ? undefined : () => setOpen(false)}
            onSubmit={async (fields) => {
                const saved = await create(fields)
                if (!saved) return false
                setOpen(false)
                onCreated?.(saved)
                return true
            }}
        />
    )
    // A controlled dialog opened from a shortcut has no trigger of its own.
    const trigger = openProp === undefined

    if (isMobile) {
        return (
            <Drawer open={open} onOpenChange={setOpen}>
                {trigger && (
                    <DrawerTrigger asChild>
                        {children ?? (
                            <Button className="fixed bottom-20 right-4 h-14 w-14 rounded-full shadow-elev-3 z-50 p-0" size="icon">
                                <Plus className="h-7 w-7" />
                                <span className="sr-only">{t("addPasswordSrOnly")}</span>
                            </Button>
                        )}
                    </DrawerTrigger>
                )}
                <DrawerContent className="max-h-[95vh]">
                    <div className="flex flex-col h-full max-h-[95vh]">
                        <DrawerHeader className="shrink-0 border-b border-border pb-4">
                            <DrawerTitle className="text-[17px]">{t("addTitle")}</DrawerTitle>
                        </DrawerHeader>
                        <div className="flex-1 overflow-y-auto px-4 pb-8">{form}</div>
                    </div>
                </DrawerContent>
            </Drawer>
        )
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {trigger && (
                <DialogTrigger asChild>
                    {children ?? (
                        <Button>
                            <Plus className="mr-2 h-4 w-4" /> {t("triggerAdd")}
                        </Button>
                    )}
                </DialogTrigger>
            )}
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>{t("addTitle")}</DialogTitle>
                </DialogHeader>
                {form}
            </DialogContent>
        </Dialog>
    )
}
