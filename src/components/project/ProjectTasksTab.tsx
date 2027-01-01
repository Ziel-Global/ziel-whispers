import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  ChevronRight,
  Flag,
  Info,
  List,
  Columns3,
  Search,
} from "lucide-react";
import { editButtonClass } from "@/components/ui/data-row";
import { cn, truncateWords, getInitials } from "@/lib/utils";
import {
  getDisplayWorkflowStatuses,
  getStatusColor,
  getStatusDisplay,
} from "@/lib/workflow";
import { PRIORITY_PILL_CLASS } from "@/lib/clientTaskBuckets";
import { AdminTasksPanel } from "@/components/project/AdminTasksPanel";
import { AdminKanbanPanel } from "@/components/project/AdminKanbanPanel";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import {
  AdminWorkFilters,
  DEFAULT_ADMIN_WORK_FILTERS,
  filterAdminWorkTasks,
  type AdminWorkFilterState,
} from "@/components/project/AdminWorkFilters";

export interface ProjectTasksTabProps {
  tasks: any[];
  sprints: any[];
  phases: any[];
  isAdmin: boolean;
  viewTaskData: any;
  setViewTaskData: (data: any) => void;
  PRIORITY_COLORS: Record<string, string>;
  taskStatusFilter: string;
  setTaskStatusFilter: (s: string) => void;
  workflowStatuses: any[];
  setBulkTaskOpen: (b: boolean) => void;
  setAddTaskOpen: (b: boolean) => void;
  setParentTaskOpen?: (b: boolean) => void;
  profile: any;
  selectedTaskIds: Set<string>;
  setSelectedTaskIds: (ids: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setBulkTaskDeleteOpen: (b: boolean) => void;
  criticalTaskIds: Set<string>;
  openEditTask: (t: any) => void;
  setDeleteTaskConfirmId: (id: string | null) => void;
  openInTimeline?: (taskId: string) => void;
  isClient: boolean;
  doneStatusIds: Set<string>;
  statusColor: (id: string | null) => string;
  taskFilters?: AdminWorkFilterState;
  setTaskFilters?: React.Dispatch<React.SetStateAction<AdminWorkFilterState>>;
}


function ClientTasksPanel({
  tasks,
  sprints,
  phases,
  workflowStatuses,
  setViewTaskData,
}: {
  tasks: any[];
  sprints: any[];
  phases: any[];
  workflowStatuses: any[];
  setViewTaskData: (data: any) => void;
}) {
  const { t: tr } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const [taskView, setTaskView] = useState<"list" | "kanban">("list");
  const [search, setSearch] = useState("");
  const [sprintFilter, setSprintFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [expandedParentIds, setExpandedParentIds] = useState<Set<string>>(new Set());

  const displayStatuses = useMemo(
    () => getDisplayWorkflowStatuses(workflowStatuses || []),
    [workflowStatuses]
  );

  const sprintName = (sprintId: string | null | undefined) => {
    if (!sprintId) return null;
    const s = (sprints || []).find((item: any) => item.id === sprintId);
    return s ? getLocalizedText(s.name, (s as any).translations, "name", language) || null : null;
  };

  const localizedStatusName = (statusId: string | null | undefined) => {
    if (!statusId) return getStatusDisplay(workflowStatuses || [], statusId ?? null).name;
    const st = (workflowStatuses || []).find((s: any) => s.id === statusId);
    return st
      ? getLocalizedText(st.name, (st as any).translations, "name", language).replace(/_/g, " ")
      : getStatusDisplay(workflowStatuses || [], statusId).name;
  };

  const matchesFilters = (t: any) => {
    if (statusFilter !== "all" && t.status_id !== statusFilter) return false;

    if (sprintFilter === "unassigned") {
      if (t.sprint_id) return false;
    } else if (sprintFilter !== "all") {
      if (t.sprint_id !== sprintFilter) return false;
    }

    const q = search.trim().toLowerCase();
    if (q) {
      const assignee = ((t as any).users?.full_name || "").toLowerCase();
      const sprint = (sprintName(t.sprint_id) || "").toLowerCase();
      const title = (t.title || "").toLowerCase();
      const localizedTitle = getLocalizedText(t.title, (t as any).translations, "title", language).toLowerCase();
      if (!title.includes(q) && !localizedTitle.includes(q) && !assignee.includes(q) && !sprint.includes(q)) return false;
    }
    return true;
  };

  const childrenByParent = useMemo(() => {
    const map = new Map<string, any[]>();
    (tasks || []).forEach((t: any) => {
      if (!t.parent_id) return;
      const list = map.get(t.parent_id) || [];
      list.push(t);
      map.set(t.parent_id, list);
    });
    return map;
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return (tasks || []).filter(matchesFilters);
  }, [tasks, workflowStatuses, search, sprintFilter, statusFilter, sprints]);

  const filteredIds = useMemo(() => new Set(filteredTasks.map((t: any) => t.id)), [filteredTasks]);

  const topLevelRows = useMemo(() => {
    return (tasks || []).filter((t: any) => {
      if (t.parent_id) return false;
      if (filteredIds.has(t.id)) return true;
      const kids = childrenByParent.get(t.id) || [];
      return kids.some((c) => filteredIds.has(c.id));
    });
  }, [tasks, filteredIds, childrenByParent]);

  // Auto-expand parents when search/filter matches a visible subtask
  useEffect(() => {
    const hasActiveFilter =
      search.trim() !== "" || sprintFilter !== "all" || statusFilter !== "all";
    if (!hasActiveFilter) return;
    setExpandedParentIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      childrenByParent.forEach((kids, parentId) => {
        if (kids.some((c) => filteredIds.has(c.id)) && !next.has(parentId)) {
          next.add(parentId);
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [search, sprintFilter, statusFilter, filteredIds, childrenByParent]);

  const listRows = useMemo(() => {
    const rows: { task: any; kind: "parent" | "subtask" | "standalone"; childCount: number }[] = [];
    for (const parent of topLevelRows) {
      const allKids = childrenByParent.get(parent.id) || [];
      const matchingKids = allKids.filter((c) => filteredIds.has(c.id));
      const kidsToShow = matchingKids.length > 0 ? matchingKids : allKids;
      if (allKids.length === 0) {
        rows.push({ task: parent, kind: "standalone", childCount: 0 });
        continue;
      }
      rows.push({ task: parent, kind: "parent", childCount: allKids.length });
      if (!expandedParentIds.has(parent.id)) continue;
      for (const child of kidsToShow) {
        rows.push({ task: child, kind: "subtask", childCount: 0 });
      }
    }
    return rows;
  }, [topLevelRows, childrenByParent, expandedParentIds, filteredIds]);

  const toggleExpand = (parentId: string) => {
    setExpandedParentIds((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  const sprintLabel =
    sprintFilter === "all"
      ? tr("tasks.allSprintsLower")
      : sprintFilter === "unassigned"
        ? tr("common.unassigned")
        : sprintName(sprintFilter) || tr("tasks.sprintFallback");

  const statusBadgeLabel =
    statusFilter === "all"
      ? tr("tasks.allStatuses")
      : localizedStatusName(statusFilter);


  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-3.5 flex-wrap">
        <h2 className="client-section-title mb-0">{tr("tasks.title")}</h2>
        <div className="flex items-center border border-[#DEDEE1] rounded-[9px] p-0.5 bg-white">
          <button
            type="button"
            onClick={() => setTaskView("list")}
            className={`h-7 px-2.5 rounded-[7px] text-[9.8px] font-semibold inline-flex items-center gap-1.5 ${taskView === "list" ? "bg-[#17171A] text-white" : "bg-transparent text-[#7B7B82]"
              }`}
          >
            <List className="h-3.5 w-3.5" />
            {tr("tasks.list")}
          </button>
          <button
            type="button"
            onClick={() => setTaskView("kanban")}
            className={`h-7 px-2.5 rounded-[7px] text-[9.8px] font-semibold inline-flex items-center gap-1.5 ${taskView === "kanban" ? "bg-[#17171A] text-white" : "bg-transparent text-[#7B7B82]"
              }`}
          >
            <Columns3 className="h-3.5 w-3.5" />
            {tr("tasks.kanban")}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2.5 flex-nowrap">
        <div className="h-[34px] flex-1 min-w-0 border border-[#DEDEE1] rounded-[9px] flex items-center gap-2 px-2.5 bg-white">
          <Search className="h-3.5 w-3.5 text-[#8B8B92] shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("filters.searchTasks")}
            className="border-0 outline-none w-full min-w-0 text-[10.5px] bg-transparent text-[#313136] placeholder:text-[#A0A0A6]"
          />
        </div>
        <Select value={sprintFilter} onValueChange={setSprintFilter}>
          <SelectTrigger className="h-[30px] w-[145px] shrink-0 rounded-lg border-[#DCDCE0] bg-white text-[10.5px] text-[#313136]">
            <SelectValue placeholder={tr("tasks.allSprints")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("tasks.allSprints")}</SelectItem>
            {(sprints || []).map((s: any) => (
              <SelectItem key={s.id} value={s.id}>
                {getLocalizedText(s.name, (s as any).translations, "name", language)}
              </SelectItem>
            ))}
            <SelectItem value="unassigned">{tr("common.unassigned")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-[30px] w-[145px] shrink-0 rounded-lg border-[#DCDCE0] bg-white text-[10.5px] text-[#313136]">
            <SelectValue placeholder={tr("common:all")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("tasks.allStatuses")}</SelectItem>
            {displayStatuses.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {getLocalizedText(s.name, (s as any).translations, "name", language).replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-3 text-[9px] text-[#8B8B92]">
        <span>
          <strong className="text-[#4B4B52] font-semibold">{formatNumber(listRows.length)}</strong>{" "}
          {tr("tasks.visibleTasksSuffix", { count: listRows.length })}
        </span>
        <span>•</span>
        <span>{sprintLabel}</span>
        <span>•</span>
        <span>{taskView === "kanban" ? tr("tasks.boardView") : tr("tasks.listView")}</span>
      </div>

      {taskView === "list" ? (
        <div className="client-table-card flex flex-col max-h-[min(560px,calc(100vh-280px))] overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-3.5 py-3 border-b border-[#E9E9EC] shrink-0 bg-[#FCFCFD]">
            <div>
              <div className="text-[10.5px] font-semibold text-[#17171A]">{tr("tasks.taskList")}</div>
              <div className="text-[8.5px] text-[#8F8F96] mt-0.5">
                {tr("tasks.visibleTask", { count: listRows.length }).replace(String(listRows.length), formatNumber(listRows.length))} · {sprintLabel}
              </div>
            </div>
            <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[8.5px] font-semibold bg-[#F2F2F4] text-[#5D5D64]">
              {statusBadgeLabel}
            </span>
          </div>

          {listRows.length === 0 ? (
            <div className="px-5 py-[38px] text-center text-[9.5px] text-[#96969D]">
              {tr("tasks.noTasksMatchCurrent")}
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              {/* Mobile / tablet: stacked cards — no horizontal scroll */}
              <div className="lg:hidden divide-y divide-[#EFEFF1]">
                {listRows.map(({ task: t, kind, childCount }) => {
                  const statusDisplay = getStatusDisplay(workflowStatuses || [], t.status_id);
                  const sprint = sprintName(t.sprint_id);
                  const assignee = (t as any).users?.full_name;
                  const expanded = expandedParentIds.has(t.id);
                  return (
                    <div
                      key={t.id}
                      className={cn(
                        "p-3.5 space-y-3",
                        kind === "parent" && "bg-primary/10",
                        kind === "subtask" && "bg-muted ps-8"
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        {kind === "parent" ? (
                          <button
                            type="button"
                            onClick={() => toggleExpand(t.id)}
                            className="w-7 h-7 rounded-lg bg-white border border-[#E2E2E6] text-[#66666D] flex items-center justify-center flex-none mt-0.5"
                            aria-expanded={expanded}
                            aria-label={expanded ? tr("tasks.collapseSubtasks") : tr("tasks.expandSubtasks")}
                          >
                            <ChevronRight
                              className={cn(
                                "h-[13px] w-[13px] transition-transform duration-150 rtl-flip",
                                expanded && "rotate-90"
                              )}
                            />
                          </button>
                        ) : (
                          <div className="w-7 h-7 rounded-lg bg-[#F3F3F5] text-[#66666D] flex items-center justify-center flex-none mt-0.5">
                            <List className="h-[13px] w-[13px]" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[10.5px] font-semibold text-[#202024] leading-[1.45] break-words">
                            {getLocalizedText(t.title, (t as any).translations, "title", language)}
                            {kind === "parent" ? (
                              <>
                                <span className="ms-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-primary/20 text-primary">
                                  {tr("tasks.parent")}
                                </span>
                                <span className="ms-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-[#F0F0F2] text-[#55555B] border border-[#E2E2E6]">
                                  {tr("common.subtaskCount", { count: childCount }).replace(String(childCount), formatNumber(childCount))}
                                </span>
                              </>
                            ) : null}
                            {kind === "subtask" ? (
                              <span className="ms-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-[#F0F0F2] text-[#55555B]">
                                {tr("tasks.sub")}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[8.3px] text-[#96969D] mt-0.5">
                            {sprint || tr("tasks.notLinkedToSprint")}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewTaskData(t)}
                          className="w-[30px] h-[30px] rounded-lg border border-[#E2E2E6] bg-white text-[#56565D] inline-flex items-center justify-center hover:border-[#BFC0C6] hover:bg-[#F7F7F8] flex-none"
                          title={tr("tasks.viewTaskDetails")}
                          aria-label={tr("tasks.viewTaskDetails")}
                        >
                          <Info className="h-[13px] w-[13px]" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 ps-9">
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colAssignee")}</div>
                          <div className="text-[9.5px] text-[#4C4C53]">
                            {kind === "parent" ? (
                              <span className="text-[#A0A0A6]">—</span>
                            ) : assignee ? (
                              assignee
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("common.unassigned")}</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colPriority")}</div>
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold capitalize ${PRIORITY_PILL_CLASS[t.priority] || "bg-[#F0F0F2] text-[#55555B]"
                              }`}
                          >
                            {t.priority ? tr(`common:priorities.${t.priority}`, { defaultValue: String(t.priority) }) : "—"}
                          </span>
                        </div>
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colStatus")}</div>
                          <Badge className={`text-[8.5px] font-semibold ${getStatusColor(workflowStatuses || [], t.status_id)}`}>
                            {localizedStatusName(t.status_id)}
                          </Badge>
                        </div>
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colEstimate")}</div>
                          <div className="text-[9.5px] text-[#4C4C53]">
                            {t.estimated_hours != null ? (
                              formatHours(Number(t.estimated_hours), Number(t.estimated_hours) % 1 === 0 ? 0 : 1)
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("tasks.notEstimated")}</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colDueDate")}</div>
                          <div className="text-[9.5px] text-[#4C4C53]">
                            {t.due_date ? (
                              formatDate(new Date(t.due_date + "T00:00:00"), "MMM d")
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("tasks.noDueDate")}</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[8px] uppercase tracking-[0.05em] text-[#A0A0A6] mb-0.5">{tr("tasks.colSignal")}</div>
                          {t.is_flagged ? (
                            <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold bg-[#FDE9E9] text-[#B93F3F]">
                              {tr("tasks.flagged")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold bg-[#F2F2F4] text-[#5D5D64]">
                              {tr("tasks.normal")}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block">
                <table className="w-full border-collapse table-fixed">
                  <thead className="sticky top-0 z-[1]">
                    <tr className="bg-[#F8F8FA] border-b border-[#E2E2E5]">
                      <th className="w-[28%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colTask")}
                      </th>
                      <th className="w-[14%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colAssignee")}
                      </th>
                      <th className="w-[10%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colPriority")}
                      </th>
                      <th className="w-[12%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colStatus")}
                      </th>
                      <th className="w-[9%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colEstimate")}
                      </th>
                      <th className="w-[9%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colDueDate")}
                      </th>
                      <th className="w-[10%] px-3 py-[11px] text-start text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colSignal")}
                      </th>
                      <th className="w-[8%] px-3 py-[11px] text-center text-[8px] font-bold uppercase tracking-[0.065em] text-[#777780]">
                        {tr("tasks.colView")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listRows.map(({ task: t, kind, childCount }) => {
                      const statusDisplay = getStatusDisplay(workflowStatuses || [], t.status_id);
                      const sprint = sprintName(t.sprint_id);
                      const assignee = (t as any).users?.full_name;
                      const expanded = expandedParentIds.has(t.id);
                      return (
                        <tr
                          key={t.id}
                          className={cn(
                            "border-b border-[#EFEFF1] last:border-0 hover:bg-[#FAFAFB]",
                            kind === "parent" && "bg-primary/10 hover:bg-primary/15",
                            kind === "subtask" && "bg-muted/80"
                          )}
                        >
                          <td className="px-3 py-[13px] align-middle">
                            <div
                              className={cn(
                                "flex items-start gap-2.5 min-w-0",
                                kind === "subtask" && "ps-6"
                              )}
                            >
                              {kind === "parent" ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(t.id)}
                                  className="w-7 h-7 rounded-lg bg-white border border-[#E2E2E6] text-[#66666D] flex items-center justify-center flex-none mt-0.5"
                                  aria-expanded={expanded}
                                  aria-label={expanded ? tr("tasks.collapseSubtasks") : tr("tasks.expandSubtasks")}
                                >
                                  <ChevronRight
                                    className={cn(
                                      "h-[13px] w-[13px] transition-transform duration-150 rtl-flip",
                                      expanded && "rotate-90"
                                    )}
                                  />
                                </button>
                              ) : (
                                <div className="w-7 h-7 rounded-lg bg-[#F3F3F5] text-[#66666D] flex items-center justify-center flex-none mt-0.5">
                                  <List className="h-[13px] w-[13px]" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-[10.5px] font-semibold text-[#202024] leading-[1.45] break-words whitespace-normal">
                                  {getLocalizedText(t.title, (t as any).translations, "title", language)}
                                  {kind === "parent" ? (
                                    <>
                                      <span className="ms-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-primary/20 text-primary">
                                        {tr("tasks.parent")}
                                      </span>
                                      <span className="ms-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-[#F0F0F2] text-[#55555B] border border-[#E2E2E6]">
                                        {tr("common.subtaskCount", { count: childCount }).replace(String(childCount), formatNumber(childCount))}
                                      </span>
                                    </>
                                  ) : null}
                                  {kind === "subtask" ? (
                                    <span className="ms-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[8px] font-semibold bg-[#F0F0F2] text-[#55555B]">
                                      {tr("tasks.sub")}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[8.3px] text-[#96969D] mt-0.5 truncate">
                                  {sprint || tr("tasks.notLinkedToSprint")}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-[13px] align-middle text-[9.5px] text-[#4C4C53]">
                            {kind === "parent" ? (
                              <span className="text-[#A0A0A6]">—</span>
                            ) : assignee ? (
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-5 h-5 rounded-full bg-[#EEF1F5] text-[#5E6470] text-[7px] font-bold flex items-center justify-center flex-none">
                                  {getInitials(assignee)}
                                </span>
                                <span className="truncate">{assignee}</span>
                              </div>
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("common.unassigned")}</span>
                            )}
                          </td>
                          <td className="px-3 py-[13px] align-middle">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold capitalize ${PRIORITY_PILL_CLASS[t.priority] || "bg-[#F0F0F2] text-[#55555B]"
                                }`}
                            >
                              {t.priority ? tr(`common:priorities.${t.priority}`, { defaultValue: String(t.priority) }) : "—"}
                            </span>
                          </td>
                          <td className="px-3 py-[13px] align-middle">
                            <Badge className={`text-[8.5px] font-semibold ${getStatusColor(workflowStatuses || [], t.status_id)}`}>
                              {localizedStatusName(t.status_id)}
                            </Badge>
                          </td>
                          <td className="px-3 py-[13px] align-middle text-[9.5px] text-[#4C4C53]">
                            {t.estimated_hours != null ? (
                              formatHours(Number(t.estimated_hours), Number(t.estimated_hours) % 1 === 0 ? 0 : 1)
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("tasks.notEstimated")}</span>
                            )}
                          </td>
                          <td className="px-3 py-[13px] align-middle text-[9.5px] text-[#4C4C53]">
                            {t.due_date ? (
                              formatDate(new Date(t.due_date + "T00:00:00"), "MMM d")
                            ) : (
                              <span className="text-[#A0A0A6]">{tr("tasks.noDueDate")}</span>
                            )}
                          </td>
                          <td className="px-3 py-[13px] align-middle">
                            {t.is_flagged ? (
                              <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold bg-[#FDE9E9] text-[#B93F3F]">
                                {tr("tasks.flagged")}
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold bg-[#F2F2F4] text-[#5D5D64]">
                                {tr("tasks.normal")}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-[13px] align-middle text-center">
                            <button
                              type="button"
                              onClick={() => setViewTaskData(t)}
                              className="w-[30px] h-[30px] rounded-lg border border-[#E2E2E6] bg-white text-[#56565D] inline-flex items-center justify-center hover:border-[#BFC0C6] hover:bg-[#F7F7F8] mx-auto"
                              title={tr("tasks.viewTaskDetails")}
                              aria-label={tr("tasks.viewTaskDetails")}
                            >
                              <Info className="h-[13px] w-[13px]" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <AdminKanbanPanel
          tasks={filteredTasks}
          sprints={sprints}
          phases={phases}
          workflowStatuses={workflowStatuses}
          isAdmin={false}
          setViewTaskData={setViewTaskData}
          showFilters={false}
          title={tr("kanban.title")}
        />
      )}
    </div>
  );
}

export function ProjectTasksTab({
  tasks,
  sprints,
  phases,
  isAdmin,
  viewTaskData,
  setViewTaskData,
  PRIORITY_COLORS,
  taskStatusFilter,
  setTaskStatusFilter,
  workflowStatuses,
  setBulkTaskOpen,
  setAddTaskOpen,
  setParentTaskOpen,
  profile,
  selectedTaskIds,
  setSelectedTaskIds,
  setBulkTaskDeleteOpen,
  criticalTaskIds,
  openEditTask,
  setDeleteTaskConfirmId,
  openInTimeline,
  isClient,
  doneStatusIds,
  statusColor,
  taskFilters,
  setTaskFilters,
}: ProjectTasksTabProps) {
  return (
    <>
      {isAdmin ? (
        <AdminTasksPanel
          tasks={tasks}
          sprints={sprints}
          phases={phases}
          workflowStatuses={workflowStatuses}
          setBulkTaskOpen={setBulkTaskOpen}
          setAddTaskOpen={setAddTaskOpen}
          setParentTaskOpen={setParentTaskOpen}
          profile={profile}
          selectedTaskIds={selectedTaskIds}
          setSelectedTaskIds={setSelectedTaskIds}
          setBulkTaskDeleteOpen={setBulkTaskDeleteOpen}
          criticalTaskIds={criticalTaskIds}
          openEditTask={openEditTask}
          setDeleteTaskConfirmId={setDeleteTaskConfirmId}
          setViewTaskData={setViewTaskData}
          doneStatusIds={doneStatusIds}
          openInTimeline={openInTimeline}
          filters={taskFilters}
          setFilters={setTaskFilters}
        />
      ) : isClient ? (
        <ClientTasksPanel
          tasks={tasks}
          sprints={sprints}
          phases={phases}
          workflowStatuses={workflowStatuses}
          setViewTaskData={setViewTaskData}
        />
      ) : (
        <AdminTasksPanel
          tasks={(tasks || []).filter(
            (t: any) => t.assigned_to === profile?.id || t.created_by === profile?.id
          )}
          sprints={sprints}
          phases={phases}
          workflowStatuses={workflowStatuses}
          setBulkTaskOpen={setBulkTaskOpen}
          setAddTaskOpen={setAddTaskOpen}
          setParentTaskOpen={setParentTaskOpen}
          profile={profile}
          selectedTaskIds={selectedTaskIds}
          setSelectedTaskIds={setSelectedTaskIds}
          setBulkTaskDeleteOpen={setBulkTaskDeleteOpen}
          criticalTaskIds={criticalTaskIds}
          openEditTask={openEditTask}
          setDeleteTaskConfirmId={setDeleteTaskConfirmId}
          setViewTaskData={setViewTaskData}
          doneStatusIds={doneStatusIds}
          openInTimeline={openInTimeline}
          isAdmin={false}
          filters={taskFilters}
          setFilters={setTaskFilters}
        />
      )}
    </>
  );
}
