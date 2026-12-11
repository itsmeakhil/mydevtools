"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { toast } from "sonner";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
    IconChevronDown,
    IconCopy,
    IconDownload,
    IconFileSpreadsheet,
    IconFileTypeCsv,
    IconLoader2,
    IconRefresh,
    IconSearch,
    IconUpload,
} from "@tabler/icons-react";
import { activateProps } from "@/lib/a11y";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { downloadFile } from "@/lib/desktop/save-file";
import { excelBufferToRows, rowsToCSV, rowsToXlsxFile } from "@/lib/csv-excel-json-utils";
import {
    extractEmails,
    validateEmails,
    type DomainCache,
    type EmailResult,
    type EmailStatus,
} from "@/lib/email-validator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { STATUS_TEXT, StatusBadge } from "./status-badge";

/** ponytail: one DNS request per distinct domain; raise this if the resolver proves happy with more. */
const MAX_EMAILS = 4000;
const ROW_HEIGHT = 36;
const STATUSES: EmailStatus[] = ["VALID", "RISKY", "INVALID", "UNKNOWN"];
type Filter = "ALL" | EmailStatus;

interface Summary {
    duplicates: number;
    /** Addresses past the limit that were not checked. */
    skipped: number;
}

export function EmailBulk() {
    const t = useTranslations("EmailValidator");
    const { copyToClipboard } = useCopyToClipboard();
    const [pasted, setPasted] = useState("");
    const [dragActive, setDragActive] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [results, setResults] = useState<EmailResult[] | null>(null);
    const [summary, setSummary] = useState<Summary>({ duplicates: 0, skipped: 0 });
    const [filter, setFilter] = useState<Filter>("ALL");
    const [search, setSearch] = useState("");
    const fileInputRef = useRef<HTMLInputElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const abort = useRef<AbortController | null>(null);
    // Kept across runs so retrying only asks about the domains that failed.
    const cache = useRef<DomainCache>(new Map());

    const pastedCount = useMemo(() => extractEmails(pasted).emails.length, [pasted]);

    const counts = useMemo(() => {
        const by: Record<EmailStatus, number> = { VALID: 0, RISKY: 0, INVALID: 0, UNKNOWN: 0 };
        for (const r of results ?? []) by[r.status]++;
        return by;
    }, [results]);

    const shown = useMemo(() => {
        const query = search.trim().toLowerCase();
        return (results ?? []).filter(
            (r) => (filter === "ALL" || r.status === filter) && (!query || r.email.toLowerCase().includes(query)),
        );
    }, [results, filter, search]);

    const virtualizer = useVirtualizer({
        count: shown.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => ROW_HEIGHT,
        overscan: 12,
    });
    const items = virtualizer.getVirtualItems();
    const padTop = items[0]?.start ?? 0;
    const padBottom = virtualizer.getTotalSize() - (items[items.length - 1]?.end ?? 0);

    const check = async (emails: string[]) => {
        const controller = new AbortController();
        abort.current = controller;
        setProgress({ done: 0, total: emails.length });
        try {
            return await validateEmails(emails, {
                cache: cache.current,
                signal: controller.signal,
                // A state update per address would be thousands of renders.
                onProgress: (done, total) => (done % 10 === 0 || done === total) && setProgress({ done, total }),
            });
        } finally {
            setProgress(null);
        }
    };

    const start = async (text: string) => {
        const { emails, duplicates } = extractEmails(text);
        if (emails.length === 0) {
            toast.error(t("toasts.noEmailsTitle"), { description: t("toasts.noEmailsDescription") });
            return;
        }
        const batch = emails.slice(0, MAX_EMAILS);
        setSummary({ duplicates, skipped: emails.length - batch.length });
        setFilter("ALL");
        setSearch("");
        try {
            const done = await check(batch);
            setResults(done);
            if (done.length < batch.length) toast.message(t("toasts.cancelled", { count: done.length }));
            else toast.success(t("toasts.successTitle"), { description: t("toasts.successValidated", { count: done.length }) });
        } catch (error) {
            console.error("Bulk validation error:", error);
            toast.error(t("toasts.batchFailedTitle"), { description: t("toasts.batchFailedDescription") });
        }
    };

    const readFile = async (file: File | undefined) => {
        if (!file) return;
        try {
            const sheet = /\.xlsx?$/i.test(file.name);
            const text = sheet
                ? (await excelBufferToRows(await file.arrayBuffer())).map((row) => Object.values(row).join("\n")).join("\n")
                : await file.text();
            await start(text);
        } catch (error) {
            console.error("Could not read the file:", error);
            toast.error(t("toasts.batchFailedTitle"), { description: t("toasts.batchFailedDescription") });
        }
    };

    const retryUnknown = async () => {
        if (!results) return;
        try {
            const again = await check(results.filter((r) => r.status === "UNKNOWN").map((r) => r.email));
            const byEmail = new Map(again.map((r) => [r.email, r]));
            setResults(results.map((r) => byEmail.get(r.email) ?? r));
        } catch (error) {
            console.error("Bulk validation error:", error);
            toast.error(t("toasts.batchFailedTitle"), { description: t("toasts.batchFailedDescription") });
        }
    };

    const reset = () => {
        setResults(null);
        setPasted("");
    };

    const yesNo = (value: boolean | null) =>
        value === null ? t("validation.notChecked") : value ? t("exportColumns.yes") : t("exportColumns.no");

    const exportRows = () =>
        shown.map((r) => ({
            [t("exportColumns.email")]: r.email,
            [t("exportColumns.status")]: t(`status.${r.status}`),
            [t("exportColumns.score")]: r.score ?? "",
            [t("exportColumns.reason")]: t(`reason.${r.reason}`),
            [t("exportColumns.syntax")]: yesNo(r.checks.syntax),
            [t("exportColumns.domain")]: yesNo(r.checks.domain),
            [t("exportColumns.mx")]: yesNo(r.checks.mx),
            [t("exportColumns.disposable")]: yesNo(r.checks.disposable),
            [t("exportColumns.roleBased")]: yesNo(r.checks.roleBased),
            [t("exportColumns.freeProvider")]: yesNo(r.checks.freeProvider),
            [t("exportColumns.provider")]: r.provider ?? "",
            [t("exportColumns.suggestion")]: r.suggestion ?? "",
        }));

    const exportAs = async (kind: "csv" | "xlsx") => {
        try {
            if (kind === "csv") downloadFile(rowsToCSV(exportRows()), "email-validation.csv", "text/csv");
            else await rowsToXlsxFile(exportRows(), t("sheets.results"), "email-validation.xlsx");
            toast.success(t("toasts.exportSuccessTitle"), {
                description: t(kind === "csv" ? "toasts.exportSuccessCsvAll" : "toasts.exportSuccessExcelAll", { count: shown.length }),
            });
        } catch (error) {
            console.error("Export failed:", error);
            toast.error(t("toasts.errorTitle"), { description: t("toasts.noExportAll") });
        }
    };

    if (progress) {
        return (
            <div className="mx-auto mt-6 max-w-2xl rounded-xl border border-border bg-card p-8 text-center shadow-elev-1 md:mt-10">
                <div className="mx-auto max-w-md space-y-5">
                    <div className="flex flex-col items-center gap-2">
                        <IconLoader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                        <h3 className="text-[15px] font-semibold">{t("bulkLoading.title")}</h3>
                        <p className="text-sm tabular-nums text-muted-foreground">
                            {t("bulkLoading.progress", { done: progress.done, total: progress.total })}
                        </p>
                    </div>
                    <Progress value={(progress.done / progress.total) * 100} className="h-2 w-full" />
                    <Button variant="outline" size="sm" onClick={() => abort.current?.abort()}>
                        {t("bulk.cancel")}
                    </Button>
                </div>
            </div>
        );
    }

    if (!results) {
        return (
            <div className="mx-auto mt-6 max-w-2xl space-y-4 md:mt-10">
                <div
                    className={`rounded-xl border-2 border-dashed transition-colors ${dragActive ? "border-primary/50 bg-primary/[0.06]" : "border-border bg-muted/40"}`}
                >
                    <div
                        className="flex flex-col items-center justify-center px-4 py-10 text-center"
                        // The file input is hidden, so this is the only keyboard route in.
                        {...activateProps(() => fileInputRef.current?.click())}
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragActive(true);
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDragActive(false);
                            void readFile(e.dataTransfer.files[0]);
                        }}
                    >
                        <IconUpload className={`mb-4 h-8 w-8 ${dragActive ? "text-primary" : "text-muted-foreground/60"}`} />
                        <h3 className="mb-1 text-sm font-medium">{dragActive ? t("bulk.dropHere") : t("bulk.dragHere")}</h3>
                        <p className="mb-5 max-w-sm text-[13px] text-muted-foreground">{t("bulk.uploadHint", { max: MAX_EMAILS })}</p>
                        <input
                            type="file"
                            ref={fileInputRef}
                            accept=".xlsx,.xls,.csv,.txt"
                            className="hidden"
                            onChange={(e) => {
                                void readFile(e.target.files?.[0]);
                                e.target.value = "";
                            }}
                        />
                        <Button>{t("bulk.selectFile")}</Button>
                    </div>
                </div>

                <div className="space-y-2">
                    <label htmlFor="email-bulk-paste" className="text-[13px] font-medium">
                        {t("bulk.pasteLabel")}
                    </label>
                    <textarea
                        id="email-bulk-paste"
                        value={pasted}
                        onChange={(e) => setPasted(e.target.value)}
                        placeholder={t("bulk.pastePlaceholder")}
                        spellCheck={false}
                        rows={6}
                        className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-xs outline-none focus-visible:border-primary/50"
                    />
                    <div className="flex justify-end">
                        <Button disabled={pastedCount === 0} onClick={() => void start(pasted)}>
                            {t("bulk.validateCount", { count: pastedCount })}
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    const cards: [Filter, string, number, string][] = [
        ["ALL", t("stats.totalProcessed"), results.length, ""],
        ...STATUSES.filter((s) => s !== "UNKNOWN" || counts.UNKNOWN > 0).map(
            (s): [Filter, string, number, string] => [s, t(`status.${s}`), counts[s], STATUS_TEXT[s]],
        ),
    ];

    return (
        <div className="space-y-4">
            {/* Each count is also the filter for the table below. */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
                {cards.map(([id, label, count, tone]) => (
                    <button
                        key={id}
                        aria-pressed={filter === id}
                        onClick={() => setFilter(id)}
                        className={`flex flex-col gap-1 rounded-xl border bg-card p-4 text-left shadow-elev-1 transition-colors ${filter === id ? "border-primary/60" : "border-border hover:border-foreground/20"}`}
                    >
                        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
                        <span className={`text-2xl font-semibold tabular-nums ${tone}`}>{count}</span>
                    </button>
                ))}
            </div>

            {(summary.duplicates > 0 || summary.skipped > 0) && (
                <p className="text-xs text-muted-foreground">
                    {summary.duplicates > 0 && t("results.duplicates", { count: summary.duplicates })}
                    {summary.duplicates > 0 && summary.skipped > 0 && " · "}
                    {summary.skipped > 0 && t("results.truncated", { max: MAX_EMAILS, total: MAX_EMAILS + summary.skipped })}
                </p>
            )}

            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-elev-1">
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
                    <div className="relative w-full sm:w-64">
                        <IconSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            placeholder={t("results.searchPlaceholder")}
                            aria-label={t("results.searchPlaceholder")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="h-8 pl-8 text-[13px]"
                        />
                    </div>
                    <span className="text-xs tabular-nums text-muted-foreground">
                        {t("showingResults", { shown: shown.length, total: results.length })}
                    </span>
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        {counts.UNKNOWN > 0 && (
                            <Button variant="outline" size="sm" onClick={() => void retryUnknown()}>
                                <IconRefresh className="mr-2 h-4 w-4" />
                                {t("results.retryFailed", { count: counts.UNKNOWN })}
                            </Button>
                        )}
                        <Button variant="outline" size="sm" onClick={reset}>
                            {t("results.newVerification")}
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={shown.length === 0}
                            onClick={() =>
                                void copyToClipboard(shown.map((r) => r.email).join("\n"), t("toasts.copied", { count: shown.length }))
                            }
                        >
                            <IconCopy className="mr-2 h-4 w-4" />
                            {t("results.copyEmails")}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="sm" disabled={shown.length === 0}>
                                    <IconDownload className="mr-2 h-4 w-4" />
                                    {t("results.export")}
                                    <IconChevronDown className="ml-2 h-3 w-3" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => void exportAs("xlsx")}>
                                    <IconFileSpreadsheet className="mr-2 h-4 w-4" /> {t("results.exportExcel")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => void exportAs("csv")}>
                                    <IconFileTypeCsv className="mr-2 h-4 w-4" /> {t("results.exportCsv")}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>

                <div ref={scrollRef} className="max-h-[520px] overflow-auto">
                    <table className="w-full border-separate border-spacing-0 text-[13px]">
                        <thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground">
                            <tr>
                                <th className="px-4 py-2 font-medium">{t("table.email")}</th>
                                <th className="px-4 py-2 font-medium">{t("table.status")}</th>
                                <th className="px-4 py-2 text-right font-medium">{t("table.score")}</th>
                                <th className="px-4 py-2 font-medium">{t("table.reason")}</th>
                                <th className="px-4 py-2 font-medium">{t("table.provider")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                                        {t("noResults")}
                                    </td>
                                </tr>
                            )}
                            {padTop > 0 && <tr style={{ height: padTop }} />}
                            {items.map((item) => {
                                const r = shown[item.index];
                                return (
                                    <tr key={r.email} style={{ height: ROW_HEIGHT }} className="hover:bg-foreground/[0.03]">
                                        <td className="max-w-[280px] truncate border-b border-border px-4 font-mono text-xs" title={r.email}>
                                            {r.email}
                                        </td>
                                        <td className="border-b border-border px-4">
                                            <StatusBadge status={r.status} />
                                        </td>
                                        <td className={`border-b border-border px-4 text-right font-medium tabular-nums ${STATUS_TEXT[r.status]}`}>
                                            {r.score ?? "–"}
                                        </td>
                                        <td className="max-w-[320px] truncate border-b border-border px-4 text-muted-foreground" title={t(`reason.${r.reason}`)}>
                                            {r.suggestion ? t("suggestion", { email: r.suggestion }) : t(`reason.${r.reason}`)}
                                        </td>
                                        <td className="border-b border-border px-4 text-muted-foreground">{r.provider ?? ""}</td>
                                    </tr>
                                );
                            })}
                            {padBottom > 0 && <tr style={{ height: padBottom }} />}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
