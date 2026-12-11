"use client"

import { useEffect, useState } from "react"
import { Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { computeTotp, decodeBase32Secret, getTotpSecondsRemaining } from "@/lib/totp-compute"
import { cn } from "@/lib/utils"
import { useTranslations } from "use-intl"

const TOTP_PERIOD = 30

/** Live 2FA code with a countdown ring; copies on click. */
export function TotpChip({ secret, onCopy }: { secret: string; onCopy: (code: string) => void }) {
    const [code, setCode] = useState<string | null>(null)
    const [remaining, setRemaining] = useState(TOTP_PERIOD)
    const t = useTranslations("PasswordManager.detail")

    useEffect(() => {
        let mounted = true
        let secretBytes: Uint8Array
        try {
            secretBytes = decodeBase32Secret(secret)
        } catch {
            return
        }
        async function tick() {
            const now = Date.now()
            try {
                const c = await computeTotp(secretBytes, now, TOTP_PERIOD, 6)
                if (mounted) {
                    setCode(c)
                    setRemaining(getTotpSecondsRemaining(now, TOTP_PERIOD))
                }
            } catch { /* ignore */ }
        }
        tick()
        const id = setInterval(tick, 1000)
        return () => { mounted = false; clearInterval(id) }
    }, [secret])

    if (!code) return null

    const r = 9
    const circ = 2 * Math.PI * r
    const urgent = remaining <= 5

    return (
        <div className="flex items-center gap-2 bg-muted/40 p-1 pl-3 pr-1 rounded-lg border border-border">
            <svg width="22" height="22" className="-rotate-90 shrink-0">
                <circle cx="11" cy="11" r={r} fill="none" strokeWidth="2" className="stroke-muted-foreground/20" />
                <circle
                    cx="11" cy="11" r={r} fill="none" strokeWidth="2"
                    className={urgent ? "stroke-destructive" : "stroke-primary"}
                    strokeDasharray={circ}
                    strokeDashoffset={circ * (1 - remaining / TOTP_PERIOD)}
                    strokeLinecap="round"
                />
            </svg>
            <span className={cn("font-mono text-[13px] tracking-wider font-medium flex-1 tabular-nums", urgent ? "text-destructive" : "text-foreground")}>
                {code.slice(0, 3)}&thinsp;{code.slice(3)}
            </span>
            <span className="text-[11px] text-muted-foreground tabular-nums w-5 shrink-0">{remaining}s</span>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded-md text-muted-foreground" onClick={() => onCopy(code)} aria-label={t("copyTotp")}>
                <Copy className="h-3.5 w-3.5" />
            </Button>
        </div>
    )
}
