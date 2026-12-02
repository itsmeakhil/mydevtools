"use client"

import * as React from "react"
import { activateProps } from "@/lib/a11y"
import { X, Plus, Copy, Plug, Boxes } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ApiRequestState } from "./types"
import { getApiClientRequestDisplayName } from "./display-name"
import { isTabDirty } from "@/lib/api-client/saved-request"
import { isMacPlatform, shortcutHint } from "@/lib/api-client/shortcuts"
import { useTranslations } from "use-intl"

interface TabBarProps {
    tabs: ApiRequestState[]
    activeTabId: string
    onTabChange: (id: string) => void
    onTabClose: (id: string) => void
    onTabAdd: (kind?: "rest" | "websocket" | "grpc") => void
    onTabRename?: (id: string, name: string) => void
    onTabReorder?: (fromId: string, toId: string) => void
    onTabDuplicate?: (id: string) => void
}

const getMethodColor = (method: string) => {
    switch (method) {
        case "GET": return "text-sky-500"
        case "POST": return "text-emerald-500"
        case "PUT": return "text-amber-500"
        case "DELETE": return "text-rose-500"
        case "PATCH": return "text-yellow-500"
        default: return "text-muted-foreground"
    }
}

/** True when two tab lists render the same chips (the only tab state the bar shows). */
function sameChips(a: ApiRequestState[], b: ApiRequestState[]): boolean {
    return a.length === b.length && a.every((t, i) =>
        t.id === b[i].id && t.kind === b[i].kind && t.method === b[i].method && t.name === b[i].name &&
        isTabDirty(t) === isTabDirty(b[i]))
}

/**
 * `tabs` is a new array on every keystroke in any request field; skip the
 * re-render unless a chip actually changed. Safe because the bar never hands
 * tab objects back up (reorder is id-based).
 */
export const TabBar = React.memo(TabBarImpl, (prev, next) => {
    for (const key of Object.keys(next) as (keyof TabBarProps)[]) {
        if (key !== "tabs" && prev[key] !== next[key]) return false
    }
    return sameChips(prev.tabs, next.tabs)
})

