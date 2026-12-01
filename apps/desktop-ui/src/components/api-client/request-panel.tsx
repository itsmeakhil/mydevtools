"use client"

import * as React from "react"
import { Send, Loader2, X, Globe, Terminal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { RequestMethod } from "./types"
import { STANDARD_METHODS, normalizeMethod } from "@/lib/api-client/http-method"
import { cn } from "@/lib/utils"
import { useTranslations } from "use-intl"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useEnvironmentsState } from "./context/environments-context"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { classifyVariable, type VariableStatus } from "@/lib/api-client/dynamic-vars"
import { isMacPlatform, shortcutHint } from "@/lib/api-client/shortcuts"

/** Missing = red; resolved from the environment = accent; filled in at send time = neutral. */
const VARIABLE_HIGHLIGHT: Record<VariableStatus, string> = {
    resolved: "bg-primary/15",
    dynamic: "bg-foreground/10",
    response: "bg-foreground/10",
    // A Tailwind class keyed by the "secret" variable status, not a credential.
    // threatcrush-disable-next-line secret-generic-credential
    secret: "bg-foreground/10",
    missing: "bg-destructive/20",
}

interface RequestPanelProps {
    method: RequestMethod
    setMethod: (method: RequestMethod) => void
    url: string
    setUrl: (url: string) => void
    onSend: () => void
    onCancel?: () => void
    isLoading: boolean
    /** When true, the Send button is disabled and an SR hint is shown. */
    isBodyInvalid?: boolean
    onPaste: (text: string) => void
    /** Copies the current request as a cURL command; button hidden when absent. */
    onCopyCurl?: () => void
    urlHistory?: string[]
    /** Variables known before sending (globals < collection < environment); defaults to the active environment. */
    variables?: Record<string, string>
    /** Pass activeTab.id so local URL state resets on tab switch. */
    tabId?: string
}

const METHODS: readonly string[] = STANDARD_METHODS
/** Select value for the "Custom…" entry — not a valid HTTP token, so it can't collide. */
const CUSTOM_METHOD = "(custom)"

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

