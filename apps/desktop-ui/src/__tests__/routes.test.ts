/**
 * The route table has to cover every path the rest of the app already hardcodes.
 *
 * Under Next, routes were whatever files existed under src/app, so a tool's URL
 * and its sidebar entry could not drift apart. With an explicit table they can:
 * a tool registered in route-config.ts or the sidebar but missing from
 * src/routes.tsx would 404 at runtime with nothing failing at build time. These
 * assertions are that missing build-time check.
 */
// use-intl is ESM-only ("type": "module"), which a CJS suite cannot require —
// the same reason every other translating suite in this repo mocks it.
// Importing the route table pulls in the shell, which translates.
jest.mock("use-intl", () => ({
  IntlProvider: ({ children }: { children: unknown }) => children,
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
  useMessages: () => ({}),
  useFormatter: () => ({}),
}));

import type { RouteObject } from "react-router";

import { routes, ROUTE_PATHS } from "../routes";
import { routeConfig } from "../lib/route-config";
import { sidebarData } from "../components/sidebar/data/sidebar-data";

type Leaf = { path: string; title: unknown };

/** Flattens the nested table into absolute leaf paths, as the router resolves them. */
function leaves(table: RouteObject[], parent = ""): Leaf[] {
  const out: Leaf[] = [];
  for (const route of table) {
    const raw = route.path ?? "";
    const joined = raw.startsWith("/")
      ? raw
      : `${parent}/${raw}`.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
    if (route.children?.length) {
      out.push(...leaves(route.children, joined));
      // A layout route with its own index child is reachable at its own path.
      if (route.children.some((c) => c.index)) {
        out.push({ path: joined, title: (route.handle as { title?: unknown })?.title });
      }
    } else if (!route.index) {
      out.push({ path: joined, title: (route.handle as { title?: unknown })?.title });
    }
  }
  return out;
}

const found = leaves(routes);
const paths = found.map((l) => l.path);

/** Every tool URL the sidebar renders. */
function sidebarUrls(): string[] {
  const urls: string[] = [];
  for (const group of sidebarData.navGroups) {
    for (const item of group.items) {
      if (item.url) urls.push(item.url);
      for (const sub of item.items ?? []) if (sub.url) urls.push(sub.url);
    }
  }
  return urls;
}

describe("the route table", () => {
  it("exposes ROUTE_PATHS matching the paths the table actually resolves", () => {
    expect([...ROUTE_PATHS].sort()).toEqual([...new Set(paths)].sort());
  });

  it("covers every path in route-config.ts", () => {
    const missing = Object.keys(routeConfig).filter((p) => !paths.includes(p));
    expect(missing).toEqual([]);
  });

  it("covers every tool the sidebar links to", () => {
    const urls = sidebarUrls();
    expect(urls.length).toBeGreaterThan(10);
    expect(urls.filter((u) => !paths.includes(u))).toEqual([]);
  });

  it("covers the non-tool pages", () => {
    for (const p of [
      "/dashboard",
      "/dashboard/activity",
      "/help",
      "/settings",
      "/settings/workspaces",
    ]) {
      expect(paths).toContain(p);
    }
  });

  it("leaves no path rendering an empty layout", () => {
    // `/app` has children but used to have no index route, so AppContent
    // mounted around an empty Outlet: a blank content pane where Next served
    // the 404 page (src/app/app/ had a layout and no page).
    expect(paths).toContain("/app");
  });

  it("gives every page a window title", () => {
    const untitled = found
      .filter((l) => l.path !== "/*")
      .filter((l) => typeof l.title !== "string" || l.title === "")
      .map((l) => l.path);
    expect(untitled).toEqual([]);
  });

  it("keeps the launch route redirecting into the dashboard", () => {
    // The app has no marketing surface and nothing to unlock.
    const root = routes.find((r) => r.path === "/");
    expect(root?.children?.some((c) => c.index)).toBe(true);
  });
});
