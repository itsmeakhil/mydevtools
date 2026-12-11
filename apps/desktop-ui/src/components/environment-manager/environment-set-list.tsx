"use client"

import { useMemo, useState, useEffect } from "react"
import { useDebounce } from "use-debounce"
import { highlightDotEnvSource } from "@/lib/hljs-dotenv"
import "./dotenv-modal-highlighter.css"
import { useEnvironmentManagerStore, type EnvSetEntry } from "@/store/environment-manager-store"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Search, Copy, Pencil, Trash2, FileCode2, Eye, ArrowUpDown, Check, Plus, AlertTriangle, Folders as IconFolders } from "lucide-react"
import {
    ToolSidebarFilterList,
    ToolSidebarLayout,
    type ToolSidebarFilterItem,
} from "@/components/tools/tool-sidebar"
import { toast } from "sonner"
import { deleteEnvSetEntry } from "@/lib/environment-manager-api"
import { formatDotEnv } from "@/lib/environment-manager-utils"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import { useTranslations } from "use-intl"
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip"
import { EnvironmentSetDialog } from "./environment-set-dialog"
import { useActiveToolPermissions } from "@/lib/workspace-rbac"
import { formatDistanceToNow } from "date-fns"
import { cn } from "@/lib/utils"
import { useIsMobile } from "@/components/hooks/use-mobile"
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import {
    Drawer,
    DrawerContent,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle,
} from "@/components/ui/drawer"
import { ScrollArea } from "@/components/ui/scroll-area"

type SortOrder = "updatedDesc" | "updatedAsc" | "nameAsc"

// ponytail: heuristic on free-text environment field, not an enum — false negatives just fall back to neutral styling
function envAccentClass(environment: string) {
    const e = environment.toLowerCase()
    if (/prod/.test(e)) return "bg-destructive"
    if (/stag|preprod|uat/.test(e)) return "bg-warning"
    if (/dev|local|test|qa/.test(e)) return "bg-success"
    return "bg-muted-foreground/40"
}

