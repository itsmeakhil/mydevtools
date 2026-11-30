"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IntlProvider } from "use-intl";

import {
  EN_MESSAGES,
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
 * Starts on English and switches to the stored locale in an effect rather than
 * reading `localStorage` during the first render: while this still runs under
 * Next, the first client render has to match the server's HTML or hydration
 * breaks. Non-English users therefore get one English paint before their
 * catalogue chunk resolves.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [{ locale, messages }, setState] = useState<{
    locale: AppLocale;
    messages: Messages;
  }>({ locale: "en", messages: EN_MESSAGES });

  // Guards against a stale catalogue landing last: switching ar → de resolves
  // two dynamic imports, and only the newest request may apply.
  const requestRef = useRef(0);

  const load = useCallback((next: AppLocale) => {
    const token = ++requestRef.current;
    if (next === "en") {
      setState({ locale: "en", messages: EN_MESSAGES });
      return;
    }
    void loadMessages(next).then((loaded) => {
      if (requestRef.current === token) setState({ locale: next, messages: loaded });
    });
  }, []);

  // Adopt the stored choice once, after mount. English is already in state, so
  // only a non-English choice has anything to do.
  useEffect(() => {
    const stored = initialLocale();
    if (stored === "en") return;
    let cancelled = false;
    const token = ++requestRef.current;
    void loadMessages(stored).then((loaded) => {
      if (!cancelled && requestRef.current === token) {
        setState({ locale: stored, messages: loaded });
      }
    });
    return () => {
      cancelled = true; // discard an in-flight load on unmount
    };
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