function TabBarImpl({
    tabs,
    activeTabId,
    onTabChange,
    onTabClose,
    onTabAdd,
    onTabRename,
    onTabReorder,
    onTabDuplicate,
}: TabBarProps) {
    const t = useTranslations("ApiClient")
    const tTab = useTranslations("ApiClient.tabBar")
    const [isMac, setIsMac] = React.useState(false)
    React.useEffect(() => { setIsMac(isMacPlatform()) }, [])

    const [editingTabId, setEditingTabId] = React.useState<string | null>(null)
    const [editValue, setEditValue] = React.useState("")
    const editInputRef = React.useRef<HTMLInputElement>(null)

    const [draggedId, setDraggedId] = React.useState<string | null>(null)
    const [dragOverId, setDragOverId] = React.useState<string | null>(null)

    // Refs for measuring active-tab indicator position
    const tabListRef = React.useRef<HTMLDivElement>(null)
    const tabRefs = React.useRef<Record<string, HTMLDivElement | null>>({})
    const [indicatorStyle, setIndicatorStyle] = React.useState<{ left: number; width: number } | null>(null)

    // Only what changes a tab's width — not the whole tabs array, which is a new
    // reference on every keystroke in any request field.
    const tabsLayoutKey = tabs.map((t) => `${t.id}:${t.kind}:${t.method}:${t.name}`).join("|")

    // Measure the active tab and update the indicator synchronously before paint
    React.useLayoutEffect(() => {
        const activeEl = tabRefs.current[activeTabId]
        const listEl = tabListRef.current
        if (!activeEl || !listEl) {
            setIndicatorStyle(null)
            return
        }
        const tabRect = activeEl.getBoundingClientRect()
        const listRect = listEl.getBoundingClientRect()
        setIndicatorStyle({
            left: tabRect.left - listRect.left,
            width: tabRect.width,
        })
    }, [activeTabId, tabsLayoutKey])

    const handleDoubleClick = (tab: ApiRequestState) => {
        if (!onTabRename) return
        setEditingTabId(tab.id)
        setEditValue(getApiClientRequestDisplayName(tab.name, t))
        setTimeout(() => editInputRef.current?.select(), 0)
    }

    const commitRename = () => {
        if (editingTabId && editValue.trim() && onTabRename) {
            onTabRename(editingTabId, editValue.trim())
        }
        setEditingTabId(null)
    }

    const handleDragStart = (e: React.DragEvent, id: string) => {
        setDraggedId(id)
        e.dataTransfer.effectAllowed = "move"
    }

    const handleDragOver = (e: React.DragEvent, id: string) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = "move"
        if (id !== draggedId) setDragOverId(id)
    }

    const handleDrop = (e: React.DragEvent, targetId: string) => {
        e.preventDefault()
        if (!draggedId || draggedId === targetId || !onTabReorder) return

        onTabReorder(draggedId, targetId)
        setDraggedId(null)
        setDragOverId(null)
    }

    const handleDragEnd = () => {
        setDraggedId(null)
        setDragOverId(null)
    }

    return (
        <div className="chrome flex items-center border-b border-border bg-muted/40 h-11">
            <TooltipProvider delayDuration={500}>
            <ScrollArea className="flex-initial min-w-0 h-full">
                {/* relative container so the sliding indicator is positioned within it */}
                <div ref={tabListRef} className="relative flex w-max items-center h-full px-1">
                    {/* Sliding active-tab background */}
                    {indicatorStyle && (
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 h-8 -translate-y-1/2 bg-card rounded-lg shadow-elev-1 -z-0 transition-[left,width] duration-200 ease-out-expo"
                            style={{ left: indicatorStyle.left, width: indicatorStyle.width }}
                        />
                    )}

                    {tabs.map((tab) => (
                        <div
                            key={tab.id}
                            ref={(el) => { tabRefs.current[tab.id] = el }}
                            draggable={!!onTabReorder}
                            onDragStart={(e) => handleDragStart(e, tab.id)}
                            onDragOver={(e) => handleDragOver(e, tab.id)}
                            onDrop={(e) => handleDrop(e, tab.id)}
                            onDragEnd={handleDragEnd}
                            className={cn(
                                "group relative flex items-center gap-2 px-2.5 text-[13px] font-medium select-none min-w-[140px] max-w-[220px] h-8 rounded-lg transition-colors m-0.5",
                                activeTabId === tab.id
                                    ? "text-foreground"
                                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                                dragOverId === tab.id && draggedId !== tab.id && "ring-2 ring-primary/50 ring-inset",
                                draggedId === tab.id && "opacity-50"
                            )}
                            // Not a <button>: the tab holds its own close button
                            // and an inline rename field.
                            {...activateProps(() => {
                                if (editingTabId !== tab.id) onTabChange(tab.id)
                            }, { pressed: tab.id === activeTabId })}
                            onDoubleClick={() => handleDoubleClick(tab)}
                        >
                            <span className={cn(
                                "text-[10px] font-semibold w-8 flex-shrink-0",
                                tab.kind === "websocket" ? "text-purple-500" : tab.kind === "grpc" ? "text-cyan-500" : getMethodColor(tab.method),
                            )}>
                                {tab.kind === "websocket" ? "WS" : tab.kind === "grpc" ? "RPC" : tab.method}
                            </span>

                            {editingTabId === tab.id ? (
                                <input
                                    ref={editInputRef}
                                    className="flex-1 text-[13px] bg-transparent border-b border-primary outline-none min-w-0 text-foreground"
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    onBlur={commitRename}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") commitRename()
                                        if (e.key === "Escape") setEditingTabId(null)
                                        e.stopPropagation()
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            ) : (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <span className="truncate flex-1">
                                            {getApiClientRequestDisplayName(tab.name, t)}
                                        </span>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {getApiClientRequestDisplayName(tab.name, t)}
                                    </TooltipContent>
                                </Tooltip>
                            )}

                            {onTabDuplicate && (
                                <button
                                    className="flex items-center justify-center h-4 w-4 rounded-sm transition-opacity opacity-0 group-hover:opacity-100 hover:bg-foreground/[0.08] text-muted-foreground hover:text-foreground"
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        onTabDuplicate(tab.id)
                                    }}
                                    title={tTab("duplicateTab")}
                                    aria-label={tTab("duplicateTab")}
                                >
                                    <Copy className="h-2.5 w-2.5" />
                                </button>
                            )}
                            <button
                                className={cn(
                                    "flex items-center justify-center h-4 w-4 rounded-sm transition-opacity",
                                    activeTabId === tab.id || isTabDirty(tab) ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                                    "hover:bg-foreground/[0.08] text-muted-foreground hover:text-foreground"
                                )}
                                onClick={(e) => {
                                    e.stopPropagation()
                                    onTabClose(tab.id)
                                }}
                            >
                                {isTabDirty(tab) ? (
                                    <>
                                        {/* Unsaved: a dot holds the close slot; the X returns on hover. */}
                                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary group-hover:hidden" />
                                        <X className="h-2.5 w-2.5 hidden group-hover:block" />
                                        <span className="sr-only">{tTab("unsavedChanges")}</span>
                                    </>
                                ) : (
                                    <X className="h-2.5 w-2.5" />
                                )}
                            </button>
                        </div>
                    ))}
                </div>
                <ScrollBar orientation="horizontal" className="h-1.5 invisible" />
            </ScrollArea>
            </TooltipProvider>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 mx-1 shrink-0"
                        aria-label={tTab("addTabAria")}
                        title={tTab("addTabAria")}
                    >
                        <Plus className="h-4 w-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuItem onSelect={() => onTabAdd("rest")}>
                        <Plus className="h-4 w-4 mr-2" />
                        {tTab("newRest")}
                        <DropdownMenuShortcut>{shortcutHint("newTab", isMac)}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onTabAdd("websocket")}>
                        <Plug className="h-4 w-4 mr-2" />
                        {tTab("newWebSocket")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onTabAdd("grpc")}>
                        <Boxes className="h-4 w-4 mr-2" />
                        {tTab("newGrpc")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}
