"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll"
import { usePasswordStore, type PasswordEntry } from "@/store/password-store"
import { useMasterKeyStore } from "@/store/master-key-store"
import { useTabStore } from "@/store/tab-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    Search, Lock, MoreVertical, MoreHorizontal, FileJson, Plus, ShieldCheck, ShieldX, AlertTriangle, Repeat,
    Link2Off, X, ArrowUpDown, LayoutGrid, List, Star, Clock, Keyboard, Copy, FilterX,
} from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { IconShieldLock } from "@tabler/icons-react"
import { ToolSidebarFilterList, ToolSidebarLayout, type ToolSidebarFilterItem } from "@/components/tools/tool-sidebar"
import { CLIPBOARD_CLEAR_SECONDS, copyWithAutoClear } from "@/lib/clipboard-autoclear"
import { calculatePasswordStrength, getPasswordAgeStatus } from "@/lib/password-utils"
import { usePasswordStrengthReady } from "@/lib/use-password-strength"
import { useVaultIconsEnabled } from "@/lib/vault-icon-pref"
import { passwordAge, reusedIds, sortEntries, type PasswordFields, type VaultSort } from "@/lib/password-entry"
import { computeTotp, decodeBase32Secret } from "@/lib/totp-compute"
import { openExternal } from "@/lib/desktop/external-links"
import { usePaletteActions, type PaletteActionGroup } from "@/lib/palette-actions"
import { useIsMobile } from "@/components/hooks/use-mobile"
import { MOD_KEY, ShortcutSheet, type ShortcutGroup } from "@/components/shortcut-sheet"
import { useTranslations } from "use-intl"
import { EditPasswordDialog } from "./edit-password-dialog"
import { AddPasswordDialog } from "./add-password-dialog"
import { ImportExportDialog } from "./import-export-dialog"
import { PasswordItemSwipeable } from "./password-item-swipeable"
import { PasswordCard } from "./password-card"
import { SecurityDashboard } from "./security-dashboard"
import { BreachCheckDialog } from "./breach-check-dialog"
import { PasswordDetail, PasswordDetailEmpty } from "./password-detail"
import { PasswordRow, type CopyKind } from "./password-row"
import { useVaultActions } from "./use-vault-actions"

type QuickFilter = "all" | "favorites" | "weak" | "reused" | "old" | "no-url" | "breached"

const TOOL_PATH = "/app/password-manager"
const SORT_KEY = "password-manager-sort"
const VIEW_KEY = "password-manager-view"

const overlayOpen = () =>
    !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]:not([data-vault-list])')

async function currentTotp(secret: string): Promise<string> {
    return computeTotp(decodeBase32Secret(secret), Date.now(), 30, 6)
}

