import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createBrowserRouter } from "react-router";
// The app's own wrapper, NOT next-themes directly: it also supplies
// ColorThemeProvider (the user accent) and SpacemanThemeProvider, which
// components like UserPreferencesSync require.
import { ThemeProvider } from "@/components/theme-provider";

// Bundled, not fetched: the app is fully offline, so a webfont request would
// simply fail and fall back to a system font. Replaces next/font. The UI face
// (Inter) is an @font-face in globals.css, served from public/fonts.
import "@fontsource-variable/geist-mono";
import "@fontsource/courier-prime/400.css";
import "@fontsource/courier-prime/700.css";

import "./app/globals.css";
import "./app/workbench.css";

import { I18nProvider } from "@/i18n/i18n-provider";
import { DesktopInit } from "@/components/desktop/desktop-init";
import { UpdateProgressModal } from "@/components/desktop/update-progress-modal";
import { ErrorBoundary } from "@/components/error-boundary";
import { routes } from "./routes";

const router = createBrowserRouter(routes);

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("#root missing from index.html");

createRoot(rootEl).render(
  <StrictMode>
    {/* Nothing below the router can catch a throw from the providers, the
        updater modal or the router itself, and a desktop window has no address
        bar to escape a blank screen with. Next's global-error.tsx covered this
        layer. */}
    <ErrorBoundary label="app root">
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        disableTransitionOnChange
      >
        <I18nProvider>
          <DesktopInit />
          <UpdateProgressModal />
          <RouterProvider router={router} />
        </I18nProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
