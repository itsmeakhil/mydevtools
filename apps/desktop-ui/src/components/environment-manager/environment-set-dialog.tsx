"use client"

import { useState } from "react"
import { useTranslations } from "use-intl"
import { toast } from "sonner"
import { Plus, Trash2, Eye, EyeOff, X } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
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
import { Badge } from "@/components/ui/badge"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { EnvPasteCollapsible } from "@/components/environment-manager/env-paste-collapsible"
import {
    useEnvironmentManagerStore,
    type EnvSetEntry,
    type EnvVariableRow,
} from "@/store/environment-manager-store"
import { useCipherKey } from "@/lib/use-cipher-key"
import { encryptData } from "@/lib/encryption"
import { createEnvSetEntry, updateEnvSetEntry } from "@/lib/environment-manager-api"
import { checkEnvRows, mergeEnvVariableRows } from "@/lib/environment-manager-utils"
import { cn } from "@/lib/utils"

type VarRow = EnvVariableRow & { _uid: string }

const toRow = (row: EnvVariableRow, replaced?: VarRow): VarRow => ({
    key: row.key,
    value: row.value,
    _uid: replaced?._uid ?? crypto.randomUUID(),
})
const emptyRow = () => toRow({ key: "", value: "" })

interface FormState {
    project: string
    environment: string
    variables: VarRow[]
    tags: string[]
    notes: string
}

function toFormState(entry: EnvSetEntry | null): FormState {
    return {
        project: entry?.project ?? "",
        environment: entry?.environment ?? "",
        variables: entry?.variables.length ? entry.variables.map((v) => toRow(v)) : [emptyRow()],
        tags: entry ? [...entry.tags] : [],
        notes: entry?.notes ?? "",
    }
}

/** What the user can see, without row ids: equal snapshots mean nothing to lose. */
function snapshot(s: FormState): string {
    return JSON.stringify([s.project, s.environment, s.variables.map((v) => [v.key, v.value]), s.tags, s.notes])
}

type EnvironmentSetDialogProps = {
    /** The set to edit, or null to create one. */
    entry: EnvSetEntry | null
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Existing project names, offered as suggestions. */
    projects: string[]
}

/**
 * Add / edit form for one environment set. The caller remounts it (via `key`)
 * each time it opens, so the form always starts from `entry`.
 */
