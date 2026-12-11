"use client";

import { useMemo, useState } from "react";
import { addDays, format, startOfDay } from "date-fns";
import { Calendar as CalendarIcon, Check, Minus, Plus, Tag, X } from "lucide-react";
import { useTranslations } from "use-intl";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import type { Task, TaskPriority } from "../types/Task";
import { statusPatch, useTaskContext } from "../context/TaskContext";
import { useStatuses } from "../hooks/useStatuses";
import { PRESET_TAGS, PRIORITY_CONFIG } from "../config/constants";
import { knownTags } from "../utils/taskView";

export type PickerKind = "status" | "priority" | "due" | "labels";

const PRIORITIES: TaskPriority[] = ["high", "medium", "low"];

/** Mark for an option: every target has it, some do, or none. */
function Mark({ all, some }: { all: boolean; some?: boolean }) {
  if (all) return <Check className="ml-auto !h-4 !w-4" />;
  if (some) return <Minus className="ml-auto !h-4 !w-4 text-muted-foreground" />;
  return null;
}

/**
 * Keyboard-first property menu (S, P, D, L): type to filter, Enter to apply to
 * every target. Labels toggle and stay open so several can be set in one go.
 */
export function PropertyPicker({
  kind,
  targets,
  onClose,
}: {
  kind: PickerKind | null;
  targets: Task[];
  onClose: () => void;
}) {
  const t = useTranslations("Tasks.picker");
  const tDue = useTranslations("Tasks.due");
  const tPriorities = useTranslations("Tasks.priorities");
  const { statuses } = useStatuses();
  const { tasks, updateTasks } = useTaskContext();
  const [query, setQuery] = useState("");
  const ids = targets.map((task) => task.id);
  const every = (pred: (task: Task) => boolean) => targets.length > 0 && targets.every(pred);
  const some = (pred: (task: Task) => boolean) => targets.some(pred);

  const close = () => {
    setQuery("");
    onClose();
  };
  const apply = (make: (task: Task) => Partial<Task> | null) => {
    void updateTasks(ids, make);
    close();
  };
  const setDue = (date: Date | null) => apply(() => ({ dueDate: date ? startOfDay(date).toISOString() : null }));

  const labels = useMemo(() => knownTags(tasks, PRESET_TAGS), [tasks]);
  const typed = query.trim();
  const isNewLabel = typed.length > 0 && !labels.some((l) => l.name.toLowerCase() === typed.toLowerCase());

  const toggleLabel = (name: string, color: string) => {
    const remove = every((task) => !!task.tags?.some((tag) => tag.name === name));
    void updateTasks(ids, (task) => {
      const tags = task.tags ?? [];
      const has = tags.some((tag) => tag.name === name);
      if (remove) return has ? { tags: tags.filter((tag) => tag.name !== name) } : null;
      return has ? null : { tags: [...tags, { id: `${Date.now()}-${name}`, name, color }] };
    });
    setQuery("");
  };

  const placeholder = kind ? t(`${kind}Placeholder`) : "";

  return (
    <CommandDialog open={kind !== null} onOpenChange={(open) => !open && close()}>
      <CommandInput placeholder={placeholder} value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{t("noMatches")}</CommandEmpty>

        {kind === "status" && (
          <CommandGroup>
            {statuses.map((s) => (
              <CommandItem key={s.id} value={s.label} onSelect={() => apply(() => statusPatch(s.id))}>
                <s.icon className={cn("mr-2", s.color)} />
                {s.label}
                <Mark all={every((task) => task.status === s.id)} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {kind === "priority" && (
          <CommandGroup>
            {PRIORITIES.map((p) => {
              const Icon = PRIORITY_CONFIG[p].icon;
              return (
                <CommandItem key={p} value={tPriorities(p)} onSelect={() => apply(() => ({ priority: p }))}>
                  <Icon className={cn("mr-2", PRIORITY_CONFIG[p].color)} />
                  {tPriorities(p)}
                  <Mark all={every((task) => (task.priority ?? "medium") === p)} />
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        {kind === "due" && (
          <CommandGroup>
            {[
              { label: tDue("today"), days: 0 },
              { label: tDue("tomorrow"), days: 1 },
              { label: t("nextWeek"), days: 7 },
            ].map((o) => (
              <CommandItem key={o.days} value={o.label} onSelect={() => setDue(addDays(new Date(), o.days))}>
                <CalendarIcon className="mr-2 text-muted-foreground" />
                {o.label}
                <span className="ml-auto text-xs text-muted-foreground">
                  {format(addDays(new Date(), o.days), "EEE d MMM")}
                </span>
              </CommandItem>
            ))}
            <CommandItem value={t("noDueDate")} onSelect={() => setDue(null)}>
              <X className="mr-2 text-muted-foreground" />
              {t("noDueDate")}
            </CommandItem>
            <div className="flex items-center gap-2 px-2 py-2 text-sm">
              <label htmlFor="picker-date" className="text-muted-foreground">
                {t("pickDate")}
              </label>
              <input
                id="picker-date"
                type="date"
                className="ml-auto rounded-md border border-input bg-background px-2 py-1 text-sm"
                onChange={(e) => {
                  const [y, m, d] = e.target.value.split("-").map(Number);
                  if (y && m && d) setDue(new Date(y, m - 1, d));
                }}
              />
            </div>
          </CommandGroup>
        )}

        {kind === "labels" && (
          <CommandGroup>
            {labels.map((l) => (
              <CommandItem key={l.name} value={l.name} onSelect={() => toggleLabel(l.name, l.color)}>
                <Tag className="mr-2" style={{ color: l.color }} />
                {l.name}
                <Mark
                  all={every((task) => !!task.tags?.some((tag) => tag.name === l.name))}
                  some={some((task) => !!task.tags?.some((tag) => tag.name === l.name))}
                />
              </CommandItem>
            ))}
            {isNewLabel && (
              <CommandItem
                value={`+ ${typed}`}
                onSelect={() => toggleLabel(typed, PRESET_TAGS[labels.length % PRESET_TAGS.length].color)}
              >
                <Plus className="mr-2 text-muted-foreground" />
                {t("createLabel", { name: typed })}
              </CommandItem>
            )}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
