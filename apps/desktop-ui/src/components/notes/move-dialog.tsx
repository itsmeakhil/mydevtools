"use client";

import { useCallback, useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import { useTranslations } from "use-intl";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Note } from "@/app/app/notes/types/Note";
import { descendantIds } from "./notes-helpers";

interface MoveDialogProps {
    note: Note;
    notes: Note[];
    open: boolean;
    onOpenChange: (v: boolean) => void;
    onMove: (newParentId: string | null) => void;
}

export function MoveDialog({ note, notes, open, onOpenChange, onMove }: MoveDialogProps) {
    const [query, setQuery] = useState("");
    const t = useTranslations("Notes.move");
    const tSidebar = useTranslations("Notes.sidebar");
    const handleOpenChange = useCallback((v: boolean) => {
        if (!v) setQuery("");
        onOpenChange(v);
    }, [onOpenChange]);
    const targets = useMemo(() => {
        const q = query.trim().toLowerCase();
        // Moving under any of its own sub-pages would cut the branch loose.
        const below = descendantIds(notes, note.id);
        return notes
            .filter((n) => n.id !== note.id && !below.has(n.id))
            .filter((n) => !q || (n.title || "").toLowerCase().includes(q));
    }, [notes, note.id, query]);

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="max-w-sm">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                </DialogHeader>
                <div className="relative">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        autoFocus
                        placeholder={t("searchPlaceholder")}
                        className="pl-8 h-9 text-sm"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-1 max-h-72 overflow-y-auto">
                    <button
                        className="text-left h-8 px-2.5 rounded-lg hover:bg-foreground/[0.05] text-[13px]"
                        onClick={() => { onMove(null); handleOpenChange(false); }}
                        type="button"
                    >
                        <span className="text-muted-foreground">/</span> {t("root")}
                    </button>
                    {targets.length === 0 && (
                        <div className="px-3 py-4 text-center text-xs text-muted-foreground">{t("noMatches")}</div>
                    )}
                    {targets.map((n) => (
                        <button
                            key={n.id}
                            className="text-left h-8 px-2.5 rounded-lg hover:bg-foreground/[0.05] text-[13px] truncate flex items-center gap-2"
                            onClick={() => { onMove(n.id); handleOpenChange(false); }}
                            type="button"
                        >
                            {n.icon
                                ? <span className="flex-shrink-0">{n.icon}</span>
                                : <FileText className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />}
                            <span className="truncate">{n.title || tSidebar("untitled")}</span>
                        </button>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}
