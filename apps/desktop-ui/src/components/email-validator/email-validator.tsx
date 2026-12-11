"use client";

import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import {
    IconAlertCircle,
    IconCheck,
    IconCircleCheck,
    IconCircleMinus,
    IconCircleX,
    IconCopy,
    IconLoader2,
    IconMailCheck,
    IconRefresh,
    IconX,
} from "@tabler/icons-react";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { validateEmail, type DomainCache, type EmailResult } from "@/lib/email-validator";
import { ToolShell } from "@/components/tools/tool-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EmailBulk } from "./email-bulk";
import { STATUS_TEXT, StatusBadge } from "./status-badge";

type Tone = "good" | "bad" | "warn" | "neutral";
const TONE_ICON = {
    good: [IconCircleCheck, "text-success"],
    bad: [IconCircleX, "text-destructive"],
    warn: [IconAlertCircle, "text-warning"],
    neutral: [IconCircleMinus, "text-muted-foreground"],
} as const;

/** One check: what was looked at, what was found, and whether that is good news. */
function CheckRow({ label, value, tone, tooltip }: { label: string; value: string; tone: Tone; tooltip: string }) {
    const [Icon, color] = TONE_ICON[tone];
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <div
                    className={`flex items-center justify-between gap-3 rounded-lg border p-3 ${tone === "warn" ? "border-warning/25 bg-warning/[0.08]" : "border-border bg-muted/40"}`}
                >
                    <span className="text-[13px] font-medium">{label}</span>
                    <span className={`flex items-center gap-1.5 text-xs ${color}`}>
                        {value}
                        <Icon className="h-4 w-4" stroke={2} />
                    </span>
                </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
                <p className="text-xs">{tooltip}</p>
            </TooltipContent>
        </Tooltip>
    );
}

