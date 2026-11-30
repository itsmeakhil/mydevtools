"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTheme } from "next-themes";
import { useLocale } from "use-intl";
import { useSetLocale } from "@/i18n/i18n-provider";
import {
  LOCALES,
  hasExplicitLocalePreference,
  resolvePreferredLocale,
  type AppLocale,
} from "@/i18n/locales";
import useAuth from "@/utils/useAuth";
import { useColorTheme } from "@/hooks/use-color-theme";
import { isAccentColor } from "@/lib/accent-color";
import { getUserPreferences, patchUserPreferences, type ThemePreference, type UserPreferencesOut } from "@/lib/user-preferences-api";

function isThemePreference(value: string | undefined): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function isSupportedLocale(value: string | undefined): value is AppLocale {
  return !!value && LOCALES.includes(value as AppLocale);
}

/** Accepts preset ids and custom hex picks alike (see lib/accent-color.ts). */
const isColorTheme = isAccentColor;

export function UserPreferencesSync() {
  const { user, loading: authLoading } = useAuth(false);
  const { theme, setTheme } = useTheme();
  const locale = useLocale();
  const setLocale = useSetLocale();
  /**
   * Whether the webview already held a language the user picked, sampled once
   * before anything in this component can write one. Decides who wins when the
   * preferences row disagrees — see resolvePreferredLocale.
   */
  const localeIsLocalChoiceRef = useRef(hasExplicitLocalePreference());
  const { colorTheme, setColorTheme } = useColorTheme();

  const hydratedRef = useRef(false);
  const loadedUserIdRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string>("");
  /** After a successful GET, React state (theme/locale/accent) may lag; skip PATCH briefly. */
  const suppressPatchUntilRef = useRef<number>(0);

  const normalizedTheme = useMemo<ThemePreference>(
    () => (isThemePreference(theme) ? theme : "dark"),
    [theme]
  );

  useEffect(() => {
    const loadPreferences = async () => {
      if (authLoading || !user?.uid) {
        loadedUserIdRef.current = null;
        // While logged out, never treat preferences as hydrated — otherwise the save
        // effect PATCHes local defaults (e.g. accent blue) and overwrites the server
        // before the next login's GET + merge runs.
        if (!user?.uid) {
          hydratedRef.current = false;
          lastSavedRef.current = "";
        }
        return;
      }
      // Prevent concurrent GETs when theme/locale/color deps used to retrigger this effect
      // before the first request finished.
      if (loadedUserIdRef.current === user.uid) return;
      loadedUserIdRef.current = user.uid;

      try {
        // The proxy returns null when the backend responds with an empty body, so treat
        // it as nullable even though the typed signature claims otherwise.
        const data: UserPreferencesOut | null = await getUserPreferences();

        if (!data) {
          // No server snapshot — keep local prefs and align the save baseline so the
          // save effect does not immediately PATCH local defaults over the server.
          lastSavedRef.current = JSON.stringify({
            theme: normalizedTheme,
            locale,
            accentColor: colorTheme,
          });
          return;
        }

        // Apply server snapshot to lastSavedRef BEFORE setTheme/setLocale/setColorTheme so the
        // save effect never sees hydrated=true with a stale lastSavedRef mismatch.
        const nextTheme = isThemePreference(data.theme) ? data.theme : normalizedTheme;
        const preferredLocale = resolvePreferredLocale({
          local: locale as AppLocale,
          localIsExplicit: localeIsLocalChoiceRef.current,
          stored: data.locale,
        })
        const nextLocale = preferredLocale.locale;
        const nextAccent = isColorTheme(data.accentColor) ? data.accentColor : colorTheme;
        lastSavedRef.current = JSON.stringify({
          theme: nextTheme,
          locale: nextLocale,
          accentColor: nextAccent,
        });

        if (isThemePreference(data.theme) && data.theme !== theme) {
          setTheme(data.theme);
        }

        if (preferredLocale.adoptFromDb) {
          setLocale(preferredLocale.locale);
        } else if (isSupportedLocale(data.locale) && data.locale !== nextLocale) {
          // The row still holds the value from before packaged builds could
          // apply the picker (always "en"), so the save effect would never see
          // a difference and the real choice would never be written. Write it
          // once, here, rather than reworking the suppress window below — which
          // exists to stop exactly this kind of echo and would swallow it.
          const migrated = { theme: nextTheme, locale: nextLocale, accentColor: nextAccent };
          void patchUserPreferences(migrated)
            .then(() => {
              lastSavedRef.current = JSON.stringify(migrated);
            })
            .catch((error) => {
              console.error("Error writing the migrated locale:", error);
            });
        }

        if (isColorTheme(data.accentColor) && data.accentColor !== colorTheme) {
          setColorTheme(data.accentColor);
        }

        suppressPatchUntilRef.current = Date.now() + 1200;
      } catch (error) {
        console.error("Error syncing user preferences:", error);
        // Match save baseline to current UI so a failed GET does not trigger an immediate PATCH.
        lastSavedRef.current = JSON.stringify({
          theme: normalizedTheme,
          locale,
          accentColor: colorTheme,
        });
      } finally {
        hydratedRef.current = true;
      }
    };

    void loadPreferences();
    // Intentionally only auth + user id: including theme/locale/color caused overlapping GETs
    // and races with hydratedRef/lastSavedRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.uid]);

  useEffect(() => {
    const savePreferences = async () => {
      if (authLoading || !user?.uid || !hydratedRef.current) return;

      const payload = {
        theme: normalizedTheme,
        locale,
        accentColor: colorTheme,
      };
      const serializedPayload = JSON.stringify(payload);

      if (serializedPayload === lastSavedRef.current) return;

      if (Date.now() < suppressPatchUntilRef.current) {
        lastSavedRef.current = serializedPayload;
        return;
      }

      try {
        await patchUserPreferences(payload);
        lastSavedRef.current = serializedPayload;
      } catch (error) {
        console.error("Error saving user preferences:", error);
      }
    };

    savePreferences();
  }, [authLoading, locale, normalizedTheme, colorTheme, user?.uid]);

  return null;
}
