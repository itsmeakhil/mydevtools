"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import { toast } from "sonner";
import { FileText, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { apiRequestRaw } from "@/lib/backend-api";
import { useNotesActions } from "@/app/app/notes/context/NotesContext";

interface TrashItem {
    id: string;
    title: string;
    icon?: string;
    deletedAt: string;
    subPages: number;
}

const toastError = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

async function call<T>(method: string, path: string): Promise<T> {
    const { status, data } = await apiRequestRaw<T>(method, path);
    if (status < 200 || status >= 300) throw new Error(`API ${method} ${path} failed (${status})`);
    return data as T;
}

/** Deleted notes: restore them, or delete them for good. Titles only — bodies stay encrypted. */
export function TrashDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("Notes.trash");
    const tSidebar = useTranslations("Notes.sidebar");
    const { restoreNote } = useNotesActions();
    const [items, setItems] = useState<TrashItem[] | null>(null);
    // Deleting for good takes a second click on the same button.
    const [confirming, setConfirming] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        call<TrashItem[]>("GET", "/api/v1/notes/trash")
            .then((rows) => { if (!cancelled) setItems(rows); })
            .catch(() => { if (!cancelled) { setItems([]); toast.error(t("loadFailed")); } });
        return () => {
            cancelled = true;
            setItems(null);
            setConfirming(null);
        };
    }, [open, t]);

    const run = async (fn: () => Promise<void>) => {
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            toastError(e);
        } finally {
            setBusy(false);
            setConfirming(null);
        }
    };

    const restore = (item: TrashItem) => run(async () => {
        await restoreNote(item.id);
        toast.dismiss(); // an old "Moved to Trash · Undo" would now point at nothing
        onOpenChange(false);
    });

    const purge = (item: TrashItem) => {
        if (confirming !== item.id) return setConfirming(item.id);
        void run(async () => {
            await call<void>("DELETE", `/api/v1/notes/trash/${item.id}`);
            setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? null);
        });
    };

    const emptyTrash = () => {
        if (confirming !== "*") return setConfirming("*");
        void run(async () => {
            await call<void>("DELETE", "/api/v1/notes/trash");
            setItems([]);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("description")}</DialogDescription>
                </DialogHeader>

                {items === null ? (
                    <div className="flex justify-center py-8">
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                ) : items.length === 0 ? (
                    <div className="py-8 text-center text-[13px] text-muted-foreground">{t("empty")}</div>
                ) : (
                    <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
                        {items.map((item) => (
                            <li key={item.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-foreground/[0.05]">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center text-sm">
                                    {item.icon || <FileText className="h-3.5 w-3.5 text-muted-foreground" />}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-[13px] font-medium">{item.title || tSidebar("untitled")}</div>
                                    <div className="truncate text-[11px] text-muted-foreground">
                                        {t("deletedOn", { date: new Date(item.deletedAt).toLocaleString() })}
                                        {item.subPages > 0 && ` · ${t("subPages", { count: item.subPages })}`}
                                    </div>
                                </div>
                                <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" disabled={busy} onClick={() => void restore(item)}>
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    {t("restore")}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 gap-1.5 text-xs text-destructive hover:text-destructive"
                                    disabled={busy}
                                    onClick={() => purge(item)}
                                    aria-label={t("deleteForever")}
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    {confirming === item.id && t("confirmDeleteForever")}
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}

                {!!items?.length && (
                    <div className="flex justify-end">
                        <Button
                            variant={confirming === "*" ? "destructive" : "outline"}
                            size="sm"
                            disabled={busy}
                            onClick={emptyTrash}
                        >
                            {confirming === "*" ? t("confirmEmpty") : t("emptyTrash")}
                        </Button>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
