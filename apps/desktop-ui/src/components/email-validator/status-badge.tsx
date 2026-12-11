"use client";

import { useTranslations } from "use-intl";
import { Badge } from "@/components/ui/badge";
import type { EmailStatus } from "@/lib/email-validator";

export const STATUS_TONE: Record<EmailStatus, string> = {
    VALID: "bg-success/[0.12] text-success",
    RISKY: "bg-warning/[0.12] text-warning",
    INVALID: "bg-destructive/[0.12] text-destructive",
    UNKNOWN: "bg-foreground/[0.06] text-muted-foreground",
};

export const STATUS_TEXT: Record<EmailStatus, string> = {
    VALID: "text-success",
    RISKY: "text-warning",
    INVALID: "text-destructive",
    UNKNOWN: "text-muted-foreground",
};

export function StatusBadge({ status, className = "" }: { status: EmailStatus; className?: string }) {
    const t = useTranslations("EmailValidator");
    return (
        <Badge variant="outline" className={`border-transparent font-medium ${STATUS_TONE[status]} ${className}`}>
            {t(`status.${status}`)}
        </Badge>
    );
}
