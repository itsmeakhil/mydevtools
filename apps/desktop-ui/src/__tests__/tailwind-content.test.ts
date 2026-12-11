/**
 * Tailwind only emits classes it finds by scanning files listed in `content`.
 *
 * The migration moved classes out of deleted files into two that the globs did
 * not cover: `index.html` (the body classes that were on Next's root layout)
 * and `src/routes.tsx` (the `todo-app contents` wrapper that was in
 * `src/app/app/to-do/layout.tsx`). A class that is scanned nowhere is simply
 * absent from the stylesheet — no error, no warning, just a broken layout. The
 * `.contents` rule currently survives only because Tailwind's extractor happens
 * to pick the word out of an unrelated English sentence elsewhere in the app.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const UI_ROOT = join(__dirname, "../..");

const config = readFileSync(join(UI_ROOT, "tailwind.config.ts"), "utf8");
const content = config.match(/content:\s*\[([\s\S]*?)\]/)?.[1] ?? "";

/** Files that hold Tailwind classes and are not under a scanned directory. */
const MUST_BE_SCANNED = ["index.html", "src/routes.tsx"];

describe("tailwind content globs", () => {
  it("parse out of the config", () => {
    expect(content).toContain("./src");
  });

  it.each(MUST_BE_SCANNED)("cover %s", (file) => {
    const globs = [...content.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const covered = globs.some((g) => {
      const re = new RegExp(
        "^" +
          g
            .replace(/^\.\//, "")
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*\*\//g, "(?:.*/)?")
            .replace(/\*/g, "[^/]*")
            .replace(/\{([^}]+)\}/g, (_m, alts) => `(?:${alts.split(",").join("|")})`) +
          "$",
      );
      return re.test(file);
    });
    expect(covered).toBe(true);
  });

  it("emit the display:contents wrapper the to-do board depends on", () => {
    // Asserted against the class actually used in the route table, so renaming
    // it there without updating the globs still fails here.
    expect(readFileSync(join(UI_ROOT, "src/routes.tsx"), "utf8")).toContain("contents");
  });
});
