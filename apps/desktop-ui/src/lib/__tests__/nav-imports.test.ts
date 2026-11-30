/**
 * Keeps framework coupling in two files.
 *
 * Routing and lazy-loading reach the app through `@/lib/nav` and `@/lib/lazy`,
 * so swapping Next's router for react-router is an edit to those two modules
 * rather than to every call site. This test is what stops the direct imports
 * growing back.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(__dirname, "..", "..");

/** The facades themselves, plus the Next-only entry points Task 6 deletes. */
const ALLOWED = new Set(["lib/nav.tsx", "lib/lazy.tsx", "i18n/request.ts"]);

const FORBIDDEN = /from\s+['"]next\/(navigation|link|dynamic|image)['"]/;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(SRC).map((f) => ({
  rel: relative(SRC, f).replace(/\\/g, "/"),
  text: readFileSync(f, "utf8"),
}));

describe("next/* routing imports", () => {
  it("finds source files to check", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it("are confined to the facade modules", () => {
    const offenders = files
      .filter((f) => !ALLOWED.has(f.rel) && !f.rel.endsWith("/layout.tsx"))
      .filter((f) => FORBIDDEN.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});

describe("the mdt CLI's runner sources", () => {
  it("import neither facade", () => {
    // packages/cli runs these files directly through register.mjs, outside any
    // bundler: a `@/lib/nav` import there would pull React and the router into
    // a terminal process.
    const offenders = files
      .filter((f) => f.rel.startsWith("lib/runner/"))
      .filter((f) => /from\s+['"]@\/lib\/(nav|lazy)['"]/.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});
