"use client"

import { useState } from "react"
import { Copy, Eye, EyeOff, ExternalLink, Pencil, Star, Trash2, MoreHorizontal, History, ChevronRight, KeyRound, Clock } from "lucide-react"
import { AnimatePresence, motion } from "framer-motion"
import { useTranslations } from "use-intl"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FaviconImg } from "@/components/favicon-img"
import type { PasswordEntry } from "@/store/password-store"
import type { BreachResult } from "@/lib/hibp"
import { getFaviconUrl, getStrengthColor, getStrengthLabelKey, getPasswordAgeStatus, getPasswordAgeBadge } from "@/lib/password-utils"
import { passwordAge, toFields } from "@/lib/password-entry"
import { useVaultIconsEnabled } from "@/lib/vault-icon-pref"
import { cn } from "@/lib/utils"
import { PasswordForm } from "./password-form"
import { TotpChip } from "./totp-chip"
import type { CopyKind } from "./password-row"

const MASK = "••••••••••••"

interface PasswordDetailProps {
    entry: PasswordEntry
    score: number
    isReused: boolean
    breach?: BreachResult
    editing: boolean
    onEditingChange: (editing: boolean) => void
    onSave: (entry: PasswordEntry, fields: ReturnType<typeof toFields>) => Promise<boolean>
    onCopy: (text: string, kind: CopyKind) => void
    onToggleFavorite: (entry: PasswordEntry) => void
    onOpenSite: (entry: PasswordEntry) => void
    onDelete: (entry: PasswordEntry) => void
}

