/**
 * `process` does not exist in the webview.
 *
 * The bundler replaces the exact text `process.env.NAME` with a literal at
 * build time, so a plain member read compiles away. An optional-chained,
 * computed or guarded read (`process.env?.NAME`, `process.env[name]`,
 * `typeof process`) is NOT matched by that substitution: it survives into the
 * bundle and throws `process is not defined` the first time it runs — at
 * runtime, in whichever tool imported it, with nothing failing at build time.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(__dirname, "..", "..");

const NON_LITERAL = [
  { pattern: /process\.env\?\./, label: "process.env?." },
  { pattern: /process\.env\[/, label: "process.env[...]" },
  { pattern: /typeof\s+process\b/, label: "typeof process" },
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const files = walk(SRC)
  .map((f) => ({
    rel: relative(SRC, f).replace(/\\/g, "/"),
    text: readFileSync(f, "utf8"),
  }))
  // Tests are not bundled, and this file necessarily contains the patterns.
  .filter((f) => !f.rel.includes("__tests__"));

describe("process.env reads in bundled source", () => {
  it("finds source files to check", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it.each(NON_LITERAL)("never use $label", ({ pattern }) => {
    const offenders = files.filter((f) => pattern.test(f.text)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("only read names the bundler is configured to replace", () => {
    // Keep in sync with `define` in vite.config.ts — a name that is read but
    // not defined becomes a `process` reference in the bundle.
    const defined = new Set([
      "NODE_ENV",
      "NEXT_PUBLIC_TAURI",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_APTABASE_KEY",
      "NEXT_PUBLIC_APTABASE_HOST",
      "NEXT_PUBLIC_APP_BUILD_ID",
      "TAURI_BUILD",
    ]);
    const read = new Set<string>();
    for (const f of files) {
      for (const m of f.text.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        read.add(m[1]);
      }
    }
    expect([...read].filter((n) => !defined.has(n))).toEqual([]);
  });
});
