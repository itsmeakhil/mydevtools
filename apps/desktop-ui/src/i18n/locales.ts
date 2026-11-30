/**
 * Locale list, message loading and locale persistence — framework-free.
 *
 * The app is a fully offline desktop build, so there is no request to read a
 * locale from: the choice lives in `localStorage` and is applied client-side.
 * (It used to live in a `NEXT_LOCALE` cookie that the static export never
 * read, which meant a packaged build was always English however many times
 * the user picked another language. `initialLocale` still reads that cookie
 * once so an existing install keeps its language.)
 */
import en from "../../messages/en.json";

export const LOCALES = [
  "en", "fr", "es", "ar", "ca", "zh", "cs", "el", "de", "da", "af", "id", "fa",
  "ru", "it", "ja", "ko", "ms", "nb", "nl", "sv", "pl", "tr", "pt", "pt-BR",
  "vi", "uk",
] as const;

export type AppLocale = (typeof LOCALES)[number];

/** Locales whose script runs right-to-left. */
const RTL_LOCALES: readonly AppLocale[] = ["ar", "fa"];

/** `localStorage` key holding the user's language choice. */
export const LOCALE_STORAGE_KEY = "app-locale";

/** Pre-`app-locale` installs stored the choice here; read once, never written. */
const LEGACY_COOKIE = "NEXT_LOCALE";

export type Messages = { [k: string]: string | Messages };

/**
 * The English catalogue, statically imported. Every other locale is fetched as
 * its own chunk, but English is always needed — as the fallback for untranslated
 * keys, and as the provider's initial state so the first render is never blank.
 */
export const EN_MESSAGES = en as Messages;

export function resolveLocale(raw: string | null | undefined): AppLocale {
  return LOCALES.includes(raw as AppLocale) ? (raw as AppLocale) : "en";
}

/**
 * `lang`/`dir` for the <html> element. `zh` messages are Simplified, so the
 * tag has to say so — bare `zh` lets the OS pick a Traditional font.
 */
export function htmlAttrs(locale: AppLocale): { lang: string; dir: "ltr" | "rtl" } {
  return {
    lang: locale === "zh" ? "zh-Hans" : locale,
    dir: RTL_LOCALES.includes(locale) ? "rtl" : "ltr",
  };
}

/**
 * Deep-merges translation objects: `override` (locale) wins over `base` (en);
 * missing keys inherit from base. Both are trusted, static JSON.
 */
export function deepMerge(base: Messages, override: Messages): Messages {
  const out: Messages = { ...base };
  for (const key of Object.keys(override)) {
    const b = base[key];
    const o = override[key];
    out[key] =
      b && o && typeof b === "object" && typeof o === "object"
        ? deepMerge(b, o)
        : o;
  }
  return out;
}

/**
 * Messages for `locale`, with any key it is missing filled in from English —
 * so a string added to en.json renders in English everywhere until it is
 * translated, instead of showing the raw key path in 26 locales.
 */
export async function loadMessages(locale: AppLocale): Promise<Messages> {
  const base = EN_MESSAGES;
  if (locale === "en") return base;
  const mod = (await import(`../../messages/${locale}.json`)) as { default: Messages };
  return deepMerge(base, mod.default);
}

function readLocalStorage(key: string): string | null {
  // Probed rather than assumed: this module also runs during the Next build
  // and under jest's node environment.
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  for (const part of (document.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=") || null;
  }
  return null;
}

/** Stored choice, else the legacy cookie, else English. */
export function initialLocale(): AppLocale {
  const stored = readLocalStorage(LOCALE_STORAGE_KEY);
  if (stored && LOCALES.includes(stored as AppLocale)) return stored as AppLocale;
  return resolveLocale(readCookie(LEGACY_COOKIE));
}

/** Whether `app-locale` already holds a shipped locale. */
export function hasStoredLocale(): boolean {
  const stored = readLocalStorage(LOCALE_STORAGE_KEY);
  return !!stored && LOCALES.includes(stored as AppLocale);
}

/**
 * Whether the webview holds a language the user actually picked, as opposed to
 * falling back to English. The legacy cookie counts: it is where the choice of
 * every pre-`app-locale` install lives.
 */
export function hasExplicitLocalePreference(): boolean {
  if (hasStoredLocale()) return true;
  const cookie = readCookie(LEGACY_COOKIE);
  return !!cookie && LOCALES.includes(cookie as AppLocale);
}

/**
 * Reconciles the webview's locale with the one in the preferences row.
 *
 * The local choice wins whenever there is one. Packaged builds ignored the
 * language picker until this release, so the stored row says "en" for users who
 * had chosen otherwise — letting it win would revert them on upgrade. Returning
 * `adoptFromDb: false` with a local locale is also what makes the save effect
 * see a difference and finally write the real value back.
 *
 * The database only wins when the webview has nothing, which is the case that
 * matters after restoring a backup onto a fresh install.
 */
export function resolvePreferredLocale(opts: {
  local: AppLocale;
  localIsExplicit: boolean;
  stored: string | undefined | null;
}): { locale: AppLocale; adoptFromDb: boolean } {
  const { local, localIsExplicit, stored } = opts;
  const dbLocale = stored && LOCALES.includes(stored as AppLocale) ? (stored as AppLocale) : null;
  if (localIsExplicit || !dbLocale || dbLocale === local) {
    return { locale: local, adoptFromDb: false };
  }
  return { locale: dbLocale, adoptFromDb: true };
}

export function storeLocale(locale: AppLocale): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Private-mode / quota failure: the picker still applies for this session.
  }
}

/** Forgets the language choice (factory reset). */
export function clearStoredLocale(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(LOCALE_STORAGE_KEY);
  } catch {
    // nothing to do
  }
}
