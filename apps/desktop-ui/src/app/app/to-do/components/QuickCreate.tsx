"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "use-intl";

/**
 * Inline create (C): type a title, Enter adds it and keeps the row open for the
 * next one; Esc or an empty blur closes. ⌘Enter opens the full form instead.
 */
export function QuickCreate({
  onCreate,
  onFullForm,
  onClose,
}: {
  onCreate: (title: string) => Promise<void>;
  onFullForm: (title: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("Tasks.quickCreate");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await onCreate(text);
      setTitle("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-2 flex h-11 items-center gap-2 rounded-lg border border-primary/40 bg-background px-3">
      <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input
        autoFocus
        value={title}
        // readOnly, not disabled: disabling blurs the field, so focus was lost after every add.
        readOnly={busy}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && onClose()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onFullForm(title.trim());
          } else if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={t("placeholder")}
        aria-label={t("placeholder")}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      <span className="hidden shrink-0 text-[11px] text-muted-foreground lg:inline">{t("hint")}</span>
    </div>
  );
}
