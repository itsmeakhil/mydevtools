"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";

import { SettingsGroup, SettingsRow } from "@/components/settings/settings-group";
import { isDesktop } from "@/lib/desktop/is-desktop";
import { DesktopUpdateDialog } from "@/components/desktop/desktop-update-dialog";
import { REPO_URL } from "@/components/star-prompt";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/lib/desktop/external-links";

/**
 * About card for the settings page: shows the running app version (baked into
 * tauri.conf.json) with the Check for updates button + modal, and a link to
 * the source on GitHub. Desktop-only —
 * renders nothing on web.
 */
export function AppVersionLabel() {
  const t = useTranslations("SettingsPage.about");
  const [version, setVersion] = useState("");

  useEffect(() => {
    if (!isDesktop()) return;
    void import("@/lib/desktop/updater").then(async (m) => {
      try {
        setVersion(await m.currentAppVersion());
      } catch {
        // version API unavailable — just don't show it
      }
    });
  }, []);

  if (!isDesktop()) return null;

  return (
    <SettingsGroup title={t("title")}>
      <SettingsRow
        label={
          <span className="font-normal text-muted-foreground">
            {version ? t("runningVersion", { version }) : t("running")}
          </span>
        }
      >
        <DesktopUpdateDialog />
      </SettingsRow>
      <SettingsRow label={<span className="font-normal text-muted-foreground">{t("openSource")}</span>}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void openExternal(REPO_URL).catch((e) => console.error("open link failed", e))}
        >
          {t("github")}
        </Button>
      </SettingsRow>
    </SettingsGroup>
  );
}
