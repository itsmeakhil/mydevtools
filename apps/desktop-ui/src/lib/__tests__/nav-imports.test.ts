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

/** The facade modules are the only place a router may be imported. */
const ALLOWED = new Set(["lib/nav.tsx", "lib/lazy.tsx"]);

const FORBIDDEN = /from\s+['"]next\/(navigation|link|dynamic|image)['"]/;

/** Any framework import at all — the package is gone from package.json. */
const ANY_NEXT = /from\s+['"](next|next\/[\w/-]+|next-intl(\/[\w-]+)?)['"]/;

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

describe("next and next-intl", () => {
  it("are not imported anywhere — the packages are uninstalled", () => {
    // `next-themes` is a separate, framework-independent package and stays.
    const offenders = files.filter((f) => ANY_NEXT.test(f.text)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("are not mocked in tests either", () => {
    const offenders = files
      .filter((f) => /jest\.mock\(\s*['"](next|next-intl)(\/[\w/-]+)?['"]/.test(f.text))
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
