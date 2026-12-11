"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDebounce } from "use-debounce";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { useNotesData, useNotesUI, useNotesActions } from "@/app/app/notes/context/NotesContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// Notes mutations throw a user-facing reason when the vault is locked or no
// workspace is active (cipher key unavailable). Surface it instead of letting
// the rejection bubble up as an uncaught runtime error.
const toastActionError = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    ChevronRight,
    ChevronDown,
    Plus,
    MoreHorizontal,
    Trash2,
    Search,
    X,
    Loader2,
    Pin,
    PinOff,
    Copy,
    FolderInput,
    ArrowUpDown,
    NotebookPen,
    FileText,
    FileUp,
    ArrowUp,
    ArrowDown,
} from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    DropdownMenuSub,
    DropdownMenuSubTrigger,
    DropdownMenuSubContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Note } from "@/app/app/notes/types/Note";
import { ToolSidebarActions, useToolSidebarPanel, useToolSidebarRail } from "@/components/tools/tool-sidebar";
import { useTranslations } from "use-intl";
import { activateProps } from "@/lib/a11y";
import { extractSnippet } from "@/app/app/notes/utils/noteContentUtils";
import { type ChildrenMap, type SortDir, type SortKey, buildChildrenMap, descendantIds, detachCycles, getCachedPlainText, readPref, writePref } from "./notes-helpers";
import { parseMarkdownFile } from "@/lib/notes/text";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
import { EmojiPicker } from "./emoji-picker";
import { MoveDialog } from "./move-dialog";
import { TrashDialog } from "./trash-dialog";
import { useTabStore } from "@/store/tab-store";

interface NoteItemProps {
    note: Note;
    level: number;
    childrenMap: ChildrenMap;
    onDeleteClick: (note: Note) => void;
    onMoveClick: (note: Note) => void;
    parentTitle?: string;
    snippet?: string;
    expandedIds: Set<string>;
    onToggleExpand: (noteId: string) => void;
    onExpandPath: (noteId: string) => void;
    isSearching: boolean;
}

