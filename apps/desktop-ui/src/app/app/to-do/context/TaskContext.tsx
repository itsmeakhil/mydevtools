"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Task } from "@/app/app/to-do/types/Task";
import { format } from "date-fns";
import useAuth, { AuthState } from "@/utils/useAuth";
import { apiFetch } from "@/lib/desktop/api-fetch";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { toast } from "sonner";
import { useTranslations } from "use-intl";
import {
  enqueuePendingDelete,
  removePendingDelete,
  getAllPendingDeletes,
} from "@/app/app/to-do/utils/pendingDeletes";
import { readStatusSettings } from "@/app/app/to-do/hooks/useStatuses";

interface TaskStats {
  total: number;
  completed: number;
  ongoing: number;
  notStarted: number;
}

interface TasksPage {
  items: Task[];
  total: number;
}

interface TaskContextType {
  tasks: Task[];
  isLoading: boolean;
  totalTaskCount: number;
  filterStatus: string; // "all" | any status id (built-in or custom)
  setFilterStatus: (status: string) => void;
  filterProject: string | "all";
  setFilterProject: (projectId: string | "all") => void;
  filterAssignee: string; // "all" | "me" | "unassigned" | member uid
  setFilterAssignee: (value: string) => void;
  showArchived: boolean;
  setShowArchived: (show: boolean) => void;
  allTaskStats: TaskStats;
  addTask: (text: string, projectId?: string, extras?: Partial<Task>) => Promise<Task | null>;
  updateTask: (taskId: string, updates: Partial<Task>) => Promise<void>;
  updateTaskStatus: (taskId: string, newStatus: string) => Promise<void>;
  /** One edit across several tasks (bulk bar, keyboard pickers); `make` sees each task. */
  updateTasks: (ids: string[], make: (task: Task) => Partial<Task> | null) => Promise<void>;
  /** Deletes at once, no undo: callers confirm first. */
  deleteTasks: (ids: string[]) => Promise<void>;
  reassignStatus: (fromStatus: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  archiveTask: (taskId: string) => Promise<void>;
  restoreTask: (taskId: string) => Promise<void>;
  importTasks: (tasks: Task[]) => Promise<void>;
  getFilteredTasksForExport: () => Promise<Task[]>;
}


type TaskActions = Pick<
  TaskContextType,
  | "addTask"
  | "updateTask"
  | "updateTaskStatus"
  | "updateTasks"
  | "deleteTask"
  | "deleteTasks"
  | "archiveTask"
  | "restoreTask"
  | "importTasks"
  | "getFilteredTasksForExport"
  | "setFilterStatus"
  | "setFilterProject"
  | "setFilterAssignee"
  | "setShowArchived"
>;

const TaskContext = createContext<TaskContextType | undefined>(undefined);
const TaskActionsContext = createContext<TaskActions | undefined>(undefined);
const TASK_EXPORT_PAGE_SIZE = 1000;
// ponytail: the store is local, so the list loads every task in one call;
// page it again if a workspace ever holds enough tasks for that to lag.
const TASKS_PAGE_SIZE = 100000;

const TASKS_QUERY_PREFIX = "todoTasks";
const STATS_QUERY_KEY = ["todoStats"] as const;

/** The fields a move to `newStatus` changes, or null for a status that no longer exists. */
export function statusPatch(newStatus: string): Partial<Task> | null {
  const builtInOrder: Record<string, number> = { ongoing: 1, "not-started": 2, completed: 3 };
  const customIndex = readStatusSettings().custom.findIndex((c) => c.id === newStatus);
  if (!(newStatus in builtInOrder) && customIndex === -1) return null;
  const patch: Partial<Task> = {
    status: newStatus,
    statusOrder: builtInOrder[newStatus] ?? 4 + customIndex,
  };
  if (newStatus === "completed") patch.completedAt = format(new Date(), "dd MMM yyyy, hh:mm a");
  return patch;
}

/** PATCH body: no identity fields, no undefined keys (null is kept: it clears). */
function patchBody(updates: Partial<Task>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...updates };
  delete body.id;
  delete body.number;
  delete body.created_by;
  delete body.createdAt;
  Object.keys(body).forEach((k) => body[k] === undefined && delete body[k]);
  return body;
}

const DEFAULT_STATS: TaskStats = { total: 0, completed: 0, ongoing: 0, notStarted: 0 };

