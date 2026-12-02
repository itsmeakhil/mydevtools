"use client";

import { useState, useRef } from "react";
import { activateProps } from "@/lib/a11y"
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import { IconUpload, IconFile, IconX, IconAlertCircle } from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "use-intl";

interface ImportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onImport: (documents: any[]) => Promise<void>;
    collectionName: string;
}

export function ImportDialog({ open, onOpenChange, onImport, collectionName }: ImportDialogProps) {
    const t = useTranslations("NoSqlExplorer.importDialog");
    const [parsed, setParsed] = useState<any[] | null>(null);
    const [parseError, setParseError] = useState<string | null>(null);
    const [fileName, setFileName] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [importing, setImporting] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const reset = () => {
        setParsed(null);
        setParseError(null);
        setFileName(null);
    };

    const processFile = (file: File) => {
        const lower = file.name.toLowerCase();
        const isSheet = lower.endsWith('.csv') || lower.endsWith('.tsv');
        if (!lower.endsWith('.json') && !isSheet) {
            setParseError(t("onlyJson"));
            return;
        }
        setFileName(file.name);
        setParseError(null);

        if (isSheet) {
            // CSV/TSV → one document per row via SheetJS (already a dep). It
            // infers numbers/dates; blank cells become null, not "".
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const XLSX = await import("xlsx");
                    const wb = XLSX.read(e.target?.result as ArrayBuffer, { type: "array" });
                    const ws = wb.Sheets[wb.SheetNames[0]];
                    const rows = XLSX.utils.sheet_to_json(ws, { defval: null }) as any[];
                    if (rows.length === 0) setParseError(t("invalidStructure"));
                    else setParsed(rows);
                } catch {
                    setParseError(t("invalidJson"));
                }
            };
            reader.readAsArrayBuffer(file);
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            const text = e.target?.result as string;
            try {
                const data = JSON.parse(text);
                if (Array.isArray(data)) {
                    setParsed(data);
                } else if (typeof data === 'object' && data !== null) {
                    setParsed([data]);
                } else {
                    setParseError(t("invalidStructure"));
                }
            } catch {
                // Try NDJSON (newline-delimited JSON)
                try {
                    const lines = text.split('\n').filter(l => l.trim());
                    const docs = lines.map(l => JSON.parse(l));
                    setParsed(docs);
                } catch {
                    setParseError(t("invalidJson"));
                }
            }
        };
        reader.readAsText(file);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) processFile(file);
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) processFile(file);
    };

    const handleImport = async () => {
        if (!parsed || parsed.length === 0) return;
        setImporting(true);
        try {
            await onImport(parsed);
            toast.success(t("imported", { count: parsed.length }));
            onOpenChange(false);
            reset();
        } catch (err: any) {
            toast.error(err.message || t("importFailed"));
        } finally {
            setImporting(false);
        }
    };

    const handleClose = () => {
        if (!importing) {
            onOpenChange(false);
            reset();
        }
    };

    return (
        <Dialog open={open} onOpenChange={handleClose}>
            <DialogContent className="max-w-xl">
                <DialogHeader>
                    <DialogTitle>{t("title", { collection: collectionName })}</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {!parsed ? (
                        <div
                            className={cn(
                                "border-2 border-dashed rounded-xl p-10 text-center transition-colors",
                                isDragging ? "border-primary bg-primary/[0.06]" : "border-border hover:border-primary/50 hover:bg-foreground/[0.03]"
                            )}
                            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={handleDrop}
                            // Its own text names it; the file input inside stays
                            // hidden, so this is the only way in by keyboard.
                            {...activateProps(() => fileRef.current?.click())}
                        >
                            <input
                                ref={fileRef}
                                type="file"
                                accept=".json,.csv,.tsv"
                                className="hidden"
                                onChange={handleFileChange}
                            />
                            <IconUpload className="h-8 w-8 mx-auto mb-3 text-muted-foreground/60" />
                            <p className="font-medium text-sm">{t("dropHint")}</p>
                            <p className="text-xs text-muted-foreground mt-1">{t("dropSubHint")}</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-xl">
                                <IconFile className="h-4 w-4 text-primary shrink-0" />
                                <span className="text-sm font-medium truncate flex-1">{fileName}</span>
                                <span className="text-xs text-muted-foreground shrink-0">{t("docsCount", { count: parsed.length })}</span>
                                <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={reset}>
                                    <IconX className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                            <div>
                                <p className="text-xs font-medium text-muted-foreground mb-2">{t("previewLabel")}</p>
                                <ScrollArea className="h-[200px] border border-border rounded-xl bg-muted/40">
                                    <pre className="p-3 text-[11px] font-mono leading-relaxed">
                                        {JSON.stringify(parsed.slice(0, 3), null, 2)}
                                        {parsed.length > 3 && `\n\n// ${t("moreDocs", { count: parsed.length - 3 })}`}
                                    </pre>
                                </ScrollArea>
                            </div>
                        </div>
                    )}

                    {parseError && (
                        <div className="flex items-center gap-2 text-destructive text-sm p-3 bg-destructive/10 rounded-md">
                            <IconAlertCircle className="h-4 w-4 shrink-0" />
                            {parseError}
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={handleClose} disabled={importing}>{t("cancel")}</Button>
                    <Button
                        onClick={handleImport}
                        disabled={!parsed || parsed.length === 0 || importing}
                        className="min-w-[120px]"
                    >
                        {importing ? t("importing") : parsed ? t("importCount", { count: parsed.length }) : t("importBtn")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
