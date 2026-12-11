'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import { IconLock, IconLockOpen, IconStack2 } from '@tabler/icons-react'
import { useMasterKeyStore } from '@/store/master-key-store'
import { useActiveWorkspace } from '@/store/workspace-store'
import { isDesktop } from '@/lib/desktop/is-desktop'

/**
 * 28px Liquid Glass status bar under the content pane: vault lock state,
 * active workspace, app version. The lock state is the one control here: while
 * the vault is locked it opens the master-password gate, which is otherwise
 * reachable only from inside a tool that needs it. Unlocked, it is text.
 */
export function StatusBar() {
  const t = useTranslations('Shell')
  const unlocked = useMasterKeyStore((s) => s.isUnlocked)
  const openVaultGate = useMasterKeyStore((s) => s.openVaultGate)
  const workspace = useActiveWorkspace()
  const [version, setVersion] = useState('')

  useEffect(() => {
    if (!isDesktop()) return
    void import('@/lib/desktop/updater')
      .then((m) => m.currentAppVersion())
      .then(setVersion)
      .catch(() => {})
  }, [])

  const Lock = unlocked ? IconLockOpen : IconLock

  return (
    <footer
      aria-label={t('status')}
      className="desktop-status chrome hidden h-7 shrink-0 items-center gap-4 px-3 text-[length:var(--type-metadata)] font-medium text-muted-foreground md:flex"
    >
      {unlocked ? (
        <span className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-success" stroke={1.8} aria-hidden />
          {t('vaultUnlocked')}
        </span>
      ) : (
        <button
          type="button"
          onClick={openVaultGate}
          title={t('unlockVault')}
          className="flex items-center gap-1.5 rounded-full transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Lock className="h-3.5 w-3.5" stroke={1.8} aria-hidden />
          {t('vaultLocked')}
        </button>
      )}
      {workspace?.name ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <IconStack2 className="h-3.5 w-3.5 shrink-0" stroke={1.8} aria-hidden />
          <span className="truncate">{workspace.name}</span>
        </span>
      ) : null}
      <span className="flex-1" />
      {version ? <span className="tabular-nums">v{version}</span> : null}
    </footer>
  )
}
