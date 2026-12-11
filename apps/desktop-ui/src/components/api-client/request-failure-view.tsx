"use client"

import * as React from "react"
import { useTranslations } from "use-intl"
import {
    AlertCircle,
    AlertTriangle,
    Clock,
    Copy,
    FileWarning,
    Globe,
    HardDrive,
    Network,
    Repeat,
    RotateCw,
    ShieldAlert,
    Unplug,
    WifiOff,
    type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import type { RequestFailure, RequestFailureKind } from "@/lib/api-client/request-failure"

const KIND_ICON: Record<RequestFailureKind, LucideIcon> = {
    dns: Globe,
    refused: Unplug,
    timeout: Clock,
    tls: ShieldAlert,
    proxy: Network,
    connection: WifiOff,
    redirect: Repeat,
    body: FileWarning,
    tooLarge: HardDrive,
    invalidRequest: AlertTriangle,
    other: AlertCircle,
}

/**
 * Shown in place of the response tabs when the request got no HTTP response:
 * what went wrong in words, the engine's own message, and how long it took.
 */
export function RequestFailureView({ failure, onRetry, retrying = false }: {
    failure: RequestFailure
    /** Re-sends the request; the button is hidden when absent. */
    onRetry?: () => void
    retrying?: boolean
}) {
    const t = useTranslations("ApiClient.responsePanel.failure")
    const tApi = useTranslations("ApiClient")
    const { copyToClipboard } = useCopyToClipboard()
    const Icon = KIND_ICON[failure.kind]

    return (
        <div role="alert" className="h-full min-h-0 overflow-auto flex flex-col items-center justify-center p-8">
            <div className="w-full max-w-xl space-y-4">
                <div className="flex items-start gap-3">
                    <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-destructive/[0.12] text-destructive">
                        <Icon className="h-4 w-4" aria-hidden />
                    </div>
                    <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-foreground">{t(`kinds.${failure.kind}.title`)}</h3>
                            <span className="inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium bg-destructive/[0.12] text-destructive">
                                {t("noResponse")}
                            </span>
                            {failure.elapsedMs !== null && (
                                <span className="inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium tabular-nums bg-foreground/[0.06] text-muted-foreground">
                                    <Clock className="h-3 w-3" aria-hidden />
                                    {t("failedAfter", { ms: failure.elapsedMs })}
                                </span>
                            )}
                        </div>
                        <p className="text-[13px] text-muted-foreground">{t(`kinds.${failure.kind}.hint`)}</p>
                    </div>
                </div>
                <div className="rounded-xl border border-border bg-card">
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border">
                        <span className="text-xs font-medium text-muted-foreground">{t("details")}</span>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title={t("copyError")}
                            aria-label={t("copyError")}
                            onClick={() => void copyToClipboard(failure.message, {
                                successMessage: tApi("toasts.responseCopied"),
                                errorMessage: tApi("toasts.copyFailed"),
                            })}
                        >
                            <Copy className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                    <pre className="px-3 py-2 text-xs font-mono text-foreground whitespace-pre-wrap break-words select-text">
                        {failure.message}
                    </pre>
                </div>
                {onRetry && (
                    <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
                        <RotateCw className="h-4 w-4" aria-hidden />
                        {tApi("responsePanel.retry")}
                    </Button>
                )}
            </div>
        </div>
    )
}