/** Right-hand panel: read-only by default, so a stray key can't change an entry. */
export function PasswordDetail({
    entry, score, isReused, breach, editing, onEditingChange, onSave, onCopy, onToggleFavorite, onOpenSite, onDelete,
}: PasswordDetailProps) {
    const t = useTranslations("PasswordManager.detail")
    const tForm = useTranslations("PasswordManager.form")
    const tList = useTranslations("PasswordManager.list")
    const showIcons = useVaultIconsEnabled()
    const [revealed, setRevealed] = useState(false)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [revealedOld, setRevealedOld] = useState<number | null>(null)

    const changedAt = passwordAge(entry)
    const ageBadge = getPasswordAgeBadge(getPasswordAgeStatus(changedAt))
    const strengthKey = getStrengthLabelKey(score)
    const history = entry.history ?? []

    if (editing) {
        return (
            <div className="h-full overflow-y-auto p-5">
                <h2 className="text-sm font-semibold">{tForm("editTitle")}</h2>
                <PasswordForm
                    key={entry.id}
                    initial={toFields(entry)}
                    mode="edit"
                    idPrefix="detail"
                    autoFocus
                    onCancel={() => onEditingChange(false)}
                    onSubmit={async (fields) => {
                        if (await onSave(entry, fields)) onEditingChange(false)
                    }}
                />
            </div>
        )
    }

    return (
        <div className="h-full overflow-y-auto p-5 space-y-5">
            <header className="flex items-start gap-3">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-muted flex items-center justify-center text-muted-foreground font-medium select-none overflow-hidden">
                    <FaviconImg
                        serviceUrl={showIcons && entry.url ? getFaviconUrl(entry.url) : null}
                        className="h-6 w-6 object-contain"
                        fallback={<span>{entry.service.charAt(0).toUpperCase()}</span>}
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold truncate">{entry.service}</h2>
                    <p className="text-xs text-muted-foreground truncate">{entry.username}</p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                        variant="ghost" size="icon" className="h-8 w-8"
                        aria-label={entry.favorite ? t("unfavorite") : t("favorite")}
                        aria-pressed={!!entry.favorite}
                        title={`${entry.favorite ? t("unfavorite") : t("favorite")} (F)`}
                        onClick={() => onToggleFavorite(entry)}
                    >
                        <Star className={cn("h-4 w-4", entry.favorite ? "fill-current text-warning" : "text-muted-foreground")} />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => onEditingChange(true)} title={`${t("edit")} (E)`}>
                        <Pencil className="h-3.5 w-3.5" /> {t("edit")}
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={t("more")}>
                                <MoreHorizontal className="h-4 w-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => onDelete(entry)} className="text-destructive focus:text-destructive">
                                <Trash2 className="mr-2 h-4 w-4" /> {tList("delete")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>

            {(score <= 2 || isReused || breach?.status === "breached" || ageBadge) && (
                <div className="flex flex-wrap gap-1.5">
                    {breach?.status === "breached" && (
                        <Badge variant="secondary" className="text-[11px] h-5 px-2 bg-destructive/[0.12] text-destructive">
                            {t("breached")}
                        </Badge>
                    )}
                    {score > 0 && score <= 2 && (
                        <Badge variant="secondary" className="text-[11px] h-5 px-2 bg-destructive/[0.12] text-destructive">
                            {tList("filters.weak")}
                        </Badge>
                    )}
                    {isReused && (
                        <Badge variant="secondary" className="text-[11px] h-5 px-2 bg-warning/[0.12] text-warning">
                            {tList("filters.reused")}
                        </Badge>
                    )}
                    {ageBadge && (
                        <Badge variant="secondary" className={cn("text-[11px] h-5 px-2 gap-1", ageBadge.className)}>
                            <Clock className="h-2.5 w-2.5" /> {tList(ageBadge.labelKey)}
                        </Badge>
                    )}
                </div>
            )}

            <div className="rounded-xl border border-border bg-card divide-y divide-border">
                <Field label={t("username")}>
                    <span className="font-mono text-[13px] truncate flex-1">{entry.username}</span>
                    <IconButton label={t("copyUsername")} hint="⇧⌘C" onClick={() => onCopy(entry.username, "Username")} icon={Copy} />
                </Field>
                <Field
                    label={t("password")}
                    footer={
                        <div className="mt-2 space-y-1">
                            <div className="h-1 w-full bg-muted rounded-full overflow-hidden">
                                <div className={cn("h-full", getStrengthColor(score))} style={{ width: `${(score / 5) * 100}%` }} />
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                                {strengthKey ? `${tForm(strengthKey)} · ` : ""}
                                {t("passwordChanged", { date: new Date(changedAt).toLocaleDateString() })}
                            </p>
                        </div>
                    }
                >
                    {/* threatcrush-disable-next-line secret-generic-credential */}
                    <span className="font-mono text-[13px] truncate flex-1 tracking-wide">{revealed ? entry.password : MASK}</span>
                    <IconButton label={revealed ? t("hide") : t("reveal")} onClick={() => setRevealed((v) => !v)} icon={revealed ? EyeOff : Eye} />
                    <IconButton label={t("copyPassword")} hint="⌘C" onClick={() => onCopy(entry.password, "Password")} icon={Copy} />
                </Field>
                {entry.totpSecret && (
                    <Field label={t("totp")}>
                        <div className="flex-1">
                            <TotpChip secret={entry.totpSecret} onCopy={(code) => onCopy(code, "TOTP")} />
                        </div>
                    </Field>
                )}
                {entry.url && (
                    <Field label={t("website")}>
                        <span className="text-[13px] text-primary truncate flex-1">{entry.url.replace(/^https?:\/\//, "")}</span>
                        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => onOpenSite(entry)} title={`${t("openAndCopy")} (O)`}>
                            <ExternalLink className="h-3.5 w-3.5" /> {t("openAndCopy")}
                        </Button>
                    </Field>
                )}
            </div>

            {entry.tags && entry.tags.length > 0 && (
                <section className="space-y-1.5">
                    <h3 className="text-[11px] font-semibold text-muted-foreground">{t("tags")}</h3>
                    <div className="flex flex-wrap gap-1.5">
                        {entry.tags.map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-[11px] h-5 px-2 bg-foreground/[0.06] text-muted-foreground">{tag}</Badge>
                        ))}
                    </div>
                </section>
            )}

            {entry.notes && (
                <section className="space-y-1.5">
                    <h3 className="text-[11px] font-semibold text-muted-foreground">{t("notes")}</h3>
                    <p className="text-[13px] whitespace-pre-wrap break-words rounded-xl border border-border bg-card p-3">{entry.notes}</p>
                </section>
            )}

            {history.length > 0 && (
                <section>
                    <button
                        type="button"
                        onClick={() => setHistoryOpen((v) => !v)}
                        aria-expanded={historyOpen}
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                    >
                        <ChevronRight className={cn("h-3 w-3 transition-transform duration-200", historyOpen && "rotate-90")} />
                        <History className="h-3 w-3" /> {t("history")} ({history.length})
                    </button>
                    <AnimatePresence initial={false}>
                        {historyOpen && (
                            <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2 }}
                                className="overflow-hidden"
                            >
                                <ul className="mt-2 rounded-xl border border-border bg-card divide-y divide-border">
                                    {history.map((h, i) => (
                                        <li key={h.replacedAt + ":" + i} className="flex items-center gap-2 px-3 py-2">
                                            <KeyRound className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                            {/* threatcrush-disable-next-line secret-generic-credential */}
                                            <span className="font-mono text-xs truncate flex-1">{revealedOld === i ? h.password : MASK}</span>
                                            <span className="text-[11px] text-muted-foreground shrink-0">
                                                {t("historyReplaced", { date: new Date(h.replacedAt).toLocaleDateString() })}
                                            </span>
                                            <IconButton
                                                label={revealedOld === i ? t("hide") : t("reveal")}
                                                onClick={() => setRevealedOld(revealedOld === i ? null : i)}
                                                icon={revealedOld === i ? EyeOff : Eye}
                                            />
                                            <IconButton label={t("copyPassword")} onClick={() => onCopy(h.password, "Password")} icon={Copy} />
                                        </li>
                                    ))}
                                </ul>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </section>
            )}

            <p className="text-[11px] text-muted-foreground">
                {t("created", { date: new Date(entry.createdAt).toLocaleDateString() })}
                {" · "}
                {t("updated", { date: new Date(entry.updatedAt).toLocaleDateString() })}
            </p>
        </div>
    )
}

function Field({ label, children, footer }: { label: string; children: React.ReactNode; footer?: React.ReactNode }) {
    return (
        <div className="px-3 py-2.5">
            <div className="text-[11px] text-muted-foreground mb-1">{label}</div>
            <div className="flex items-center gap-1 min-w-0">{children}</div>
            {footer}
        </div>
    )
}

function IconButton({ label, hint, onClick, icon: Icon }: { label: string; hint?: string; onClick: () => void; icon: React.ElementType }) {
    return (
        <Button
            variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground"
            aria-label={label} title={hint ? `${label} (${hint})` : label} onClick={onClick}
        >
            <Icon className="h-3.5 w-3.5" />
        </Button>
    )
}

/** Shown on the right before anything is selected. */
export function PasswordDetailEmpty() {
    const t = useTranslations("PasswordManager.detail")
    return (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2 p-8">
            <KeyRound className="h-7 w-7 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t("emptyTitle")}</p>
            <p className="text-[13px] text-muted-foreground max-w-[260px]">{t("emptyHint")}</p>
        </div>
    )
}
