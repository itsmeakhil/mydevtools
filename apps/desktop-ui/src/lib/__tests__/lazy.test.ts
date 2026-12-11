/**
 * Call sites load chunks in two shapes, and have since next/dynamic:
 *
 *   dynamic(() => import("./thing"))                     // module, default export
 *   dynamic(() => import("./thing").then(m => m.Thing))  // the component itself
 *
 * React.lazy only accepts the first. Getting this wrong renders
 * "Element type is invalid" at the moment a tool opens, which nothing else in
 * the suite would catch.
 */
import { normalizeModule } from "../lazy";

function Thing() {
  return null;
}

describe("normalizeModule", () => {
  it("passes a module through untouched", () => {
    const mod = { default: Thing };
    expect(normalizeModule(mod)).toBe(mod);
  });

  it("wraps a bare component, as `.then(m => m.Named)` produces", () => {
    expect(normalizeModule(Thing)).toEqual({ default: Thing });
  });

  it("keeps a module that also has named exports", () => {
    const mod = { default: Thing, other: Thing };
    expect(normalizeModule(mod).default).toBe(Thing);
  });
});