const NoteItem = React.memo(({
    note, level, childrenMap, onDeleteClick, onMoveClick,
    parentTitle, snippet, expandedIds, onToggleExpand, onExpandPath, isSearching,
}: NoteItemProps) => {
    const t = useTranslations("Notes.sidebar");
    const { activeNoteId, setActiveNoteId } = useNotesUI();
    const { createNote, pinNote, duplicateNote, updateNote } = useNotesActions();
    const panel = useToolSidebarPanel();
    const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

    const children = childrenMap.get(note.id) ?? [];
    const hasChildren = children.length > 0;
    const isActive = activeNoteId === note.id;
    const isExpanded = isSearching || expandedIds.has(note.id);

    const handleExpand = (e: React.MouseEvent) => {
        e.stopPropagation();
        onToggleExpand(note.id);
    };

    const handleSelect = () => {
        setActiveNoteId(note.id);
        onExpandPath(note.id);
        // On mobile the panel is a sheet over the editor — close it so the
        // opened note is actually visible.
        if (panel?.isOverlay) panel.close();
    };

    const handleCreateChild = async (e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            await createNote(note.id);
            onExpandPath(note.id);
        } catch (err) {
            toastActionError(err);
        }
    };

    const handleDeleteClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        onDeleteClick(note);
    };

    const handleDuplicate = async (e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            await duplicateNote(note.id);
        } catch (err) {
            toastActionError(err);
        }
    };

    const handleEmojiSelect = async (emoji: string) => {
        await updateNote(note.id, { icon: emoji }).catch(toastActionError);
    };

    return (
        <div>
            <div
                className={cn(
                    "group flex items-start gap-1 py-1.5 px-2 rounded-lg transition-colors min-h-[40px]",
                    isActive ? "bg-primary/[0.12] text-foreground" : "hover:bg-foreground/[0.05] text-foreground/80 hover:text-foreground"
                )}
                style={{ paddingLeft: `${level * 12 + 8}px` }}
                // Not a <button>: the row contains its own controls, which
                // cannot be nested inside one. Its text supplies the name.
                {...activateProps(handleSelect)}
            >
                <button
                    type="button"
                    className={cn(
                        "h-5 w-5 flex items-center justify-center rounded-sm hover:bg-muted-foreground/20 transition-colors mt-0.5 flex-shrink-0",
                        !hasChildren && "opacity-0 group-hover:opacity-100"
                    )}
                    aria-label={isExpanded ? t("collapse") : t("expand")}
                    aria-expanded={hasChildren ? isExpanded : undefined}
                    tabIndex={hasChildren ? 0 : -1}
                    onClick={hasChildren ? handleExpand : undefined}
                >
                    {hasChildren && (
                        isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />
                    )}
                </button>

                <DropdownMenu open={emojiPickerOpen} onOpenChange={setEmojiPickerOpen}>
                    <DropdownMenuTrigger asChild>
                        {/* A button, so Radix's asChild gives it real trigger
                            semantics and keyboard handling instead of layering
                            them onto a bare span. */}
                        <button
                            type="button"
                            className="mr-1 mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center text-sm cursor-pointer hover:opacity-70"
                            onClick={(e) => { e.stopPropagation(); setEmojiPickerOpen(true); }}
                            title={t("changeIcon")}
                        >
                            {note.icon
                                ? note.icon
                                : <FileText className="h-3.5 w-3.5 text-muted-foreground" />}
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="p-0">
                        <EmojiPicker onSelect={handleEmojiSelect} onClose={() => setEmojiPickerOpen(false)} />
                    </DropdownMenuContent>
                </DropdownMenu>

                <div className="flex-1 min-w-0 overflow-hidden">
                    {parentTitle && (
                        <div className="text-[11px] text-muted-foreground truncate leading-tight">
                            {t("inParent", { parentTitle })}
                        </div>
                    )}
                    <div className="truncate text-[13px] font-medium leading-tight">{note.title || t("untitled")}</div>
                    {snippet && (
                        <div className="text-[11px] text-muted-foreground truncate leading-tight mt-0.5">
                            {snippet}
                        </div>
                    )}
                    {note.tags && note.tags.length > 0 && (
                        <div className="flex gap-1 mt-0.5 flex-wrap">
                            {note.tags.slice(0, 3).map((tag) => (
                                <span key={tag} className="text-[10px] bg-foreground/[0.06] text-muted-foreground px-1.5 rounded-full">
                                    {tag}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {note.pinned && (
                    <Pin className="h-3 w-3 text-muted-foreground flex-shrink-0 mt-1" />
                )}

                <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={handleCreateChild}
                        title={t("addSubPage")}
                    >
                        <Plus className="h-3.5 w-3.5" />
                    </Button>

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={(e) => e.stopPropagation()}
                                aria-label={t("noteOptionsAria")}
                            >
                                <MoreHorizontal className="h-3 w-3" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="right" align="start" className="w-48">
                            <DropdownMenuItem
                                onClick={(e) => { e.stopPropagation(); pinNote(note.id, !note.pinned).catch(toastActionError); }}
                            >
                                {note.pinned ? (
                                    <><PinOff className="h-4 w-4 mr-2" />{t("unpin")}</>
                                ) : (
                                    <><Pin className="h-4 w-4 mr-2" />{t("pinToTop")}</>
                                )}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleDuplicate}>
                                <Copy className="h-4 w-4 mr-2" />{t("duplicate")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onMoveClick(note); }}>
                                <FolderInput className="h-4 w-4 mr-2" />{t("moveTo")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={handleDeleteClick} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                                <Trash2 className="h-4 w-4 mr-2" />
                                {t("moveToTrash")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {isExpanded && hasChildren && (
                <div>
                    {children.map(child => (
                        <NoteItem
                            key={child.id}
                            note={child}
                            level={level + 1}
                            childrenMap={childrenMap}
                            onDeleteClick={onDeleteClick}
                            onMoveClick={onMoveClick}
                            expandedIds={expandedIds}
                            onToggleExpand={onToggleExpand}
                            onExpandPath={onExpandPath}
                            isSearching={isSearching}
                        />
                    ))}
                </div>
            )}
        </div>
    );
});
NoteItem.displayName = "NoteItem";

export default function NotesSidebar() {
    const t = useTranslations("Notes.sidebar");
    const { notes, noteById, isLoading, searchIndexReady } = useNotesData();
    const { activeNoteId, setActiveNoteId } = useNotesUI();
    const { createNote, deleteNote, moveNote, restoreNote, warmSearchIndex } = useNotesActions();
    const toolActive = useTabStore((s) => s.activeTabPath === "/app/notes");
    const [trashOpen, setTrashOpen] = useState(false);
    const [noteToDelete, setNoteToDelete] = useState<Note | null>(null);
    const [noteToMove, setNoteToMove] = useState<Note | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedQuery] = useDebounce(searchQuery, 200);
    const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(readPref<string[]>("expanded", [])));
    const [sortKey, setSortKey] = useState<SortKey>(() => readPref<SortKey>("sort-key", "createdAt"));
    const [sortDir, setSortDir] = useState<SortDir>(() => readPref<SortDir>("sort-dir", "desc"));
    const searchInputRef = useRef<HTMLInputElement>(null);
    const importInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { writePref("expanded", [...expandedIds]); }, [expandedIds]);
    useEffect(() => { writePref("sort-key", sortKey); writePref("sort-dir", sortDir); }, [sortKey, sortDir]);

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = ""; // so the same file can be picked again
        for (const file of files) {
            try {
                if (file.size > MAX_IMPORT_BYTES) throw new Error(t("importTooLarge", { name: file.name }));
                await createNote(null, parseMarkdownFile(file.name, await file.text()));
            } catch (err) {
                toastActionError(err);
            }
        }
    };

    // Bodies aren't in memory after the metadata/body split — decrypt them once,
    // on the first search of the session. Until then, matching is title/tag only.
    useEffect(() => {
        if (!debouncedQuery.trim() || searchIndexReady) return;
        void warmSearchIndex().catch(() => { /* locked vault: titles still match */ });
    }, [debouncedQuery, searchIndexReady, warmSearchIndex]);

    const sortedNotes = useMemo(() => {
        const arr = [...detachCycles(notes)];
        arr.sort((a, b) => {
            let cmp = 0;
            if (sortKey === "title") cmp = (a.title || "").localeCompare(b.title || "");
            else if (sortKey === "updatedAt") cmp = a.updatedAt.localeCompare(b.updatedAt);
            else cmp = a.createdAt.localeCompare(b.createdAt);
            return sortDir === "asc" ? cmp : -cmp;
        });
        return arr;
    }, [notes, sortKey, sortDir]);

    // From the sorted list, so sub-pages follow the chosen order too.
    const childrenMap = useMemo(() => buildChildrenMap(sortedNotes), [sortedNotes]);

    const rootNotes = useMemo(() => sortedNotes.filter(n => !n.parentId), [sortedNotes]);
    const pinnedNotes = useMemo(() => rootNotes.filter(n => n.pinned), [rootNotes]);
    const unpinnedNotes = useMemo(() => rootNotes.filter(n => !n.pinned), [rootNotes]);

    // Pinned notes are the sidebar's own shortlist, so they are what the
    // collapsed rail offers.
    useToolSidebarRail(
        "pinned",
        useMemo(
            () =>
                pinnedNotes.slice(0, 8).map(n => ({
                    id: n.id,
                    label: n.title || t("untitled"),
                    icon: Pin,
                    active: n.id === activeNoteId,
                    onSelect: () => setActiveNoteId(n.id),
                })),
            [pinnedNotes, activeNoteId, setActiveNoteId, t],
        ),
    );

    const searchResults = useMemo(() => {
        const trimmed = debouncedQuery.trim();
        if (!trimmed) return null;
        const q = trimmed.toLowerCase();
        // "#tag" or "tag" both find tagged notes.
        const tagQ = q.replace(/^#/, "");
        const out: { note: Note; snippet?: string; parent?: Note }[] = [];
        for (const n of sortedNotes) {
            const titleHit = (n.title || "").toLowerCase().includes(q)
                || (!!tagQ && !!n.tags?.some((tag) => tag.includes(tagQ)));
            // Body text comes from the plain-text cache, which only holds every
            // note once warmSearchIndex has run.
            const text = searchIndexReady ? getCachedPlainText(n) : "";
            const bodyHit = text.toLowerCase().includes(q);
            if (!titleHit && !bodyHit) continue;
            out.push({
                note: n,
                snippet: bodyHit ? extractSnippet(text, trimmed) : undefined,
                parent: n.parentId ? noteById.get(n.parentId) : undefined,
            });
        }
        return out;
        // searchIndexReady: recompute once the warm lands so body matches appear.
    }, [sortedNotes, debouncedQuery, noteById, searchIndexReady]);

    const notesScrollRef = useRef<HTMLDivElement>(null);
    const listLength = searchResults ? searchResults.length : rootNotes.length;
    const { displayCount, sentinelRef, hasMore } = useInfiniteScroll({
        totalCount: listLength,
        resetKey: debouncedQuery,
        pageSize: 30,
        scrollContainerRef: notesScrollRef,
    });

    const expandPath = useCallback((noteId: string) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            let current = noteById.get(noteId);
            const guard = new Set<string>();
            while (current?.parentId && !guard.has(current.id)) {
                next.add(current.parentId);
                guard.add(current.id);
                current = noteById.get(current.parentId);
            }
            return next;
        });
    }, [noteById]);

    const toggleExpand = useCallback((noteId: string) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(noteId)) next.delete(noteId);
            else next.add(noteId);
            return next;
        });
    }, []);

    useEffect(() => {
        if (!activeNoteId) return;
        expandPath(activeNoteId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeNoteId, notes]);

    // "/" jumps to search. ⌘K is the app palette's, which already finds notes by title.
    useEffect(() => {
        if (!toolActive) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
            const el = event.target as HTMLElement | null;
            if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
            if (document.querySelector("[role='dialog']")) return;
            event.preventDefault();
            searchInputRef.current?.focus();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [toolActive]);

    // Counted from the stored tree, which is what the recursive delete walks.
    const subPageCount = noteToDelete ? descendantIds(notes, noteToDelete.id).size : 0;

    const handleDeleteConfirm = async () => {
        const note = noteToDelete;
        if (!note) return;
        setNoteToDelete(null);
        try {
            await deleteNote(note.id);
        } catch (err) {
            return toastActionError(err);
        }
        toast(t("movedToTrash"), {
            description: note.title || t("untitled"),
            duration: 10_000,
            action: { label: t("undo"), onClick: () => void restoreNote(note.id).catch(toastActionError) },
        });
    };

    const handleMove = async (newParentId: string | null) => {
        if (noteToMove) {
            await moveNote(noteToMove.id, newParentId).catch(toastActionError);
            setNoteToMove(null);
        }
    };

    // Stable callbacks so NoteItem memo stays effective.
    const handleSetNoteToDelete = useCallback((n: Note) => setNoteToDelete(n), []);
    const handleSetNoteToMove = useCallback((n: Note) => setNoteToMove(n), []);

    const sortLabel: Record<SortKey, string> = {
        createdAt: t("sortCreated"),
        updatedAt: t("sortUpdated"),
        title: t("sortTitle"),
    };

    return (
        <>
            {/* Header (icon, title, collapse) is owned by ToolSidebarLayout in
                app/app/notes/notes-client-layout.tsx. Sort and create ride the
                actions portal because their state is local to this component. */}
            <ToolSidebarActions>
                <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 cursor-pointer" title={t("sortNotes")}>
                                        <ArrowUpDown className="h-3.5 w-3.5" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                    <DropdownMenuRadioGroup value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                                        {(Object.keys(sortLabel) as SortKey[]).map((k) => (
                                            <DropdownMenuRadioItem key={k} value={k}>
                                                {sortLabel[k]}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")}
                                        className="cursor-pointer"
                                    >
                                        {sortDir === "asc"
                                            ? <><ArrowUp className="h-3.5 w-3.5 mr-2" />{t("ascending")}</>
                                            : <><ArrowDown className="h-3.5 w-3.5 mr-2" />{t("descending")}</>}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                </DropdownMenu>
                <input
                    ref={importInputRef}
                    type="file"
                    accept=".md,.markdown,.txt"
                    multiple
                    className="hidden"
                    onChange={handleImport}
                />
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => importInputRef.current?.click()}
                    className="h-8 w-8 cursor-pointer"
                    title={t("importMd")}
                    aria-label={t("importMd")}
                >
                    <FileUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => createNote(null).catch(toastActionError)}
                    className="h-8 w-8 cursor-pointer"
                    aria-label={t("createNoteAria")}
                >
                    <Plus className="h-4 w-4" />
                </Button>
            </ToolSidebarActions>

            <div className="shrink-0 px-2 py-2">
                    <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                            ref={searchInputRef}
                            placeholder={t("searchPlaceholder")}
                            className="pl-8 pr-14 h-8 text-[13px]"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        {searchQuery ? (
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="absolute right-0.5 top-1/2 -translate-y-1/2 h-7 w-7"
                                onClick={() => setSearchQuery("")}
                                aria-label={t("clearSearch")}
                            >
                                <X className="h-3.5 w-3.5" />
                            </Button>
                        ) : (
                            <kbd className="hidden sm:flex pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 items-center gap-0.5 rounded-sm bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                /
                            </kbd>
                        )}
                    </div>
                </div>

                <div ref={notesScrollRef} className="min-h-0 flex-1 overflow-y-auto">
                    <div className="p-2">
                        {isLoading ? (
                            <div className="p-4 text-xs text-muted-foreground text-center">{t("loading")}</div>
                        ) : searchResults !== null ? (
                            searchResults.length === 0 ? (
                                <div className="p-4 text-xs text-muted-foreground text-center">
                                    {searchIndexReady ? t("noNotesFound") : t("loading")}
                                </div>
                            ) : (
                                searchResults.slice(0, displayCount).map(({ note, snippet, parent }) => (
                                    <NoteItem
                                        key={note.id}
                                        note={note}
                                        level={0}
                                        childrenMap={childrenMap}
                                        onDeleteClick={handleSetNoteToDelete}
                                        onMoveClick={handleSetNoteToMove}
                                        parentTitle={parent?.title}
                                        snippet={snippet}
                                        expandedIds={expandedIds}
                                        onToggleExpand={toggleExpand}
                                        onExpandPath={expandPath}
                                        isSearching={true}
                                    />
                                ))
                            )
                        ) : (
                            <>
                                {pinnedNotes.length > 0 && (
                                    <>
                                        <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold text-muted-foreground/70">
                                            {t("pinnedHeading")}
                                        </div>
                                        {pinnedNotes.map(note => (
                                            <NoteItem
                                                key={note.id}
                                                note={note}
                                                level={0}
                                                childrenMap={childrenMap}
                                                onDeleteClick={handleSetNoteToDelete}
                                                onMoveClick={handleSetNoteToMove}
                                                expandedIds={expandedIds}
                                                onToggleExpand={toggleExpand}
                                                onExpandPath={expandPath}
                                                isSearching={false}
                                            />
                                        ))}
                                        {unpinnedNotes.length > 0 && (
                                            <div className="px-2.5 pt-2 pb-0.5 text-[11px] font-semibold text-muted-foreground/70">
                                                {t("title")}
                                            </div>
                                        )}
                                    </>
                                )}
                                {unpinnedNotes.length === 0 && pinnedNotes.length === 0 ? (
                                    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
                                        <NotebookPen className="h-8 w-8 text-muted-foreground/60" />
                                        <div className="text-[13px] text-muted-foreground">{t("noNotesYet")}</div>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => createNote(null).catch(toastActionError)}
                                            className="h-8 text-xs cursor-pointer"
                                        >
                                            <Plus className="h-3.5 w-3.5 mr-1.5" />
                                            {t("newNote")}
                                        </Button>
                                    </div>
                                ) : (
                                    unpinnedNotes.slice(0, Math.max(0, displayCount - pinnedNotes.length)).map(note => (
                                        <NoteItem
                                            key={note.id}
                                            note={note}
                                            level={0}
                                            childrenMap={childrenMap}
                                            onDeleteClick={handleSetNoteToDelete}
                                            onMoveClick={handleSetNoteToMove}
                                            expandedIds={expandedIds}
                                            onToggleExpand={toggleExpand}
                                            onExpandPath={expandPath}
                                            isSearching={false}
                                        />
                                    ))
                                )}
                            </>
                        )}
                        {hasMore && (
                            <div ref={sentinelRef} className="flex justify-center py-3">
                                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground/50" />
                            </div>
                        )}
                    </div>
                </div>

            <AlertDialog open={!!noteToDelete} onOpenChange={(open) => !open && setNoteToDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("trashConfirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("trashConfirmDescription", { title: noteToDelete?.title || t("untitled") })}
                            {subPageCount > 0 && (
                                <span className="mt-2 block font-medium text-foreground">
                                    {t("subpagesToTrash", { count: subPageCount })}
                                </span>
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDeleteConfirm}>
                            {t("moveToTrash")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <div className="shrink-0 border-t border-border p-2">
                <button
                    type="button"
                    onClick={() => setTrashOpen(true)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("trash")}
                </button>
            </div>

            <TrashDialog open={trashOpen} onOpenChange={setTrashOpen} />

            {noteToMove && (
                <MoveDialog
                    note={noteToMove}
                    notes={notes}
                    open={!!noteToMove}
                    onOpenChange={(open) => !open && setNoteToMove(null)}
                    onMove={handleMove}
                />
            )}
        </>
    );
}
