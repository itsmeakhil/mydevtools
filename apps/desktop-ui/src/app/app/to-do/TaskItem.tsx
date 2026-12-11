"use client";

import React, { useState, useEffect } from "react";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { formatElapsed, getElapsedMinutes } from "@/app/app/to-do/utils/taskTimeUtils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Edit, Calendar, MoreVertical, Copy, Check, Trash2, CheckCircle2, Archive, ArchiveRestore, Play, Pause, Timer
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useOpenTask } from "./context/OpenTask";
import { taskKey } from "./utils/taskView";
import { dueInfo } from "@/app/app/to-do/utils/taskDate";
import { Task } from "@/app/app/to-do/types/Task";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { PRIORITY_CONFIG } from "./config/constants";
import { useStatuses } from "./hooks/useStatuses";
import { motion, useMotionValue, useTransform, PanInfo } from "framer-motion";
import { useProjectContext } from "@/app/app/to-do/context/ProjectContext";
import { useTranslations } from "use-intl";
import { AssigneePicker } from "./components/AssigneePicker";

interface TaskItemProps {
  task: Task;
  onUpdateStatus: (id: string, newStatus: string) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  onDeleteTask: (id: string) => void;
  /** Keyboard cursor (J/K) is on this row. */
  focused?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string, range: boolean) => void;
  onFocusRow?: (id: string) => void;
}

