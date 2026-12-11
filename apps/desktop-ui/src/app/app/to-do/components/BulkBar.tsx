"use client";

import type { ElementType } from "react";
import { Archive, Calendar, CircleDot, Flag, Tag, Trash2, X } from "lucide-react";
import { useTranslations } from "use-intl";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PickerKind } from "./PropertyPicker";

/**
 * Floating bar while tasks are selected: the same pickers as S/P/D/L, plus
 * archive and a confirmed delete.
 */
export function BulkBar({
  count,
  onPick,
  onArchive,
  onDelete,
  onClear,
  confirmDelete,
  onConfirmDeleteChange,
}: {
  count: number;
  onPick: (kind: PickerKind) => void;
  onArchive: () => void;
  onDelete: () => void;
  onClear: () => void;
  /** Lifted so ⌘⌫ can ask the same question. */
  confirmDelete: boolean;
  onConfirmDeleteChange: (open: boolean) => void;
}) {
  const t = useTranslations("Tasks.bulk");
  const tShort = useTranslations("Tasks.shortcuts");
  if (count === 0 && !confirmDelete) return null;

  const action = (label: string, Icon: ElementType, run: () => void, hint?: string) => (
    <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={run} title={hint}>
      <Icon className="h-3.5 w-3.5" />
      {label}
    </Button>
  );

  return (
    <>
      {count > 0 && (
        <div
          role="toolbar"
          aria-label={t("selected", { count })}
          className="liquid absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl px-2 py-1.5"
        >
          <span className="px-2 text-xs font-medium tabular-nums">{t("selected", { count })}</span>
          {action(tShort("status"), CircleDot, () => onPick("status"), "S")}
          {action(tShort("priority"), Flag, () => onPick("priority"), "P")}
          {action(tShort("dueDate"), Calendar, () => onPick("due"), "D")}
          {action(tShort("labels"), Tag, () => onPick("labels"), "L")}
          {action(t("archive"), Archive, onArchive)}
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs text-destructive hover:text-destructive"
            onClick={() => onConfirmDeleteChange(true)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {tShort("delete")}
          </Button>
          <Button variant="ghost" size="icon" className="size-8" onClick={onClear} aria-label={t("clear")}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={onConfirmDeleteChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { count })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={onDelete}
            >
              {tShort("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
