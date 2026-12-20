/**
 * The pre-paint script in index.html, executed for real.
 *
 * Everything it does has to happen before the first frame, so none of it can
 * live in React. Under Next, `next-themes` contributed a blocking ThemeScript
 * that the static export baked into the HTML — that component returns `null`
 * in the browser, so with Vite (no prerender) nothing emits it and the theme
 * class would only be applied by an effect, after the first paint. Same for
 * `lang`/`dir`: the locale is only knowable on the client.
 *
 * This suite extracts the script out of index.html and runs it against stub
 * globals, so a regression in the string is a test failure rather than a flash
 * a developer has to notice by eye.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../i18n/locales";

const INDEX_HTML = join(__dirname, "../../index.html");

function prepaintSource(): string {
  const html = readFileSync(INDEX_HTML, "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  expect(scripts).toHaveLength(1);
  return scripts[0];
}

type Store = Record<string, string>;

function run(opts: { store?: Store; prefersDark?: boolean; tauriMac?: boolean } = {}) {
  const store: Store = { ...opts.store };
  const props: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  const classes: string[] = [];

  const documentElement = {
    style: {
      setProperty: (k: string, v: string) => {
        props[k] = v;
      },
    },
    classList: {
      add: (...c: string[]) => classes.push(...c),
      remove: (...c: string[]) => {
        for (const x of c) {
          const i = classes.indexOf(x);
          if (i >= 0) classes.splice(i, 1);
        }
      },
    },
    setAttribute: (k: string, v: string) => {
      attrs[k] = v;
    },
    dataset: new Proxy({}, {
      set(target: Record<string, string>, key: string, value: string) {
        attrs[`data-${key}`] = value;
        return true;
      },
      deleteProperty(target: Record<string, string>, key: string) {
        delete attrs[`data-${key}`];
        return true;
      },
    }),
    get lang() {
      return attrs.lang;
    },
    set lang(v: string) {
      attrs.lang = v;
    },
    get dir() {
      return attrs.dir;
    },
    set dir(v: string) {
      attrs.dir = v;
    },
  };

  const sandbox = {
    document: { documentElement },
    localStorage: {
      getItem: (k: string) => (k in store ? store[k] : null),
    },
    matchMedia: (q: string) => ({ matches: /dark/.test(q) ? !!opts.prefersDark : false }),
    navigator: { userAgent: opts.tauriMac ? "Mozilla/5.0 (Macintosh)" : "Mozilla/5.0 (X11)" },
  } as Record<string, unknown>;
  if (opts.tauriMac) sandbox.__TAURI_INTERNALS__ = {};

  // The script references these as bare globals, as it does in the browser.
  const keys = Object.keys(sandbox);
  new Function(...keys, "window", prepaintSource())(
    ...keys.map((k) => sandbox[k]),
    sandbox,
  );

  return { props, attrs, classes };
}

describe("theme, before first paint", () => {
  it("defaults to dark when nothing is stored (defaultTheme=dark in main.tsx)", () => {
    const { classes } = run();
    expect(classes).toContain("dark");
    expect(classes).not.toContain("light");
  });

  it("honours an explicit stored light theme", () => {
    const { classes } = run({ store: { theme: "light" } });
    expect(classes).toContain("light");
    expect(classes).not.toContain("dark");
  });

  it("resolves a stored 'system' theme against the OS preference", () => {
    expect(run({ store: { theme: "system" }, prefersDark: true }).classes).toContain("dark");
    expect(run({ store: { theme: "system" }, prefersDark: false }).classes).toContain("light");
  });

  it("sets color-scheme so native scrollbars and form controls match", () => {
    expect(run().props["color-scheme"]).toBe("dark");
    expect(run({ store: { theme: "light" } }).props["color-scheme"]).toBe("light");
  });
});

describe("locale, before first paint", () => {
  it("applies a stored RTL locale so the layout does not mirror after mount", () => {
    const { attrs } = run({ store: { "app-locale": "ar" } });
    expect(attrs.lang).toBe("ar");
    expect(attrs.dir).toBe("rtl");
  });

  it("maps zh to zh-Hans, matching i18n/locales.ts", () => {
    expect(run({ store: { "app-locale": "zh" } }).attrs.lang).toBe("zh-Hans");
  });

  it("falls back to the legacy NEXT_LOCALE-era default of English", () => {
    const { attrs } = run();
    expect(attrs.lang).toBe("en");
    expect(attrs.dir).toBe("ltr");
  });

  it("ignores a locale it does not ship", () => {
    expect(run({ store: { "app-locale": "klingon" } }).attrs.lang).toBe("en");
  });
});

describe("the inlined locale list", () => {
  it("matches LOCALES in i18n/locales.ts exactly", () => {
    // The script cannot import, so the list is duplicated. This is the only
    // thing stopping the two drifting when a locale is added.
    const inlined = prepaintSource().match(/var L='([^']+)'\.split\(' '\)/)?.[1];
    expect(inlined).toBeTruthy();
    expect(inlined!.split(" ")).toEqual([...LOCALES]);
  });
});

describe("accent and desktop flags (pre-existing behaviour)", () => {
  it("replays the cached accent scale", () => {
    const { props } = run({
      store: { "app-color-theme-vars": JSON.stringify({ "--primary": "10 20% 30%" }) },
    });
    expect(props["--primary"]).toBe("10 20% 30%");
  });

  it("flags native macOS vibrancy only inside Tauri on a Mac", () => {
    expect(run({ tauriMac: true }).attrs["data-vibrancy"]).toBe("");
    expect(run({ tauriMac: false }).attrs["data-vibrancy"]).toBeUndefined();
  });

  it("honours the reduce-transparency preference", () => {
    expect(run({ store: { "app-reduce-transparency": "1" } }).attrs["data-reduce-transparency"]).toBe("");
  });

  it("sets data-glass attribute when glass preference is 'on'", () => {
    expect(run({ store: { "app-glass": "on" } }).attrs["data-glass"]).toBe("on");
  });

  it("sets data-glass attribute when glass preference is 'off'", () => {
    expect(run({ store: { "app-glass": "off" } }).attrs["data-glass"]).toBe("off");
  });

  it("omits data-glass attribute when glass preference is 'auto' (default)", () => {
    expect(run({ store: { "app-glass": "auto" } }).attrs["data-glass"]).toBeUndefined();
  });

  it("omits data-glass attribute when glass preference is not stored", () => {
    expect(run().attrs["data-glass"]).toBeUndefined();
  });

  it("ignores an invalid glass preference value", () => {
    expect(run({ store: { "app-glass": "invalid" } }).attrs["data-glass"]).toBeUndefined();
  });

  it("survives corrupt stored JSON without throwing", () => {
    expect(() => run({ store: { "app-color-theme-vars": "{not json" } })).not.toThrow();
  });
});