function TaskItem({
  task,
  onUpdateStatus,
  onUpdateTask,
  onDeleteTask,
  focused,
  selected,
  onToggleSelect,
  onFocusRow,
}: TaskItemProps) {
  const tItem = useTranslations("Tasks.taskItem");
  const tDue = useTranslations("Tasks.due");
  const openTask = useOpenTask();
  const key = taskKey(task);
  const [justCompleted, setJustCompleted] = useState(false);
  const { isCopied: copied, copyToClipboard } = useCopyToClipboard();
  const [elapsed, setElapsed] = useState(() => getElapsedMinutes(task));

  useEffect(() => {
    setElapsed(getElapsedMinutes(task));
    if (!task.isTimerRunning) return;
    const interval = setInterval(() => setElapsed(getElapsedMinutes(task)), 1000);
    return () => clearInterval(interval);
  }, [task.isTimerRunning, task.timeLogged, task.timerStartedAt]);

  const handleStartTimer = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateTask(task.id, { isTimerRunning: true, timerStartedAt: new Date().toISOString() });
  };

  const handleStopTimer = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateTask(task.id, { isTimerRunning: false, timeLogged: Math.round(getElapsedMinutes(task)) });
  };
  const { projects } = useProjectContext();
  const project = task.projectId ? projects.find(p => p.id === task.projectId) : null;

  const { statuses, getStatus } = useStatuses();
  const statusConfig = getStatus(task.status);
  const StatusIcon = statusConfig.icon;
  const isCompleted = task.status === "completed";

  // Check if task is overdue
  const due = dueInfo(task.dueDate, isCompleted);
  const isOverdue = due?.key === "overdue";

  // Swipe logic
  const x = useMotionValue(0);
  const opacityRight = useTransform(x, [50, 100], [0, 1]);
  const opacityLeft = useTransform(x, [-50, -100], [0, 1]);
  const bgRight = useTransform(x, [0, 100], ["rgba(34, 197, 94, 0)", "rgba(34, 197, 94, 0.2)"]); // Green
  const bgLeft = useTransform(x, [0, -100], ["rgba(239, 68, 68, 0)", "rgba(239, 68, 68, 0.2)"]); // Red

  const handleDragEnd = (event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x > 80) {
      // Swipe Right -> Complete
      handleQuickComplete();
    } else if (info.offset.x < -80) {
      // Swipe Left -> Delete
      if (window.confirm(tItem("confirmDelete"))) {
        onDeleteTask(task.id);
      }
    }
  };

  const handleStatusChange = (newStatus: Task["status"]) => {
    const wasCompleted = task.status === "completed";
    const willComplete = newStatus === "completed";

    onUpdateStatus(task.id, newStatus);

    // Show completion animation
    if (!wasCompleted && willComplete) {
      setJustCompleted(true);
      setTimeout(() => setJustCompleted(false), 2000);

      // Haptic feedback
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(50);
      }
    }
  };

  const handleCopy = () => {
    const taskText = `${task.text}${task.description ? `\n${task.description}` : ''}`;
    void copyToClipboard(taskText, { silent: true });
  };

  const handleQuickComplete = () => {
    if (task.status !== "completed") {
      handleStatusChange("completed");
    } else {
      handleStatusChange("not-started");
    }
  };

  const priority = (task.priority && task.priority !== "medium" && PRIORITY_CONFIG[task.priority]) || null;
  const subTasksDone = task.subTasks?.filter((st) => st.completed).length ?? 0;

  return (
    <>
      <li
        className="relative group"
        aria-label={key ? `${key} ${task.text}` : task.text}
        aria-current={focused ? "true" : undefined}
        data-task-id={task.id}
        onMouseMove={() => !focused && onFocusRow?.(task.id)}
      >
        {/* Swipe Backgrounds */}
        <div className="absolute inset-0 rounded-md overflow-hidden flex pointer-events-none">
          <motion.div
            style={{ opacity: opacityRight, backgroundColor: bgRight }}
            className="flex-1 flex items-center justify-start pl-6"
          >
            <motion.div style={{ scale: opacityRight }}>
              <CheckCircle2 className="h-5 w-5 text-success" />
            </motion.div>
          </motion.div>
          <motion.div
            style={{ opacity: opacityLeft, backgroundColor: bgLeft }}
            className="flex-1 flex items-center justify-end pr-6"
          >
            <motion.div style={{ scale: opacityLeft }}>
              <Trash2 className="h-5 w-5 text-destructive" />
            </motion.div>
          </motion.div>
        </div>

        {/* Row */}
        <motion.div
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          onDragEnd={handleDragEnd}
          style={{ x }}
          className={cn(
            "relative flex items-center gap-1.5 h-11 px-2 sm:px-3 rounded-lg transition-colors",
            focused ? "bg-foreground/[0.05]" : "hover:bg-foreground/[0.03]",
            selected && "bg-primary/[0.08]",
            isCompleted && "opacity-60",
            justCompleted && "bg-success/5 ring-1 ring-success/30"
          )}
        >
          {/* Select — shows on hover, focus, or once anything is selected */}
          {onToggleSelect && (
            <Checkbox
              checked={!!selected}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelect(task.id, e.shiftKey);
              }}
              aria-label={tItem("selectAria", { title: task.text })}
              className={cn(
                "hidden md:flex shrink-0 transition-opacity",
                selected || focused ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              )}
            />
          )}

          {/* Priority */}
          <span className="w-4 flex items-center justify-center shrink-0">
            {priority &&
              React.createElement(priority.icon, {
                className: cn("h-3.5 w-3.5", priority.color),
                "aria-label": priority.label,
              })}
          </span>

          {/* Status selector */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className={cn(
                  "flex items-center justify-center size-7 rounded-md shrink-0 transition-colors",
                  "hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                )}
                aria-label={tItem("changeStatusAria")}
              >
                <StatusIcon className={cn("h-4 w-4", statusConfig.color)} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              {statuses.map((config) => (
                <DropdownMenuItem key={config.id} onClick={() => handleStatusChange(config.id)}>
                  <config.icon className={cn("h-4 w-4 mr-2", config.color)} />
                  {config.label}
                  {task.status === config.id && <Check className="ml-auto h-3.5 w-3.5" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {key && (
            <span className="hidden sm:block w-12 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {key}
            </span>
          )}

          {/* Title — opens the detail panel */}
          <button
            onClick={(e) => {
              if ((e.metaKey || e.ctrlKey || e.shiftKey) && onToggleSelect) {
                onToggleSelect(task.id, e.shiftKey);
                return;
              }
              openTask(task.id);
            }}
            className="min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
            aria-label={tItem("editTaskAria")}
          >
            <span
              className={cn(
                "block text-sm font-medium truncate",
                isCompleted
                  ? "text-muted-foreground line-through decoration-muted-foreground/50"
                  : "text-foreground"
              )}
            >
              {task.text}
            </span>
          </button>

          {/* Right-side properties */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Subtasks count */}
            {task.subTasks && task.subTasks.length > 0 && (
              <span className="hidden sm:flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                <CheckCircle2 className="h-3 w-3" />
                {subTasksDone}/{task.subTasks.length}
              </span>
            )}

            {/* Tags — dot chips, first two */}
            {task.tags && task.tags.length > 0 && (
              <span className="hidden lg:flex items-center gap-1">
                {task.tags.slice(0, 2).map((tag) => (
                  <Badge
                    key={tag.id}
                    variant="outline"
                    className="gap-1.5 rounded-full h-5 px-2 text-[10px] font-normal text-muted-foreground bg-background"
                  >
                    <span className="size-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                    {tag.name}
                  </Badge>
                ))}
                {task.tags.length > 2 && (
                  <span className="text-[10px] text-muted-foreground">+{task.tags.length - 2}</span>
                )}
              </span>
            )}

            {/* Project — dot chip */}
            {project && (
              <Badge
                variant="outline"
                className="hidden md:flex gap-1.5 rounded-full h-5 px-2 text-[10px] font-normal text-muted-foreground bg-background"
              >
                <span className={cn("size-1.5 rounded-full", project.color)} aria-hidden />
                {project.name}
              </Badge>
            )}

            {/* Timer chip */}
            {(elapsed > 0 || task.isTimerRunning || task.timeEstimate) && (
              /* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events --
                 not a control: this only stops a click on the timer buttons
                 inside from also opening the task. */
              <span
                className={cn(
                  "hidden sm:flex items-center gap-1 h-5 px-1.5 rounded-full text-[10px] font-medium select-none",
                  task.isTimerRunning
                    ? "bg-warning/10 text-warning"
                    : "text-muted-foreground"
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={task.isTimerRunning ? handleStopTimer : handleStartTimer}
                  className="hover:opacity-70 transition-opacity cursor-pointer"
                  aria-label={task.isTimerRunning ? tItem("stopTimer") : tItem("startTimer")}
                >
                  {task.isTimerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
                <Timer className="h-3 w-3" />
                {elapsed > 0 ? formatElapsed(elapsed) : "0m"}
                {task.timeEstimate ? ` / ${formatElapsed(task.timeEstimate)}` : ""}
              </span>
            )}

            {/* Due date */}
            {due && (
              <span
                className={cn(
                  "flex items-center gap-1 text-[11px] shrink-0",
                  isOverdue ? "text-destructive font-medium" : "text-warning"
                )}
              >
                <Calendar className="h-3 w-3" />
                {tDue(due.key, { days: due.days })}
              </span>
            )}

            {/* Assignee */}
            <AssigneePicker
              assigneeUid={task.assigneeUid}
              onChange={(uid) => onUpdateTask(task.id, { assigneeUid: uid })}
            />

            {/* Overflow menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-7 p-0 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 transition-opacity"
                  aria-label={tItem("taskOptionsAria")}
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => openTask(task.id)}>
                  <Edit className="h-4 w-4 mr-2" />
                  {tItem("editTask")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleCopy}>
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 mr-2" />
                      {tItem("copied")}
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 mr-2" />
                      {tItem("copyTask")}
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onUpdateTask(task.id, { archived: !task.archived })}>
                  {task.archived ? (
                    <>
                      <ArchiveRestore className="h-4 w-4 mr-2" />
                      {tItem("restore")}
                    </>
                  ) : (
                    <>
                      <Archive className="h-4 w-4 mr-2" />
                      {tItem("archive")}
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => onDeleteTask(task.id)}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tItem("deleteTask")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </motion.div>
      </li>

    </>
  );
}

export default React.memo(TaskItem);