export function EnvironmentSetList() {
    const t = useTranslations("EnvironmentManager.list")
    const tForm = useTranslations("EnvironmentManager.form")
    const tToast = useTranslations("EnvironmentManager.toasts")
    const { sets, isLoading, unreadable, deleteSet } = useEnvironmentManagerStore()
    const { canWrite, canDelete } = useActiveToolPermissions()
    const { copyToClipboard } = useCopyToClipboard()
    const [search, setSearch] = useState("")
    const [tagFilter, setTagFilter] = useState("")
    const [projectFilter, setProjectFilter] = useState("all")
    const [sortOrder, setSortOrder] = useState<SortOrder>("updatedDesc")
    // One add/edit dialog; a new key per opening remounts it with a fresh form.
    const [form, setForm] = useState<{ entry: EnvSetEntry | null; key: number; open: boolean }>({
        entry: null,
        key: 0,
        open: false,
    })
    const openForm = (entry: EnvSetEntry | null) => setForm((f) => ({ entry, key: f.key + 1, open: true }))
    const [deleteEntry, setDeleteEntry] = useState<EnvSetEntry | null>(null)
    const [viewingEntry, setViewingEntry] = useState<EnvSetEntry | null>(null)
    const isMobile = useIsMobile()
    const [debouncedSearch] = useDebounce(search, 200)

    const allTags = useMemo(() => {
        const s = new Set<string>()
        sets.forEach((e) => e.tags.forEach((x) => s.add(x)))
        return [...s].sort()
    }, [sets])

    // Project buckets for the sidebar, sorted by name with an "all" row on top.
    const projectFilters: ToolSidebarFilterItem[] = useMemo(() => {
        const counts = new Map<string, number>()
        sets.forEach((e) => counts.set(e.project, (counts.get(e.project) ?? 0) + 1))
        return [
            { id: "all", label: t("allProjects"), count: sets.length },
            ...[...counts.entries()]
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([project, count]) => ({ id: project, label: project, count })),
        ]
    }, [sets, t])

    const filtered = useMemo(() => {
        const q = debouncedSearch.toLowerCase().trim()
        const tf = tagFilter.toLowerCase().trim()
        const result = sets.filter((e) => {
            if (projectFilter !== "all" && e.project !== projectFilter) return false
            const matchTag =
                !tf || e.tags.some((x) => x.toLowerCase().includes(tf)) || tf === e.project.toLowerCase()
            if (!q) return matchTag
            // Variable names are searchable; values are secrets and are not.
            const blob = `${e.project} ${e.environment} ${e.tags.join(" ")} ${e.variables.map((v) => v.key).join(" ")}`.toLowerCase()
            const notesMatch = e.notes.toLowerCase().includes(q)
            return matchTag && (blob.includes(q) || notesMatch)
        })
        return result.sort((a, b) => {
            if (sortOrder === "updatedDesc") return b.updatedAt - a.updatedAt
            if (sortOrder === "updatedAsc") return a.updatedAt - b.updatedAt
            return `${a.project}/${a.environment}`.localeCompare(`${b.project}/${b.environment}`)
        })
    }, [sets, debouncedSearch, tagFilter, projectFilter, sortOrder])

    const viewDotEnvRaw = useMemo(
        () => (viewingEntry ? formatDotEnv(viewingEntry.variables).trim() : ""),
        [viewingEntry]
    )
    const viewDotEnvHtml = useMemo(
        () => (viewDotEnvRaw ? highlightDotEnvSource(viewDotEnvRaw) : ""),
        [viewDotEnvRaw]
    )

    const confirmDelete = async () => {
        if (!deleteEntry) return
        try {
            await deleteEnvSetEntry(deleteEntry.id)
            deleteSet(deleteEntry.id)
            toast.success(tToast("deleted"))
        } catch {
            toast.error(tToast("deleteFailed"))
        } finally {
            setDeleteEntry(null)
        }
    }

    return (
        <ToolSidebarLayout
            toolId="environment-manager"
            icon={IconFolders}
            title={t("title")}
            sidebar={
                <ToolSidebarFilterList
                    items={projectFilters}
                    value={projectFilter}
                    onChange={setProjectFilter}
                    heading={t("projectsHeading")}
                />
            }
        >
            <div
                className={cn(
                    "flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto",
                    isMobile ? "px-3 pt-3 pb-24" : "px-4 py-4"
                )}
            >
                <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                    <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            className="pl-9"
                            placeholder={t("searchPlaceholder")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <Input
                        className="sm:max-w-[180px]"
                        placeholder={t("tagFilterPlaceholder")}
                        value={tagFilter}
                        onChange={(e) => setTagFilter(e.target.value)}
                        list="env-manager-tag-suggestions"
                    />
                    <datalist id="env-manager-tag-suggestions">
                        {allTags.map((tag) => (
                            <option key={tag} value={tag} />
                        ))}
                    </datalist>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="gap-1.5 shrink-0 h-9">
                                <ArrowUpDown className="h-3.5 w-3.5" />
                                {t(`sort.${sortOrder}`)}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {(["updatedDesc", "updatedAsc", "nameAsc"] as const).map((order) => (
                                <DropdownMenuItem key={order} onClick={() => setSortOrder(order)} className="justify-between gap-2">
                                    {t(`sort.${order}`)}
                                    {sortOrder === order && <Check className="h-3.5 w-3.5" />}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {!isMobile && canWrite && (
                        <Button className="shrink-0" onClick={() => openForm(null)}>
                            <Plus className="mr-2 h-4 w-4" /> {tForm("triggerAdd")}
                        </Button>
                    )}
                </div>

                {unreadable > 0 && (
                    <div role="status" className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-warning" aria-hidden />
                        <span>{t("unreadable", { count: unreadable })}</span>
                    </div>
                )}

                {isLoading ? (
                    <p className="text-muted-foreground text-sm">{t("loading")}</p>
                ) : sets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                        <FileCode2 className="h-8 w-8 mb-3 text-muted-foreground/60" />
                        <p className="text-sm font-medium text-foreground">{t("emptyTitle")}</p>
                        <p className="text-[13px] mt-1 max-w-sm">{t("emptyHint")}</p>
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                        <Search className="h-8 w-8 mb-3 text-muted-foreground/60" />
                        <p className="text-sm font-medium text-foreground">{t("noResultsTitle")}</p>
                        <p className="text-[13px] mt-1 max-w-sm">{t("noResultsHint")}</p>
                    </div>
                ) : (
                    <TooltipProvider>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 overflow-y-auto pb-4">
                            {filtered.map((entry) => (
                                <Card
                                    key={entry.id}
                                    className="flex flex-col rounded-xl shadow-elev-1"
                                >
                                    <CardHeader className="pb-2 space-y-1">
                                        <CardTitle className="text-[15px] font-semibold leading-tight">
                                            <span className={cn("mr-2 inline-block h-2 w-2 rounded-full align-middle", envAccentClass(entry.environment))} aria-hidden />
                                            {entry.project}
                                            <span className="text-muted-foreground font-normal"> / </span>
                                            <span className="font-semibold">{entry.environment}</span>
                                        </CardTitle>
                                        <p className="text-xs text-muted-foreground">
                                            {t("updatedAgo", {
                                                time: formatDistanceToNow(entry.updatedAt, { addSuffix: true }),
                                            })}
                                        </p>
                                    </CardHeader>
                                    <CardContent className="flex-1 flex flex-col gap-3 pt-0">
                                        {entry.tags.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                {entry.tags.map((tag) => {
                                                    const active = tagFilter.toLowerCase().trim() === tag.toLowerCase()
                                                    return (
                                                        <Badge
                                                            key={tag}
                                                            variant={active ? "default" : "secondary"}
                                                            className="text-xs"
                                                            onClick={() => setTagFilter(active ? "" : tag)}
                                                        >
                                                            {tag}
                                                        </Badge>
                                                    )
                                                })}
                                            </div>
                                        )}
                                        <p className="text-sm text-muted-foreground">
                                            {t("variableCount", {
                                                count: entry.variables.filter((v) => v.key.trim()).length,
                                            })}
                                        </p>
                                        {entry.notes.trim() && (
                                            <p className="text-xs text-muted-foreground line-clamp-2">{entry.notes}</p>
                                        )}
                                        <div className="flex gap-1 mt-auto pt-2">
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        aria-label={t("copyDotEnv")}
                                                        onClick={() =>
                                                            copyToClipboard(
                                                                formatDotEnv(entry.variables),
                                                                tToast("copiedDotEnv")
                                                            )
                                                        }
                                                    >
                                                        <Copy className="h-3.5 w-3.5" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipContent>{t("copyDotEnv")}</TooltipContent>
                                            </Tooltip>
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        aria-label={t("view")}
                                                        onClick={() => setViewingEntry(entry)}
                                                    >
                                                        <Eye className="h-3.5 w-3.5" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipContent>{t("view")}</TooltipContent>
                                            </Tooltip>
                                            {canWrite && (
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8"
                                                            aria-label={t("edit")}
                                                            onClick={() => openForm(entry)}
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </TooltipTrigger>
                                                    <TooltipContent>{t("edit")}</TooltipContent>
                                                </Tooltip>
                                            )}
                                            {canDelete && (
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8 text-destructive hover:text-destructive ml-auto"
                                                            aria-label={t("delete")}
                                                            onClick={() => setDeleteEntry(entry)}
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </TooltipTrigger>
                                                    <TooltipContent>{t("delete")}</TooltipContent>
                                                </Tooltip>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </TooltipProvider>
                )}
            </div>

            <EnvironmentSetDialog
                key={form.key}
                entry={form.entry}
                open={form.open}
                onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
                projects={projectFilters.slice(1).map((p) => p.label)}
            />

            {isMobile && canWrite && (
                <Button
                    className="fixed bottom-20 right-4 h-14 w-14 rounded-full shadow-elev-3 z-50 p-0"
                    size="icon"
                    onClick={() => openForm(null)}
                >
                    <Plus className="h-7 w-7" />
                    <span className="sr-only">{tForm("addSrOnly")}</span>
                </Button>
            )}

            {isMobile ? (
                <Drawer open={!!viewingEntry} onOpenChange={(o) => !o && setViewingEntry(null)}>
                    <DrawerContent className="max-h-[96vh] flex flex-col overflow-hidden p-0">
                        {viewingEntry && (
                            <>
                                <DrawerHeader className="shrink-0 space-y-1 px-4 pb-2 pt-4 text-left">
                                    <DrawerTitle className="text-[17px] leading-tight">
                                        {viewingEntry.project}
                                        <span className="text-muted-foreground font-normal"> / </span>
                                        <span className="font-semibold">{viewingEntry.environment}</span>
                                    </DrawerTitle>
                                    <p className="text-sm text-muted-foreground">{t("viewDialogSubtitle")}</p>
                                </DrawerHeader>
                                <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-hidden px-4 pb-2">
                                    {viewingEntry.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                            {viewingEntry.tags.map((tag) => (
                                                <Badge key={tag} variant="secondary" className="text-xs">
                                                    {tag}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                    {viewingEntry.notes.trim() && (
                                        <div className="space-y-1">
                                            <p className="text-xs font-medium text-muted-foreground">
                                                {t("viewNotesHeading")}
                                            </p>
                                            <p className="text-sm text-foreground whitespace-pre-wrap">{viewingEntry.notes}</p>
                                        </div>
                                    )}
                                    <ScrollArea className="dotenv-modal-hl min-h-[min(55vh,520px)] flex-1 basis-0 rounded-xl border border-border bg-muted/40">
                                        {viewDotEnvRaw ? (
                                            <pre className="m-0 break-all whitespace-pre-wrap p-4 text-left font-mono text-sm leading-relaxed">
                                                <code
                                                    className="hljs language-properties !bg-transparent"
                                                    // highlight.js escapes the .env text it is handed.
                                                    // threatcrush-disable-next-line js-unescaped-html-sink
                                                    dangerouslySetInnerHTML={{ __html: viewDotEnvHtml }}
                                                />
                                            </pre>
                                        ) : (
                                            <p className="p-4 text-sm text-muted-foreground">{t("viewNoVariables")}</p>
                                        )}
                                    </ScrollArea>
                                </div>
                                <DrawerFooter className="px-4 py-4 border-t border-border shrink-0 gap-3 flex-col justify-end">
                                    <Button
                                        type="button"
                                        className="gap-1.5 w-full h-12 text-base"
                                        onClick={() =>
                                            copyToClipboard(
                                                formatDotEnv(viewingEntry.variables),
                                                tToast("copiedDotEnv")
                                            )
                                        }
                                    >
                                        <Copy className="h-5 w-5" />
                                        {t("copyDotEnv")}
                                    </Button>
                                    <Button type="button" variant="outline" className="w-full h-12 text-base" onClick={() => setViewingEntry(null)}>
                                        {t("closeView")}
                                    </Button>
                                </DrawerFooter>
                            </>
                        )}
                    </DrawerContent>
                </Drawer>
            ) : (
                <Dialog open={!!viewingEntry} onOpenChange={(o) => !o && setViewingEntry(null)}>
                    <DialogContent className="flex h-[min(92vh,800px)] w-[min(95vw,780px)] max-w-[min(95vw,780px)] max-h-[min(92vh,800px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(95vw,780px)]">
                        {viewingEntry && (
                            <>
                                <DialogHeader className="shrink-0 space-y-1 px-6 pb-2 pt-6 text-left">
                                    <DialogTitle className="text-[17px] leading-tight">
                                        {viewingEntry.project}
                                        <span className="text-muted-foreground font-normal"> / </span>
                                        <span className="font-semibold">{viewingEntry.environment}</span>
                                    </DialogTitle>
                                    <p className="text-sm text-muted-foreground">{t("viewDialogSubtitle")}</p>
                                </DialogHeader>
                                <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-hidden px-6 pb-2">
                                    {viewingEntry.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                            {viewingEntry.tags.map((tag) => (
                                                <Badge key={tag} variant="secondary" className="text-xs">
                                                    {tag}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                    {viewingEntry.notes.trim() && (
                                        <div className="space-y-1">
                                            <p className="text-xs font-medium text-muted-foreground">
                                                {t("viewNotesHeading")}
                                            </p>
                                            <p className="text-sm text-foreground whitespace-pre-wrap">{viewingEntry.notes}</p>
                                        </div>
                                    )}
                                    <ScrollArea className="dotenv-modal-hl min-h-[min(48vh,520px)] flex-1 basis-0 rounded-xl border border-border bg-muted/40 sm:min-h-[min(58vh,680px)]">
                                        {viewDotEnvRaw ? (
                                            <pre className="m-0 break-all whitespace-pre-wrap p-4 text-left font-mono text-sm leading-relaxed">
                                                <code
                                                    className="hljs language-properties !bg-transparent"
                                                    // highlight.js escapes the .env text it is handed.
                                                    // threatcrush-disable-next-line js-unescaped-html-sink
                                                    dangerouslySetInnerHTML={{ __html: viewDotEnvHtml }}
                                                />
                                            </pre>
                                        ) : (
                                            <p className="p-4 text-sm text-muted-foreground">{t("viewNoVariables")}</p>
                                        )}
                                    </ScrollArea>
                                </div>
                                <DialogFooter className="px-6 py-4 border-t border-border shrink-0 gap-2 sm:gap-2 flex-row flex-wrap justify-end">
                                    <Button type="button" variant="outline" onClick={() => setViewingEntry(null)}>
                                        {t("closeView")}
                                    </Button>
                                    <Button
                                        type="button"
                                        className="gap-1.5"
                                        onClick={() =>
                                            copyToClipboard(
                                                formatDotEnv(viewingEntry.variables),
                                                tToast("copiedDotEnv")
                                            )
                                        }
                                    >
                                        <Copy className="h-4 w-4" />
                                        {t("copyDotEnv")}
                                    </Button>
                                </DialogFooter>
                            </>
                        )}
                    </DialogContent>
                </Dialog>
            )}

            <AlertDialog open={!!deleteEntry} onOpenChange={(o) => !o && setDeleteEntry(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("deleteDialogTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {deleteEntry && (
                                <span>
                                    <strong>{deleteEntry.project} / {deleteEntry.environment}</strong>
                                    {" — "}
                                </span>
                            )}
                            {t("deleteDialogDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmDelete}>{t("confirmDelete")}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </ToolSidebarLayout>
    )
}
