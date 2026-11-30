/**
 * Which locale wins at startup: the one stored in the webview, or the one in
 * the SQLCipher preferences row.
 *
 * This matters on exactly one path, and it is a path every existing install
 * takes once. Packaged builds used to ignore the language picker entirely, so
 * the DB row says "en" for users who chose something else — their real choice
 * only survives in the legacy NEXT_LOCALE cookie. If the DB won, upgrading
 * would silently revert them to English; if the DB were never written, a
 * restored backup would come back English instead.
 *
 * It also has to keep working for the reverse case: a restore onto a fresh
 * install, where the DB is the only place a preference exists.
 */
import {
  LOCALE_STORAGE_KEY,
  hasExplicitLocalePreference,
  hasStoredLocale,
  resolvePreferredLocale,
} from "../locales";

function stub(store: Record<string, string>, cookie = "") {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
  };
  (globalThis as { document?: unknown }).document = { cookie };
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { document?: unknown }).document;
});

describe("hasStoredLocale / hasExplicitLocalePreference", () => {
  it("separates 'already migrated' from 'chose a language somewhere'", () => {
    // A legacy install: the cookie is the choice, nothing is stored yet, so the
    // provider still has a migration to finish.
    stub({}, "NEXT_LOCALE=de");
    expect(hasStoredLocale()).toBe(false);
    expect(hasExplicitLocalePreference()).toBe(true);

    stub({ [LOCALE_STORAGE_KEY]: "de" }, "");
    expect(hasStoredLocale()).toBe(true);
    expect(hasExplicitLocalePreference()).toBe(true);

    stub({}, "");
    expect(hasStoredLocale()).toBe(false);
    expect(hasExplicitLocalePreference()).toBe(false);
  });

  it("does not count a locale that is not shipped as a choice", () => {
    stub({ [LOCALE_STORAGE_KEY]: "klingon" }, "NEXT_LOCALE=elvish");
    expect(hasStoredLocale()).toBe(false);
    expect(hasExplicitLocalePreference()).toBe(false);
  });
});

describe("resolvePreferredLocale", () => {
  it("keeps a locally chosen locale and pushes it to the database", () => {
    // The migrating user: cookie (or app-locale) says de, the DB still says en
    // because the old build could never apply the picker.
    expect(
      resolvePreferredLocale({ local: "de", localIsExplicit: true, stored: "en" }),
    ).toEqual({ locale: "de", adoptFromDb: false });
  });

  it("adopts the database locale when the webview has no choice of its own", () => {
    // Restoring a backup onto a fresh install.
    expect(
      resolvePreferredLocale({ local: "en", localIsExplicit: false, stored: "de" }),
    ).toEqual({ locale: "de", adoptFromDb: true });
  });

  it("ignores a database value that is not a shipped locale", () => {
    expect(
      resolvePreferredLocale({ local: "en", localIsExplicit: false, stored: "klingon" }),
    ).toEqual({ locale: "en", adoptFromDb: false });
    expect(
      resolvePreferredLocale({ local: "fr", localIsExplicit: false, stored: undefined }),
    ).toEqual({ locale: "fr", adoptFromDb: false });
  });

  it("does not report an adoption when the database already agrees", () => {
    // Otherwise the sync would re-apply the same value on every launch.
    expect(
      resolvePreferredLocale({ local: "de", localIsExplicit: false, stored: "de" }),
    ).toEqual({ locale: "de", adoptFromDb: false });
  });

  it("keeps an explicit local English choice over a non-English database row", () => {
    // Someone who deliberately switched back to English must not be flipped.
    expect(
      resolvePreferredLocale({ local: "en", localIsExplicit: true, stored: "de" }),
    ).toEqual({ locale: "en", adoptFromDb: false });
  });
});
