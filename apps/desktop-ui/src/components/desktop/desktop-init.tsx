"use client";

import { useEffect, useLayoutEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { isDesktop } from "@/lib/desktop/is-desktop";
import { useWorkspaceStore } from "@/store/workspace-store";

/**
 * Desktop-only bootstrap: workspace hydration and the update check.
 * Renders nothing; a no-op on web (the isDesktop guard compiles to false).
 */
export function DesktopInit() {
  const t = useTranslations("SettingsPage.about");
  useLayoutEffect(() => {
    if (!isDesktop()) return;
    // React can replace the exported document during hydration. Restore the
    // platform styles applied by the pre-paint script on the original root.
    const root = document.documentElement;
    const userAgent = navigator.userAgent;
    root.toggleAttribute("data-vibrancy", /Mac/.test(userAgent));
    root.toggleAttribute("data-linux-desktop", /Linux/.test(userAgent) && !/Android/.test(userAgent));
  }, []);

  useEffect(() => {
    if (!isDesktop()) return;
    // Hydrate the workspace store so encrypted tools (API keys, password
    // manager, environment manager) resolve the always-present local personal
    // workspace. Without this the store stays empty → activeWs null → cipher
    // key null → "No active workspace."
    void useWorkspaceStore.getState().loadFromBackend().catch(() => {});
  }, []);

  // Auto-update notification: check on launch and every 6h so long-running
  // sessions still hear about new builds. When a newer signed build exists,
  // surface a persistent toast — installing relaunches the app, so it's never
  // done silently out from under the user. Offline / unreachable stays silent
  // and retries on the next interval or launch.
  useEffect(() => {
    if (!isDesktop()) return;
    let notified = "";
    const check = async () => {
      try {
        const m = await import("@/lib/desktop/updater");
        const update = await m.checkForUpdate();
        if (!update || update.version === notified) return;
        notified = update.version;
        toast(t("available", { version: update.version }), {
          id: "desktop-update",
          duration: Infinity,
          description: t("dialogDescription"),
          action: {
            label: t("install"),
            onClick: () => {
              toast.dismiss("desktop-update");
              void import("@/lib/desktop/use-update-install").then((m) => m.startUpdate());
            },
          },
        });
      } catch {
        // offline or endpoint unreachable — retry later
      }
    };
    void check();
    const timer = setInterval(() => void check(), 6 * 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  return null;
}