function RequestPanelImpl({
    method,
    setMethod,
    url,
    setUrl,
    onSend,
    onCancel,
    isLoading,
    isBodyInvalid = false,
    onPaste,
    onCopyCurl,
    urlHistory = [],
    tabId,
    variables,
}: RequestPanelProps) {
    const { activeEnvironmentVariables } = useEnvironmentsState()
    const knownVariables = variables ?? activeEnvironmentVariables
    const t = useTranslations("ApiClient.requestPanel")
    const tMethod = useTranslations("ApiClient.customMethod")
    /** Non-null while the custom-method input replaces the method select. */
    const [methodDraft, setMethodDraft] = React.useState<string | null>(null)
    const isCustomMethod = !METHODS.includes(method)
    // Escape unmounts the input; some engines then fire blur — don't commit on that.
    const methodDraftCancelled = React.useRef(false)
    const commitMethodDraft = () => {
        const next = methodDraftCancelled.current ? null : normalizeMethod(methodDraft)
        if (next) setMethod(next)
        setMethodDraft(null)
    }
    const editCustomMethod = () => {
        methodDraftCancelled.current = false
        setMethodDraft(isCustomMethod ? method : "")
    }
    const [isMac, setIsMac] = React.useState(false)
    React.useEffect(() => { setIsMac(isMacPlatform()) }, [])
    const urlInputRef = React.useRef<HTMLInputElement | null>(null)
    const [showSuggestions, setShowSuggestions] = React.useState(false)
    /** -1 = no suggestion focused (Enter sends); 0..n-1 = highlighted row (Enter selects). */
    const [highlightedSuggestion, setHighlightedSuggestion] = React.useState(-1)
    /** Set briefly by a suggestion's mousedown so the input's blur handler doesn't
     *  close the panel before the click finishes. Replaces a flaky setTimeout(150). */
    const suppressBlurRef = React.useRef(false)

    // Local URL state: the input is bound here for instant feedback.
    // We sync back to the global state (setUrl) after 400ms of idle typing,
    // and reset local state ONLY on genuine external changes (tab switch or
    // cURL import) — not on our own debounce writes, to avoid clobbering
    // keystrokes typed between the flush and the prop update.
    const [localUrl, setLocalUrl] = React.useState(url)
    const lastPushedRef = React.useRef(url)
    // Reset on external url changes only (not our own writes).
    React.useEffect(() => {
        if (url !== lastPushedRef.current) {
            setLocalUrl(url)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tabId, url])
    const debouncedLocalUrl = useDebouncedValue(localUrl, 400)
    React.useEffect(() => {
        if (debouncedLocalUrl !== url) {
            lastPushedRef.current = debouncedLocalUrl
            setUrl(debouncedLocalUrl)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedLocalUrl])
    const [hoveredVariable, setHoveredVariable] = React.useState<{
        key: string
        value?: string
        status: VariableStatus
        left: number
    } | null>(null)

    const urlSuggestions = React.useMemo(() => {
        if (!localUrl.trim() || urlHistory.length === 0) return []
        const lower = localUrl.toLowerCase()
        return urlHistory.filter((h) => h.toLowerCase().includes(lower) && h !== localUrl).slice(0, 8)
    }, [localUrl, urlHistory])

    // Reset highlight whenever the candidate list changes or panel hides.
    React.useEffect(() => {
        setHighlightedSuggestion(-1)
    }, [urlSuggestions, showSuggestions])

    const variableTokens = React.useMemo(() => {
        const tokens: Array<{ key: string; start: number; end: number; value?: string; status: VariableStatus }> = []
        const regex = /\{\{(.+?)\}\}/g
        let match: RegExpExecArray | null

        while ((match = regex.exec(localUrl)) !== null) {
            const fullToken = match[0]
            const key = match[1].trim()
            tokens.push({
                key,
                start: match.index,
                end: match.index + fullToken.length,
                ...classifyVariable(key, knownVariables),
            })
        }

        return tokens
    }, [localUrl, knownVariables])

    // Highlight backdrop behind the (transparent) URL input, kept in step with
    // the input's horizontal scroll.
    const backdropRef = React.useRef<HTMLSpanElement | null>(null)
    const syncBackdropScroll = React.useCallback(() => {
        const input = urlInputRef.current
        if (backdropRef.current && input) backdropRef.current.style.transform = `translateX(${-input.scrollLeft}px)`
    }, [])
    React.useLayoutEffect(syncBackdropScroll, [localUrl, syncBackdropScroll])

    /** Mirror span used to measure on-screen width of arbitrary URL prefixes — far more reliable
     *  than the previous canvas char-width × index math, which drifted on non-monospace fallbacks
     *  and ligatured fonts. The mirror inherits the input's font and is hidden but in-flow so
     *  layout/font shorthand resolves to a real value before measurement. */
    const measureRef = React.useRef<HTMLSpanElement | null>(null)

    const measureWidth = React.useCallback((text: string): number => {
        const input = urlInputRef.current
        const mirror = measureRef.current
        if (!input || !mirror) return 0
        const cs = getComputedStyle(input)
        mirror.style.fontFamily = cs.fontFamily
        mirror.style.fontSize = cs.fontSize
        mirror.style.fontWeight = cs.fontWeight
        mirror.style.fontStyle = cs.fontStyle
        mirror.style.letterSpacing = cs.letterSpacing
        mirror.textContent = text
        return mirror.getBoundingClientRect().width
    }, [])

    const updateHoveredVariable = React.useCallback((clientX: number) => {
        const input = urlInputRef.current
        if (!input || variableTokens.length === 0) {
            setHoveredVariable(null)
            return
        }

        const rect = input.getBoundingClientRect()
        const leftPadding = 36
        const xWithinText = clientX - rect.left - leftPadding + input.scrollLeft

        // Walk tokens, measuring width of the prefix up to each token's start/end.
        let hit: { token: typeof variableTokens[number]; startX: number } | null = null
        for (const token of variableTokens) {
            const startX = measureWidth(localUrl.slice(0, token.start))
            const endX = measureWidth(localUrl.slice(0, token.end))
            if (xWithinText >= startX && xWithinText < endX) {
                hit = { token, startX }
                break
            }
        }

        if (!hit) {
            setHoveredVariable(null)
            return
        }

        setHoveredVariable({
            key: hit.token.key,
            value: hit.token.value,
            status: hit.token.status,
            left: leftPadding + hit.startX - input.scrollLeft,
        })
    }, [variableTokens, localUrl, measureWidth])

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
                {/* One field: method selector attached to the URL input. */}
                <div className="flex flex-1 min-w-[240px] h-9 items-center rounded-lg border border-input bg-card shadow-[inset_0_1px_1px_rgb(0_0_0/0.03)] transition-[border-color,box-shadow] duration-150 hover:border-foreground/20 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/25">
                {methodDraft !== null ? (
                    <Input
                        autoFocus
                        aria-label={tMethod("label")}
                        placeholder={tMethod("placeholder")}
                        value={methodDraft}
                        onChange={(e) => setMethodDraft(e.target.value)}
                        onBlur={commitMethodDraft}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") commitMethodDraft()
                            if (e.key === "Escape") {
                                methodDraftCancelled.current = true
                                setMethodDraft(null)
                            }
                        }}
                        className="w-[104px] h-full shrink-0 rounded-none rounded-l-lg border-0 border-r border-border bg-transparent shadow-none font-mono text-[13px] font-semibold uppercase focus-visible:ring-0"
                    />
                ) : (
                <Select
                    value={method}
                    onValueChange={(v) => (v === CUSTOM_METHOD ? editCustomMethod() : setMethod(v))}
                >
                    <SelectTrigger className={cn(
                        "w-[104px] h-full shrink-0 rounded-none rounded-l-lg border-0 border-r border-border bg-transparent shadow-none text-[13px] font-semibold hover:border-border focus-visible:ring-0",
                        getMethodColor(method)
                    )}>
                        <SelectValue placeholder={t("methodPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                        {METHODS.map((m) => (
                            <SelectItem key={m} value={m} className={cn("font-medium", getMethodColor(m))}>
                                {m}
                            </SelectItem>
                        ))}
                        {isCustomMethod && (
                            <SelectItem value={method} className="font-medium text-muted-foreground">
                                {method}
                            </SelectItem>
                        )}
                        <SelectSeparator />
                        <SelectItem value={CUSTOM_METHOD}>{tMethod("option")}</SelectItem>
                    </SelectContent>
                </Select>
                )}

                <div className="relative flex-1 min-w-0 h-full">
                    {/* Off-screen text mirror for variable-hover width measurement (B7). */}
                    <span
                        ref={measureRef}
                        aria-hidden
                        className="font-mono text-[13px]"
                        style={{
                            position: "absolute",
                            top: 0,
                            left: -9999,
                            whiteSpace: "pre",
                            visibility: "hidden",
                            pointerEvents: "none",
                        }}
                    />
                    <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none z-10" />
                    {hoveredVariable && (
                        <TooltipProvider>
                            <Tooltip open>
                                <TooltipTrigger asChild>
                                    <span
                                        className="absolute top-1/2 -translate-y-1/2 h-4 w-px pointer-events-none z-10"
                                        style={{ left: `${hoveredVariable.left}px` }}
                                    />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs break-all">
                                    {hoveredVariable.status === "resolved"
                                        ? `${hoveredVariable.key}: ${hoveredVariable.value}`
                                        : `${hoveredVariable.key}: ${t(`variable.${hoveredVariable.status}`)}`}
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    )}
                    {variableTokens.length > 0 && (
                        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden pl-9 pr-10 font-mono text-[13px] whitespace-pre text-transparent">
                            <span ref={backdropRef}>
                                {variableTokens.map((tok, i) => (
                                    <React.Fragment key={tok.start}>
                                        {localUrl.slice(i === 0 ? 0 : variableTokens[i - 1].end, tok.start)}
                                        <span className={cn("rounded-[3px]", VARIABLE_HIGHLIGHT[tok.status])}>
                                            {localUrl.slice(tok.start, tok.end)}
                                        </span>
                                    </React.Fragment>
                                ))}
                            </span>
                        </div>
                    )}
                    <Input
                        ref={urlInputRef}
                        data-api-url-input
                        placeholder={t("urlPlaceholder")}
                        value={localUrl}
                        onChange={(e) => setLocalUrl(e.target.value)}
                        onScroll={syncBackdropScroll}
                        onSelect={syncBackdropScroll}
                        className="relative h-full pl-9 pr-10 font-mono text-[13px] rounded-none rounded-r-lg border-0 bg-transparent shadow-none focus-visible:ring-0"
                        onFocus={() => setShowSuggestions(true)}
                        onBlur={() => {
                            if (suppressBlurRef.current) {
                                suppressBlurRef.current = false
                                return
                            }
                            setShowSuggestions(false)
                        }}
                        onKeyDown={(e) => {
                            const open = showSuggestions && urlSuggestions.length > 0
                            if (open && e.key === "ArrowDown") {
                                e.preventDefault()
                                setHighlightedSuggestion((i) => (i + 1) % urlSuggestions.length)
                                return
                            }
                            if (open && e.key === "ArrowUp") {
                                e.preventDefault()
                                setHighlightedSuggestion((i) =>
                                    i <= 0 ? urlSuggestions.length - 1 : i - 1,
                                )
                                return
                            }
                            if (e.key === "Enter" && localUrl) {
                                if (open && highlightedSuggestion >= 0) {
                                    e.preventDefault()
                                    setLocalUrl(urlSuggestions[highlightedSuggestion])
                                    setShowSuggestions(false)
                                    return
                                }
                                setShowSuggestions(false)
                                onSend()
                            }
                            if (e.key === "Escape") setShowSuggestions(false)
                        }}
                        onPaste={(e) => {
                            const text = e.clipboardData.getData("text")
                            // Match `curl`, `curl.exe`, leading whitespace, or a trailing
                            // newline — anything else pastes as a normal URL. `\b` stops
                            // false positives like "curly".
                            if (/^\s*curl\b/i.test(text)) {
                                e.preventDefault()
                                onPaste(text)
                            }
                        }}
                        onMouseMove={(e) => updateHoveredVariable(e.clientX)}
                        onMouseLeave={() => setHoveredVariable(null)}
                    />
                    {localUrl && (
                        <button
                            onClick={() => setLocalUrl("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center rounded-md hover:bg-foreground/[0.06] text-muted-foreground hover:text-foreground transition-colors z-10"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                    {showSuggestions && urlSuggestions.length > 0 && (
                        <div
                            role="listbox"
                            // Out of the tab order on purpose: this is the combobox pattern,
                            // where focus stays in the URL input and the list is reached with
                            // the arrow keys. -1 still makes it programmatically focusable,
                            // which is what the listbox role requires.
                            tabIndex={-1}
                            // Catch pointer-down on the whole list (not just buttons) so blur
                            // is suppressed even on touchstart → focus shift on mobile.
                            onMouseDown={() => { suppressBlurRef.current = true }}
                            onTouchStart={() => { suppressBlurRef.current = true }}
                            className="glass absolute top-full left-0 right-0 mt-1.5 z-50 rounded-xl p-1 overflow-hidden"
                        >
                            {urlSuggestions.map((suggestion, idx) => (
                                <button
                                    role="option"
                                    aria-selected={idx === highlightedSuggestion}
                                    key={suggestion}
                                    className={cn(
                                        "w-full text-left px-2.5 h-8 rounded-md text-[13px] font-mono transition-colors truncate text-foreground",
                                        idx === highlightedSuggestion ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.05]",
                                    )}
                                    onMouseEnter={() => setHighlightedSuggestion(idx)}
                                    onMouseDown={(e) => {
                                        e.preventDefault()
                                        setLocalUrl(suggestion)
                                        setShowSuggestions(false)
                                    }}
                                >
                                    {suggestion}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                </div>

                {onCopyCurl && (
                    <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 shrink-0"
                        onClick={onCopyCurl}
                        disabled={!localUrl}
                        title={t("copyCurl")}
                        aria-label={t("copyCurl")}
                    >
                        <Terminal className="h-4 w-4" />
                    </Button>
                )}

                {isLoading && onCancel ? (
                    <Button
                        onClick={onCancel}
                        variant="outline"
                        className="h-9 px-4 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                        <X className="h-4 w-4 mr-2" />
                        {t("cancel")}
                    </Button>
                ) : (
                <>
                <Button
                    onClick={onSend}
                    title={`${t("send")} (${shortcutHint("sendRequest", isMac)})`}
                    disabled={isLoading || !localUrl || isBodyInvalid}
                    aria-describedby={isBodyInvalid ? "send-invalid-help" : undefined}
                    className="h-9 px-5"
                >
                    {isLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                        <Send className="h-4 w-4 mr-2" />
                    )}
                    {isLoading ? t("sending") : t("send")}
                </Button>
                {isBodyInvalid && (
                    <span id="send-invalid-help" className="sr-only">
                        {t("invalidJsonBodyHelp")}
                    </span>
                )}
                </>
                )}

            </div>
        </div>
    )
}

export const RequestPanel = React.memo(RequestPanelImpl)
