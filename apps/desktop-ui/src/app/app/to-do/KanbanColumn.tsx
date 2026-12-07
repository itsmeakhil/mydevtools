"use client";

import { useRef } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Task } from "@/app/app/to-do/types/Task";
import KanbanCard from "./KanbanCard";
import { cn } from "@/lib/utils";
import { ResolvedStatus } from "./hooks/useStatuses";
import { useTranslations } from "next-intl";

interface KanbanColumnProps {
  status: ResolvedStatus;
  tasks: Task[];
  onUpdateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  onDeleteTask: (id: string) => void;
}

const VIRTUALIZATION_THRESHOLD = 30;
const ESTIMATED_CARD_HEIGHT = 160;

export default function KanbanColumn({
  status,
  tasks,
  onUpdateTask,
  onDeleteTask,
}: KanbanColumnProps) {
  const tKanban = useTranslations("Tasks.kanban");
  const { setNodeRef, isOver } = useDroppable({ id: status.id });

  const config = status;
  const { label: title, icon: Icon } = status;
  const taskIds = tasks.map((task) => task.id);
  const shouldVirtualize = tasks.length > VIRTUALIZATION_THRESHOLD;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? tasks.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_CARD_HEIGHT,
    overscan: 6,
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "workbench-frame flex h-full min-h-0 flex-col p-3 transition-colors",
        isOver ? "ring-1 ring-primary/60 bg-primary/[0.04]" : ""
      )}
      role="region"
      aria-label={tKanban("columnAria", { title, count: tasks.length })}
    >
      {/* Column Header */}
      <div className="flex items-center gap-2 mb-3 pb-2.5 border-b border-border">
        <span className={cn("status-dot", config.dot)} aria-hidden />
        <h3 className="text-[13px] font-semibold text-foreground flex-1">
          {title}
        </h3>
        <span
          className="px-1.5 py-0.5 rounded-md text-[11px] tabular-nums text-muted-foreground bg-foreground/[0.05]"
          aria-label={tKanban("countInColumnAria", { title, count: tasks.length })}
        >
          {tasks.length}
        </span>
      </div>

      {/* Tasks */}
      <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
        <div
          ref={scrollRef}
          className={cn(
            "min-h-0 flex-1 overflow-y-auto",
            !shouldVirtualize && "space-y-2"
          )}
        >
          {tasks.length === 0 ? (
            <div
              className={cn(
                "workbench-empty rounded-[var(--radius-control)] text-[length:var(--type-compact)]",
                isOver && "foundation-selected"
              )}
              role="status"
              aria-label={tKanban("emptyColumnAria")}
            >
              <div className={cn(
                "transition-colors",
                isOver && config.color
              )}>
                <Icon className={cn(
                  "size-4",
                  isOver ? config.color : "text-muted-foreground"
                )} />
              </div>
              <span className={cn(
                "font-medium transition-colors",
                isOver ? "text-primary" : "text-muted-foreground/70"
              )}>
                {isOver ? tKanban("dropHere") : tKanban("noTasksYet")}
              </span>
              {!isOver && config.description && (
                <p className="text-xs text-muted-foreground">
                  {config.description}
                </p>
              )}
            </div>
          ) : shouldVirtualize ? (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                position: "relative",
                width: "100%",
              }}
            >
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const task = tasks[virtualRow.index];
                return (
                  <div
                    key={task.id}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                      paddingBottom: "12px",
                    }}
                  >
                    <KanbanCard
                      task={task}
                      onUpdateTask={onUpdateTask}
                      onDeleteTask={onDeleteTask}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            tasks.map((task, index) => (
              <div
                key={task.id}
                className="animate-in fade-in slide-in-from-top-2"
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <KanbanCard
                  task={task}
                  onUpdateTask={onUpdateTask}
                  onDeleteTask={onDeleteTask}
                />
              </div>
            ))
          )}
        </div>
      </SortableContext>
    </div>
  );
}
