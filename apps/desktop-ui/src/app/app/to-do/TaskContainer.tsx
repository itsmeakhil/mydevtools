"use client";

import { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback, lazy, Suspense } from "react";
import { Input } from "@/components/ui/input";
import TaskList from "@/app/app/to-do/TaskList";
import type { Task, TaskPriority } from "@/app/app/to-do/types/Task";
import { LazyBoundary } from "@/app/app/to-do/components/LazyBoundary";

const KanbanBoard = lazy(() => import("@/app/app/to-do/KanbanBoard"));
const ExportImportDialog = lazy(() => import("@/app/app/to-do/ExportImportDialog"));
const ManageStatusesDialog = lazy(() => import("@/app/app/to-do/ManageStatusesDialog"));
const TaskEditDialog = lazy(() => import("@/app/app/to-do/TaskEditDialog"));
const ProjectManagerDialog = lazy(() =>
  import("@/app/app/to-do/components/ProjectManagerDialog").then((m) => ({
    default: m.ProjectManagerDialog,
  }))
);
import { useTaskContext } from "@/app/app/to-do/context/TaskContext";
import { useProjectContext } from "@/app/app/to-do/context/ProjectContext";
import {
  LayoutGrid, List, Search, X, Plus, Folder, Archive, ArchiveRestore, Palette, MoreHorizontal, Keyboard, Bookmark,
} from "lucide-react";
import { usePaletteActions, type PaletteActionGroup } from "@/lib/palette-actions";
import { useTabStore } from "@/store/tab-store";
import {
  ToolSidebarFilterList,
  ToolSidebarLayout,
  type ToolSidebarFilterItem,
} from "@/components/tools/tool-sidebar";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStatuses } from "./hooks/useStatuses";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/components/hooks/use-mobile";
import { useTranslations } from "use-intl";
import { OpenTaskContext } from "./context/OpenTask";
import { PropertyPicker, type PickerKind } from "./components/PropertyPicker";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { BulkBar } from "./components/BulkBar";
import { QuickCreate } from "./components/QuickCreate";
import { FilterChips, FilterMenu, type Chip } from "./components/FilterBar";
import { PRESET_TAGS, PRIORITY_CONFIG } from "./config/constants";
import {
  NO_FILTERS,
  filterTasks,
  groupByStatus,
  knownTags,
  parseViews,
  sameView,
  type SavedView,
  type TaskFilters,
  type ViewState,
} from "./utils/taskView";

type ViewMode = "list" | "kanban";
const VIEW_KEY = "tasks-view";
const VIEWS_KEY = "tasks-saved-views";

const readPref = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writePref = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode / quota: the choice just isn't remembered.
  }
};

/** Anything modal open (dialog, menu, picker): list shortcuts stand down. */
const overlayOpen = () =>
  !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');

