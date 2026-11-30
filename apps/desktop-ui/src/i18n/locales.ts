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
