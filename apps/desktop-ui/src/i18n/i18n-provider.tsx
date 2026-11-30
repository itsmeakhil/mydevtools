"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IntlProvider } from "use-intl";

import {
  EN_MESSAGES,
  hasExplicitLocalePreference,
  hasStoredLocale,
  htmlAttrs,
  initialLocale,
  loadMessages,
  storeLocale,
  type AppLocale,
  type Messages,
} from "./locales";

type SetLocale = (locale: AppLocale) => void;

const SetLocaleContext = createContext<SetLocale>(() => {});

/**
 * Switches the app's language. Applies immediately — the catalogue is a lazy
 * chunk, not a server round-trip, so nothing reloads.
 */
export function useSetLocale(): SetLocale {
  return useContext(SetLocaleContext);
}

/**
 * Supplies messages to `useTranslations` and keeps <html lang/dir> in step.
 *
 * The locale is read synchronously on the first render — there is no server
 * render to match, so deferring it to an effect would only buy an English,
 * LTR first frame that then mirrors itself in front of an Arabic reader.
 * `index.html`'s pre-paint script has already set `lang`/`dir` from the same
 * key, so the effect below is a no-op on startup and only matters when the
 * user switches language.
 *
 * Only the catalogue is asynchronous: every locale but English is its own
 * chunk, so a non-English start shows English strings for the moment that
 * import takes.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [{ locale, messages }, setState] = useState<{
    locale: AppLocale;
    messages: Messages;
  }>(() => ({ locale: initialLocale(), messages: EN_MESSAGES }));

  // Guards against a stale catalogue landing last: switching ar → de resolves
  // two dynamic imports, and only the newest request may apply.
  const requestRef = useRef(0);

  const load = useCallback((next: AppLocale) => {
    const token = ++requestRef.current;
    if (next === "en") {
      setState({ locale: "en", messages: EN_MESSAGES });
      return;
    }
    setState((prev) => (prev.locale === next ? prev : { ...prev, locale: next }));
    void loadMessages(next)
      .then((loaded) => {
        if (requestRef.current === token) setState({ locale: next, messages: loaded });
      })
      .catch((error) => {
        // Stay on English strings rather than crash; say why in the console.
        console.error(`[i18n] could not load the ${next} catalogue`, error);
      });
  }, []);

  // Finish migrating a legacy NEXT_LOCALE install: `initialLocale()` reads that
  // cookie but does not write it, so without this the choice would be re-derived
  // from the cookie on every launch and would never become the stored value.
  useEffect(() => {
    if (hasStoredLocale()) return;
    if (hasExplicitLocalePreference()) storeLocale(locale);
    // Startup only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch the catalogue for the locale the first render already adopted.
  useEffect(() => {
    if (locale === "en") return;
    let cancelled = false;
    const token = ++requestRef.current;
    void loadMessages(locale)
      .then((loaded) => {
        if (!cancelled && requestRef.current === token) {
          setState({ locale, messages: loaded });
        }
      })
      .catch((error) => {
        console.error(`[i18n] could not load the ${locale} catalogue`, error);
      });
    return () => {
      cancelled = true; // discard an in-flight load on unmount
    };
    // Startup only: later changes go through `load`, which fetches itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const { lang, dir } = htmlAttrs(locale);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [locale]);

  const setLocale = useCallback<SetLocale>(
    (next) => {
      storeLocale(next);
      load(next);
    },
    [load],
  );

  return (
    <SetLocaleContext.Provider value={setLocale}>
      <IntlProvider locale={locale} messages={messages}>
        {children}
      </IntlProvider>
    </SetLocaleContext.Provider>
  );
}
