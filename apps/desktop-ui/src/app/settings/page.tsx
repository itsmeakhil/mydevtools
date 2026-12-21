'use client'

import React, { useState } from 'react'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sun, Moon, Monitor, Globe, Palette, Lock, User, Archive } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { IDLE_TIMEOUT_KEY, getIdleTimeoutMinutes } from '@/lib/use-idle-lock'
import { Switch } from '@/components/ui/switch'
import { getVaultIconsEnabled, setVaultIconsEnabled } from '@/lib/vault-icon-pref'
import { getReduceTransparency, setReduceTransparency } from '@/lib/reduce-transparency'
import { getConsent, setConsent, initTelemetry } from '@/lib/telemetry'
import { useTheme } from 'next-themes'
import { useLocale, useTranslations } from 'use-intl'
import { useSetLocale } from '@/i18n/i18n-provider'
import { LOCALES, resolveLocale } from '@/i18n/locales'
import { useColorTheme } from '@/hooks/use-color-theme'
import { useGlassPreference } from '@/hooks/use-glass-preference'
import { useThemePreset } from '@/hooks/use-theme-preset'
import { ACCENT_PRESETS, accentHex, isCustomAccent } from '@/lib/accent-color'
import { ProfileCard } from '@/components/settings/profile-card'
import { AccentColorPicker } from '@/components/settings/accent-color-picker'
import { AppVersionLabel } from '@/components/desktop/app-version-label'
import { FactoryResetCard } from '@/components/desktop/factory-reset-card'
import { BackupRestoreCard } from '@/components/desktop/backup-restore-card'
import { BackupCodesCard } from '@/components/settings/backup-codes-card'
import { SettingsGroup, SettingsRow } from '@/components/settings/settings-group'
import { useRouter, useSearchParams } from '@/lib/nav'

const TABS = ['profile', 'appearance', 'security', 'data'] as const
type Tab = (typeof TABS)[number]
// English first, the rest by code; each shows in its own language.
const LANGUAGE_ORDER = ['en', ...LOCALES.filter((l) => l !== 'en').sort()] as const

// Segmented-control item for the theme picker (matches the TabsList look).
const THEME_ITEM =
  'h-7 min-w-0 rounded-[7px] px-2.5 text-muted-foreground hover:bg-transparent data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-elev-1'