export const TaskContainer = () => {
  const tPage = useTranslations("Tasks.page");
  const tFilters = useTranslations("Tasks.filters");
  const tManage = useTranslations("Tasks.manageStatuses");
  const tDrawer = useTranslations("Tasks.mobileDrawer");
  const tStatus = useTranslations("Tasks.status");
  const tPalette = useTranslations("Tasks.palette");
  const tPriorities = useTranslations("Tasks.priorities");
  const tShort = useTranslations("Tasks.shortcuts");
  const tNav = useTranslations("Navigation");
  const { statuses } = useStatuses();
  const isMobile = useIsMobile();

  const [viewMode, setViewModeState] = useState<ViewMode>(() =>
    readPref(VIEW_KEY) === "kanban" ? "kanban" : "list"
  );
  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    writePref(VIEW_KEY, mode);
  }, []);
  // The board needs room: phones always get the list (not remembered).
  const view: ViewMode = isMobile ? "list" : viewMode;

  const {
    tasks,
    isLoading,
    filterStatus,
    setFilterStatus,
    allTaskStats,
    addTask,
    updateTask,
    updateTaskStatus,
    updateTasks,
    deleteTask,
    deleteTasks,
    filterProject,
    setFilterProject,
    showArchived,
    setShowArchived,
  } = useTaskContext();
  const { projects } = useProjectContext();

  // ----- Filters -----
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState<TaskPriority | "all">("all");
  const [tag, setTag] = useState("all");
  const filters: TaskFilters = useMemo(
    () => ({ status: filterStatus, priority, tag, search }),
    [filterStatus, priority, tag, search]
  );
  const setFilters = useCallback(
    (next: Partial<TaskFilters>) => {
      if (next.status !== undefined) setFilterStatus(next.status);
      if (next.priority !== undefined) setPriority(next.priority);
      if (next.tag !== undefined) setTag(next.tag);
      if (next.search !== undefined) setSearch(next.search);
    },
    [setFilterStatus]
  );
  const clearAllFilters = useCallback(() => {
    setFilters(NO_FILTERS);
    setFilterProject("all");
    setShowArchived(false);
  }, [setFilters, setFilterProject, setShowArchived]);

  const visibleTasks = useMemo(
    () =>
      filterTasks(
        tasks.filter((task) => (showArchived ? task.archived === true : !task.archived)),
        // Board columns are the statuses, so it ignores the status filter.
        view === "kanban" ? { ...filters, status: "all" } : filters
      ),
    [tasks, showArchived, filters, view]
  );
  const groups = useMemo(() => groupByStatus(visibleTasks, statuses), [visibleTasks, statuses]);
  const order = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const labels = useMemo(() => knownTags(tasks, PRESET_TAGS), [tasks]);

  // ----- Saved views -----
  const [views, setViews] = useState<SavedView[]>(() => parseViews(readPref(VIEWS_KEY)));
  const storeViews = (next: SavedView[]) => {
    setViews(next);
    writePref(VIEWS_KEY, JSON.stringify(next));
  };
  const current: ViewState = { filters, projectId: filterProject, archived: showArchived, view: viewMode };
  const activeView = views.find((v) => sameView(v, current)) ?? null;
  const applyView = useCallback(
    (v: SavedView) => {
      setFilters(v.filters);
      setFilterProject(v.projectId);
      setShowArchived(v.archived);
      setViewMode(v.view);
    },
    [setFilters, setFilterProject, setShowArchived, setViewMode]
  );
  const saveView = (name: string) =>
    storeViews([...views, { id: `v${Date.now()}`, name, ...current, filters: { ...filters, search: search.trim() } }]);
  const deleteView = () => activeView && storeViews(views.filter((v) => v.id !== activeView.id));

  // ----- Focus, selection, panels -----
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);
  const focused = focusedId && order.some((t) => t.id === focusedId) ? focusedId : null;
  const selectedTasks = useMemo(() => order.filter((t) => selected.has(t.id)), [order, selected]);

  const [openedTask, setOpenedTask] = useState<Task | null>(null);
  const [picker, setPicker] = useState<{ kind: PickerKind; targets: Task[] } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [quickCreate, setQuickCreate] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [isManageStatusesOpen, setIsManageStatusesOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState<{ status: string | null; text: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Snapshot on open: a refetch while the panel is open must not reset edits in it.
  const openTask = useCallback(
    (id: string) => {
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      setFocusedId(id);
      setOpenedTask(task);
    },
    [tasks]
  );

  const toggleSelect = useCallback(
    (id: string, range: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev);
        const anchor = anchorRef.current;
        if (range && anchor) {
          const a = order.findIndex((t) => t.id === anchor);
          const b = order.findIndex((t) => t.id === id);
          if (a >= 0 && b >= 0) {
            for (const t of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(t.id);
            return next;
          }
        }
        if (next.has(id)) next.delete(id);
        else next.add(id);
        anchorRef.current = id;
        return next;
      });
    },
    [order]
  );
  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const openAddTask = useCallback((statusId?: string, text = "") => {
    setCreateDraft({ status: statusId ?? null, text });
  }, []);

  // Template for the create dialog: the selected project, the group's status,
  // and whatever was already typed into quick create.
  const blankTask = useMemo<Task>(
    () => ({
      id: "",
      text: createDraft?.text ?? "",
      status: createDraft?.status ?? (filterStatus !== "all" ? filterStatus : "not-started"),
      statusOrder: 0,
      createdAt: "",
      created_by: "",
      tags: [],
      subTasks: [],
      priority: priority !== "all" ? priority : undefined,
      projectId: filterProject !== "all" ? filterProject : undefined,
    }),
    [createDraft, filterProject, filterStatus, priority]
  );

  const handleCreateTask = useCallback(
    async (updates: Partial<Task>) => {
      const { text = "", projectId, ...rest } = updates;
      await addTask(text, projectId, rest);
    },
    [addTask]
  );

  const quickAdd = useCallback(
    async (text: string) => {
      const created = await addTask(text, filterProject !== "all" ? filterProject : undefined, {
        status: filterStatus !== "all" ? filterStatus : "not-started",
        ...(priority !== "all" ? { priority } : {}),
        ...(tag !== "all" ? { tags: labels.filter((l) => l.name === tag).map((l) => ({ id: `${Date.now()}`, ...l })) } : {}),
      });
      if (created) setFocusedId(created.id);
    },
    [addTask, filterProject, filterStatus, priority, tag, labels]
  );

  const targets = useCallback((): Task[] => {
    if (selectedTasks.length > 0) return selectedTasks;
    const task = order.find((t) => t.id === focused);
    return task ? [task] : [];
  }, [selectedTasks, order, focused]);

  const pick = useCallback(
    (kind: PickerKind) => {
      const list = targets();
      if (list.length > 0) setPicker({ kind, targets: list });
    },
    [targets]
  );

  const archiveSelected = () => {
    void updateTasks(
      selectedTasks.map((t) => t.id),
      (t) => ({ archived: !t.archived })
    );
    clearSelection();
  };
  const deleteSelected = () => {
    void deleteTasks(selectedTasks.map((t) => t.id));
    setConfirmDelete(false);
    clearSelection();
  };

  // ----- Keyboard -----
  const toolActive = useTabStore((s) => s.activeTabPath === "/app/to-do");
  // Latest state for the one keydown listener below.
  const keys = useRef({ order, focused, view, search, selected, isMobile, toolActive });
  const actions = useRef({ openTask, toggleSelect, clearSelection, pick, openAddTask, deleteTask });
  useLayoutEffect(() => {
    keys.current = { order, focused, view, search, selected, isMobile, toolActive };
    actions.current = { openTask, toggleSelect, clearSelection, pick, openAddTask, deleteTask };
  });

  useEffect(() => {
    const move = (delta: number) => {
      const { order, focused } = keys.current;
      if (order.length === 0) return;
      const i = order.findIndex((t) => t.id === focused);
      const next = i < 0 ? (delta > 0 ? 0 : order.length - 1) : Math.min(order.length - 1, Math.max(0, i + delta));
      const id = order[next].id;
      setFocusedId(id);
      requestAnimationFrame(() =>
        document.querySelector(`[data-task-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" })
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // `key` is undefined for IME composition / autofill events.
      if (!e.key) return;
      const k = keys.current;
      const a = actions.current;
      // Inactive tool tabs stay mounted under display:none.
      if (!k.toolActive || !searchInputRef.current || searchInputRef.current.offsetParent === null) return;
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || el?.isContentEditable;

      if (el === searchInputRef.current && (e.key === "Escape" || e.key === "ArrowDown")) {
        if (e.key === "Escape") setSearch("");
        searchInputRef.current?.blur();
        if (e.key === "ArrowDown") move(1);
        e.preventDefault();
        return;
      }
      if (typing || overlayOpen()) return;

      const mod = e.metaKey || e.ctrlKey;
      const list = k.view === "list" && !k.isMobile;
      const handled = () => e.preventDefault();

      if (e.key === "/") return handled(), searchInputRef.current?.focus();
      if (e.key === "?") return handled(), setShortcutsOpen(true);
      if (e.key === "Escape") {
        if (k.selected.size > 0) return a.clearSelection();
        if (k.search) return setSearch("");
        return setFocusedId(null);
      }
      if (mod && e.key.toLowerCase() === "a" && list) {
        handled();
        return setSelected(new Set(k.order.map((t) => t.id)));
      }
      if (mod && (e.key === "Backspace" || e.key === "Delete")) {
        handled();
        if (k.selected.size > 0) return setConfirmDelete(true);
        if (k.focused) return void a.deleteTask(k.focused);
        return;
      }
      if (mod || e.altKey || k.isMobile) return;

      switch (e.key.toLowerCase()) {
        case "j":
        case "arrowdown":
          if (list) return handled(), move(1);
          return;
        case "k":
        case "arrowup":
          if (list) return handled(), move(-1);
          return;
        case "enter":
        case "o":
          if (k.focused) return handled(), a.openTask(k.focused);
          return;
        case "x":
          if (k.focused) return handled(), a.toggleSelect(k.focused, e.shiftKey);
          return;
        case "s":
          return handled(), a.pick("status");
        case "p":
          return handled(), a.pick("priority");
        case "d":
          return handled(), a.pick("due");
        case "l":
          return handled(), a.pick("labels");
        case "c":
          handled();
          if (list) return setQuickCreate(true);
          return a.openAddTask();
        case "n":
          return handled(), a.openAddTask();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // ----- ⌘K palette (while Tasks is in front) -----
  const paletteGroup = useMemo((): PaletteActionGroup | null => {
    if (!toolActive) return null;
    return {
      heading: tNav("toDo"),
      actions: [
        { id: "tasks-new", title: tDrawer("addTaskSrOnly"), hint: "C", Icon: Plus, run: () => openAddTask() },
        { id: "tasks-clear", title: tPalette("clearFilters"), Icon: X, run: clearAllFilters },
        viewMode === "list"
          ? { id: "tasks-board", title: tPalette("boardView"), Icon: LayoutGrid, run: () => setViewMode("kanban") }
          : { id: "tasks-list", title: tPalette("listView"), Icon: List, run: () => setViewMode("list") },
        {
          id: "tasks-archived",
          title: showArchived ? tFilters("hideArchived") : tFilters("showArchived"),
          Icon: showArchived ? ArchiveRestore : Archive,
          run: () => setShowArchived(!showArchived),
        },
        { id: "tasks-shortcuts", title: tShort("title"), hint: "?", Icon: Keyboard, run: () => setShortcutsOpen(true) },
        ...views.map((v) => ({
          id: `tasks-view-${v.id}`,
          title: v.name,
          keywords: [tFilters("viewsHeading")],
          Icon: Bookmark,
          run: () => applyView(v),
        })),
        ...statuses.map((cfg) => ({
          id: `tasks-status-${cfg.id}`,
          title: tFilters("filterByStatusAria", { status: cfg.label }),
          Icon: cfg.icon,
          run: () => {
            setViewMode("list");
            setFilterStatus(cfg.id);
          },
        })),
        ...projects.map((p) => ({
          id: `tasks-project-${p.id}`,
          title: tFilters("filterByStatusAria", { status: p.name }),
          keywords: [tFilters("projectsHeading")],
          Icon: Folder,
          run: () => setFilterProject(p.id),
        })),
      ],
    };
  }, [toolActive, tNav, tPalette, tFilters, tDrawer, tShort, openAddTask, clearAllFilters, viewMode, setViewMode,
      showArchived, setShowArchived, views, applyView, statuses, setFilterStatus, projects, setFilterProject]);
  usePaletteActions("tasks", paletteGroup);

  // ----- Chips -----
  const activeProject = projects.find((p) => p.id === filterProject);
  const statusLabel = statuses.find((s) => s.id === filterStatus);
  const chips: Chip[] = [
    ...(view === "list" && filterStatus !== "all"
      ? [{ id: "status", label: statusLabel?.label ?? filterStatus, icon: statusLabel?.icon, onRemove: () => setFilterStatus("all") }]
      : []),
    ...(priority !== "all"
      ? [{ id: "priority", label: tPriorities(priority), icon: PRIORITY_CONFIG[priority].icon, onRemove: () => setPriority("all") }]
      : []),
    ...(tag !== "all"
      ? [{ id: "tag", label: tag, dot: labels.find((l) => l.name === tag)?.color ?? "bg-muted-foreground", onRemove: () => setTag("all") }]
      : []),
    ...(activeProject
      ? [{ id: "project", label: activeProject.name, dot: activeProject.color, onRemove: () => setFilterProject("all") }]
      : []),
    ...(search.trim() ? [{ id: "search", label: `“${search.trim()}”`, icon: Search, onRemove: () => setSearch("") }] : []),
    ...(showArchived ? [{ id: "archived", label: tFilters("archived"), icon: Archive, onRemove: () => setShowArchived(false) }] : []),
  ];
  const hasFilters = chips.length > 0;

  const liveStatsMessage = useMemo(() => {
    const { total, completed, ongoing, notStarted } = allTaskStats;
    return [
      `${tFilters("total")}: ${total}`,
      `${tStatus("not-started.label")}: ${notStarted}`,
      `${tStatus("ongoing.label")}: ${ongoing}`,
      `${tStatus("completed.label")}: ${completed}`,
    ].join(", ");
  }, [allTaskStats, tFilters, tStatus]);
  const completionRate = allTaskStats.total > 0 ? Math.round((allTaskStats.completed / allTaskStats.total) * 100) : 0;

  const projectFilters: ToolSidebarFilterItem[] = [
    { id: "all", label: tFilters("allProjects") },
    ...projects.map((project) => ({ id: project.id, label: project.name, dot: project.color })),
  ];
  const viewItems: ToolSidebarFilterItem[] = views.map((v) => ({ id: v.id, label: v.name, icon: Bookmark }));

  const searchBox = (
    <div className="relative flex-1">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={searchInputRef}
        type="text"
        placeholder={tFilters("searchPlaceholder")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={cn("w-full pl-9 pr-9 text-sm", isMobile ? "h-10 rounded-lg border-transparent bg-muted/50" : "h-9")}
        aria-label={tFilters("searchAria")}
      />
      {search && (
        <Button
          variant="ghost"
          size="sm"
          className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 p-0"
          onClick={() => setSearch("")}
          aria-label={tFilters("clearSearchAria")}
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );

  const filterChips = (
    <FilterChips
      chips={chips}
      onClear={clearAllFilters}
      activeViewName={activeView?.name ?? null}
      onSaveView={saveView}
      onDeleteView={deleteView}
    />
  );

  return (
    <OpenTaskContext.Provider value={openTask}>
    <ToolSidebarLayout
      toolId="to-do"
      icon={Folder}
      title={tPage("myTasksTitle")}
      glass
      sidebar={
        <div className="flex min-h-0 flex-1 flex-col">
          <ToolSidebarFilterList
            items={projectFilters}
            value={filterProject}
            onChange={setFilterProject}
            heading={tFilters("projectsHeading")}
          />
          <div className="px-2 pb-2">
            <LazyBoundary fallback={null}>
              <Suspense fallback={null}>
                <ProjectManagerDialog />
              </Suspense>
            </LazyBoundary>
          </div>
          {viewItems.length > 0 && (
            <ToolSidebarFilterList
              items={viewItems}
              value={activeView?.id ?? ""}
              onChange={(id) => {
                const v = views.find((x) => x.id === id);
                if (v) applyView(v);
              }}
              heading={tFilters("viewsHeading")}
            />
          )}
        </div>
      }
    >
    {/* `todo-app` scopes the Tasks CSS (status dots, tokens). The tab registry
        mounts page.tsx without layout.tsx, so the wrapper there never applies. */}
    <div className="todo-app h-full min-h-0 w-full flex flex-col overflow-hidden relative mobile-nav-offset paper-grain">
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatsMessage}
      </div>

      {isMobile ? (
        <div
          className="glass-bar sticky top-0 z-50 border-b border-border pb-2"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }}
        >
          <div className="flex items-center gap-2 px-4 py-2">{searchBox}</div>
          <div className="px-4 mt-1 mb-2">
            <h1 className="text-2xl font-semibold tracking-[-0.01em] text-foreground">{tPage("myTasksTitle")}</h1>
            <p className="text-[13px] tabular-nums text-muted-foreground mt-0.5">
              {tPage("statsLine", { total: allTaskStats.total, percent: completionRate })}
            </p>
          </div>
          <div className="flex items-center gap-2 px-4 overflow-x-auto pb-2 scrollbar-hide">
            {[{ id: "all", label: tFilters("all") }, ...statuses].map((s) => (
              <Button
                key={s.id}
                variant={filterStatus === s.id ? "default" : "outline"}
                size="sm"
                onClick={() => setFilterStatus(s.id)}
                className="h-8 flex-shrink-0 whitespace-nowrap rounded-full px-4 text-xs font-medium"
              >
                {s.label}
              </Button>
            ))}
          </div>
          {hasFilters && <div className="px-4 pb-1">{filterChips}</div>}
        </div>
      ) : null}

      <div className={cn(
        "flex flex-col flex-1 overflow-hidden",
        isMobile ? "px-0 pb-20" : "gap-3 px-2 md:px-4 lg:px-6 py-2 md:py-4"
      )}>
        {!isMobile && (
          <div className="glass-card space-y-2 rounded-xl p-3 text-card-foreground">
            <div className="flex items-center gap-2">
              {searchBox}
              <FilterMenu
                filters={filters}
                onFilters={setFilters}
                statuses={statuses}
                showStatus={view === "list"}
                labels={labels}
                projects={projects}
                projectId={filterProject}
                onProject={setFilterProject}
              />
              <ToggleGroup
                type="single"
                value={viewMode}
                onValueChange={(value) => value && setViewMode(value as ViewMode)}
                className="rounded-lg bg-foreground/[0.05] p-0.5"
              >
                <ToggleGroupItem
                  value="list"
                  aria-label={tFilters("list")}
                  size="sm"
                  className="h-8 px-2.5 data-[state=on]:bg-card data-[state=on]:shadow-elev-1"
                >
                  <List className="h-3.5 w-3.5" />
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="kanban"
                  aria-label={tFilters("kanban")}
                  size="sm"
                  className="h-8 px-2.5 data-[state=on]:bg-card data-[state=on]:shadow-elev-1"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </ToggleGroupItem>
              </ToggleGroup>
              <Button size="sm" onClick={() => (view === "list" ? setQuickCreate(true) : openAddTask())} className="h-9 gap-2 px-3">
                <Plus className="h-3.5 w-3.5" />
                <span className="text-xs font-medium">{tDrawer("addTaskSrOnly")}</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-9" aria-label={tFilters("more")}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onSelect={() => setShowArchived(!showArchived)}>
                    {showArchived ? <ArchiveRestore className="mr-2 h-4 w-4" /> : <Archive className="mr-2 h-4 w-4" />}
                    {showArchived ? tFilters("hideArchived") : tFilters("showArchived")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setIsManageStatusesOpen(true)}>
                    <Palette className="mr-2 h-4 w-4" />
                    {tManage("manageButton")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setIsExportDialogOpen(true)}>
                    <Folder className="mr-2 h-4 w-4" />
                    {tFilters("export")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
                    <Keyboard className="mr-2 h-4 w-4" />
                    {tShort("title")}
                    <DropdownMenuShortcut>?</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {hasFilters ? (
              filterChips
            ) : (
              <p className="hidden text-[11px] text-muted-foreground lg:block">{tFilters("shortcutsHint")}</p>
            )}
          </div>
        )}

        {/* Task View */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {view === "kanban" ? (
            /* No board card: the columns are the glass cards, straight on the pane */
            <div className="flex flex-1 min-h-0 flex-col overflow-y-auto">
              <LazyBoundary>
                <Suspense
                  fallback={
                    <div className="flex items-center justify-center py-12">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
                    </div>
                  }
                >
                  <KanbanBoard
                    tasks={visibleTasks}
                    isLoading={isLoading}
                    onUpdateStatus={updateTaskStatus}
                    onUpdateTask={updateTask}
                    onDeleteTask={deleteTask}
                  />
                </Suspense>
              </LazyBoundary>
            </div>
          ) : (
            <div
              className={cn(
                "flex-1 overflow-y-auto",
                isMobile ? "px-4 pt-2" : "glass-card rounded-xl p-2 md:p-4 text-card-foreground"
              )}
            >
              <TaskList
                groups={groups}
                isLoading={isLoading}
                onUpdateStatus={updateTaskStatus}
                onUpdateTask={updateTask}
                onDeleteTask={deleteTask}
                onAddInStatus={openAddTask}
                focusedId={focused}
                selectedIds={selected}
                onToggleSelect={isMobile ? undefined : toggleSelect}
                onFocusRow={setFocusedId}
                filtered={hasFilters}
                header={
                  quickCreate ? (
                    <QuickCreate
                      onCreate={quickAdd}
                      onFullForm={(text) => {
                        setQuickCreate(false);
                        openAddTask(undefined, text);
                      }}
                      onClose={() => setQuickCreate(false)}
                    />
                  ) : null
                }
              />
            </div>
          )}
        </div>
      </div>

      <BulkBar
        count={selectedTasks.length}
        onPick={pick}
        onArchive={archiveSelected}
        onDelete={deleteSelected}
        onClear={clearSelection}
        confirmDelete={confirmDelete}
        onConfirmDeleteChange={setConfirmDelete}
      />

      {/* Floating Action Button (FAB) - Mobile Only */}
      <div className="md:hidden">
        <Button
          size="icon"
          onClick={() => openAddTask()}
          className="fab fab-pulse h-14 w-14 bg-primary hover:bg-primary/90 text-primary-foreground transition-transform active:scale-95"
        >
          <Plus className="h-6 w-6" />
          <span className="sr-only">{tDrawer("addTaskSrOnly")}</span>
        </Button>
      </div>

      <PropertyPicker kind={picker?.kind ?? null} targets={picker?.targets ?? []} onClose={() => setPicker(null)} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      {createDraft && (
        <LazyBoundary fallback={null}>
          <Suspense fallback={null}>
            <TaskEditDialog
              task={blankTask}
              mode="create"
              open
              onOpenChange={(open) => !open && setCreateDraft(null)}
              onSave={handleCreateTask}
            />
          </Suspense>
        </LazyBoundary>
      )}

      {openedTask && (
        <LazyBoundary fallback={null}>
          <Suspense fallback={null}>
            <TaskEditDialog
              task={openedTask}
              open
              onOpenChange={(open) => !open && setOpenedTask(null)}
              onSave={(updates) => updateTask(openedTask.id, updates)}
            />
          </Suspense>
        </LazyBoundary>
      )}

      {isExportDialogOpen && (
        <LazyBoundary fallback={null}>
          <Suspense fallback={null}>
            <ExportImportDialog
              open={isExportDialogOpen}
              onOpenChange={setIsExportDialogOpen}
              tasks={tasks}
              projects={projects}
            />
          </Suspense>
        </LazyBoundary>
      )}

      {isManageStatusesOpen && (
        <LazyBoundary fallback={null}>
          <Suspense fallback={null}>
            <ManageStatusesDialog
              open={isManageStatusesOpen}
              onOpenChange={setIsManageStatusesOpen}
            />
          </Suspense>
        </LazyBoundary>
      )}
    </div>
    </ToolSidebarLayout>
    </OpenTaskContext.Provider>
  );
};
