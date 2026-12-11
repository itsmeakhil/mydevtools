"use client";

import { useState } from "react";
import type { ElementType } from "react";
import { Check, ListFilter, Tag, X } from "lucide-react";
import { useTranslations } from "use-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { TaskPriority } from "../types/Task";
import type { ResolvedStatus } from "../hooks/useStatuses";
import { PRIORITY_CONFIG } from "../config/constants";
import type { TaskFilters } from "../utils/taskView";

const PRIORITIES: TaskPriority[] = ["high", "medium", "low"];

interface Project {
  id: string;
  name: string;
  color: string;
}

/** The "Filter" menu: one submenu per facet, a check on the active value. */
export function FilterMenu({
  filters,
  onFilters,
  statuses,
  showStatus,
  labels,
  projects,
  projectId,
  onProject,
}: {
  filters: TaskFilters;
  onFilters: (next: Partial<TaskFilters>) => void;
  statuses: ResolvedStatus[];
  /** The board shows every status as a column, so status is a list-only filter. */
  showStatus: boolean;
  labels: { name: string; color: string }[];
  projects: Project[];
  projectId: string;
  onProject: (id: string) => void;
}) {
  const t = useTranslations("Tasks.filters");
  const tPriorities = useTranslations("Tasks.priorities");
  const tick = (on: boolean) => (on ? <Check className="ml-auto h-3.5 w-3.5" /> : null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-2 px-3">
          <ListFilter className="h-3.5 w-3.5" />
          <span className="text-xs font-medium">{t("filter")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {showStatus && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("status")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              {statuses.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => onFilters({ status: s.id })}>
                  <s.icon className={cn("mr-2 h-4 w-4", s.color)} />
                  {s.label}
                  {tick(filters.status === s.id)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t("priority")}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            {PRIORITIES.map((p) => {
              const Icon = PRIORITY_CONFIG[p].icon;
              return (
                <DropdownMenuItem key={p} onSelect={() => onFilters({ priority: p })}>
                  <Icon className={cn("mr-2 h-4 w-4", PRIORITY_CONFIG[p].color)} />
                  {tPriorities(p)}
                  {tick(filters.priority === p)}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {labels.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("label")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
              {labels.map((l) => (
                <DropdownMenuItem key={l.name} onSelect={() => onFilters({ tag: l.name })}>
                  <Tag className="mr-2 h-4 w-4" style={{ color: l.color }} />
                  {l.name}
                  {tick(filters.tag === l.name)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {projects.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("project")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
              {projects.map((p) => (
                <DropdownMenuItem key={p.id} onSelect={() => onProject(p.id)}>
                  <span className={cn("mr-2 h-2 w-2 rounded-full", p.color)} />
                  {p.name}
                  {tick(projectId === p.id)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface Chip {
  id: string;
  label: string;
  /** Tailwind bg-* class or a colour for a leading dot. */
  dot?: string;
  icon?: ElementType;
  onRemove: () => void;
}

/** Active filters as removable chips, then Clear and the saved-view action. */
export function FilterChips({
  chips,
  onClear,
  activeViewName,
  onSaveView,
  onDeleteView,
  className,
}: {
  chips: Chip[];
  onClear: () => void;
  activeViewName: string | null;
  onSaveView: (name: string) => void;
  onDeleteView: () => void;
  className?: string;
}) {
  const t = useTranslations("Tasks.filters");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  if (chips.length === 0) return null;

  const save = () => {
    if (!name.trim()) return;
    onSaveView(name.trim());
    setName("");
    setNaming(false);
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {chips.map((c) => (
        <span
          key={c.id}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background pl-2 pr-0.5 text-xs"
        >
          {c.dot &&
            (c.dot.startsWith("#") ? (
              <span className="size-2 rounded-full" style={{ backgroundColor: c.dot }} aria-hidden />
            ) : (
              <span className={cn("size-2 rounded-full", c.dot)} aria-hidden />
            ))}
          {c.icon && <c.icon className="h-3 w-3 text-muted-foreground" aria-hidden />}
          <span className="max-w-[12rem] truncate">{c.label}</span>
          <button
            type="button"
            onClick={c.onRemove}
            aria-label={t("removeFilter", { filter: c.label })}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClear}>
        {t("clear")}
      </Button>
      {activeViewName ? (
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={onDeleteView}>
          {t("deleteView", { name: activeViewName })}
        </Button>
      ) : (
        <Popover open={naming} onOpenChange={setNaming}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
              {t("saveView")}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-2">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <Input
                 
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("viewName")}
                aria-label={t("viewName")}
                className="h-8 text-sm"
              />
              <Button type="submit" size="sm" className="h-8" disabled={!name.trim()}>
                {t("save")}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
