'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { Camera } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { SettingsGroup } from '@/components/settings/settings-group'
import { PROFILE_UPDATED_EVENT } from '@/hooks/use-app-user'
import { getUserPreferences, patchUserPreferences } from '@/lib/user-preferences-api'

const AVATAR_PX = 128

/**
 * Any image the webview can decode, center-cropped to a small square and
 * returned as a JPEG data URL. Stored inline in preferences, so the avatar
 * never needs the network (a remote URL would be fetched on every launch).
 */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = AVATAR_PX
  const ctx = canvas.getContext('2d')!
  // JPEG has no alpha: give transparent images a white backdrop, not black.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, AVATAR_PX, AVATAR_PX)
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_PX,
    AVATAR_PX,
  )
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.88)
}

/**
 * Local profile: the name and photo the app shows you. Stored in local
 * preferences — there is no account and nothing leaves the device.
 * The name saves when the field loses focus; the photo saves on pick.
 */
export function ProfileCard() {
  const t = useTranslations('SettingsPage.userProfile')
  const [name, setName] = useState('')
  const [draft, setDraft] = useState('')
  const [avatar, setAvatar] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void getUserPreferences()
      .then((prefs) => {
        setName(prefs.displayName || '')
        setDraft(prefs.displayName || '')
        setAvatar(prefs.avatar || '')
      })
      .catch(() => {
        // Store unavailable — leave the fields empty rather than blocking settings.
      })
  }, [])

  /** Returns false on failure so the caller keeps its unsaved value. */
  const save = async (patch: { displayName?: string | null; avatar?: string | null }) => {
    try {
      await patchUserPreferences(patch)
      window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT))
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('saveError'))
      return false
    }
  }

  const commitName = async () => {
    const next = draft.trim()
    if (next === name) return setDraft(next)
    // On failure the draft stays as typed, so leaving the field again retries.
    if (await save({ displayName: next || null })) {
      setName(next)
      setDraft(next)
    }
  }

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    let url: string
    try {
      url = await toAvatarDataUrl(file)
    } catch {
      toast.error(t('photoError'))
      return
    }
    if (await save({ avatar: url })) setAvatar(url)
  }

  const removePhoto = async () => {
    if (await save({ avatar: null })) setAvatar('')
  }

  const initial = (draft.trim() || t('anonymousUser'))[0]!.toUpperCase()

  return (
    <SettingsGroup title={t('title')} footer={t('description')}>
      <div className="flex items-center gap-4 px-4 py-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label={t('changePhoto')}
          title={t('changePhoto')}
          className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <Avatar className="h-14 w-14 border border-border">
            {avatar ? <AvatarImage src={avatar} alt={t('avatarAlt')} /> : null}
            <AvatarFallback className="bg-[hsl(var(--surface-3))] text-lg font-semibold">{initial}</AvatarFallback>
          </Avatar>
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-foreground/40 text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Camera className="h-5 w-5" aria-hidden />
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void pickPhoto(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        <div className="min-w-0 flex-1 space-y-1.5">
          <Input
            id="profile-name"
            aria-label={t('nameLabel')}
            value={draft}
            maxLength={60}
            placeholder={t('namePlaceholder')}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commitName()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setDraft(name)
                // Blur after the revert lands, so commitName sees the saved name.
                const input = e.currentTarget
                requestAnimationFrame(() => input.blur())
              }
            }}
            className="h-9 max-w-xs"
          />
          <div className="flex items-center gap-3 text-xs">
            <button type="button" className="text-primary hover:underline" onClick={() => fileRef.current?.click()}>
              {avatar ? t('changePhoto') : t('addPhoto')}
            </button>
            {avatar ? (
              <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => void removePhoto()}>
                {t('removePhoto')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </SettingsGroup>
  )
}