export default function SettingsPage() {
  const t = useTranslations('SettingsPage')
  const locale = useLocale()
  const setLocale = useSetLocale()
  const { theme, setTheme } = useTheme()
  const { colorTheme, setColorTheme } = useColorTheme()
  const tShell = useTranslations('Shell')
  // A client-only SPA: local settings can be read on the first render.
  const [reduceTransparency, setReduceTransparencyState] = useState(getReduceTransparency)
  const { preference: glassPreference, setPreference: setGlassPreference } = useGlassPreference()
  const { preset, setPreset } = useThemePreset()
  const router = useRouter()
  // `/settings?tab=security` opens that tab, so other screens can link straight to it.
  const tabParam = useSearchParams().get('tab')
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'profile'
  const [idleTimeout, setIdleTimeout] = useState(() => String(getIdleTimeoutMinutes()))
  const [vaultIcons, setVaultIcons] = useState(getVaultIconsEnabled)
  const [telemetry, setTelemetry] = useState(() => getConsent() === 'granted')

  const handleIdleTimeoutChange = (value: string) => {
    window.localStorage.setItem(IDLE_TIMEOUT_KEY, value)
    setIdleTimeout(value)
  }

  const customAccent = isCustomAccent(colorTheme)

  const handleLanguageChange = (value: string) => {
    setLocale(resolveLocale(value))
  }

  return (
    <div className="flex-1 w-full max-w-[720px] mx-auto space-y-6 p-6 md:p-8 pt-20 lg:pt-8">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-[-0.01em]">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <Tabs
        value={tab}
        onValueChange={(next) => router.replace(next === 'profile' ? '/settings' : `/settings?tab=${next}`)}
        className="w-full"
      >
        <TabsList className="mb-6 h-auto flex-wrap justify-start">
          <TabsTrigger value="profile" className="gap-1.5">
            <User className="h-3.5 w-3.5" />
            {t('userProfile.title')}
          </TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5">
            <Palette className="h-3.5 w-3.5" />
            {t('appearance.title')}
          </TabsTrigger>
          <TabsTrigger value="security" className="gap-1.5">
            <Lock className="h-3.5 w-3.5" />
            {t('security.title')}
          </TabsTrigger>
          <TabsTrigger value="data" className="gap-1.5">
            <Archive className="h-3.5 w-3.5" />
            {t('backup.title')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-0 space-y-6">
          <ProfileCard />
        </TabsContent>

        <TabsContent value="appearance" className="mt-0 space-y-6">
          <SettingsGroup title={t('appearance.title')} footer={t('appearance.description')}>
            <SettingsRow label={<Label>{t('appearance.themePreference')}</Label>}>
              {/* Single-select toggles deselect on re-click: ignore the empty value
                  so there is always an active theme. */}
              <ToggleGroup
                type="single"
                value={theme}
                onValueChange={(value) => value && setTheme(value)}
                className="justify-start gap-0 rounded-[10px] bg-foreground/[0.06] p-[3px]"
              >
                <ToggleGroupItem value="light" className={THEME_ITEM} aria-label={t('appearance.themes.light')} title={t('appearance.themes.light')}>
                  <Sun className="h-4 w-4" />
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" className={THEME_ITEM} aria-label={t('appearance.themes.dark')} title={t('appearance.themes.dark')}>
                  <Moon className="h-4 w-4" />
                </ToggleGroupItem>
                <ToggleGroupItem value="system" className={THEME_ITEM} aria-label={t('appearance.themes.system')} title={t('appearance.themes.system')}>
                  <Monitor className="h-4 w-4" />
                </ToggleGroupItem>
              </ToggleGroup>
            </SettingsRow>

            <SettingsRow label={<Label>{t('appearance.glassMaterial')}</Label>}>
              <ToggleGroup
                type="single"
                value={glassPreference}
                onValueChange={(value) => value && setGlassPreference(value as 'auto' | 'on' | 'off')}
                className="justify-start gap-0 rounded-[10px] bg-foreground/[0.06] p-[3px]"
              >
                <ToggleGroupItem value="auto" className={THEME_ITEM} aria-label={t('appearance.glass.auto')} title={t('appearance.glass.auto')}>
                  {t('appearance.glass.auto')}
                </ToggleGroupItem>
                <ToggleGroupItem value="on" className={THEME_ITEM} aria-label={t('appearance.glass.on')} title={t('appearance.glass.on')}>
                  {t('appearance.glass.on')}
                </ToggleGroupItem>
                <ToggleGroupItem value="off" className={THEME_ITEM} aria-label={t('appearance.glass.off')} title={t('appearance.glass.off')}>
                  {t('appearance.glass.off')}
                </ToggleGroupItem>
              </ToggleGroup>
            </SettingsRow>

            <SettingsRow label={<Label>{t('appearance.themePreset')}</Label>}>
              <ToggleGroup
                type="single"
                value={preset}
                onValueChange={(value) => value && setPreset(value as 'default' | 'monochrome')}
                className="justify-start gap-0 rounded-[10px] bg-foreground/[0.06] p-[3px]"
              >
                <ToggleGroupItem value="default" className={THEME_ITEM} aria-label={t('appearance.preset.default')} title={t('appearance.preset.default')}>
                  {t('appearance.preset.default')}
                </ToggleGroupItem>
                <ToggleGroupItem value="monochrome" className={THEME_ITEM} aria-label={t('appearance.preset.monochrome')} title={t('appearance.preset.monochrome')}>
                  {t('appearance.preset.monochrome')}
                </ToggleGroupItem>
              </ToggleGroup>
            </SettingsRow>

            <SettingsRow
              label={<Label htmlFor="reduce-transparency">{tShell('reduceTransparency')}</Label>}
              description={tShell('reduceTransparencyHint')}
            >
              <Switch
                id="reduce-transparency"
                checked={reduceTransparency}
                onCheckedChange={(on) => {
                  setReduceTransparencyState(on)
                  setReduceTransparency(on)
                }}
              />
            </SettingsRow>

            <SettingsRow
              label={
                <div className="flex h-5 items-center gap-2">
                  <Palette className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <Label>{t('appearance.accentColor')}</Label>
                </div>
              }
            >
              <div className="sm:w-[220px]">
                <div className="flex items-center gap-2">
                  {/* Trigger is w-full by default: flex-1 keeps it from squeezing the
                      picker swatch out of the row. */}
                  <Select value={colorTheme} onValueChange={setColorTheme}>
                    <SelectTrigger className="flex-1 min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-lg">
                      {/* Custom picks are not in the preset list; keep one item so the
                          trigger can render the active hex. */}
                      {customAccent ? (
                        <SelectItem value={colorTheme}>
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-inset ring-black/10"
                            style={{ backgroundColor: accentHex(colorTheme) }}
                          />
                          <span className="font-mono">{accentHex(colorTheme)}</span>
                        </SelectItem>
                      ) : null}
                      {ACCENT_PRESETS.map(({ id, name, hex }) => (
                        <SelectItem key={id} value={id}>
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-inset ring-black/10"
                            style={{ backgroundColor: hex }}
                          />
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <AccentColorPicker
                    colorTheme={colorTheme}
                    onChange={setColorTheme}
                    label={t('appearance.customColor')}
                  />
                </div>
              </div>
            </SettingsRow>

            <SettingsRow
              label={
                <div className="flex h-5 items-center gap-2">
                  <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <Label>{t('language.selectLanguage')}</Label>
                </div>
              }
            >
              <div className="sm:w-[220px]">
                <Select value={locale} onValueChange={handleLanguageChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={t('language.selectPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent className="rounded-lg">
                    {LANGUAGE_ORDER.map((code) => (
                      <SelectItem key={code} value={code}>
                        {t(`language.languages.${code}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </SettingsRow>
          </SettingsGroup>
        </TabsContent>

        <TabsContent value="security" className="mt-0 space-y-6">
          <SettingsGroup title={t('security.title')} footer={t('security.description')}>
            <SettingsRow
              label={<Label>{t('security.autoLock.label')}</Label>}
              description={t('security.autoLock.helpText')}
            >
              <Select value={idleTimeout} onValueChange={handleIdleTimeoutChange}>
                <SelectTrigger className="sm:w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-lg">
                  <SelectItem value="0">{t('security.autoLock.never')}</SelectItem>
                  <SelectItem value="5">{t('security.autoLock.min5')}</SelectItem>
                  <SelectItem value="15">{t('security.autoLock.min15')}</SelectItem>
                  <SelectItem value="30">{t('security.autoLock.min30')}</SelectItem>
                  <SelectItem value="60">{t('security.autoLock.min60')}</SelectItem>
                </SelectContent>
              </Select>
            </SettingsRow>

            {/* Off by default: the icon service learns a domain per saved
                entry, which for a vault is the user's list of accounts. */}
            <SettingsRow
              label={<Label htmlFor="vault-icons">{t('security.vaultIcons.label')}</Label>}
              description={t('security.vaultIcons.helpText')}
            >
              <Switch
                id="vault-icons"
                checked={vaultIcons}
                onCheckedChange={(next) => {
                  setVaultIconsEnabled(next)
                  setVaultIcons(next)
                }}
              />
            </SettingsRow>

            {/* Off until explicitly granted — see lib/telemetry.ts for what
                a granted event actually contains. */}
            <SettingsRow
              label={<Label htmlFor="telemetry">{t('security.telemetry.label')}</Label>}
              description={t('security.telemetry.helpText')}
            >
              <Switch
                id="telemetry"
                checked={telemetry}
                onCheckedChange={(next) => {
                  setConsent(next ? 'granted' : 'denied')
                  setTelemetry(next)
                  if (next) void initTelemetry()
                }}
              />
            </SettingsRow>
          </SettingsGroup>

          <BackupCodesCard />
        </TabsContent>

        <TabsContent value="data" className="mt-0 space-y-6">
          <BackupRestoreCard />
          <FactoryResetCard />
          <AppVersionLabel />
        </TabsContent>
      </Tabs>
    </div>
  )
}
