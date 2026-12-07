"use client"

import { Lock } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { useMasterKeyStore } from "@/store/master-key-store"

interface VaultLockedPlaceholderProps {
    appName: string
}

export function VaultLockedPlaceholder({ appName }: VaultLockedPlaceholderProps) {
    const t = useTranslations("Shell")
    const openVaultGate = useMasterKeyStore(state => state.openVaultGate)
    const needsSetup = useMasterKeyStore(state => state.vaultStatus === "not-configured")

    return (
        <div className="workbench-empty h-full">
            <Lock strokeWidth={1.65} aria-hidden />
            <h1 className="foundation-title text-foreground">{appName}</h1>
            <p className="max-w-xs">{t('vaultProtected')}</p>
            <Button size="sm" onClick={openVaultGate}>
                {t(needsSetup ? 'createVault' : 'unlockVault')}
            </Button>
        </div>
    )
}
