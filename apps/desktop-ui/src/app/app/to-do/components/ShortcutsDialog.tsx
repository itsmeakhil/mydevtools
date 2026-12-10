"use client";

import { useTranslations } from "use-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const mod = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl";

/** The `?` sheet: every Tasks shortcut, grouped. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("Tasks.shortcuts");
  const groups: { heading: string; rows: [string[], string][] }[] = [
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.heading}>
              <h3 className="mb-1 text-[11px] font-semibold text-muted-foreground">{g.heading}</h3>
              <dl className="space-y-1">
                {g.rows.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between text-sm">
                    <dt>{label}</dt>
                    <dd className="flex gap-1">
                      {keys.map((k) => (
                        <kbd
                          key={k}
                          className="min-w-[1.5rem] rounded border border-border bg-muted px-1.5 py-0.5 text-center font-mono text-[11px] text-muted-foreground"
                        >
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
