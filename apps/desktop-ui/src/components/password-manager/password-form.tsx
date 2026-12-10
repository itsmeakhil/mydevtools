"use client"

import { useCallback, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Wand2, ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react"
import { AdvancedGenerator } from "./advanced-generator"
import { validateTotpSecret, calculatePasswordStrength, getStrengthColor, getStrengthLabelKey } from "@/lib/password-utils"
import { usePasswordStrengthReady } from "@/lib/use-password-strength"
import type { PasswordFields } from "@/lib/password-entry"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { useTranslations } from "use-intl"

interface PasswordFormProps {
    initial: PasswordFields
    /** Resolve true to reset the form (add), anything else to keep it. */
    onSubmit: (fields: PasswordFields) => Promise<boolean | void>
    onCancel?: () => void
    mode: "add" | "edit"
    /** Prefix for input ids, so two forms on one page don't share labels. */
    idPrefix: string
    autoFocus?: boolean
    wideSubmit?: boolean
}

/** The add and edit form: one copy, used by both dialogs and the detail panel. */
export function PasswordForm({ initial, onSubmit, onCancel, mode, idPrefix, autoFocus, wideSubmit }: PasswordFormProps) {
    const t = useTranslations("PasswordManager.form")
    usePasswordStrengthReady() // re-render once the real scorer has loaded
    const [fields, setFields] = useState(initial)
    const [tagInput, setTagInput] = useState("")
    const [showGenerator, setShowGenerator] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    const [busy, setBusy] = useState(false)
    const set = <K extends keyof PasswordFields>(key: K, value: PasswordFields[K]) =>
        setFields((prev) => ({ ...prev, [key]: value }))
    const id = (name: string) => `${idPrefix}-${name}`

    const strength = calculatePasswordStrength(fields.password)
    const strengthKey = getStrengthLabelKey(strength)
    const onGenerated = useCallback((password: string) => setFields((prev) => ({ ...prev, password })), [])

    const addTag = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== ",") return
        e.preventDefault()
        const tag = tagInput.trim()
        if (tag && !fields.tags.includes(tag)) set("tags", [...fields.tags, tag])
        setTagInput("")
    }

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        const totpError = validateTotpSecret(fields.totpSecret)
        if (totpError) {
            toast.error(t(totpError))
            return
        }
        setBusy(true)
        try {
            if ((await onSubmit(fields)) === true) {
                setFields(initial)
                setTagInput("")
                setShowGenerator(false)
            }
        } finally {
            setBusy(false)
        }
    }

    return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- only listens for the save chord bubbling up from the fields inside
        <form
            onSubmit={submit}
            // ⌘/Ctrl+Enter saves from any field, the notes box included.
            onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    e.currentTarget.requestSubmit()
                }
            }}
            className="space-y-5 mt-2"
        >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor={id("service")}>{t("serviceName")}</Label>
                    <Input
                        id={id("service")}
                        placeholder={t("placeholderService")}
                        value={fields.service}
                        onChange={(e) => set("service", e.target.value)}
                        required
                        autoFocus={autoFocus}
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor={id("username")}>{t("usernameEmail")}</Label>
                    <Input
                        id={id("username")}
                        placeholder={t("placeholderUsername")}
                        value={fields.username}
                        onChange={(e) => set("username", e.target.value)}
                        required
                    />
                </div>
            </div>

            <div className="space-y-2">
                <Label htmlFor={id("password")}>{t("password")}</Label>
                <div className="relative">
                    <Input
                        id={id("password")}
                        type={showPassword ? "text" : "password"}
                        value={fields.password}
                        onChange={(e) => set("password", e.target.value)}
                        required
                        className="font-mono pr-10"
                        placeholder={t("placeholderPassword")}
                        autoComplete={mode === "add" ? "new-password" : "current-password"}
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        tabIndex={-1}
                        aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                    >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                </div>

                {fields.password && (
                    <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">{t("strength")}</span>
                            <span className={cn("font-medium",
                                strength <= 2 ? "text-destructive" : strength <= 3 ? "text-warning" : "text-success"
                            )}>
                                {strengthKey ? t(strengthKey) : ""}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className={cn("h-full transition-all duration-300", getStrengthColor(strength))}
                                style={{ width: `${(strength / 5) * 100}%` }}
                            />
                        </div>
                    </div>
                )}

                <Collapsible open={showGenerator} onOpenChange={setShowGenerator} className="border border-border rounded-xl p-2 bg-muted/40">
                    <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="sm" className="w-full flex justify-between items-center text-xs text-muted-foreground">
                            <span className="flex items-center gap-2"><Wand2 className="h-3 w-3" /> {t("advancedGenerator")}</span>
                            {showGenerator ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="pt-2">
                        <AdvancedGenerator
                            showInput={false}
                            onPasswordChange={onGenerated}
                            className="p-2 bg-card rounded-lg border border-border"
                        />
                    </CollapsibleContent>
                </Collapsible>
            </div>

            <div className="space-y-2">
                <Label htmlFor={id("url")}>{t("urlOptional")}</Label>
                <Input
                    id={id("url")}
                    type="url"
                    placeholder={t("placeholderUrl")}
                    value={fields.url}
                    onChange={(e) => set("url", e.target.value)}
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor={id("totp")}>{t("totpLabel")}</Label>
                <Input
                    id={id("totp")}
                    placeholder="JBSWY3DPEHPK3PXP"
                    value={fields.totpSecret}
                    onChange={(e) => set("totpSecret", e.target.value.replace(/\s/g, "").toUpperCase())}
                    className="font-mono"
                    autoComplete="off"
                    spellCheck={false}
                />
                <p className="text-[11px] text-muted-foreground">{t("totpHint")}</p>
            </div>

            <div className="space-y-2">
                <Label htmlFor={id("notes")}>{t("notesOptional")}</Label>
                <Textarea
                    id={id("notes")}
                    placeholder={t("placeholderNotes")}
                    value={fields.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    className="min-h-[80px]"
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor={id("tags")}>{t("tags")}</Label>
                {fields.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {fields.tags.map((tag) => (
                            <Badge key={tag} variant="secondary" className="gap-1 pr-1">
                                {tag}
                                <button
                                    type="button"
                                    aria-label={t("removeTag", { tag })}
                                    className="cursor-pointer hover:text-destructive"
                                    onClick={() => set("tags", fields.tags.filter((x) => x !== tag))}
                                >
                                    ×
                                </button>
                            </Badge>
                        ))}
                    </div>
                )}
                <Input
                    id={id("tags")}
                    placeholder={t("placeholderTags")}
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={addTag}
                />
            </div>

            <div className="flex justify-end gap-2 pt-2">
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel}>
                        {t("cancel")}
                    </Button>
                )}
                <Button type="submit" disabled={busy} className={cn(wideSubmit && "w-full h-12 text-base")}>
                    {mode === "add"
                        ? busy ? t("saving") : t("savePassword")
                        : busy ? t("updating") : t("updatePassword")}
                </Button>
            </div>
        </form>
    )
}
