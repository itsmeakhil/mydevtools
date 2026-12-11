"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadBackup } from "@/lib/desktop/backup";

const MIN_LENGTH = 8;

/**
 * Passphrase + confirmation + Export. The passphrase is asked twice because a
 * backup sealed with a typo can never be opened — there is no reset for it.
 * Used by Backup & restore and by the factory-reset dialog.
 */
export function BackupExportForm({ disabled = false }: { disabled?: boolean }) {
  const t = useTranslations("SettingsPage.backup");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const tooShort = passphrase.length > 0 && passphrase.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== passphrase;
  const ready = passphrase.length >= MIN_LENGTH && confirm === passphrase;

  const run = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      if (await downloadBackup(passphrase)) {
        toast.success(t("exportSuccess"));
        setPassphrase("");
        setConfirm("");
      }
    } catch {
      toast.error(t("exportError"));
    } finally {
      setBusy(false);
    }
  };

  const off = disabled || busy;
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      {/* Fields on one row, actions on the next: fits a settings card and a narrow dialog alike. */}
      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          type="password"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder={t("passphrasePlaceholder")}
          aria-label={t("passphrasePlaceholder")}
          aria-invalid={tooShort}
          disabled={off}
        />
        <Input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={t("confirmPlaceholder")}
          aria-label={t("confirmPlaceholder")}
          aria-invalid={mismatch}
          disabled={off}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs text-destructive" role="alert">
          {tooShort ? t("passphraseTooShort") : mismatch ? t("passphraseMismatch") : null}
        </p>
        <Button type="submit" size="sm" variant="secondary" disabled={off || !ready} className="shrink-0">
          {busy ? t("exporting") : t("exportButton")}
        </Button>
      </div>
    </form>
  );
}