// Status is filtered on the client: the board shows every status, and the list
// switches between them without a refetch.
interface TasksQueryFilters {
  projectId: string;
  assignee: string;
  archived: boolean;
}

const tasksQueryKey = (uid: string | undefined, filters: TasksQueryFilters) =>
  [TASKS_QUERY_PREFIX, uid ?? null, filters] as const;

export function TaskProvider({ children }: { children: React.ReactNode }) {
  const { user }: AuthState = useAuth();
  const tAck = useTranslations("Tasks.ack");
  const tStatus = useTranslations("Tasks.status");
  const queryClient = useQueryClient();

  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterProject, setFilterProject] = useState<string | "all">("all");
  const [filterAssignee, setFilterAssignee] = useState<string>("all");
  const [showArchived, setShowArchived] = useState(false);

  const filterStatusRef = useRef(filterStatus);
  const filterProjectRef = useRef(filterProject);
  const filterAssigneeRef = useRef(filterAssignee);
  const showArchivedRef = useRef(showArchived);
  useEffect(() => { filterStatusRef.current = filterStatus; }, [filterStatus]);
  useEffect(() => { filterProjectRef.current = filterProject; }, [filterProject]);
  useEffect(() => { filterAssigneeRef.current = filterAssignee; }, [filterAssignee]);
  useEffect(() => { showArchivedRef.current = showArchived; }, [showArchived]);

  const authedFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!user) throw new Error("Not authenticated");
      const res = await apiFetch(path, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers || {}),
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `Request failed (${res.status})`);
      }
      return res;
    },
    [user]
  );

  const authedFetchRef = useRef(authedFetch);
  useEffect(() => { authedFetchRef.current = authedFetch; }, [authedFetch]);

  const currentFilters = useMemo<TasksQueryFilters>(
    () => ({
      projectId: filterProject,
      assignee: filterAssignee,
      archived: showArchived,
    }),
    [filterProject, filterAssignee, showArchived]
  );

  // Tasks list query (cached, dedup'd, stale-while-revalidate)
  const tasksQuery = useQuery<TasksPage>({
    queryKey: tasksQueryKey(user?.uid, currentFilters),
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("projectId", currentFilters.projectId);
      params.set("assignee", currentFilters.assignee);
      params.set("pageSize", String(TASKS_PAGE_SIZE));
      params.set("archived", String(currentFilters.archived));
      const res = await authedFetch(`/api/backend/tasks?${params.toString()}`, { method: "GET" });
      const data = await res.json();
      return {
        items: data.items ?? [],
        total: data.total ?? 0,
      };
    },
    enabled: !!user,
    placeholderData: (prev) => prev,
  });

  // Stats query
  const statsQuery = useQuery<TaskStats>({
    queryKey: STATS_QUERY_KEY,
    queryFn: async () => {
      const res = await authedFetch("/api/backend/tasks/stats", { method: "GET" });
      return (await res.json()) as TaskStats;
    },
    enabled: !!user,
  });

  const tasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data]);
  const totalTaskCount = tasksQuery.data?.total ?? statsQuery.data?.total ?? 0;
  const allTaskStats = statsQuery.data ?? DEFAULT_STATS;
  const isLoading = tasksQuery.isPending || (tasksQuery.isFetching && !tasksQuery.data);

  // Latest snapshot for actions
  const tasksRef = useRef<Task[]>([]);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  // Helper: build current tasks key for setQueryData
  const buildCurrentKey = useCallback(
    () =>
      tasksQueryKey(user?.uid, {
        projectId: filterProjectRef.current,
        assignee: filterAssigneeRef.current,
        archived: showArchivedRef.current,
      }),
    [user?.uid]
  );

  // ----- Mutations -----

  const invalidateTasks = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [TASKS_QUERY_PREFIX] });
  }, [queryClient]);

  const invalidateStats = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: STATS_QUERY_KEY });
  }, [queryClient]);

  const addTask = useCallback(
    async (newTaskText: string, projectId?: string, extras?: Partial<Task>): Promise<Task | null> => {
      if (!user) return null;
      try {
        const res = await authedFetch("/api/backend/tasks", {
          method: "POST",
          body: JSON.stringify({ projectId, ...extras, text: newTaskText }),
        });
        const created = (await res.json()) as Task;

        // Optimistic stat bump (will be reconciled by stats invalidate)
        const status = extras?.status ?? "not-started";
        queryClient.setQueryData<TaskStats>(STATS_QUERY_KEY, (old) =>
          old
            ? {
                ...old,
                total: old.total + 1,
                completed: old.completed + (status === "completed" ? 1 : 0),
                ongoing: old.ongoing + (status === "ongoing" ? 1 : 0),
                notStarted: old.notStarted + (status === "not-started" ? 1 : 0),
              }
            : old
        );

        invalidateTasks();
        invalidateStats();

        const label = newTaskText.length > 50 ? `${newTaskText.substring(0, 50)}...` : newTaskText;
        toast.success(tAck("taskAddedTitle"), {
          description: created.number ? `T-${created.number} · ${label}` : label,
        });
        return created;
      } catch (error) {
        console.error("Failed to add task:", error);
        toast.error(tAck("taskAddedFailedTitle"), { description: tAck("tryAgain") });
        return null;
      }
    },
    [user, authedFetch, queryClient, invalidateTasks, invalidateStats, tAck]
  );

  const updateTask = useCallback(
    async (taskId: string, updates: Partial<Task>): Promise<void> => {
      if (!user) return;

      const key = buildCurrentKey();
      // Optimistic update in cache
      queryClient.setQueryData<TasksPage>(key, (old) =>
        old
          ? { ...old, items: old.items.map((t) => (t.id === taskId ? { ...t, ...updates } : t)) }
          : old
      );

      // Edits show in place, so success stays quiet; only failures toast.
      try {
        const updateData = patchBody(updates);
        if (Object.keys(updateData).length === 0) return;

        await authedFetch(`/api/backend/tasks/${taskId}`, {
          method: "PATCH",
          body: JSON.stringify(updateData),
        });
      } catch (error) {
        console.error("Failed to update task:", error);
        toast.error(tAck("taskUpdatedFailedTitle"), { description: tAck("tryAgain") });
        invalidateTasks();
      }
    },
    [user, authedFetch, queryClient, buildCurrentKey, invalidateTasks, tAck]
  );

  const updateTaskStatus = useCallback(
    async (taskId: string, newStatus: string): Promise<void> => {
      const patch = statusPatch(newStatus);
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!patch || !task || task.status === newStatus) return;
      await updateTask(taskId, patch);
      invalidateStats();
    },
    [updateTask, invalidateStats]
  );

  const updateTasks = useCallback(
    async (ids: string[], make: (task: Task) => Partial<Task> | null): Promise<void> => {
      if (!user) return;
      const changes = new Map<string, Partial<Task>>();
      for (const t of tasksRef.current) {
        if (!ids.includes(t.id)) continue;
        const patch = make(t);
        if (patch) changes.set(t.id, patch);
      }
      if (changes.size === 0) return;

      queryClient.setQueryData<TasksPage>(buildCurrentKey(), (old) =>
        old ? { ...old, items: old.items.map((t) => (changes.has(t.id) ? { ...t, ...changes.get(t.id) } : t)) } : old
      );
      const results = await Promise.allSettled(
        [...changes].map(([id, patch]) =>
          authedFetch(`/api/backend/tasks/${id}`, { method: "PATCH", body: JSON.stringify(patchBody(patch)) })
        )
      );
      if (results.some((r) => r.status === "rejected")) {
        toast.error(tAck("taskUpdatedFailedTitle"), { description: tAck("tryAgain") });
        invalidateTasks();
      }
      invalidateStats();
    },
    [user, authedFetch, queryClient, buildCurrentKey, invalidateTasks, invalidateStats, tAck]
  );

  const deleteTasks = useCallback(
    async (ids: string[]): Promise<void> => {
      if (!user || ids.length === 0) return;
      queryClient.setQueryData<TasksPage>(buildCurrentKey(), (old) =>
        old ? { ...old, items: old.items.filter((t) => !ids.includes(t.id)) } : old
      );
      const results = await Promise.allSettled(
        ids.map((id) => authedFetch(`/api/backend/tasks/${id}`, { method: "DELETE" }))
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      if (failed > 0) toast.error(tAck("taskDeleteFailedTitle"));
      else toast.success(tAck("tasksDeletedTitle", { count: ids.length }));
      invalidateTasks();
      invalidateStats();
    },
    [user, authedFetch, queryClient, buildCurrentKey, invalidateTasks, invalidateStats, tAck]
  );

  // Moves every task with `fromStatus` (used when a custom status is deleted) to "not-started".
  const reassignStatus = useCallback(
    async (fromStatus: string): Promise<void> => {
      if (!user) return;
      for (const archived of ["false", "true"]) {
        const params = new URLSearchParams({
          status: fromStatus,
          archived,
          page: "1",
          // ponytail: one unpaginated fetch; loop pages if a workspace ever holds >100k tasks
          pageSize: "100000",
        });
        const res = await authedFetch(`/api/backend/tasks?${params.toString()}`, { method: "GET" });
        const data = await res.json();
        const items: Task[] = data.items ?? [];
        for (const t of items) {
          await authedFetch(`/api/backend/tasks/${t.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: "not-started", statusOrder: 2 }),
          });
        }
      }
      invalidateTasks();
      invalidateStats();
    },
    [user, authedFetch, invalidateTasks, invalidateStats]
  );

  const deleteTask = useCallback(
    async (taskId: string): Promise<void> => {
      if (!user) return;

      const taskToDelete = tasksRef.current.find((t) => t.id === taskId);
      if (!taskToDelete) return;

      const key = buildCurrentKey();

      // Optimistic remove
      queryClient.setQueryData<TasksPage>(key, (old) =>
        old ? { ...old, items: old.items.filter((t) => t.id !== taskId) } : old
      );

      const deleteAt = Date.now() + 3000;
      enqueuePendingDelete({ taskId, task: taskToDelete, deleteAt, userId: user.uid });

      let deleteExecuted = false;
      let deleteTimeout: NodeJS.Timeout;

      toast(tAck("taskDeletedTitle", { text: taskToDelete.text }), {
        action: {
          label: tAck("undo"),
          onClick: async () => {
            clearTimeout(deleteTimeout);
            removePendingDelete(taskId);

            // Restore in cache
            queryClient.setQueryData<TasksPage>(key, (old) =>
              old
                ? {
                    ...old,
                    items: [...old.items, taskToDelete].sort(
                      (a, b) => a.statusOrder - b.statusOrder
                    ),
                  }
                : old
            );

            if (deleteExecuted) {
              try {
                await authedFetch("/api/backend/tasks", {
                  method: "POST",
                  // Everything but its id and number, which the store assigns again.
                  body: JSON.stringify(patchBody(taskToDelete)),
                });
                invalidateTasks();
                invalidateStats();
                toast.success(tAck("taskRestoredSuccessTitle"));
              } catch (error) {
                console.error("Failed to restore task:", error);
                toast.error(tAck("taskRestoreFailedTitle"));
              }
            } else {
              toast.success(tAck("taskRestoredTitle"));
            }
          },
        },
        duration: 3000,
      });

      deleteTimeout = setTimeout(async () => {
        try {
          await authedFetch(`/api/backend/tasks/${taskId}`, { method: "DELETE" });
          deleteExecuted = true;
          removePendingDelete(taskId);

          queryClient.setQueryData<TaskStats>(STATS_QUERY_KEY, (old) => {
            if (!old) return old;
            const next = { ...old };
            next.total = Math.max(0, next.total - 1);
            if (taskToDelete.status === "completed")
              next.completed = Math.max(0, next.completed - 1);
            else if (taskToDelete.status === "ongoing")
              next.ongoing = Math.max(0, next.ongoing - 1);
            else if (taskToDelete.status === "not-started")
              next.notStarted = Math.max(0, next.notStarted - 1);
            return next;
          });
        } catch (error) {
          console.error("Failed to delete task:", error);
          invalidateTasks();
          toast.error(tAck("taskDeleteFailedTitle"));
        }
      }, 3000);
    },
    [user, authedFetch, queryClient, buildCurrentKey, invalidateTasks, invalidateStats, tAck]
  );

  const archiveTask = useCallback(
    async (taskId: string): Promise<void> => {
      const key = buildCurrentKey();
      queryClient.setQueryData<TasksPage>(key, (old) =>
        old ? { ...old, items: old.items.filter((t) => t.id !== taskId) } : old
      );
      await updateTask(taskId, { archived: true });
    },
    [updateTask, queryClient, buildCurrentKey]
  );

  const restoreTask = useCallback(
    async (taskId: string): Promise<void> => {
      const key = buildCurrentKey();
      queryClient.setQueryData<TasksPage>(key, (old) =>
        old ? { ...old, items: old.items.filter((t) => t.id !== taskId) } : old
      );
      await updateTask(taskId, { archived: false });
    },
    [updateTask, queryClient, buildCurrentKey]
  );

  const importTasks = useCallback(
    async (importedTasks: Task[]): Promise<void> => {
      if (!user) return;
      try {
        await authedFetch("/api/backend/tasks/import", {
          method: "POST",
          body: JSON.stringify({ tasks: importedTasks }),
        });
        invalidateTasks();
        invalidateStats();
        toast.success(tAck("tasksImportedTitle", { count: importedTasks.length }));
      } catch (error) {
        console.error("Failed to import tasks:", error);
        toast.error(tAck("tasksImportFailedTitle"));
        throw error;
      }
    },
    [user, authedFetch, invalidateTasks, invalidateStats, tAck]
  );

  const getFilteredTasksForExport = useCallback(async (): Promise<Task[]> => {
    if (!user) return [];
    return fetchAllPages<Task>({
      pageSize: TASK_EXPORT_PAGE_SIZE,
      fetchPage: async (skip, limit) => {
        const params = new URLSearchParams();
        params.set("status", filterStatusRef.current);
        params.set("projectId", filterProjectRef.current);
        params.set("assignee", filterAssigneeRef.current);
        params.set("skip", String(skip));
        params.set("limit", String(limit));
        const res = await authedFetchRef.current(
          `/api/backend/tasks/export?${params.toString()}`,
          { method: "GET" }
        );
        return (await res.json()) as Task[];
      },
    });
  }, [user]);

  // Flush pending deletes from prior sessions
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const pending = await getAllPendingDeletes(user.uid);
      if (cancelled || pending.length === 0) return;
      for (const entry of pending) {
        try {
          await authedFetchRef.current(`/api/backend/tasks/${entry.taskId}`, { method: "DELETE" });
        } catch {
          // Best effort
        }
        await removePendingDelete(entry.taskId);
      }
      invalidateTasks();
      invalidateStats();
    })();
    return () => {
      cancelled = true;
    };
  }, [user, invalidateTasks, invalidateStats]);

  const actions = useMemo<TaskActions>(
    () => ({
      addTask,
      updateTask,
      updateTaskStatus,
      updateTasks,
      deleteTask,
      deleteTasks,
      archiveTask,
      restoreTask,
      importTasks,
      getFilteredTasksForExport,
      setFilterStatus,
      setFilterProject,
      setFilterAssignee,
      setShowArchived,
    }),
    [
      addTask,
      updateTask,
      updateTaskStatus,
      updateTasks,
      deleteTask,
      deleteTasks,
      archiveTask,
      restoreTask,
      importTasks,
      getFilteredTasksForExport,
    ]
  );

  const value = useMemo<TaskContextType>(
    () => ({
      tasks,
      isLoading,
      totalTaskCount,
      filterStatus,
      setFilterStatus,
      filterProject,
      setFilterProject,
      filterAssignee,
      setFilterAssignee,
      showArchived,
      setShowArchived,
      allTaskStats,
      addTask,
      updateTask,
      updateTaskStatus,
      updateTasks,
      reassignStatus,
      deleteTask,
      deleteTasks,
      archiveTask,
      restoreTask,
      importTasks,
      getFilteredTasksForExport,
    }),
    [
      tasks,
      isLoading,
      totalTaskCount,
      filterStatus,
      filterProject,
      filterAssignee,
      showArchived,
      allTaskStats,
      addTask,
      updateTask,
      updateTaskStatus,
      updateTasks,
      reassignStatus,
      deleteTask,
      deleteTasks,
      archiveTask,
      restoreTask,
      importTasks,
      getFilteredTasksForExport,
    ]
  );

  return (
    <TaskContext.Provider value={value}>
      <TaskActionsContext.Provider value={actions}>{children}</TaskActionsContext.Provider>
    </TaskContext.Provider>
  );
}

export const useTaskContext = () => {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error("useTaskContext must be used within a TaskProvider");
  }
  return context;
};

export const useTaskActions = () => {
  const context = useContext(TaskActionsContext);
  if (!context) {
    throw new Error("useTaskActions must be used within a TaskProvider");
  }
  return context;
};