export function EnvironmentSetDialog({ entry, open, onOpenChange, projects }: EnvironmentSetDialogProps) {
    const t = useTranslations("EnvironmentManager.form")
    const encryptionKey = useCipherKey()
    const { addSet, updateSet } = useEnvironmentManagerStore()
    const isMobile = useIsMobile()

    const [initial] = useState(() => toFormState(entry))
    const [form, setForm] = useState(initial)
    const [tagInput, setTagInput] = useState("")
    const [showValues, setShowValues] = useState(false)
    const [pasteOpen, setPasteOpen] = useState(false)
    const [pasteText, setPasteText] = useState("")
    const [pendingCommented, setPendingCommented] = useState<EnvVariableRow[]>([])
    const [plainCommentLines, setPlainCommentLines] = useState(0)
    const [attempted, setAttempted] = useState(false)
    const [saving, setSaving] = useState(false)
    const [confirmDiscard, setConfirmDiscard] = useState(false)

    const { variables, problems } = checkEnvRows(form.variables)
    const dirty = snapshot(form) !== snapshot(initial) || tagInput.trim() !== "" || pasteText.trim() !== ""

    const patch = (next: Partial<FormState>) => setForm((prev) => ({ ...prev, ...next }))
    const setRow = (i: number, next: Partial<EnvVariableRow>) =>
        setForm((prev) => ({
            ...prev,
            variables: prev.variables.map((row, j) => (j === i ? { ...row, ...next } : row)),
        }))

    // Esc, the close button, a click outside or a swipe: ask first when there is
    // something to lose. Saving closes through onOpenChange directly.
    const requestOpenChange = (next: boolean) => {
        if (next) return onOpenChange(true)
        if (saving) return
        if (dirty) return setConfirmDiscard(true)
        onOpenChange(false)
    }

    const addTag = (raw: string, tags: string[]) => {
        const tag = raw.trim()
        return tag && !tags.includes(tag) ? [...tags, tag] : tags
    }

    const handleTagKey = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== ",") return
        e.preventDefault()
        patch({ tags: addTag(tagInput, form.tags) })
        setTagInput("")
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!encryptionKey) return
        const project = form.project.trim()
        const environment = form.environment.trim()
        if (!project || !environment) {
            toast.error(t("toastProjectEnvRequired"))
            return
        }
        setAttempted(true)
        if (problems.some(Boolean)) {
            toast.error(t("toastFixRows"))
            return
        }

        // A tag typed but not yet confirmed with Enter is kept, not lost.
        const payload = { project, environment, variables, tags: addTag(tagInput, form.tags), notes: form.notes }
        setSaving(true)
        try {
            const { encrypted, iv } = await encryptData(encryptionKey, JSON.stringify(payload))
            const now = Date.now()
            if (entry) {
                await updateEnvSetEntry(entry.id, { encryptedData: encrypted, iv, updatedAt: now })
                updateSet({ id: entry.id, ...payload, createdAt: entry.createdAt, updatedAt: now })
            } else {
                const created = await createEnvSetEntry({ encryptedData: encrypted, iv, createdAt: now, updatedAt: now })
                addSet({ id: created.id, ...payload, createdAt: now, updatedAt: now })
            }
            toast.success(t(entry ? "toastUpdated" : "toastSaved"))
            onOpenChange(false)
        } catch (err) {
            console.error(err)
            toast.error(t(entry ? "toastUpdateFailed" : "toastSaveFailed"))
        } finally {
            setSaving(false)
        }
    }

    const problemText = (i: number) => {
        const problem = problems[i]
        // A value typed before its key isn't an error until the user tries to save.
        if (!problem || (problem === "missingKey" && !attempted)) return null
        return t(problem === "missingKey" ? "keyMissing" : problem === "invalidKey" ? "keyInvalid" : "keyDuplicate")
    }

    const title = entry ? t("editTitle") : t("addTitle")

    const formContent = (
        <form onSubmit={handleSubmit} className="space-y-5 mt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="em-project">{t("project")}</Label>
                    <Input
                        id="em-project"
                        placeholder={t("placeholderProject")}
                        value={form.project}
                        onChange={(e) => patch({ project: e.target.value })}
                        list="em-project-suggestions"
                        autoComplete="off"
                        required
                        autoFocus={!isMobile && !entry}
                    />
                    <datalist id="em-project-suggestions">
                        {projects.map((p) => (
                            <option key={p} value={p} />
                        ))}
                    </datalist>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="em-env">{t("environment")}</Label>
                    <Input
                        id="em-env"
                        placeholder={t("placeholderEnvironment")}
                        value={form.environment}
                        onChange={(e) => patch({ environment: e.target.value })}
                        autoComplete="off"
                        required
                    />
                </div>
            </div>

            <EnvPasteCollapsible
                pasteOpen={pasteOpen}
                onPasteOpenChange={setPasteOpen}
                pasteText={pasteText}
                onPasteTextChange={setPasteText}
                pendingCommented={pendingCommented}
                plainCommentLines={plainCommentLines}
                onPendingCommentedChange={setPendingCommented}
                onPlainCommentLinesChange={setPlainCommentLines}
                onMergeVariables={(incoming) =>
                    setForm((prev) => {
                        const merged = mergeEnvVariableRows(prev.variables, incoming, toRow)
                        return { ...prev, variables: merged.length ? merged : [emptyRow()] }
                    })
                }
                t={t as (key: string, values?: Record<string, string | number | boolean | Date>) => string}
            />

            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <Label>{t("variables")}</Label>
                    <div className="flex items-center gap-1">
                        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1" onClick={() => setShowValues((v) => !v)}>
                            {showValues ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            {showValues ? t("hideValues") : t("showValues")}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8"
                            onClick={() => patch({ variables: [...form.variables, emptyRow()] })}
                        >
                            <Plus className="h-4 w-4 mr-1" />
                            {t("addRow")}
                        </Button>
                    </div>
                </div>
                <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                    {form.variables.map((row, i) => {
                        const error = problemText(i)
                        const errorId = `em-row-error-${row._uid}`
                        return (
                            <div key={row._uid} className="space-y-1">
                                <div className="flex gap-2 items-start">
                                    <Input
                                        placeholder={t("keyPlaceholder")}
                                        value={row.key}
                                        className={cn("font-mono text-sm flex-1 min-w-0", error && "border-destructive")}
                                        aria-invalid={!!error}
                                        aria-describedby={error ? errorId : undefined}
                                        autoComplete="off"
                                        spellCheck={false}
                                        onChange={(e) => setRow(i, { key: e.target.value })}
                                    />
                                    <Input
                                        placeholder={t("valuePlaceholder")}
                                        value={row.value}
                                        type={showValues ? "text" : "password"}
                                        className="font-mono text-sm flex-1 min-w-0"
                                        // Secrets, not account passwords: keep password managers out of it.
                                        autoComplete="off"
                                        spellCheck={false}
                                        onChange={(e) => setRow(i, { value: e.target.value })}
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="shrink-0"
                                        aria-label={t("removeRow")}
                                        disabled={form.variables.length <= 1}
                                        onClick={() => patch({ variables: form.variables.filter((_, j) => j !== i) })}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                                {error && (
                                    <p id={errorId} className="text-xs text-destructive">
                                        {error}
                                    </p>
                                )}
                            </div>
                        )
                    })}
                </div>
            </div>

            <div className="space-y-2">
                <Label htmlFor="em-notes">{t("notesOptional")}</Label>
                <Textarea
                    id="em-notes"
                    placeholder={t("placeholderNotes")}
                    value={form.notes}
                    onChange={(e) => patch({ notes: e.target.value })}
                    className="min-h-[72px]"
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor="em-tags">{t("tags")}</Label>
                {form.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {form.tags.map((tag) => (
                            <Badge key={tag} variant="secondary" className="gap-1 pr-1">
                                {tag}
                                <button
                                    type="button"
                                    className="rounded-sm hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={t("removeTag", { tag })}
                                    onClick={() => patch({ tags: form.tags.filter((x) => x !== tag) })}
                                >
                                    <X className="h-3 w-3" aria-hidden />
                                </button>
                            </Badge>
                        ))}
                    </div>
                )}
                <Input
                    id="em-tags"
                    placeholder={t("placeholderTags")}
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={handleTagKey}
                    autoComplete="off"
                />
            </div>

            <div className="flex justify-end gap-2 pt-2">
                {!isMobile && (
                    <Button type="button" variant="outline" onClick={() => requestOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                )}
                <Button type="submit" disabled={saving} className={cn(isMobile && "w-full h-12 text-base")}>
                    {entry ? (saving ? t("updating") : t("update")) : saving ? t("saving") : t("save")}
                </Button>
            </div>
        </form>
    )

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
                            <DrawerHeader className="shrink-0 border-b border-border pb-4">
                                <DrawerTitle className="text-[17px]">{title}</DrawerTitle>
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
                <DialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                    </DialogHeader>
                    {formContent}
                </DialogContent>
            </Dialog>
            {discardDialog}
        </>
    )
}
