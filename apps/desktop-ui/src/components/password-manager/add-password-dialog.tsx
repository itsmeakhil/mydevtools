"use client"

import { useState, useEffect, useCallback } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Button } from "@/components/ui/button"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Plus, Wand2, RefreshCw, Check, Copy, ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react"
import { usePasswordStore, PasswordEntry } from "@/store/password-store"
import { useCipherKey } from "./encryption-context"
import { useActiveToolPermissions } from "@/lib/workspace-rbac"
import { AdvancedGenerator } from "./advanced-generator"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Badge } from "@/components/ui/badge"
import { encryptData } from "@/lib/encryption"
import { validateTotpSecret, calculatePasswordStrength, getStrengthColor, getStrengthLabelKey } from "@/lib/password-utils"
import { usePasswordStrengthReady } from "@/lib/use-password-strength"
import { createPasswordEntry } from "@/lib/password-manager-api"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { useTranslations } from "use-intl"

export function AddPasswordDialog({ children }: { children?: React.ReactNode }) {
    const t = useTranslations("PasswordManager.form")
    const strengthReady = usePasswordStrengthReady()
    const cipherKey = useCipherKey()
    const { addPassword } = usePasswordStore()
    const [open, setOpen] = useState(false)
    const [loading, setLoading] = useState(false)
    const { canWrite } = useActiveToolPermissions()
    if (!canWrite) return null
    const [formData, setFormData] = useState({
        service: "",
        username: "",
        password: "",
        url: "",
        notes: "",
        tags: [] as string[],
        totpSecret: "",
    })
    const [tagInput, setTagInput] = useState("")
    const [showGenerator, setShowGenerator] = useState(false)
    const [showPassword, setShowPassword] = useState(false)

    const strength = calculatePasswordStrength(formData.password)
    const strengthKey = getStrengthLabelKey(strength)
    const strengthLabel = strengthKey ? t(strengthKey) : ""

    const handleAddTag = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            const tag = tagInput.trim()
            if (tag && !formData.tags.includes(tag)) {
                setFormData(prev => ({ ...prev, tags: [...prev.tags, tag] }))
            }
            setTagInput("")
        }
    }

    const removeTag = (tagToRemove: string) => {
        setFormData(prev => ({ ...prev, tags: prev.tags.filter(tag => tag !== tagToRemove) }))
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!cipherKey) return

        if (formData.totpSecret) {
            const totpError = validateTotpSecret(formData.totpSecret)
            if (totpError) {
                toast.error(t(totpError))
                return
            }
        }

        setLoading(true)
        try {
            const dataToEncrypt = JSON.stringify(formData)
            const { encrypted, iv } = await encryptData(cipherKey, dataToEncrypt)

            const timestamp = Date.now()

            const created = await createPasswordEntry({
                encryptedData: encrypted,
                iv,
                createdAt: timestamp,
                updatedAt: timestamp,
            })

            const newEntry: PasswordEntry = {
                id: created.id,
                ...formData,
                createdAt: timestamp,
                updatedAt: timestamp
            }

            addPassword(newEntry)
            setOpen(false)
            setFormData({ service: "", username: "", password: "", url: "", notes: "", tags: [], totpSecret: "" })
            setTagInput("")
            setShowGenerator(false)
            toast.success(t("toastSaved"))
        } catch (error) {
            console.error("Failed to add password:", error)
            toast.error(t("toastSaveFailed"))
        } finally {
            setLoading(false)
        }
    }

    const handlePasswordChange = useCallback((pass: string) => {
        setFormData(prev => ({ ...prev, password: pass }))
    }, [])

    const isMobile = useIsMobile()

    const FormContent = (
        <form onSubmit={handleSubmit} className="space-y-5 mt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="service">{t("serviceName")}</Label>
                    <Input
                        id="service"
                        placeholder={t("placeholderService")}
                        value={formData.service}
                        onChange={(e) => setFormData({ ...formData, service: e.target.value })}
                        required
                        autoFocus={!isMobile}
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="username">{t("usernameEmail")}</Label>
                    <Input
                        id="username"
                        placeholder={t("placeholderUsername")}
                        value={formData.username}
                        onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                        required
                    />
                </div>
            </div>

            <div className="space-y-2">
                <Label htmlFor="password">{t("password")}</Label>
                <div className="relative">
                    <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        required
                        className="font-mono pr-10"
                        placeholder={t("placeholderPassword")}
                        autoComplete="new-password"
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        tabIndex={-1}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                </div>

                {formData.password && (
                    <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">{t("strength")}</span>
                            <span className={cn("font-medium",
                                strength <= 2 ? "text-destructive" :
                                    strength <= 3 ? "text-warning" : "text-success"
                            )}>
                                {strengthLabel}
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
                            onPasswordChange={handlePasswordChange}
                            className="p-2 bg-card rounded-lg border border-border"
                        />
                    </CollapsibleContent>
                </Collapsible>
            </div>

            <div className="space-y-2">
                <Label htmlFor="url">{t("urlOptional")}</Label>
                <Input
                    id="url"
                    type="url"
                    placeholder={t("placeholderUrl")}
                    value={formData.url}
                    onChange={(e) => setFormData({ ...formData, url: e.target.value })}
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor="totp-secret">2FA / TOTP Secret <span className="text-muted-foreground font-normal">(optional)</span></Label>
                <Input
                    id="totp-secret"
                    placeholder="JBSWY3DPEHPK3PXP"
                    value={formData.totpSecret}
                    onChange={(e) => setFormData({ ...formData, totpSecret: e.target.value.replace(/\s/g, "").toUpperCase() })}
                    className="font-mono"
                    autoComplete="off"
                    spellCheck={false}
                />
                <p className="text-[11px] text-muted-foreground">Paste the Base32 secret from the service&apos;s 2FA setup page. Stored encrypted.</p>
            </div>

            <div className="space-y-2">
                <Label htmlFor="notes">{t("notesOptional")}</Label>
                <Textarea
                    id="notes"
                    placeholder={t("placeholderNotes")}
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="min-h-[80px]"
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor="tags">{t("tags")}</Label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                    {formData.tags.map(tag => (
                        <Badge key={tag} variant="secondary" className="gap-1 pr-1">
                            {tag}
                            {/* "×" alone names nothing; the label says which tag. */}
                            <button
                                type="button"
                                aria-label={t("removeTag", { tag })}
                                className="cursor-pointer hover:text-destructive"
                                onClick={() => removeTag(tag)}
                            >
                                ×
                            </button>
                        </Badge>
                    ))}
                </div>
                <Input
                    id="tags"
                    placeholder={t("placeholderTags")}
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={handleAddTag}
                />
            </div>

            <div className="flex justify-end gap-2 pt-2">
                {!isMobile && (
                    <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                        {t("cancel")}
                    </Button>
                )}
                <Button type="submit" disabled={loading} className={cn(isMobile && "w-full h-12 text-base")}>
                    {loading ? t("saving") : t("savePassword")}
                </Button>
            </div>
        </form>
    )

    if (isMobile) {
        return (
            <Drawer open={open} onOpenChange={setOpen}>
                <DrawerTrigger asChild>
                    {children ? children : (
                        <Button
                            className="fixed bottom-20 right-4 h-14 w-14 rounded-full shadow-elev-3 z-50 p-0"
                            size="icon"
                        >
                            <Plus className="h-7 w-7" />
                            <span className="sr-only">{t("addPasswordSrOnly")}</span>
                        </Button>
                    )}
                </DrawerTrigger>
                <DrawerContent className="max-h-[95vh]">
                    <div className="flex flex-col h-full max-h-[95vh]">
                        <DrawerHeader className="shrink-0 border-b border-border pb-4">
                            <DrawerTitle className="text-[17px]">{t("addTitle")}</DrawerTitle>
                        </DrawerHeader>
                        <div className="flex-1 overflow-y-auto px-4 pb-8">
                            {FormContent}
                        </div>
                    </div>
                </DrawerContent>
            </Drawer>
        )
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                {children ? children : (
                    <Button>
                        <Plus className="mr-2 h-4 w-4" /> {t("triggerAdd")}
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>{t("addTitle")}</DialogTitle>
                </DialogHeader>
                {FormContent}
            </DialogContent>
        </Dialog>
    )
}

