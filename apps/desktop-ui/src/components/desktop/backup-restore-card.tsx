"use client";

import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsGroup } from "@/components/settings/settings-group";
import { importBackup } from "@/lib/desktop/backup";
import { BackupExportForm } from "@/components/desktop/backup-export-form";
import { isDesktop } from "@/lib/desktop/is-desktop";

/**
 * Backup & restore card for the settings page: export the local store as an
 * encrypted file, or merge a previously exported backup back in. Restored
 * vault entries stay encrypted under the master password in use when the
 * backup was made. Desktop-only — renders nothing on web.
 */
export function BackupRestoreCard() {
  const t = useTranslations("SettingsPage.backup");
  const [restorePassphrase, setRestorePassphrase] = useState("");
  const [fileText, setFileText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [restoring, setRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isDesktop()) return null;

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setFileText(await file.text());
      setFileName(file.name);
    } catch {
      toast.error(t("restoreError"));
    }
  };

  const handleRestore = async () => {
    if (!fileText) return;
    setRestoring(true);
    try {
      await importBackup(restorePassphrase, fileText);
      toast.success(t("restoreSuccess"));
      // Reload so every store re-fetches the merged data.
      setTimeout(() => window.location.reload(), 800);
    } catch {
      toast.error(t("restoreError"));
      setRestoring(false);
    }
  };

  return (
    <SettingsGroup title={t("title")} footer={t("description")}>
        <div className="space-y-2 px-4 py-3">
          <p className="text-[13px] text-muted-foreground">{t("exportHint")}</p>
          <BackupExportForm />
        </div>

        <div className="space-y-2 px-4 py-3">
          <p className="text-[13px] text-muted-foreground">{t("restoreHint")}</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleFileSelect}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={restoring}
              className="shrink-0"
            >
              {fileName || t("chooseFile")}
            </Button>
            <Input
              type="password"
              value={restorePassphrase}
              onChange={(e) => setRestorePassphrase(e.target.value)}
              placeholder={t("passphrasePlaceholder")}
              disabled={restoring}
              className="min-w-40 flex-1"
            />
            <Button
              onClick={handleRestore}
              disabled={!fileText || !restorePassphrase || restoring}
              className="shrink-0"
            >
              {restoring ? t("restoring") : t("restoreButton")}
            </Button>
          </div>
        </div>
    </SettingsGroup>
  );
}
