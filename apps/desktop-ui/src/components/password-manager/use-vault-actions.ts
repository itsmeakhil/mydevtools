"use client"

import { useCallback, useMemo } from "react"
import { toast } from "sonner"
import { useTranslations } from "use-intl"
import { usePasswordStore, type PasswordEntry } from "@/store/password-store"
import { useCipherKey } from "./encryption-context"
import { encryptData } from "@/lib/encryption"
import { createPasswordEntry, deletePasswordEntry, updatePasswordEntry } from "@/lib/password-manager-api"
import { applyEdit, encryptedPayload, type PasswordFields } from "@/lib/password-entry"

/**
 * Every write to the vault goes through here, so every write encrypts the whole
 * entry (favourite, history, password date included) with the right key.
 * Each call reports its own failure; callers only see whether it worked.
 */
export function useVaultActions() {
    const tForm = useTranslations("PasswordManager.form")
    const tToast = useTranslations("PasswordManager.toasts")
    const cipherKey = useCipherKey()

    const insert = useCallback(async (entry: PasswordEntry): Promise<PasswordEntry> => {
        if (!cipherKey) throw new Error("vault locked")
        const { encrypted, iv } = await encryptData(cipherKey, encryptedPayload(entry))
        const created = await createPasswordEntry({
            encryptedData: encrypted, iv, createdAt: entry.createdAt, updatedAt: entry.updatedAt,
        })
        const saved = { ...entry, id: created.id }
        usePasswordStore.getState().addPassword(saved)
        return saved
    }, [cipherKey])

    const save = useCallback(async (next: PasswordEntry): Promise<boolean> => {
        try {
            if (!cipherKey) throw new Error("vault locked")
            const { encrypted, iv } = await encryptData(cipherKey, encryptedPayload(next))
            await updatePasswordEntry(next.id, { encryptedData: encrypted, iv, updatedAt: next.updatedAt })
            usePasswordStore.getState().updatePassword(next)
            return true
        } catch (error) {
            console.error("Failed to update password:", error)
            toast.error(tForm("toastUpdateFailed"))
            return false
        }
    }, [cipherKey, tForm])

    const create = useCallback(async (fields: PasswordFields): Promise<PasswordEntry | null> => {
        const now = Date.now()
        try {
            const saved = await insert({
                id: "", ...fields, passwordChangedAt: now, history: [], createdAt: now, updatedAt: now,
            })
            toast.success(tForm("toastSaved"))
            return saved
        } catch (error) {
            console.error("Failed to add password:", error)
            toast.error(tForm("toastSaveFailed"))
            return null
        }
    }, [insert, tForm])

    const update = useCallback(
        (prev: PasswordEntry, fields: PasswordFields) => save(applyEdit(prev, fields, Date.now())),
        [save],
    )

    // Not an edit of the entry's content, so `updatedAt` stays put.
    const toggleFavorite = useCallback(
        (entry: PasswordEntry) => save({ ...entry, favorite: !entry.favorite }),
        [save],
    )

    const remove = useCallback(async (entry: PasswordEntry): Promise<boolean> => {
        try {
            await deletePasswordEntry(entry.id)
        } catch (error) {
            console.error("Error deleting password:", error)
            toast.error(tToast("deleteFailed"))
            return false
        }
        usePasswordStore.getState().deletePassword(entry.id)
        toast.success(tToast("passwordDeleted"), {
            description: entry.service,
            action: {
                label: tToast("undo"),
                // Comes back under a new id, with its dates and history intact.
                onClick: () => void insert(entry).catch(() => toast.error(tToast("restoreFailed"))),
            },
        })
        return true
    }, [insert, tToast])

    return useMemo(
        () => ({ create, update, save, toggleFavorite, remove, insert, ready: !!cipherKey }),
        [create, update, save, toggleFavorite, remove, insert, cipherKey],
    )
}
