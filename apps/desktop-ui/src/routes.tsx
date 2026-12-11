import { Navigate, Outlet, type RouteObject } from "react-router";

import { dynamic } from "@/lib/lazy";
import { routeConfig } from "@/lib/route-config";
import { RENAMED_TOOL_PATHS } from "@/lib/renamed-tool-paths";
import { ClientShell } from "@/components/client-shell";
import { RouteError } from "@/components/route-error";
import { DocumentTitle } from "@/components/document-title";

// Layouts load with their section's chunk, like the pages they wrap. Keeping
// them eager would pull the entire component tree into the initial bundle —
// and into any module that merely imports this table.
const AppContent = dynamic(() =>
  import("@/app/app/app-content").then((m) => m.AppContent),
);
const DashboardClientLayout = dynamic(() => import("@/app/dashboard/dashboard-client-layout"));
const HelpClientLayout = dynamic(() => import("@/app/help/help-client-layout"));
const SettingsClientLayout = dynamic(() => import("@/app/settings/settings-client-layout"));
const NotesClientLayout = dynamic(() => import("@/app/app/notes/notes-client-layout"));

/**
 * The app's routes.
 *
 * Under Next these were implied by the files under src/app, so a tool's URL
 * could not drift from its page. Here the table is explicit, and
 * src/__tests__/routes.test.ts is what replaces that guarantee: it fails if a
 * tool in route-config.ts or the sidebar has no route.
 *
 * Paths are unchanged from the Next build — they are persisted in open tabs,
 * pinned tools and the activity log.
 *
 * `handle.title` is the window title, taken from route-config.ts (short names
 * like "JSON Formatter"), NOT from lib/metadata.ts, whose titles are SEO copy
 * for the marketing site ("Free JSON Formatter Online").
 */

/** Tool pages under /app, each its own lazily-loaded chunk. */
const TOOL_SLUGS = [
  "api-client",
  "api-keys",
  "data-explorer",
  "email-validator",
  "environment-manager",
  "json-studio",
  "password-manager",
  "s3-drive",
  "secure-files",
  "snippet-manager",
  "workspaces",
] as const;

const toolPages: Record<string, () => Promise<{ default: React.ComponentType }>> = {
  "api-client": () => import("@/app/app/api-client/page"),
  "api-keys": () => import("@/app/app/api-keys/page"),
  "data-explorer": () => import("@/app/app/data-explorer/page"),
  "email-validator": () => import("@/app/app/email-validator/page"),
  "environment-manager": () => import("@/app/app/environment-manager/page"),
  "json-studio": () => import("@/app/app/json-studio/page"),
  "password-manager": () => import("@/app/app/password-manager/page"),
  "s3-drive": () => import("@/app/app/s3-drive/page"),
  "secure-files": () => import("@/app/app/secure-files/page"),
  "snippet-manager": () => import("@/app/app/snippet-manager/page"),
  workspaces: () => import("@/app/app/workspaces/page"),
};

const RENAMED_SLUGS = Object.keys(RENAMED_TOOL_PATHS).map((p) => p.slice("/app/".length));

/** Window title for a path, from route-config; falls back to the app name. */
function titleFor(path: string): string {
  return routeConfig[path]?.title ?? "MyDevTools";
}

function toolRoute(slug: string): RouteObject {
  const path = `/app/${slug}`;
  const Page = dynamic(toolPages[slug]);
  return { path: slug, element: <Page />, handle: { title: titleFor(path) } };
}

const DashboardPage = dynamic(() => import("@/app/dashboard/page"));
const ActivityPage = dynamic(() => import("@/app/dashboard/activity/page"));
const HelpPage = dynamic(() => import("@/app/help/page"));
const SettingsPage = dynamic(() => import("@/app/settings/page"));
const WorkspacesPage = dynamic(() => import("@/app/settings/workspaces/page"));
const NotesPage = dynamic(() => import("@/app/app/notes/page"));
const ToDoPage = dynamic(() => import("@/app/app/to-do/page"));
const NotFoundPage = dynamic(() => import("@/app/not-found"));

export const routes: RouteObject[] = [
  {
    path: "/",
    // ClientShell owns the command palette, toaster and desktop shims, and uses
    // the nav hooks — so it has to sit inside the router, not above it.
    element: (
      <ClientShell>
        <DocumentTitle />
        <Outlet />
      </ClientShell>
    ),
    errorElement: <RouteError />,
    handle: { title: "MyDevTools" },
    children: [
      // No marketing surface in the app bundle, and nothing to unlock.
      { index: true, element: <Navigate to="/dashboard" replace /> },
      {
        path: "dashboard",
        element: (
          <DashboardClientLayout>
            <Outlet />
          </DashboardClientLayout>
        ),
        handle: { title: titleFor("/dashboard") },
        children: [
          { index: true, element: <DashboardPage /> },
          { path: "activity", element: <ActivityPage />, handle: { title: "Activity" } },
        ],
      },
      {
        path: "help",
        element: (
          <HelpClientLayout>
            <Outlet />
          </HelpClientLayout>
        ),
        handle: { title: "Help" },
        children: [{ index: true, element: <HelpPage /> }],
      },
      {
        path: "settings",
        element: (
          <SettingsClientLayout>
            <Outlet />
          </SettingsClientLayout>
        ),
        handle: { title: "Settings" },
        children: [
          { index: true, element: <SettingsPage /> },
          { path: "workspaces", element: <WorkspacesPage />, handle: { title: "Workspaces" } },
        ],
      },
      {
        path: "app",
        // Master-password gate, vault restore and idle lock for every tool.
        element: (
          <AppContent>
            <Outlet />
          </AppContent>
        ),
        handle: { title: "Not found" },
        children: [
          // /app itself is not a page. Without this the layout would mount
          // around an empty Outlet and show a blank pane; Next served the 404
          // here, since src/app/app/ had a layout and no page.
          { index: true, element: <NotFoundPage /> },
          ...TOOL_SLUGS.map(toolRoute),
          // Old paths of renamed tools still need to match, so the shell mounts
          // and its TabSyncer can send them on (see renamedToolUrl).
          ...RENAMED_SLUGS.map((slug) => ({
            path: slug,
            element: null,
            handle: { title: titleFor(RENAMED_TOOL_PATHS[`/app/${slug}`]) },
          })),
          {
            path: "notes",
            element: (
              <NotesClientLayout>
                <NotesPage />
              </NotesClientLayout>
            ),
            handle: { title: titleFor("/app/notes") },
          },
          {
            path: "to-do",
            element: (
              <div className="todo-app contents">
                <ToDoPage />
              </div>
            ),
            handle: { title: titleFor("/app/to-do") },
          },
        ],
      },
      { path: "/*", element: <NotFoundPage />, handle: { title: "Not found" } },
    ],
  },
];

/** Every absolute path the table resolves. Asserted against the table itself. */
export const ROUTE_PATHS: string[] = [
  "/",
  "/app",
  "/dashboard",
  "/dashboard/activity",
  "/help",
  "/settings",
  "/settings/workspaces",
  ...TOOL_SLUGS.map((s) => `/app/${s}`),
  ...RENAMED_SLUGS.map((s) => `/app/${s}`),
  "/app/notes",
  "/app/to-do",
  "/*",
];
