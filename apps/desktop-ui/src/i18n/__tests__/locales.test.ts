/**
 * Locale resolution, message fallback and the legacy-cookie migration.
 *
 * Why this exists: packaged builds used to pin the locale to `en`
 * (i18n/request.ts returned 'en' whenever TAURI_BUILD=1), so the language
 * picker stored a choice that was never read back. These are the pure pieces
 * the client-side provider is built from.
 *
 * The suite runs in jest-environment-node, so `localStorage` and `document`
 * are stubbed per test — the production code must therefore probe for each
 * one instead of assuming a browser.
 */
import {
  EN_MESSAGES,
  LOCALES,
  LOCALE_STORAGE_KEY,
  clearStoredLocale,
  deepMerge,
  htmlAttrs,
  initialLocale,
  loadMessages,
  resolveLocale,
  type Messages,
} from "../locales";

type Store = { [k: string]: string };

function stubLocalStorage(initial: Store = {}) {
  const store: Store = { ...initial };
  const ls = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = ls;
  return ls;
}

function stubCookie(value: string) {
  (globalThis as { document?: unknown }).document = { cookie: value };
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { document?: unknown }).document;
});

describe("resolveLocale", () => {
  it("keeps a supported locale, including the one with a region subtag", () => {
    expect(resolveLocale("pt-BR")).toBe("pt-BR");
    expect(resolveLocale("ar")).toBe("ar");
  });

  it("falls back to en for unsupported, empty and missing input", () => {
    expect(resolveLocale("xx")).toBe("en");
    expect(resolveLocale("")).toBe("en");
    expect(resolveLocale(null)).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
  });

  it("covers all 27 shipped locales", () => {
    expect(LOCALES).toHaveLength(27);
    for (const l of LOCALES) expect(resolveLocale(l)).toBe(l);
  });
});

describe("deepMerge", () => {
  it("lets the override win per leaf and inherits missing leaves from the base", () => {
    expect(deepMerge({ a: { b: "en", c: "en" } }, { a: { b: "fr" } })).toEqual({
      a: { b: "fr", c: "en" },
    });
  });

  it("does not mutate the base", () => {
    const base: Messages = { a: { b: "en" } };
    deepMerge(base, { a: { b: "fr" } });
    expect(base).toEqual({ a: { b: "en" } });
  });
});

describe("htmlAttrs", () => {
  it("marks the two RTL locales rtl and everything else ltr", () => {
    expect(htmlAttrs("ar")).toEqual({ lang: "ar", dir: "rtl" });
    expect(htmlAttrs("fa").dir).toBe("rtl");
    expect(htmlAttrs("en").dir).toBe("ltr");
    expect(htmlAttrs("pt-BR").dir).toBe("ltr");
  });

  it("maps zh to the zh-Hans html lang", () => {
    expect(htmlAttrs("zh").lang).toBe("zh-Hans");
    expect(htmlAttrs("fr").lang).toBe("fr");
  });
});

describe("loadMessages", () => {
  it("fills keys a locale is missing from en, so no raw key path renders", async () => {
    const en = await loadMessages("en");
    const fr = await loadMessages("fr");
    const enNav = en.Navigation as Messages;
    const frNav = fr.Navigation as Messages;
    expect(Object.keys(enNav).length).toBeGreaterThan(0);
    expect(Object.keys(frNav).sort()).toEqual(Object.keys(enNav).sort());
  });

  it("returns the locale's own translation where it has one", async () => {
    const fr = await loadMessages("fr");
    const en = await loadMessages("en");
    expect((fr.Settings as Messages).language).not.toBe(
      (en.Settings as Messages).language,
    );
  });
});

describe("EN_MESSAGES", () => {
  it("is the English catalogue, available without awaiting a dynamic import", async () => {
    // The provider seeds state with this so the first render is never blank.
    expect(EN_MESSAGES).toBe(await loadMessages("en"));
    expect(Object.keys(EN_MESSAGES.Navigation as Messages).length).toBeGreaterThan(0);
  });
});

describe("initialLocale", () => {
  it("prefers the stored locale", () => {
    stubLocalStorage({ [LOCALE_STORAGE_KEY]: "de" });
    stubCookie("NEXT_LOCALE=ja");
    expect(initialLocale()).toBe("de");
  });

  it("migrates the legacy NEXT_LOCALE cookie when nothing is stored yet", () => {
    stubLocalStorage();
    stubCookie("foo=1; NEXT_LOCALE=ja; bar=2");
    expect(initialLocale()).toBe("ja");
  });

  it("falls back to en with neither, and in a non-browser environment", () => {
    stubLocalStorage();
    stubCookie("");
    expect(initialLocale()).toBe("en");
    delete (globalThis as { localStorage?: unknown }).localStorage;
    delete (globalThis as { document?: unknown }).document;
    expect(initialLocale()).toBe("en");
  });

  it("ignores a stored value that is not a shipped locale", () => {
    stubLocalStorage({ [LOCALE_STORAGE_KEY]: "klingon" });
    stubCookie("");
    expect(initialLocale()).toBe("en");
  });
});

describe("clearStoredLocale", () => {
  it("removes the stored locale so a factory reset forgets it", () => {
    const ls = stubLocalStorage({ [LOCALE_STORAGE_KEY]: "de" });
    clearStoredLocale();
    expect(ls.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it("is a no-op outside a browser", () => {
    expect(() => clearStoredLocale()).not.toThrow();
  });
});
