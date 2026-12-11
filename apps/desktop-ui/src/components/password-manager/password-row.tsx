"use client"

import { memo } from "react"
import { Star, ShieldAlert, AlertTriangle, Repeat, Smartphone } from "lucide-react"
import { useTranslations } from "use-intl"
import type { PasswordEntry } from "@/store/password-store"
import { FaviconImg } from "@/components/favicon-img"
import { getFaviconUrl } from "@/lib/password-utils"
import { cn } from "@/lib/utils"

export type CopyKind = "Password" | "Username" | "TOTP"

interface PasswordRowProps {
    entry: PasswordEntry
    selected: boolean
    weak: boolean
    reused: boolean
    breached: boolean
    showIcon: boolean
    onSelect: (id: string) => void
}

/** One line in the desktop list. The worst problem wins the single status icon. */
export const PasswordRow = memo(function PasswordRow({ entry, selected, weak, reused, breached, showIcon, onSelect }: PasswordRowProps) {
    const t = useTranslations("PasswordManager.list.filters")
    const tDetail = useTranslations("PasswordManager.detail")
    const status = breached
        ? { Icon: ShieldAlert, label: tDetail("breached"), className: "text-destructive" }
        : weak
          ? { Icon: AlertTriangle, label: t("weak"), className: "text-destructive" }
          : reused
            ? { Icon: Repeat, label: t("reused"), className: "text-warning" }
            : null

    return (
        <button
            type="button"
            role="option"
            aria-selected={selected}
            data-entry-id={entry.id}
            onClick={() => onSelect(entry.id)}
            className={cn(
                "w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors",
                "focus-visible:ring-2 focus-visible:ring-ring",
                selected ? "bg-primary/[0.10]" : "hover:bg-foreground/[0.04]",
            )}
        >
            <div className="h-7 w-7 shrink-0 rounded-lg bg-muted flex items-center justify-center text-muted-foreground font-medium text-xs select-none overflow-hidden">
                <FaviconImg
                    serviceUrl={showIcon && entry.url ? getFaviconUrl(entry.url) : null}
                    className="h-4 w-4 object-contain"
                    fallback={<span>{entry.service.charAt(0).toUpperCase()}</span>}
                />
            </div>
            <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium truncate">{entry.service}</div>
                <div className="text-xs text-muted-foreground truncate">{entry.username}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
                {entry.totpSecret && <Smartphone className="h-3 w-3 text-muted-foreground" aria-label={tDetail("totp")} />}
                {status && <status.Icon className={cn("h-3.5 w-3.5", status.className)} aria-label={status.label} />}
                {entry.favorite && <Star className="h-3 w-3 fill-current text-warning" aria-label={tDetail("favoriteBadge")} />}
            </div>
        </button>
    )
})
