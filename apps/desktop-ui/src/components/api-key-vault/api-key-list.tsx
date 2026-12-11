"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslations } from "use-intl"
import { useApiKeyVaultStore, type ApiKeyEntry, type ApiKeyEnv } from "@/store/api-key-vault-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
    AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
    Search, Copy, Check, Eye, EyeOff, Trash2, KeyRound, Pencil, MoreVertical, ArrowDownAZ, Clock, Layers, Plus,
    Braces, AlertTriangle,
} from "lucide-react"
import { toast } from "sonner"
import { deleteApiKeyEntry } from "@/lib/api-key-vault-api"
import { maskSecret, vaultReference } from "@/lib/api-key-vault-utils"
import { CLIPBOARD_CLEAR_SECONDS, copyWithAutoClear } from "@/lib/clipboard-autoclear"
import { useActiveToolPermissions } from "@/lib/workspace-rbac"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { cn } from "@/lib/utils"
import { formatDistanceToNow } from "date-fns"
import { ApiKeyDialog } from "./api-key-dialog"
import {
    ToolSidebarFilterList,
    ToolSidebarLayout,
    type ToolSidebarFilterItem,
} from "@/components/tools/tool-sidebar"

const REVEAL_TIMEOUT_MS = 30_000

type SortKey = "updated" | "name" | "env"

// Dot color matches the env badge tint.
const ENV_META: Record<ApiKeyEnv, { badge: string; dot: string; weight: number }> = {
    development: { badge: "bg-success/[0.12] text-success", dot: "bg-success", weight: 0 },
    staging: { badge: "bg-warning/[0.12] text-warning", dot: "bg-warning", weight: 1 },
    production: { badge: "bg-destructive/[0.12] text-destructive", dot: "bg-destructive", weight: 2 },
}
const ENVS = Object.keys(ENV_META) as ApiKeyEnv[]

/**
 * Keys and secrets go through the same auto-clearing copy as Password Manager;
 * a `{{vault.…}}` reference is not secret and stays on the clipboard.
 */
function useCopy() {
    const tToast = useTranslations("ApiKeys.toasts")
    return async (text: string, kind: "keyCopied" | "secretCopied" | "referenceCopied"): Promise<boolean> => {
        if (kind === "referenceCopied") {
            try {
                await navigator.clipboard.writeText(text)
                toast.success(tToast(kind))
                return true
            } catch {
                toast.error(tToast("copyFailed"))
                return false
            }
        }
        const notice: { id?: string | number } = {}
        try {
            await copyWithAutoClear(text, () => {
                if (notice.id !== undefined) toast.dismiss(notice.id)
            })
        } catch {
            // A refused clipboard write must not be reported as a copy.
            toast.error(tToast("copyFailed"))
            return false
        }
        notice.id = toast.success(tToast(kind), {
            description: tToast("clipboardClears", { seconds: CLIPBOARD_CLEAR_SECONDS }),
            duration: CLIPBOARD_CLEAR_SECONDS * 1000,
        })
        return true
    }
}

