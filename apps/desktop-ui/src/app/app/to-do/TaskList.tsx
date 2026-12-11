"use client";

import TaskItem from "./TaskItem";
import { FadeIn } from "@/components/ui/fade-in";
import { Inbox, Plus } from "lucide-react";
import { Task } from "@/app/app/to-do/types/Task";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTranslations } from "use-intl";
import { TaskSkeletonList } from "./components/TaskSkeleton";
import type { ResolvedStatus } from "./hooks/useStatuses";

interface TaskListProps {
  /** Status groups, already filtered (see groupByStatus); their order is the J/K order. */
  groups: { status: ResolvedStatus; items: Task[] }[];
  isLoading: boolean;
  onUpdateStatus: (id: string, status: string) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  onDeleteTask: (id: string) => void;
  /** Opens the add-task dialog preset to the given status (group "+" button). */
  onAddInStatus?: (statusId: string) => void;
  focusedId?: string | null;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string, range: boolean) => void;
  onFocusRow?: (id: string) => void;
  /** Rendered above the groups (inline quick create). */
  header?: React.ReactNode;
  /** Filters hide everything: say so instead of "add your first task". */
  filtered?: boolean;
}

export default function TaskList({
  groups,
  isLoading,
  onUpdateStatus,
  onUpdateTask,
  onDeleteTask,
  onAddInStatus,
  focusedId,
  selectedIds,
  onToggleSelect,
  onFocusRow,
  header,
  filtered,
}: TaskListProps) {
  const t = useTranslations("Tasks.list");
  const tDrawer = useTranslations("Tasks.mobileDrawer");
  const empty = groups.length === 0;

  return (
    <div role="list" aria-label={t("ariaLabel")}>
      <FadeIn show={isLoading}>
        {isLoading && <TaskSkeletonList count={5} />}
      </FadeIn>

      <FadeIn show={!isLoading}>
        {!isLoading && header}
        {!isLoading && empty && (
          <div className="flex items-center justify-center py-16 animate-in fade-in">
            <div className="text-center space-y-4 max-w-md px-4">
              <Inbox className="mx-auto h-8 w-8 text-muted-foreground/60" />
              <div className="space-y-1">
                <h3 className="text-sm font-medium text-foreground">{t("emptyTitle")}</h3>
                <p className="text-[13px] text-muted-foreground">
                  {filtered ? t("emptySecondary") : t("emptyPrimary")}
                </p>
              </div>
            </div>
          </div>
        )}

        {!isLoading && !empty && (
          <div className="space-y-4">
            {groups.map((group) => (
                <section key={group.status.id} aria-label={group.status.label}>
                  {/* Group header — sticky; the status colour lives in the icon */}
                  <div className="sticky top-0 z-10 h-9 flex items-center justify-between px-3 rounded-lg bg-card/95">
                    <div className="flex items-center gap-2">
                      <group.status.icon className={cn("h-4 w-4", group.status.color)} />
                      <span className="text-[13px] font-semibold">{group.status.label}</span>
                      <span className="text-[13px] text-muted-foreground tabular-nums">{group.items.length}</span>
                    </div>
                    {onAddInStatus && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        onClick={() => onAddInStatus(group.status.id)}
                        aria-label={tDrawer("addTaskSrOnly")}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  <ul className="mt-1 animate-in fade-in">
                    {group.items.map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        onUpdateStatus={onUpdateStatus}
                        onUpdateTask={onUpdateTask}
                        onDeleteTask={onDeleteTask}
                        focused={task.id === focusedId}
                        selected={!!selectedIds?.has(task.id)}
                        onToggleSelect={onToggleSelect}
                        onFocusRow={onFocusRow}
                      />
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        )}
      </FadeIn>
    </div>
  );
}
