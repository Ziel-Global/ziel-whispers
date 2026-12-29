import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Calendar, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { parseISO } from "date-fns";
import { toSlug } from "@/lib/utils";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { PortalSectionCard } from "@/components/portal/PortalSectionCard";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { TaskTimerControl } from "@/components/task-timer/TaskTimerControl";
import { formatDate, formatNumber } from "@/lib/formatters";

export interface MyTasksKanbanWidgetProps {
  tasks: any[];
}

type StageKey = "todo" | "in_progress" | "review" | "done";

function classifyStage(tItem: any): StageKey {
  const category = tItem.workflow_statuses?.category || "todo";
  const statusName = (tItem.workflow_statuses?.name || "").toLowerCase();
  if (category === "done") return "done";
  if (category === "in_progress") {
    if (statusName.includes("review") || statusName.includes("qa") || statusName.includes("test")) {
      return "review";
    }
    return "in_progress";
  }
  return "todo";
}

export function MyTasksKanbanWidget({ tasks }: MyTasksKanbanWidgetProps) {
  const navigate = useNavigate();
  const { t } = useTranslation("dashboard");
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [selectedStage, setSelectedStage] = useState<string>("");

  const projectNames = useMemo(() => {
    const names = new Set<string>();
    tasks.forEach((item) => {
      const name = item.projects?.name;
      if (name) names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((item) => {
      if (selectedProject && (item.projects?.name || "") !== selectedProject) return false;
      if (selectedStage && classifyStage(item) !== selectedStage) return false;
      return true;
    });
  }, [tasks, selectedProject, selectedStage]);

  const columns = useMemo(() => {
    const buckets: Record<StageKey, any[]> = {
      todo: [],
      in_progress: [],
      review: [],
      done: [],
    };

    filteredTasks.forEach((tItem) => {
      buckets[classifyStage(tItem)].push(tItem);
    });

    const allCols: { key: StageKey; title: string; items: any[]; accent: string; hoverBorder: string }[] = [
      {
        key: "todo",
        title: t("employee.kanban.todo"),
        items: buckets.todo,
        accent: "border-b-[#74747d]",
        hoverBorder: "hover:border-[#74747d]",
      },
      {
        key: "in_progress",
        title: t("employee.kanban.inProgress"),
        items: buckets.in_progress,
        accent: "border-b-primary",
        hoverBorder: "hover:border-primary",
      },
      {
        key: "review",
        title: t("employee.kanban.review"),
        items: buckets.review,
        accent: "border-b-[#17171a] dark:border-b-white",
        hoverBorder: "hover:border-[#17171a] dark:hover:border-white",
      },
      {
        key: "done",
        title: t("employee.kanban.done"),
        items: selectedStage === "done" ? buckets.done : buckets.done.slice(0, 10),
        accent: "border-b-[#236a41]",
        hoverBorder: "hover:border-[#236a41]",
      },
    ];

    return selectedStage ? allCols.filter((c) => c.key === selectedStage) : allCols;
  }, [filteredTasks, selectedStage, t]);

  const isSingleStage = Boolean(selectedStage);
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <PortalSectionCard
      title={t("employee.kanban.title")}
      subtitle={t("employee.kanban.subtitle")}
      badge={
        <PortalStatusBadge tone="neutral">
          {t("employee.kanban.totalCount", { count: formatNumber(tasks.length) as any })}
        </PortalStatusBadge>
      }
    >
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-end gap-3 mb-3.5">
        <div className="flex flex-col gap-1 min-w-[160px] flex-1 sm:flex-none sm:w-[220px]">
          <label
            htmlFor="kanban-project-filter"
            className="text-[12px] font-medium text-[#17171a] dark:text-foreground"
          >
            Project
          </label>
          <select
            id="kanban-project-filter"
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
            className="h-[40px] rounded-[9px] border border-[#d9d9dd] dark:border-border bg-white dark:bg-background px-3 text-[13px] text-[#17171a] dark:text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <option value="">All projects</option>
            {projectNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[160px] flex-1 sm:flex-none sm:w-[200px]">
          <label
            htmlFor="kanban-stage-filter"
            className="text-[12px] font-medium text-[#17171a] dark:text-foreground"
          >
            Stage
          </label>
          <select
            id="kanban-stage-filter"
            value={selectedStage}
            onChange={(e) => setSelectedStage(e.target.value)}
            className="h-[40px] rounded-[9px] border border-[#d9d9dd] dark:border-border bg-white dark:bg-background px-3 text-[13px] text-[#17171a] dark:text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <option value="">All stages</option>
            <option value="todo">{t("employee.kanban.todo")}</option>
            <option value="in_progress">{t("employee.kanban.inProgress")}</option>
            <option value="review">{t("employee.kanban.review")}</option>
            <option value="done">{t("employee.kanban.done")}</option>
          </select>
        </div>

        <p className="ms-auto pb-2 text-[11px] text-[#66666d] tabular-nums">
          {formatNumber(filteredTasks.length)} of {formatNumber(tasks.length)} tasks
        </p>
      </div>

      {/* 4-Column Responsive Kanban (expands to multi-column grid when filtered to 1 stage) */}
      <div
        className={
          isSingleStage
            ? "grid grid-cols-1 gap-3"
            : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3"
        }
      >
        {columns.map((col) => (
          <div
            key={col.key}
            className={`min-w-0 rounded-[12px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/30 p-2.5 flex flex-col gap-2.5 ${
              isSingleStage ? "" : "h-[360px]"
            }`}
          >
            {/* Stage Column Header with colored accent underline */}
            <div
              className={`flex items-center justify-between gap-2 pt-0.5 pb-2 border-b-2 ${col.accent}`}
            >
              <span className="text-[13px] font-semibold text-[#17171a] dark:text-foreground truncate">
                {col.title}
              </span>
              <span className="min-w-[23px] px-1.5 py-0.5 rounded-[6px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[#66666d] text-center text-[11px] font-medium tabular-nums">
                {formatNumber(col.items.length)}
              </span>
            </div>

            {/* Cards List */}
            <div
              className={
                isSingleStage
                  ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
                  : "flex-1 overflow-y-auto space-y-2 pe-0.5 scrollbar-thin"
              }
            >
              {col.items.length === 0 ? (
                <div className="col-span-full py-6 text-center text-[12px] text-[#66666d]">
                  {t("employee.kanban.noTasks")}
                </div>
              ) : (
                col.items.map((task) => {
                  const projectSlug = toSlug(task.projects?.name || task.project_id);
                  const priorityKey = (task.priority || "normal").toLowerCase();
                  const isHigh = priorityKey === "high" || priorityKey === "urgent";
                  const isDone = col.key === "done";
                  const isOverdue = !isDone && task.due_date && task.due_date < todayIso;
                  const isDueToday = !isDone && task.due_date && task.due_date === todayIso;

                  return (
                    <div
                      key={task.id}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        navigate(`/projects/${projectSlug}?tab=tasks&taskId=${task.id}`)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          navigate(`/projects/${projectSlug}?tab=tasks&taskId=${task.id}`);
                        }
                      }}
                      className={`w-full text-start grid gap-1.5 p-[11px] rounded-[10px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[#17171a] dark:text-foreground transition-all cursor-pointer hover:shadow-[0_1px_3px_rgba(0,0,0,0.05)] ${col.hoverBorder}`}
                    >
                      <span className="text-[11px] text-[#66666d] truncate">
                        {task.projects?.name || t("employee.kanban.unassignedProject")}
                      </span>

                      <div className="flex items-start justify-between gap-1.5">
                        <TruncatedTitle
                          as="p"
                          text={task.title}
                          className="text-[13px] font-semibold leading-[1.38] text-[#17171a] dark:text-foreground line-clamp-2"
                        />
                        {task.is_flagged ? (
                          <AlertCircle className="h-3.5 w-3.5 text-[#a32f34] shrink-0 mt-0.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#66666d] shrink-0 mt-0.5 rtl-flip" />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1.5 flex-wrap mt-1 pt-2 border-t border-[#ebebeb] dark:border-border text-[10.5px]">
                        {task.due_date ? (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              isDone
                                ? "text-[#236a41]"
                                : isOverdue
                                ? "text-[#a32f34] font-medium"
                                : isDueToday
                                ? "text-primary font-medium"
                                : "text-[#66666d]"
                            }`}
                          >
                            <Calendar className="h-3 w-3 shrink-0" />
                            {formatDate(parseISO(task.due_date), "MMM d")}
                          </span>
                        ) : (
                          <span className="text-[#66666d]">—</span>
                        )}

                        <span
                          className={`rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium ${
                            isHigh
                              ? "bg-primary/10 text-primary"
                              : "bg-[#f9f9f8] dark:bg-muted text-[#66666d]"
                          }`}
                        >
                          {t(`employee.kanban.priorities.${priorityKey}`, {
                            defaultValue: task.priority || "normal",
                          })}
                        </span>
                      </div>

                      <TaskTimerControl
                        taskId={task.id}
                        taskTitle={task.title}
                        projectName={task.projects?.name}
                        estimatedHours={task.estimated_hours != null ? Number(task.estimated_hours) : null}
                        isAssignedOrCollaborator
                        isDoneStatus={isDone}
                        mode="modal-trigger"
                        triggerVariant="card"
                        className="pt-1.5 border-t border-[#ebebeb] dark:border-border"
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>
    </PortalSectionCard>
  );
}
