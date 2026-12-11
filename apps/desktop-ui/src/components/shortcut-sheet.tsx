"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** "⌘" on macOS, "Ctrl" elsewhere: for shortcut labels. */
export const MOD_KEY = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl";

export interface ShortcutGroup {
  heading: string;
  /** [keys pressed together, what they do] */
  rows: [string[], string][];
}

/** The `?` sheet a tool opens to list its keyboard shortcuts. */
export function ShortcutSheet({
  title,
  groups,
  open,
  onOpenChange,
}: {
  title: string;
  groups: ShortcutGroup[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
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