// Copy icon flips to a check for 1.5s — feedback right at the cursor.
function CopyButton({ onCopy, label }: { onCopy: () => Promise<boolean>; label: string }) {
    const [copied, setCopied] = useState(false)
    return (
        <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={async () => {
                if (await onCopy()) {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                }
            }}
            aria-label={label}
            title={label}
        >
            {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </Button>
    )
}

export function ApiKeyList() {
    const t = useTranslations("ApiKeys")
    const tList = useTranslations("ApiKeys.list")
    const tToast = useTranslations("ApiKeys.toasts")
    const { entries, deleteEntry, isLoading, unreadable } = useApiKeyVaultStore()
    const { canWrite, canDelete } = useActiveToolPermissions()
    const isMobile = useIsMobile()
    const copy = useCopy()
    const [search, setSearch] = useState("")
    const [envFilter, setEnvFilter] = useState<"all" | ApiKeyEnv>("all")
    const [sortBy, setSortBy] = useState<SortKey>("updated")
    const [revealed, setRevealed] = useState<Set<string>>(new Set())
    const [revealedSecrets, setRevealedSecrets] = useState<Set<string>>(new Set())
    const [confirmDelete, setConfirmDelete] = useState<ApiKeyEntry | null>(null)
    // One add/edit dialog; a new key per opening remounts it with a fresh form.
    const [form, setForm] = useState<{ entry: ApiKeyEntry | null; key: number; open: boolean }>({
        entry: null,
        key: 0,
        open: false,
    })
    const openForm = (entry: ApiKeyEntry | null) => setForm((f) => ({ entry, key: f.key + 1, open: true }))

    // ponytail: auto-hide reveals after 30s; security UX consistent with password vault.
    const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
    useEffect(() => {
        const pending = timers.current
        return () => {
            pending.forEach((timer) => clearTimeout(timer))
            pending.clear()
        }
    }, [])

    const filteredSorted = useMemo(() => {
        const q = search.trim().toLowerCase()
        const f = entries.filter((e) => {
            if (envFilter !== "all" && e.env !== envFilter) return false
            if (!q) return true
            return (
                e.name.toLowerCase().includes(q) ||
                e.notes.toLowerCase().includes(q) ||
                e.env.toLowerCase().includes(q)
            )
        })
        const sorters: Record<SortKey, (a: ApiKeyEntry, b: ApiKeyEntry) => number> = {
            updated: (a, b) => b.updatedAt - a.updatedAt,
            name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
            env: (a, b) => ENV_META[a.env].weight - ENV_META[b.env].weight || b.updatedAt - a.updatedAt,
        }
        return [...f].sort(sorters[sortBy])
    }, [entries, search, envFilter, sortBy])

    const counts = useMemo(() => {
        const c = { development: 0, staging: 0, production: 0 } as Record<ApiKeyEnv, number>
        entries.forEach((e) => { c[e.env]++ })
        return c
    }, [entries])

    const toggleReveal = (kind: "key" | "secret", id: string) => {
        const setter = kind === "key" ? setRevealed : setRevealedSecrets
        const timerKey = `${kind}:${id}`

        setter((prev) => {
            const next = new Set(prev)
            if (next.has(id)) {
                next.delete(id)
                const timer = timers.current.get(timerKey)
                if (timer) {
                    clearTimeout(timer)
                    timers.current.delete(timerKey)
                }
            } else {
                next.add(id)
                const timer = setTimeout(() => {
                    setter((p) => {
                        const n = new Set(p)
                        n.delete(id)
                        return n
                    })
                    timers.current.delete(timerKey)
                }, REVEAL_TIMEOUT_MS)
                timers.current.set(timerKey, timer)
            }
            return next
        })
    }

    const handleDelete = async (entry: ApiKeyEntry) => {
        try {
            await deleteApiKeyEntry(entry.id)
            deleteEntry(entry.id)
            toast.success(tToast("deleted"))
        } catch {
            toast.error(tToast("deleteFailed"))
        } finally {
            setConfirmDelete(null)
        }
    }

    const envFilters: ToolSidebarFilterItem[] = [
        { id: "all", label: tList("allKeys"), count: entries.length },
        ...ENVS.map((env) => ({ id: env, label: t(`envShort.${env}`), count: counts[env], dot: ENV_META[env].dot })),
    ]

    const revealHint = tList("revealHint", { seconds: REVEAL_TIMEOUT_MS / 1000 })

    return (
        <ToolSidebarLayout
            toolId="api-keys"
            icon={KeyRound}
            title={t("title")}
            sidebar={
                <ToolSidebarFilterList
                    items={envFilters}
                    value={envFilter}
                    onChange={(id) => setEnvFilter(id as "all" | ApiKeyEnv)}
                    heading={tList("envHeading")}
                />
            }
        >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-4 pb-8">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sticky top-0 z-10 bg-background py-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
                <div className="relative flex-1 max-w-md">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                        placeholder={tList("searchPlaceholder")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-8 h-8 text-[13px]"
                    />
                </div>
                <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                    <SelectTrigger className="w-full sm:w-44 h-8 text-[13px]" aria-label={tList("sortLabel")}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="updated">
                            <span className="flex items-center gap-2"><Clock className="h-3.5 w-3.5" /> {tList("sortUpdated")}</span>
                        </SelectItem>
                        <SelectItem value="name">
                            <span className="flex items-center gap-2"><ArrowDownAZ className="h-3.5 w-3.5" /> {tList("sortName")}</span>
                        </SelectItem>
                        <SelectItem value="env">
                            <span className="flex items-center gap-2"><Layers className="h-3.5 w-3.5" /> {tList("sortEnv")}</span>
                        </SelectItem>
                    </SelectContent>
                </Select>
              </div>
                {canWrite && !isMobile && (
                    <Button size="sm" className="shrink-0 h-8" onClick={() => openForm(null)}>
                        <Plus className="mr-2 h-4 w-4" /> {tList("add")}
                    </Button>
                )}
            </div>

            {unreadable > 0 && (
                <div role="status" className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-warning" aria-hidden />
                    <span>{t("unreadable", { count: unreadable })}</span>
                </div>
            )}

            {!isLoading && filteredSorted.length === 0 && (
                <div className="flex flex-col items-center justify-center text-center py-20 px-4 text-muted-foreground">
                    <KeyRound className="h-8 w-8 text-muted-foreground/60 mb-3" />
                    <p className="text-sm font-medium text-foreground">
                        {entries.length === 0 ? tList("emptyTitle") : tList("noMatchesTitle")}
                    </p>
                    <p className="text-[13px] mt-1 max-w-sm">
                        {entries.length === 0
                            ? tList("emptyHint", { example: "{{vault.Name}}" })
                            : tList("noMatchesHint")}
                    </p>
                    {entries.length === 0 && canWrite && (
                        <Button className="mt-4" onClick={() => openForm(null)}>
                            <Plus className="mr-2 h-4 w-4" /> {tList("add")}
                        </Button>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {filteredSorted.map((entry) => {
                    const keyShown = revealed.has(entry.id)
                    const secretShown = revealedSecrets.has(entry.id)
                    const env = ENV_META[entry.env]
                    return (
                        <Card
                            key={entry.id}
                            className="group overflow-hidden rounded-xl shadow-elev-1"
                        >
                            <CardContent className="p-4 space-y-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <span className={cn("h-2 w-2 rounded-full shrink-0", env.dot)} aria-hidden />
                                            <h3 className="font-semibold truncate text-[15px]" title={entry.name}>
                                                {entry.name || tList("untitled")}
                                            </h3>
                                        </div>
                                        <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                                            <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-medium", env.badge)}>
                                                {t(`envShort.${entry.env}`)}
                                            </span>
                                            <span aria-hidden>·</span>
                                            <span title={new Date(entry.updatedAt).toLocaleString()}>
                                                {formatDistanceToNow(entry.updatedAt, { addSuffix: true })}
                                            </span>
                                        </div>
                                    </div>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground">
                                                <MoreVertical className="h-4 w-4" />
                                                <span className="sr-only">{tList("actions")}</span>
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            {canWrite && (
                                                <DropdownMenuItem onClick={() => openForm(entry)}>
                                                    <Pencil className="h-4 w-4 mr-2" /> {tList("edit")}
                                                </DropdownMenuItem>
                                            )}
                                            <DropdownMenuItem onClick={() => copy(entry.apiKey, "keyCopied")}>
                                                <Copy className="h-4 w-4 mr-2" /> {tList("copyKey")}
                                            </DropdownMenuItem>
                                            {entry.secret && (
                                                <DropdownMenuItem onClick={() => copy(entry.secret, "secretCopied")}>
                                                    <Copy className="h-4 w-4 mr-2" /> {tList("copySecret")}
                                                </DropdownMenuItem>
                                            )}
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem onClick={() => copy(vaultReference(entry.name), "referenceCopied")}>
                                                <Braces className="h-4 w-4 mr-2" /> {tList("copyReference")}
                                            </DropdownMenuItem>
                                            {entry.secret && (
                                                <DropdownMenuItem onClick={() => copy(vaultReference(entry.name, "secret"), "referenceCopied")}>
                                                    <Braces className="h-4 w-4 mr-2" /> {tList("copySecretReference")}
                                                </DropdownMenuItem>
                                            )}
                                            {canDelete && (
                                                <>
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem
                                                        className="text-destructive focus:text-destructive"
                                                        onClick={() => setConfirmDelete(entry)}
                                                    >
                                                        <Trash2 className="h-4 w-4 mr-2" /> {tList("delete")}
                                                    </DropdownMenuItem>
                                                </>
                                            )}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>

                                <div className="space-y-1.5">
                                    <p className="text-[11px] text-muted-foreground font-medium">{tList("key")}</p>
                                    <div className="flex items-center gap-1">
                                        <code
                                            className={cn(
                                                "flex-1 text-xs font-mono bg-muted/40 border border-border px-2 py-1.5 rounded-md min-w-0",
                                                keyShown ? "break-all select-all" : "truncate"
                                            )}
                                        >
                                            {keyShown ? entry.apiKey : maskSecret(entry.apiKey)}
                                        </code>
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-8 w-8"
                                            onClick={() => toggleReveal("key", entry.id)}
                                            aria-label={keyShown ? tList("hideKey") : tList("showKey")}
                                            title={keyShown ? tList("hideKey") : revealHint}
                                        >
                                            {keyShown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </Button>
                                        <CopyButton onCopy={() => copy(entry.apiKey, "keyCopied")} label={tList("copyKey")} />
                                    </div>
                                </div>

                                {entry.secret && (
                                    <div className="space-y-1.5">
                                        <p className="text-[11px] text-muted-foreground font-medium">{tList("secret")}</p>
                                        <div className="flex items-center gap-1">
                                            <code
                                                className={cn(
                                                    "flex-1 text-xs font-mono bg-muted/40 border border-border px-2 py-1.5 rounded-md min-w-0",
                                                    secretShown ? "break-all select-all" : "truncate"
                                                )}
                                            >
                                                {secretShown ? entry.secret : maskSecret(entry.secret)}
                                            </code>
                                            <Button
                                                size="icon"
                                                variant="ghost"
                                                className="h-8 w-8"
                                                onClick={() => toggleReveal("secret", entry.id)}
                                                aria-label={secretShown ? tList("hideSecret") : tList("showSecret")}
                                                title={secretShown ? tList("hideSecret") : revealHint}
                                            >
                                                {secretShown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </Button>
                                            <CopyButton onCopy={() => copy(entry.secret, "secretCopied")} label={tList("copySecret")} />
                                        </div>
                                    </div>
                                )}

                                {entry.notes && (
                                    <p
                                        className="text-xs text-muted-foreground whitespace-pre-wrap break-words border-l-2 border-border pl-2 line-clamp-3"
                                        title={entry.notes}
                                    >
                                        {entry.notes}
                                    </p>
                                )}
                            </CardContent>
                        </Card>
                    )
                })}
            </div>

            <ApiKeyDialog
                key={form.key}
                entry={form.entry}
                open={form.open}
                onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
            />

            {isMobile && canWrite && (
                <Button
                    className="fixed bottom-20 right-4 h-14 w-14 rounded-full shadow-elev-3 z-50 p-0"
                    size="icon"
                    aria-label={tList("add")}
                    onClick={() => openForm(null)}
                >
                    <Plus className="h-7 w-7" />
                </Button>
            )}

            <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{tList("deleteTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {confirmDelete &&
                                tList("deleteDescription", {
                                    name: confirmDelete.name,
                                    reference: vaultReference(confirmDelete.name),
                                })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{tList("cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => confirmDelete && handleDelete(confirmDelete)}
                        >
                            {tList("confirmDelete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
        </ToolSidebarLayout>
    )
}
