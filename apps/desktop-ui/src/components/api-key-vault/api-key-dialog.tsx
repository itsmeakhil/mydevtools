"use client"

import { useState } from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { Eye, EyeOff, KeyRound } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { useApiKeyVaultStore, type ApiKeyEntry, type ApiKeyEnv } from "@/store/api-key-vault-store"
import { encryptData } from "@/lib/encryption"
import { createApiKeyEntry, updateApiKeyEntry } from "@/lib/api-key-vault-api"
import { checkApiKeyName, vaultReference } from "@/lib/api-key-vault-utils"
import { useCipherKey, cipherKeyErrorMessage } from "@/lib/use-cipher-key"
import { cn } from "@/lib/utils"

type FormState = Pick<ApiKeyEntry, "name" | "apiKey" | "secret" | "env" | "notes">

const ENVS: ApiKeyEnv[] = ["development", "staging", "production"]

function toFormState(entry: ApiKeyEntry | null): FormState {
    return {
        name: entry?.name ?? "",
        apiKey: entry?.apiKey ?? "",
        secret: entry?.secret ?? "",
        env: entry?.env ?? "development",
        notes: entry?.notes ?? "",
    }
}

function SecretInput({
    id,
    value,
    onChange,
    placeholder,
    required,
    showLabel,
    hideLabel,
}: {
    id: string
    value: string
    onChange: (value: string) => void
    placeholder: string
    required?: boolean
    showLabel: string
    hideLabel: string
}) {
    const [shown, setShown] = useState(false)
    return (
        <div className="relative">
            <Input
                id={id}
                type={shown ? "text" : "password"}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                required={required}
                className="font-mono pr-10"
                autoComplete="off"
                spellCheck={false}
            />
            <button
                type="button"
                onClick={() => setShown((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={shown ? hideLabel : showLabel}
                aria-pressed={shown}
            >
                {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
        </div>
    )
}

type ApiKeyDialogProps = {
    /** The entry to edit, or null to add one. */
    entry: ApiKeyEntry | null
    open: boolean
    onOpenChange: (open: boolean) => void
}

/**
 * Add / edit form for one API key. The caller remounts it (via `key`) each time
 * it opens, so the form always starts from `entry` and nothing resets it while
 * the user types.
 */
export function ApiKeyDialog({ entry, open, onOpenChange }: ApiKeyDialogProps) {
    const t = useTranslations("ApiKeys.form")
    const tList = useTranslations("ApiKeys.list")
    const tEnv = useTranslations("ApiKeys.env")
    const tToast = useTranslations("ApiKeys.toasts")
    const encryptionKey = useCipherKey()
    const { entries, addEntry, updateEntry } = useApiKeyVaultStore()
    const isMobile = useIsMobile()

    const [initial] = useState(() => toFormState(entry))
    const [form, setForm] = useState(initial)
    const [saving, setSaving] = useState(false)
    const [confirmDiscard, setConfirmDiscard] = useState(false)

    const patch = (next: Partial<FormState>) => setForm((prev) => ({ ...prev, ...next }))
    const dirty = JSON.stringify(form) !== JSON.stringify(initial)
    const nameProblem = checkApiKeyName(form.name, entries, entry?.id)
    const renamed = !!entry && entry.name.trim() !== "" && form.name.trim() !== entry.name.trim()

    // Esc, the close button, a click outside or a swipe: ask first when there is
    // something to lose. Saving closes through onOpenChange directly.
    const requestOpenChange = (next: boolean) => {
        if (next) return onOpenChange(true)
        if (saving) return
        if (dirty) return setConfirmDiscard(true)
        onOpenChange(false)
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        // Keys and names never carry meaningful outer whitespace; a pasted
        // trailing space would break auth and the {{vault.<name>}} lookup.
        const data: FormState = {
            ...form,
            name: form.name.trim(),
            apiKey: form.apiKey.trim(),
            secret: form.secret.trim(),
        }
        if (!data.name || !data.apiKey) {
            toast.error(tToast("required"))
            return
        }
        if (nameProblem) {
            toast.error(tToast("fixName"))
            return
        }
        if (!encryptionKey) {
            toast.error(cipherKeyErrorMessage())
            return
        }
        setSaving(true)
        try {
            const { encrypted, iv } = await encryptData(encryptionKey, JSON.stringify(data))
            const now = Date.now()
            if (entry) {
                await updateApiKeyEntry(entry.id, { encryptedData: encrypted, iv, updatedAt: now })
                updateEntry({ ...entry, ...data, updatedAt: now })
            } else {
                const created = await createApiKeyEntry({ encryptedData: encrypted, iv, createdAt: now, updatedAt: now })
                addEntry({ id: created.id, ...data, createdAt: now, updatedAt: now })
            }
            toast.success(tToast(entry ? "updated" : "saved"))
            onOpenChange(false)
        } catch (err) {
            console.error("Failed to save API key:", err)
            toast.error(tToast(entry ? "updateFailed" : "saveFailed"))
        } finally {
            setSaving(false)
        }
    }

    const nameMessage =
        nameProblem === "duplicate"
            ? t("nameDuplicate", { reference: vaultReference(form.name) })
            : nameProblem === "braces"
              ? t("nameBraces")
              : null

    const formContent = (
        <form onSubmit={handleSubmit} className="space-y-5 mt-2">
            <div className="space-y-2">
                <Label htmlFor="api-key-name">{t("name")}</Label>
                <Input
                    id="api-key-name"
                    placeholder={t("namePlaceholder")}
                    value={form.name}
                    onChange={(e) => patch({ name: e.target.value })}
                    required
                    autoFocus={!isMobile && !entry}
                    autoComplete="off"
                    aria-invalid={!!nameMessage}
                    aria-describedby={nameMessage || renamed ? "api-key-name-note" : undefined}
                    className={cn(nameMessage && "border-destructive")}
                />
                {nameMessage ? (
                    <p id="api-key-name-note" className="text-[11px] text-destructive">
                        {nameMessage}
                    </p>
                ) : renamed && entry ? (
                    <p id="api-key-name-note" className="text-[11px] text-warning">
                        {t("renameWarning", { reference: vaultReference(entry.name) })}
                    </p>
                ) : null}
            </div>

            <div className="space-y-2">
                <Label htmlFor="api-key-env">{t("environment")}</Label>
                <Select value={form.env} onValueChange={(v) => patch({ env: v as ApiKeyEnv })}>
                    <SelectTrigger id="api-key-env">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {ENVS.map((env) => (
                            <SelectItem key={env} value={env}>
                                {tEnv(env)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <p className={cn("text-[11px]", form.env === "production" ? "text-destructive" : "text-muted-foreground")}>
                    {t(`envHint.${form.env}`)}
                </p>
            </div>

            <div className="space-y-2">
                <Label htmlFor="api-key-value">{t("apiKey")}</Label>
                <SecretInput
                    id="api-key-value"
                    value={form.apiKey}
                    onChange={(apiKey) => patch({ apiKey })}
                    placeholder={t("apiKeyPlaceholder")}
                    required
                    showLabel={tList("showKey")}
                    hideLabel={tList("hideKey")}
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor="api-key-secret">
                    {t("secret")} <span className="text-muted-foreground font-normal">{t("optional")}</span>
                </Label>
                <SecretInput
                    id="api-key-secret"
                    value={form.secret}
                    onChange={(secret) => patch({ secret })}
                    placeholder={t("secretPlaceholder")}
                    showLabel={tList("showSecret")}
                    hideLabel={tList("hideSecret")}
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor="api-key-notes">
                    {t("notes")} <span className="text-muted-foreground font-normal">{t("optional")}</span>
                </Label>
                <Textarea
                    id="api-key-notes"
                    placeholder={t("notesPlaceholder")}
                    value={form.notes}
                    onChange={(e) => patch({ notes: e.target.value })}
                    className="min-h-[70px]"
                />
            </div>

            <div className="flex justify-end gap-2 pt-2">
                {!isMobile && (
                    <Button type="button" variant="outline" onClick={() => requestOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                )}
                <Button type="submit" disabled={saving} className={cn(isMobile && "w-full h-12 rounded-xl text-base")}>
                    {saving ? t("saving") : entry ? t("saveChanges") : t("save")}
                </Button>
            </div>
        </form>
    )

    const title = entry ? t("editTitle") : t("addTitle")
    const description = entry ? t("editDescription") : t("addDescription")

    const discardDialog = (
        <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("discardTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("discardDescription")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("keepEditing")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onOpenChange(false)}>{t("discardConfirm")}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )

    if (isMobile) {
        return (
            <>
                <Drawer open={open} onOpenChange={requestOpenChange}>
                    <DrawerContent className="max-h-[95vh]">
                        <div className="flex flex-col h-full max-h-[95vh]">
                            <DrawerHeader className="shrink-0 border-b pb-4 text-left">
                                <DrawerTitle className="text-xl flex items-center gap-2">
                                    <KeyRound className="h-5 w-5 text-primary" /> {title}
                                </DrawerTitle>
                                <DrawerDescription>{description}</DrawerDescription>
                            </DrawerHeader>
                            <div className="flex-1 overflow-y-auto px-4 pb-8">{formContent}</div>
                        </div>
                    </DrawerContent>
                </Drawer>
                {discardDialog}
            </>
        )
    }

    return (
        <>
            <Dialog open={open} onOpenChange={requestOpenChange}>
                <DialogContent className="sm:max-w-[500px]">
                    <DialogHeader>
                        <DialogTitle className="text-xl flex items-center gap-2">
                            <KeyRound className="h-5 w-5 text-primary" /> {title}
                        </DialogTitle>
                        <DialogDescription>{description}</DialogDescription>
                    </DialogHeader>
                    {formContent}
                </DialogContent>
            </Dialog>
            {discardDialog}
        </>
    )
}