function SingleResult({ result, onUse, onRetry }: { result: EmailResult; onUse: (email: string) => void; onRetry: () => void }) {
    const t = useTranslations("EmailValidator");
    const { copyToClipboard, isCopied } = useCopyToClipboard();
    const { checks } = result;
    const yes = t("exportColumns.yes");
    const no = t("exportColumns.no");

    /** Checks that should pass: a tick is good, a cross is bad, null was never looked at. */
    const passed = (value: boolean | null): [string, Tone] =>
        value === null ? [t("validation.notChecked"), "neutral"] : value ? [yes, "good"] : [no, "bad"];
    /** Flags: "yes" is the thing to notice. */
    const flag = (value: boolean, tone: Tone): [string, Tone] => (value ? [yes, tone] : [no, "good"]);

    const rows: [string, [string, Tone], string][] = [
        [t("validation.syntaxLabel"), passed(checks.syntax), t("validation.syntaxTooltip")],
        [t("validation.domainLabel"), passed(checks.domain), t("validation.domainTooltip")],
        [t("validation.mxLabel"), passed(checks.mx), t("validation.mxTooltip")],
        [t("validation.disposableLabel"), flag(checks.disposable, "warn"), t("validation.disposableTooltip")],
        [t("validation.roleBasedLabel"), flag(checks.roleBased, "warn"), t("validation.roleBasedTooltip")],
        [t("validation.freeProviderLabel"), flag(checks.freeProvider, "neutral"), t("validation.freeProviderTooltip")],
    ];
    // The free-provider flag is information, not praise: "no" reads neutral too.
    rows[5][1][1] = "neutral";

    return (
        <div className="grid gap-4 md:grid-cols-12">
            <div className="col-span-12 flex flex-col items-center rounded-xl border border-border bg-card p-6 shadow-elev-1 md:col-span-4">
                <h3 className="text-[13px] font-semibold text-muted-foreground">{t("score.reliabilityTitle")}</h3>
                <div className="relative mt-4 flex items-center justify-center">
                    <svg className="h-36 w-36 -rotate-90" viewBox="0 0 160 160" aria-hidden>
                        <circle cx="80" cy="80" r="70" stroke="currentColor" strokeWidth="10" fill="transparent" className="text-muted" />
                        <circle
                            cx="80"
                            cy="80"
                            r="70"
                            stroke="currentColor"
                            strokeWidth="10"
                            fill="transparent"
                            strokeDasharray={440}
                            strokeDashoffset={440 - (440 * (result.score ?? 0)) / 100}
                            strokeLinecap="round"
                            className={`transition-all duration-500 ease-out ${STATUS_TEXT[result.status]}`}
                        />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-4xl font-semibold tabular-nums tracking-[-0.02em]">{result.score ?? "–"}</span>
                        <span className="text-xs font-medium text-muted-foreground">{t("score.scoreLabel")}</span>
                    </div>
                </div>
                <StatusBadge status={result.status} className="mt-5 px-3 py-0.5 text-xs" />
                <div className="mt-2 flex max-w-full items-center gap-1">
                    <span className="truncate font-mono text-xs text-muted-foreground">{result.email}</span>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        aria-label={t("copy.copyTooltip")}
                        title={t("copy.copyTooltip")}
                        onClick={() => void copyToClipboard(result.email, t("copy.emailCopied"))}
                    >
                        <IconCopy className={`h-3.5 w-3.5 ${isCopied ? "text-success" : ""}`} />
                    </Button>
                </div>
            </div>

            <div className="col-span-12 space-y-4 rounded-xl border border-border bg-card p-6 shadow-elev-1 md:col-span-8">
                <div className="space-y-2">
                    <p className={`text-sm font-medium ${STATUS_TEXT[result.status]}`}>
                        {result.syntaxProblem ? t(`syntax.${result.syntaxProblem}`) : t(`reason.${result.reason}`)}
                    </p>
                    {result.suggestion && (
                        <Button variant="secondary" size="sm" className="h-7 px-2 text-xs" onClick={() => onUse(result.suggestion!)}>
                            {t("suggestion", { email: result.suggestion })}
                        </Button>
                    )}
                    {result.status === "UNKNOWN" && (
                        <Button variant="secondary" size="sm" className="h-7 px-2 text-xs" onClick={onRetry}>
                            <IconRefresh className="mr-1 h-3.5 w-3.5" />
                            {t("retry")}
                        </Button>
                    )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                    {rows.map(([label, [value, tone], tooltip]) => (
                        <CheckRow key={label} label={label} value={value} tone={tone} tooltip={tooltip} />
                    ))}
                </div>

                {result.mxHosts.length > 0 && (
                    <div className="space-y-1.5">
                        <h3 className="text-[13px] font-semibold">
                            {t("mailServers")}
                            {result.provider && <span className="ml-2 font-normal text-muted-foreground">{result.provider}</span>}
                        </h3>
                        <ul className="space-y-0.5 font-mono text-xs text-muted-foreground">
                            {result.mxHosts.map((host) => (
                                <li key={host} className="truncate">
                                    {host}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </div>
    );
}

export function EmailValidator() {
    const t = useTranslations("EmailValidator");
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<EmailResult | null>(null);
    const cache = useRef<DomainCache>(new Map());
    /** Only the latest request may show its answer. */
    const latest = useRef(0);

    const validate = async (address = email) => {
        const text = address.trim();
        if (!text) return;
        const id = ++latest.current;
        setLoading(true);
        // validateEmail turns every failure into a result, so there is nothing to catch.
        const data = await validateEmail(text, cache.current);
        if (id !== latest.current) return;
        setResult(data);
        setLoading(false);
    };

    return (
        <ToolShell
            icon={IconMailCheck}
            title={t("header.title")}
            description={t("header.description")}
            offline={false}
            contentClassName="overflow-y-auto"
        >
            <TooltipProvider delayDuration={300}>
                <Tabs defaultValue="single" className="w-full space-y-4">
                    <div className="flex justify-center">
                        <TabsList className="grid w-full max-w-md grid-cols-2 p-1">
                            <TabsTrigger value="single">{t("tabs.single")}</TabsTrigger>
                            <TabsTrigger value="bulk">{t("tabs.bulk")}</TabsTrigger>
                        </TabsList>
                    </div>

                    <TabsContent value="single" className="space-y-6 focus-visible:outline-none">
                        <div className={`mx-auto flex w-full max-w-2xl flex-col items-center text-center ${result ? "pt-2" : "pt-6 md:pt-10"}`}>
                            {!result && <IconMailCheck className="mb-4 h-8 w-8 text-muted-foreground/60" stroke={1.75} />}
                            <h2 className={`font-semibold tracking-[-0.01em] ${result ? "text-[15px]" : "text-xl"}`}>{t("single.cardTitle")}</h2>
                            <p className="mt-1.5 max-w-md text-[13px] text-muted-foreground">{t("single.intro")}</p>
                            <div className="mt-6 flex w-full gap-3">
                                <div className="relative flex-1">
                                    <Input
                                        // Not type="email": the tool, not the browser, says what is wrong with an address.
                                        type="text"
                                        inputMode="email"
                                        autoCapitalize="off"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        placeholder={t("single.placeholder")}
                                        aria-label={t("single.placeholder")}
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        onKeyDown={(e) => e.key === "Enter" && void validate()}
                                        className="h-10 pr-10"
                                        autoFocus
                                    />
                                    {email && (
                                        <button
                                            onClick={() => {
                                                latest.current++;
                                                setEmail("");
                                                setResult(null);
                                                setLoading(false);
                                            }}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 transition-colors hover:bg-foreground/[0.05]"
                                            aria-label={t("single.clearAria")}
                                        >
                                            <IconX className="h-4 w-4 text-muted-foreground" />
                                        </button>
                                    )}
                                </div>
                                <Button onClick={() => void validate()} disabled={loading || !email.trim()} className="h-10 px-5">
                                    {loading ? <IconLoader2 className="mr-2 h-4 w-4 animate-spin" /> : <IconCheck className="mr-2 h-4 w-4" />}
                                    {loading ? t("single.validating") : t("single.validate")}
                                </Button>
                            </div>
                        </div>

                        {result && (
                            <SingleResult
                                result={result}
                                onRetry={() => void validate(result.email)}
                                onUse={(suggested) => {
                                    setEmail(suggested);
                                    void validate(suggested);
                                }}
                            />
                        )}
                    </TabsContent>

                    {/* Kept mounted so a finished bulk run survives a look at the other tab. */}
                    <TabsContent value="bulk" forceMount className="focus-visible:outline-none data-[state=inactive]:hidden">
                        <EmailBulk />
                    </TabsContent>
                </Tabs>
            </TooltipProvider>
        </ToolShell>
    );
}
