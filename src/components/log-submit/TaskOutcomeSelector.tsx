import React from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle } from "lucide-react";
import { getStatusColor, getStatusDisplay, type WorkflowStatus } from "@/lib/workflow";
import type { EmployeeProjectTask } from "@/hooks/useEmployeeProjectTasks";
import { formatHours } from "@/lib/formatters";

const PRIORITY_COLORS: Record<string, string> = {
  low: "bg-slate-100 text-slate-700",
  medium: "bg-blue-100 text-blue-700",
  high: "bg-amber-100 text-amber-800",
  urgent: "bg-red-100 text-red-700",
};

export interface TaskOutcomeSelectorProps {
  tasks: EmployeeProjectTask[];
  loadingTasks?: boolean;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string | null) => void;
  selectedTask: EmployeeProjectTask | null;
  workflowStatuses: WorkflowStatus[];
  allowedTransitions: WorkflowStatus[];
  declareOutcome: boolean;
  onDeclareOutcomeChange: (checked: boolean) => void;
  selectedOutcomeStatusId: string;
  onOutcomeStatusChange: (statusId: string) => void;
  required?: boolean;
  checkboxId?: string;
}

/**
 * Reusable Task picker + "Change Task Status / Declare stage outcome" panel.
 * Supports both required (employee) and optional (admin) selection modes.
 */
export function TaskOutcomeSelector({
  tasks,
  loadingTasks = false,
  selectedTaskId,
  onSelectTask,
  selectedTask,
  workflowStatuses,
  allowedTransitions,
  declareOutcome,
  onDeclareOutcomeChange,
  selectedOutcomeStatusId,
  onOutcomeStatusChange,
  required = false,
  checkboxId = "declare-outcome-status",
}: TaskOutcomeSelectorProps) {
  const { t } = useTranslation(["logs", "common"]);
  const tPriority = (p: string) => t(`common:priorities.${p}`, { defaultValue: p });

  return (
    <div className="space-y-3">
      {/* Task list */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {required ? t("logs:submit.form.taskRequired") : t("logs:submit.form.taskOptional")}
          </span>
          {!required && selectedTaskId && (
            <button
              type="button"
              onClick={() => {
                onSelectTask(null);
                onDeclareOutcomeChange(false);
                onOutcomeStatusChange("");
              }}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              {t("logs:submit.form.clearSelection")}
            </button>
          )}
        </div>

        {loadingTasks ? (
          <div className="p-3 text-xs text-muted-foreground text-center border rounded-md bg-muted/20">
            {t("logs:submit.form.loadingTasks")}
          </div>
        ) : tasks.length === 0 ? (
          <div className="p-3 text-xs text-muted-foreground text-center border rounded-md bg-muted/20">
            {t("logs:submit.form.noAssignedTasks")}
          </div>
        ) : (
          <div className="space-y-1 max-h-48 overflow-y-auto pe-1">
            {tasks.map((task) => {
              const isSelected = selectedTaskId === task.id;
              return (
                <div
                  key={task.id}
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={0}
                  onClick={() => {
                    const nextId = isSelected ? null : task.id;
                    onSelectTask(nextId);
                    onDeclareOutcomeChange(false);
                    onOutcomeStatusChange("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      const nextId = isSelected ? null : task.id;
                      onSelectTask(nextId);
                      onDeclareOutcomeChange(false);
                      onOutcomeStatusChange("");
                    }
                  }}
                  className={`flex items-center justify-between p-2.5 border rounded-md cursor-pointer transition-colors ${
                    isSelected ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected ? "border-primary" : "border-muted-foreground"
                      }`}
                    >
                      {isSelected && <div className="w-2 h-2 rounded-full bg-primary" />}
                    </div>
                    <span className="text-sm font-medium truncate">
                      {task.parent?.title ? `${task.parent.title} / ${task.title}` : task.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ms-2">
                    {task.remaining_hours !== null && (
                      <span className="text-xs text-muted-foreground">
                        {t("logs:submit.form.hoursLeft", { hours: formatHours(task.remaining_hours) })}
                      </span>
                    )}
                    <Badge className={PRIORITY_COLORS[task.priority] || ""}>{tPriority(task.priority)}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Declare stage outcome / move task status */}
      {selectedTask && selectedTask.status_id && workflowStatuses.length > 0 && allowedTransitions.length > 0 && (
        <div className="space-y-3 p-3.5 border rounded-lg bg-muted/30">
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id={checkboxId}
              checked={declareOutcome}
              disabled={selectedTask.is_flagged}
              onChange={(e) => {
                onDeclareOutcomeChange(e.target.checked);
                if (!e.target.checked) onOutcomeStatusChange("");
              }}
              className="mt-0.5 h-4 w-4 rounded border-gray-300"
            />
            <label htmlFor={checkboxId} className="text-sm cursor-pointer select-none">
              <span className="font-medium">{t("logs:submit.form.changeTaskStatus")}</span>
              <span className="block text-xs text-muted-foreground">
                {t("logs:submit.form.changeTaskStatusAdminSub")}
              </span>
            </label>
          </div>

          {selectedTask.is_flagged && (
            <div className="ms-7 bg-amber-50 border border-amber-200 rounded-md p-2.5 text-xs text-amber-800 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t("logs:submit.form.blockerWarning")}</span>
            </div>
          )}

          {declareOutcome && !selectedTask.is_flagged && (
            <div className="ms-7 space-y-2">
              <p className="text-xs text-muted-foreground">
                {t("logs:submit.form.willMoveAdminPrefix")}{" "}
                <span className="font-medium text-foreground">
                  {selectedTask.parent?.title
                    ? `${selectedTask.parent.title} / ${selectedTask.title}`
                    : selectedTask.title}
                </span>{" "}
                {t("logs:submit.form.willMoveSuffix")}
              </p>
              <div className="flex items-center flex-wrap gap-2">
                <Badge className={getStatusColor(workflowStatuses, selectedTask.status_id)}>
                  {getStatusDisplay(workflowStatuses, selectedTask.status_id).name}
                </Badge>
                <span className="text-muted-foreground rtl:inline-block rtl:rotate-180">→</span>
                {allowedTransitions.length === 1 ? (
                  <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
                    {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
                  </Badge>
                ) : (
                  <Select value={selectedOutcomeStatusId} onValueChange={onOutcomeStatusChange}>
                    <SelectTrigger className="w-[220px] h-8 text-xs">
                      <SelectValue placeholder={t("logs:submit.form.selectNextStage")} />
                    </SelectTrigger>
                    <SelectContent>
                      {allowedTransitions.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name.replace(/_/g, " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
