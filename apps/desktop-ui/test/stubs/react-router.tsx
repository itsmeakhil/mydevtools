/**
 * CommonJS stand-in for react-router, used only by Jest (see
 * `moduleNameMapper` in jest.config.js).
 *
 * Why it exists: react-router v8 publishes ESM only (`"type": "module"`, no
 * CJS build). Jest classifies such a package as ESM and refuses to `require`
 * it — and because the classification comes from package.json rather than the
 * file contents, no `transformIgnorePatterns` entry can rescue it. The suite is
 * CJS (jest-environment-node, no --experimental-vm-modules), so the real
 * package cannot be loaded at all.
 *
 * What this means for coverage: routing BEHAVIOUR is not unit-tested — no
 * navigation, matching or rendering. That is unchanged from the Next build,
 * where routing was equally untested in Jest. What the suite does test is the
 * route TABLE as data (src/__tests__/routes.test.ts): every tool has a path and
 * a window title. Behaviour is covered by the manual pass in the plan.
 *
 * Keep the exports in step with what app code imports from react-router.
 */
import type { ReactNode } from "react";

export type RouteObject = {
  path?: string;
  index?: boolean;
  element?: ReactNode;
  errorElement?: ReactNode;
  handle?: unknown;
  children?: RouteObject[];
};

export function Navigate(): null {
  return null;
}

export function Outlet() {
  return null;
}

export function Link({ children }: { to: string; children?: ReactNode }) {
  return children ?? null;
}

export function useNavigate() {
  return () => {
    throw new Error("react-router is stubbed in tests: navigation is not available");
  };
}

export function useLocation() {
  return { pathname: "/", search: "", hash: "", state: null, key: "stub" };
}

export function useSearchParams(): [URLSearchParams, () => void] {
  return [new URLSearchParams(), () => {}];
}

export function useMatches(): unknown[] {
  return [];
}

export function useRouteError(): unknown {
  return undefined;
}

export function useParams(): Record<string, string> {
  return {};
}

export function createBrowserRouter(routes: RouteObject[]) {
  return { routes };
}

export function RouterProvider() {
  return null;
}