export function PasswordList() {
    const t = useTranslations("PasswordManager.list")
    const tToast = useTranslations("PasswordManager.toasts")
    const tShort = useTranslations("PasswordManager.shortcuts")
    const tPage = useTranslations("PasswordManager.page")
    const strengthReady = usePasswordStrengthReady()
    // Opt-in: fetching a site icon discloses the domain to a third-party
    // service, and for a vault that set of domains is the user's account list.
    const showIcons = useVaultIconsEnabled()
    const { passwords, clearPasswords, isLoading, breachResults, breachStatus, undecryptable } = usePasswordStore()
    const lockVault = useMasterKeyStore((s) => s.lock)
    const actions = useVaultActions()
    const isMobile = useIsMobile()
    const toolActive = useTabStore((s) => s.activeTabPath === TOOL_PATH)
    const searchInputRef = useRef<HTMLInputElement>(null)

    const [searchTerm, setSearchTerm] = useState("")
    const [quickFilter, setQuickFilter] = useState<QuickFilter>("all")
    const [tagFilter, setTagFilter] = useState("all")
    const [sortBy, setSortByState] = useState<VaultSort>(() => {
        const saved = typeof window !== "undefined" ? window.localStorage.getItem(SORT_KEY) : null
        return saved === "date" || saved === "strength" ? saved : "name"
    })
    const setSortBy = (v: VaultSort) => {
        setSortByState(v)
        window.localStorage.setItem(SORT_KEY, v)
    }
    const [viewMode, setViewMode] = useState<"grid" | "list">("grid") // mobile only
    const [desktopView, setDesktopViewState] = useState<"grid" | "list">(() => {
        const saved = typeof window !== "undefined" ? window.localStorage.getItem(VIEW_KEY) : null
        return saved === "grid" ? "grid" : "list"
    })
    const setDesktopView = (v: "grid" | "list") => {
        setDesktopViewState(v)
        window.localStorage.setItem(VIEW_KEY, v)
    }
    const [visiblePasswords, setVisiblePasswords] = useState<Set<string>>(new Set())
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [addOpen, setAddOpen] = useState(false)
    const [importOpen, setImportOpen] = useState(false)
    const [breachDialogOpen, setBreachDialogOpen] = useState(false)
    const [shortcutsOpen, setShortcutsOpen] = useState(false)
    const [pendingDelete, setPendingDelete] = useState<PasswordEntry | null>(null)
    const [cardEditing, setCardEditing] = useState<PasswordEntry | null>(null)

    // ----- Derived: one strength score per entry, computed once per change -----
    const scores = useMemo(() => {
        const m = new Map<string, number>()
        for (const p of passwords) m.set(p.id, calculatePasswordStrength(p.password))
        return m
        // strengthReady: scores come from the fallback until the dictionaries land.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [passwords, strengthReady])
    const score = useCallback((e: PasswordEntry) => scores.get(e.id) ?? 0, [scores])
    const reused = useMemo(() => reusedIds(passwords), [passwords])
    const breached = useMemo(() => {
        const ids = new Set<string>()
        if (breachStatus === "done") breachResults.forEach((r, id) => r.status === "breached" && ids.add(id))
        return ids
    }, [breachResults, breachStatus])
    const isWeak = useCallback((e: PasswordEntry) => score(e) <= 2, [score])
    const isOld = (e: PasswordEntry) => getPasswordAgeStatus(passwordAge(e)) === "critical"

    const matches: Record<QuickFilter, (e: PasswordEntry) => boolean> = {
        all: () => true,
        favorites: (e) => !!e.favorite,
        weak: isWeak,
        reused: (e) => reused.has(e.id),
        old: isOld,
        "no-url": (e) => !e.url?.trim(),
        breached: (e) => breached.has(e.id),
    }

    const filtered = useMemo(() => {
        const q = searchTerm.trim().toLowerCase()
        const hits = passwords.filter((p) =>
            (!q ||
                p.service.toLowerCase().includes(q) ||
                p.username.toLowerCase().includes(q) ||
                !!p.url?.toLowerCase().includes(q) ||
                !!p.tags?.some((tag) => tag.toLowerCase().includes(q))) &&
            matches[quickFilter](p) &&
            (tagFilter === "all" || !!p.tags?.includes(tagFilter))
        )
        return sortEntries(hits, sortBy, score)
        // `matches` is rebuilt each render from the deps listed here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [passwords, searchTerm, quickFilter, tagFilter, sortBy, score, reused, breached])

    const count = (f: QuickFilter) => passwords.filter(matches[f]).length
    const securityFilters: ToolSidebarFilterItem[] = [
        { id: "all", label: t("filters.all"), count: passwords.length },
        { id: "favorites", label: t("filters.favorites"), count: count("favorites"), icon: Star },
        { id: "weak", label: t("filters.weak"), count: count("weak"), icon: AlertTriangle },
        { id: "reused", label: t("filters.reused"), count: count("reused"), icon: Repeat },
        { id: "old", label: t("filters.old"), count: count("old"), icon: Clock },
        { id: "no-url", label: t("filters.noUrl"), count: count("no-url"), icon: Link2Off },
        ...(breachStatus === "done"
            ? [{ id: "breached", label: t("filters.breached"), count: breached.size, icon: ShieldX }]
            : []),
    ]

    const tagFilters: ToolSidebarFilterItem[] = useMemo(() => {
        const counts = new Map<string, number>()
        passwords.forEach((p) => p.tags?.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
        return [...counts.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([tag, n]) => ({ id: tag, label: tag, count: n }))
    }, [passwords])

    // Desktop always shows something on the right: the selection, else the first row.
    const current = filtered.find((e) => e.id === selectedId) ?? (isMobile ? null : filtered[0] ?? null)
    const editing = !!current && editingId === current.id
    const filtersActive = quickFilter !== "all" || tagFilter !== "all" || !!searchTerm

    // ----- Actions -----
    const copy = useCallback(async (text: string, kind: CopyKind = "Password") => {
        const label =
            kind === "Username" ? tToast("copiedUsername") : kind === "TOTP" ? tToast("copiedTotp") : tToast("copiedPassword")
        // Held in an object because the callback below reads it before it is
        // assigned: it fires either when the clear runs or when a later copy
        // supersedes this one, and the "clears in 30s" notice is stale in both.
        const notice: { id?: string | number } = {}
        try {
            await copyWithAutoClear(text, () => {
                if (notice.id !== undefined) toast.dismiss(notice.id)
            })
        } catch {
            // A refused clipboard write must not be reported as a copy.
            toast.error(tToast("copyFailed"))
            return
        }
        notice.id = toast.success(label, {
            description: t("clipboardClears", { seconds: CLIPBOARD_CLEAR_SECONDS }),
            duration: CLIPBOARD_CLEAR_SECONDS * 1000,
        })
    }, [t, tToast])

    const copyTotp = useCallback(async (entry: PasswordEntry) => {
        if (!entry.totpSecret) return
        try {
            await copy(await currentTotp(entry.totpSecret), "TOTP")
        } catch {
            toast.error(tToast("copyFailed"))
        }
    }, [copy, tToast])

    // Copy first: opening the browser takes focus, and a clipboard write
    // without focus is refused.
    const openSite = useCallback(async (entry: PasswordEntry) => {
        if (!entry.url) return
        await copy(entry.password, "Password")
        void openExternal(entry.url).catch((e) => console.error("open link failed", e))
    }, [copy])

    const lock = useCallback(() => {
        clearPasswords()
        lockVault()
        toast.success(tToast("vaultLocked"))
    }, [clearPasswords, lockVault, tToast])

    const clearFilters = useCallback(() => {
        setSearchTerm("")
        setQuickFilter("all")
        setTagFilter("all")
    }, [])

    const select = useCallback((id: string) => {
        setSelectedId(id)
        setEditingId(null)
        requestAnimationFrame(() =>
            document.querySelector(`[data-entry-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" })
        )
    }, [])

    // From the breach dialog: make sure the entry is visible, then show it.
    const reveal = useCallback((id: string) => {
        clearFilters()
        select(id)
    }, [clearFilters, select])

    const saveEdit = useCallback(
        (entry: PasswordEntry, fields: PasswordFields) => actions.update(entry, fields),
        [actions],
    )

    const confirmDelete = async () => {
        if (!pendingDelete) return
        const entry = pendingDelete
        setPendingDelete(null)
        // Keep the panel on a neighbour rather than jumping to the top.
        const i = filtered.findIndex((e) => e.id === entry.id)
        const next = filtered[i + 1] ?? filtered[i - 1]
        if (await actions.remove(entry)) setSelectedId(next?.id ?? null)
    }

    // ----- Keyboard (desktop list) -----
    const keys = useRef({ filtered, current, editing, searchTerm, isMobile, toolActive, desktopView })
    const acts = useRef({ copy, copyTotp, openSite, lock, select, toggleFavorite: actions.toggleFavorite })
    useLayoutEffect(() => {
        keys.current = { filtered, current, editing, searchTerm, isMobile, toolActive, desktopView }
        acts.current = { copy, copyTotp, openSite, lock, select, toggleFavorite: actions.toggleFavorite }
    })

    useEffect(() => {
        const move = (delta: number) => {
            const { filtered, current } = keys.current
            if (filtered.length === 0) return
            const i = current ? filtered.findIndex((e) => e.id === current.id) : -1
            const next = Math.min(filtered.length - 1, Math.max(0, i + delta))
            acts.current.select(filtered[next].id)
        }

        const onKeyDown = (e: KeyboardEvent) => {
            // `key` is undefined for IME composition / autofill events.
            if (!e.key) return
            const k = keys.current
            const a = acts.current
            // Inactive tool tabs stay mounted under display:none.
            if (!k.toolActive || !searchInputRef.current || searchInputRef.current.offsetParent === null) return
            const el = e.target as HTMLElement | null
            const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || el?.isContentEditable
            const mod = e.metaKey || e.ctrlKey
            const handled = () => e.preventDefault()

            if (mod && e.shiftKey && e.code === "KeyL") return handled(), a.lock()

            if (el === searchInputRef.current && (e.key === "Escape" || e.key === "ArrowDown" || e.key === "Enter")) {
                handled()
                if (e.key === "Escape") setSearchTerm("")
                searchInputRef.current?.blur()
                if (e.key !== "Escape") move(e.key === "Enter" ? 0 : 1)
                return
            }
            if (typing || overlayOpen() || k.isMobile) return

            if (e.key === "Escape" && k.editing) return setEditingId(null)
            if (k.editing) return
            const cur = k.current

            if (mod && e.code === "KeyC") {
                // Leave a real text selection to the native copy.
                if (!cur || window.getSelection()?.toString()) return
                handled()
                if (e.altKey) return void a.copyTotp(cur)
                if (e.shiftKey) return void a.copy(cur.username, "Username")
                return void a.copy(cur.password, "Password")
            }
            if (mod && (e.key === "Backspace" || e.key === "Delete")) {
                if (!cur) return
                handled()
                return setPendingDelete(cur)
            }
            if (mod || e.altKey) return

            if (e.key === "/") return handled(), searchInputRef.current?.focus()
            if (e.key === "?") return handled(), setShortcutsOpen(true)
            if (e.key === "Escape" && k.searchTerm) return setSearchTerm("")

            switch (e.key.toLowerCase()) {
                case "j":
                case "arrowdown":
                    return handled(), move(1)
                case "k":
                case "arrowup":
                    return handled(), move(-1)
                case "n":
                    return handled(), setAddOpen(true)
                case "e":
                case "enter":
                    if (!cur) return
                    handled()
                    // No detail panel in grid view — edit opens the dialog instead.
                    return k.desktopView === "grid" ? setCardEditing(cur) : setEditingId(cur.id)
                case "f":
                    if (!cur) return
                    handled()
                    return void a.toggleFavorite(cur)
                case "o":
                    if (!cur?.url) return
                    handled()
                    return void a.openSite(cur)
            }
        }

        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [])

    // ----- ⌘K palette (while the vault is in front) -----
    const paletteGroup = useMemo((): PaletteActionGroup | null => {
        if (!toolActive) return null
        const filterAction = (f: QuickFilter, label: string, Icon: React.ElementType) => ({
            id: `pm-filter-${f}`, title: label, keywords: [t("filters.heading")], Icon,
            run: () => { setTagFilter("all"); setQuickFilter(f) },
        })
        return {
            heading: tPage("title"),
            actions: [
                { id: "pm-new", title: t("addPassword"), hint: "N", Icon: Plus, run: () => setAddOpen(true) },
                ...(current ? [{
                    id: "pm-copy", title: `${tShort("copyPassword")}: ${current.service}`, hint: `${MOD_KEY}C`, Icon: Copy,
                    run: () => void copy(current.password, "Password"),
                }] : []),
                { id: "pm-breach", title: t("breachCheck"), Icon: ShieldX, run: () => setBreachDialogOpen(true) },
                { id: "pm-import", title: t("importExport"), Icon: FileJson, run: () => setImportOpen(true) },
                { id: "pm-lock", title: t("lockVault"), hint: `${MOD_KEY}⇧L`, Icon: Lock, run: lock },
                { id: "pm-shortcuts", title: tShort("title"), hint: "?", Icon: Keyboard, run: () => setShortcutsOpen(true) },
                ...(filtersActive ? [{ id: "pm-clear", title: t("reset"), Icon: FilterX, run: clearFilters }] : []),
                filterAction("favorites", t("filters.favorites"), Star),
                filterAction("weak", t("filters.weak"), AlertTriangle),
                filterAction("reused", t("filters.reused"), Repeat),
                filterAction("old", t("filters.old"), Clock),
                ...(breachStatus === "done" ? [filterAction("breached", t("filters.breached"), ShieldX)] : []),
            ],
        }
    }, [toolActive, t, tPage, tShort, current, copy, lock, filtersActive, clearFilters, breachStatus])
    usePaletteActions("password-manager", paletteGroup)

    const shortcutGroups: ShortcutGroup[] = [
        {
            heading: tShort("navigate"),
            rows: [
                [["J", "↓"], tShort("next")],
                [["K", "↑"], tShort("previous")],
                [["/"], tShort("search")],
                [["Esc"], tShort("clear")],
            ],
        },
        {
            heading: tShort("copy"),
            rows: [
                [[MOD_KEY, "C"], tShort("copyPassword")],
                [[MOD_KEY, "⇧", "C"], tShort("copyUsername")],
                [[MOD_KEY, "⌥", "C"], tShort("copyTotp")],
                [["O"], tShort("openSite")],
            ],
        },
        {
            heading: tShort("actions"),
            rows: [
                [["N"], tShort("newEntry")],
                [["E", "Enter"], tShort("edit")],
                [["F"], tShort("favorite")],
                [[MOD_KEY, "⌫"], tShort("delete")],
                [[MOD_KEY, "Enter"], tShort("save")],
                [[MOD_KEY, "⇧", "L"], tShort("lock")],
            ],
        },
    ]

    // ----- Mobile paging -----
    const mobileScrollerRef = useRef<HTMLDivElement>(null)
    const { displayCount: mobileDisplayCount, sentinelRef: mobileSentinelRef, hasMore: mobileHasMore } = useInfiniteScroll({
        totalCount: filtered.length,
        resetKey: `${searchTerm}-${quickFilter}-${tagFilter}-${sortBy}`,
        scrollContainerRef: mobileScrollerRef,
    })
    const mobilePasswords = filtered.slice(0, mobileDisplayCount)
    const toggleVisibility = (id: string) =>
        setVisiblePasswords((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })

    // ----- Shared overlays -----
    const overlays = (
        <>
            <AddPasswordDialog open={addOpen} onOpenChange={setAddOpen} onCreated={(e) => select(e.id)} />
            <ImportExportDialog open={importOpen} onOpenChange={setImportOpen} />
            <BreachCheckDialog open={breachDialogOpen} onOpenChange={setBreachDialogOpen} onSelectEntry={isMobile ? undefined : reveal} />
            <ShortcutSheet title={tShort("title")} groups={shortcutGroups} open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
            <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("deleteDialogTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {pendingDelete?.service} · {t("deleteDialogUndo")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            {t("delete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            {cardEditing && (
                <EditPasswordDialog entry={cardEditing} open onOpenChange={(open) => !open && setCardEditing(null)} />
            )}
        </>
    )

    if (isLoading) {
        return (
            <div className={cn("flex flex-col items-center justify-center text-center space-y-4", isMobile ? "min-h-[60vh]" : "py-16")}>
                <div className="animate-spin rounded-full h-6 w-6 border-2 border-muted-foreground/30 border-t-muted-foreground"></div>
                <p className="text-sm text-muted-foreground">{t("loading")}</p>
            </div>
        )
    }

    const undecryptableNotice = undecryptable > 0 && (
        <div role="status" className="mb-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/[0.08] px-3 py-2 text-xs text-warning">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{t("undecryptable", { count: undecryptable })}</span>
        </div>
    )

    if (passwords.length === 0) {
        return (
            <div className={cn("flex flex-col items-center justify-center text-center gap-3", isMobile ? "min-h-[50vh] px-8" : "h-full py-16")}>
                {undecryptableNotice}
                <Lock className="h-8 w-8 text-muted-foreground/60" />
                <div className="space-y-1">
                    <h3 className="text-sm font-medium">{t("emptyTitle")}</h3>
                    <p className="text-muted-foreground text-[13px] max-w-[280px]">{t("emptyHint")}</p>
                </div>
                <div className={cn("flex flex-col items-center gap-2", isMobile && "mt-4")}>
                    <Button size={isMobile ? "lg" : "default"} onClick={() => setAddOpen(true)}>
                        <Plus className="mr-2 h-4 w-4" /> {t("addPassword")}
                    </Button>
                    <Button variant="outline" size={isMobile ? "lg" : "default"} onClick={() => setImportOpen(true)}>
                        <FileJson className="mr-2 h-4 w-4" /> {t("importExport")}
                    </Button>
                </div>
                {overlays}
            </div>
        )
    }

    const sortSelect = (
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as VaultSort)}>
            <SelectTrigger className="h-8 w-[140px] text-xs gap-1.5" aria-label={t("sortAria")}>
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="name">{t("sortName")}</SelectItem>
                <SelectItem value="date">{t("sortDate")}</SelectItem>
                <SelectItem value="strength">{t("sortStrength")}</SelectItem>
            </SelectContent>
        </Select>
    )

    const viewToggle = (value: "grid" | "list", onChange: (v: "grid" | "list") => void, compact = false) => (
        <div className="flex items-center gap-0.5 rounded-lg p-0.5 bg-foreground/[0.05]">
            {(["grid", "list"] as const).map((mode) => (
                <Button
                    key={mode}
                    variant="ghost"
                    size="icon"
                    className={cn(
                        "rounded-md",
                        compact ? "h-7 w-7" : "h-8 w-8",
                        value === mode ? "bg-card text-foreground shadow-elev-1 hover:bg-card" : "text-muted-foreground hover:text-foreground"
                    )}
                    onClick={() => onChange(mode)}
                    aria-label={mode === "grid" ? t("gridViewAria") : t("listViewAria")}
                    aria-pressed={value === mode}
                >
                    {mode === "grid"
                        ? <LayoutGrid className={compact ? "h-3.5 w-3.5" : "h-4.5 w-4.5"} />
                        : <List className={compact ? "h-3.5 w-3.5" : "h-4.5 w-4.5"} />}
                </Button>
            ))}
        </div>
    )

    const breachBadge = breached.size > 0 && (
        <span className="ml-auto h-5 min-w-5 rounded-full bg-destructive/[0.12] text-destructive text-[10px] tabular-nums flex items-center justify-center font-semibold px-1">
            {breached.size}
        </span>
    )

    return (
        <ToolSidebarLayout
            toolId="password-manager"
            icon={IconShieldLock}
            title={t("title")}
            actions={
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("addPassword")} title={`${t("addPassword")} (N)`} onClick={() => setAddOpen(true)}>
                    <Plus className="h-4 w-4" />
                </Button>
            }
            sidebar={
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <ToolSidebarFilterList
                        items={securityFilters}
                        value={quickFilter}
                        onChange={(id) => setQuickFilter(id as QuickFilter)}
                        heading={t("filters.heading")}
                        railGroupId="security"
                    />
                    {tagFilters.length > 0 && (
                        <ToolSidebarFilterList
                            items={[{ id: "all", label: t("filters.allTags") }, ...tagFilters]}
                            value={tagFilter}
                            onChange={setTagFilter}
                            heading={t("filters.tagsHeading")}
                            railGroupId="tags"
                        />
                    )}
                </div>
            }
        >
            <div className={cn(isMobile ? "flex flex-col h-full" : "flex-1 flex flex-col min-h-0 px-4 py-4")}>
                {isMobile ? (
                    <div className="sticky top-0 z-50 glass-bar border-b border-border pb-4 pt-2 shrink-0">
                        <div className="flex items-center gap-2 px-4 py-2">
                            <div className="relative flex-1 h-10">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-muted-foreground" />
                                <Input
                                    ref={searchInputRef}
                                    placeholder={t("searchPlaceholderMobile")}
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="pl-10 h-10 bg-foreground/[0.04] border-transparent text-sm"
                                />
                                {searchTerm && (
                                    <Button variant="ghost" size="icon" className="absolute right-1 top-1 h-8 w-8" onClick={() => setSearchTerm("")} aria-label={t("reset")}>
                                        <X className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                            {viewToggle(viewMode, setViewMode)}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground/80" aria-label={t("more")}>
                                        <MoreVertical className="h-5 w-5" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56">
                                    <DropdownMenuItem onClick={() => setImportOpen(true)} className="gap-2">
                                        <FileJson className="h-4 w-4" /> {t("importExport")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => setBreachDialogOpen(true)} className="gap-2">
                                        <ShieldX className="h-4 w-4" /> <span>{t("breachCheck")}</span> {breachBadge}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={lock} className="gap-2">
                                        <Lock className="h-4 w-4" /> {t("lockVault")}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>

                        <div className="px-4 mt-2 mb-1 flex items-center gap-2">
                            <div className="flex-1">
                                <h1 className="text-2xl font-semibold tracking-[-0.01em] text-foreground">{t("allPasswordsTitle")}</h1>
                                <p className="text-sm text-muted-foreground mt-0.5">{t("passwordCount", { count: passwords.length })}</p>
                            </div>
                            <Drawer>
                                <DrawerTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full shrink-0 text-muted-foreground" aria-label={t("vaultHealthDrawerTitle")}>
                                        <ShieldCheck className="h-5 w-5" />
                                    </Button>
                                </DrawerTrigger>
                                <DrawerContent className="max-h-[85vh]">
                                    <DrawerHeader className="border-b border-border pb-4 mb-4">
                                        <DrawerTitle className="text-center font-semibold text-[17px]">{t("vaultHealthDrawerTitle")}</DrawerTitle>
                                    </DrawerHeader>
                                    <div className="px-4 pb-8 overflow-y-auto">
                                        <SecurityDashboard minimal={false} />
                                    </div>
                                </DrawerContent>
                            </Drawer>
                        </div>
                        <div className="px-4 pb-2 flex items-center gap-2 overflow-x-auto scrollbar-hide">
                            {securityFilters.map((f) => (
                                <Button
                                    key={f.id}
                                    size="sm"
                                    variant={quickFilter === f.id ? "default" : "outline"}
                                    className="h-7 rounded-full text-xs gap-1.5 shrink-0"
                                    onClick={() => setQuickFilter(f.id as QuickFilter)}
                                >
                                    {f.icon && <f.icon className="h-3 w-3" />} {f.label}
                                    {f.id !== "all" && !!f.count && <span className="font-semibold tabular-nums">({f.count})</span>}
                                </Button>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="flex gap-2 items-center shrink-0 pb-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                            <Input
                                ref={searchInputRef}
                                placeholder={t("searchPlaceholderDesktop")}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="pl-8 h-8 text-[13px]"
                            />
                            {searchTerm && (
                                <Button variant="ghost" size="icon" className="absolute right-0.5 top-0.5 h-7 w-7" onClick={() => setSearchTerm("")} aria-label={t("reset")}>
                                    <X className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                        {sortSelect}
                        {viewToggle(desktopView, setDesktopView, true)}
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setBreachDialogOpen(true)}
                            title={t("breachCheckTitle")}
                            className={cn("h-8 text-xs gap-1.5", breached.size > 0 && "text-destructive")}
                        >
                            <ShieldX className="h-3.5 w-3.5" /> {t("breachCheck")}
                            {breached.size > 0 && (
                                <span className="h-4 min-w-4 px-1 rounded-full bg-destructive/[0.12] text-destructive text-[10px] font-semibold tabular-nums flex items-center justify-center">
                                    {breached.size}
                                </span>
                            )}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={t("more")}>
                                    <MoreHorizontal className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                                <DropdownMenuItem onClick={() => setImportOpen(true)} className="gap-2">
                                    <FileJson className="h-4 w-4" /> {t("importExport")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setShortcutsOpen(true)} className="gap-2">
                                    <Keyboard className="h-4 w-4" /> {tShort("title")}
                                    <span className="ml-auto text-[11px] text-muted-foreground">?</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={lock} className="gap-2">
                                    <Lock className="h-4 w-4" /> {t("lockVault")}
                                    <span className="ml-auto text-[11px] text-muted-foreground">{MOD_KEY}⇧L</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                )}

                {!isMobile && (
                    <div className="mb-3 flex items-center gap-2 min-h-7">
                        {filtersActive && (
                            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={clearFilters}>
                                <X className="h-3.5 w-3.5 mr-1" /> {t("reset")}
                            </Button>
                        )}
                        <div className="ml-auto text-[11px] text-muted-foreground/70 hidden lg:block">{t("shortcutsHint")}</div>
                    </div>
                )}

                {!isMobile && undecryptableNotice}
                {isMobile && undecryptable > 0 && <div className="px-4 pt-3">{undecryptableNotice}</div>}

                {isMobile ? (
                    filtered.length === 0 ? (
                        <p className="py-16 px-8 text-center text-sm text-muted-foreground">{t("noResults", { query: searchTerm })}</p>
                    ) : (
                        <div ref={mobileScrollerRef} className="flex-1 overflow-y-auto pb-24">
                            {viewMode === "grid" ? (
                                <div className="grid grid-cols-2 gap-3 px-4 pt-2">
                                    {mobilePasswords.map((entry) => (
                                        <PasswordCard
                                            key={entry.id}
                                            entry={entry}
                                            isVisible={visiblePasswords.has(entry.id)}
                                            isReused={reused.has(entry.id)}
                                            onToggleVisibility={toggleVisibility}
                                            onCopy={copy}
                                            onDelete={(id) => setPendingDelete(passwords.find((p) => p.id === id) ?? null)}
                                            onEdit={setCardEditing}
                                        />
                                    ))}
                                    {/* sentinel — callback ref re-attaches when view mode changes */}
                                    <div ref={mobileSentinelRef} className="col-span-2" />
                                </div>
                            ) : (
                                <div className="px-4 pt-2 space-y-3">
                                    {mobilePasswords.map((entry) => (
                                        <PasswordItemSwipeable
                                            key={entry.id}
                                            entry={entry}
                                            onCopy={(text) => copy(text)}
                                            onDelete={(id) => setPendingDelete(passwords.find((p) => p.id === id) ?? null)}
                                            onEdit={setCardEditing}
                                            onToggleVisibility={toggleVisibility}
                                            isVisible={visiblePasswords.has(entry.id)}
                                        />
                                    ))}
                                    <div ref={mobileSentinelRef} />
                                </div>
                            )}
                            {mobileHasMore && (
                                <div className="flex justify-center py-4">
                                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                                </div>
                            )}
                        </div>
                    )
                ) : desktopView === "grid" ? (
                    filtered.length === 0 ? (
                        <p className="py-12 px-4 text-center text-sm text-muted-foreground">{t("noResults", { query: searchTerm })}</p>
                    ) : (
                        /* ponytail: renders every card; fine to a few thousand entries, virtualise past that. */
                        <div className="flex-1 min-h-0 overflow-y-auto pb-4">
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                                {filtered.map((entry) => (
                                    <PasswordCard
                                        key={entry.id}
                                        entry={entry}
                                        selected={entry.id === current?.id}
                                        isVisible={visiblePasswords.has(entry.id)}
                                        isReused={reused.has(entry.id)}
                                        onToggleVisibility={toggleVisibility}
                                        onCopy={copy}
                                        onDelete={(id) => setPendingDelete(passwords.find((p) => p.id === id) ?? null)}
                                        onEdit={setCardEditing}
                                    />
                                ))}
                            </div>
                        </div>
                    )
                ) : (
                    <div className="flex-1 min-h-0 grid grid-cols-[minmax(240px,340px)_1fr] gap-3">
                        {/* ponytail: renders every row; fine to a few thousand entries, virtualise past that. */}
                        <div
                            role="listbox"
                            data-vault-list
                            aria-label={t("listAria")}
                            className="min-h-0 overflow-y-auto rounded-xl border border-border bg-card shadow-elev-1 p-1"
                        >
                            {filtered.length === 0 ? (
                                <p className="py-12 px-4 text-center text-sm text-muted-foreground">{t("noResults", { query: searchTerm })}</p>
                            ) : (
                                filtered.map((entry) => (
                                    <PasswordRow
                                        key={entry.id}
                                        entry={entry}
                                        selected={entry.id === current?.id}
                                        weak={isWeak(entry)}
                                        reused={reused.has(entry.id)}
                                        breached={breached.has(entry.id)}
                                        showIcon={showIcons}
                                        onSelect={select}
                                    />
                                ))
                            )}
                        </div>
                        <div className="min-h-0 rounded-xl border border-border bg-card shadow-elev-1 overflow-hidden">
                            {current ? (
                                <PasswordDetail
                                    key={current.id}
                                    entry={current}
                                    score={score(current)}
                                    isReused={reused.has(current.id)}
                                    breach={breachStatus === "done" ? breachResults.get(current.id) : undefined}
                                    editing={editing}
                                    onEditingChange={(on) => setEditingId(on ? current.id : null)}
                                    onSave={saveEdit}
                                    onCopy={copy}
                                    onToggleFavorite={actions.toggleFavorite}
                                    onOpenSite={openSite}
                                    onDelete={setPendingDelete}
                                />
                            ) : (
                                <PasswordDetailEmpty />
                            )}
                        </div>
                    </div>
                )}

                {overlays}
            </div>
        </ToolSidebarLayout>
    )
}
