"use client";

import { useTranslations } from "use-intl";
import { MOD_KEY as mod, ShortcutSheet, type ShortcutGroup } from "@/components/shortcut-sheet";

/** The `?` sheet: every Tasks shortcut, grouped. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("Tasks.shortcuts");
  const groups: ShortcutGroup[] = [
    {
      heading: t("navigate"),
      rows: [
        [["J", "↓"], t("next")],
        [["K", "↑"], t("previous")],
        [["Enter"], t("open")],
        [["/"], t("search")],
        [["Esc"], t("clear")],
      ],
    },
    {
      heading: t("create"),
      rows: [
        [["C"], t("quickCreate")],
        [["N"], t("fullCreate")],
      ],
    },
    {
      heading: t("edit"),
      rows: [
        [["X"], t("select")],
        [[mod, "A"], t("selectAll")],
        [["S"], t("status")],
        [["P"], t("priority")],
        [["D"], t("dueDate")],
        [["L"], t("labels")],
        [[mod, "⌫"], t("delete")],
        [[mod, "Enter"], t("save")],
      ],
    },
  ];

  return <ShortcutSheet title={t("title")} groups={groups} open={open} onOpenChange={onOpenChange} />;
}
