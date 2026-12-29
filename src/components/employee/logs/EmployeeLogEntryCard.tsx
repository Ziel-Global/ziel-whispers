import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DurationInput } from "@/components/ui/duration-input";
import { Badge } from "@/components/ui/badge";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Calendar as CalendarIcon, Lock, AlertTriangle, CalendarOff, Timer, ArrowRight, Loader2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn, getPlainTextLength } from "@/lib/utils";
import { formatDate, formatHours, formatNumber, toArabicDigits } from "@/lib/formatters";
import { CATEGORIES, isWithinLogEditWindow } from "@/utils/logDateUtils";
import { useAuth } from "@/contexts/AuthContext";
import { isTaskTimerEligibleRole } from "@/lib/taskTimer";
import { PRIORITY_COLORS, getStatusDisplay, getStatusColor } from "@/lib/workflow";
import type { LogSubmissionFormCardProps } from "@/components/log-submit/LogSubmissionFormCard";

export function EmployeeLogEntryCard({
  form,
  projects,
  editId,
  isLocked,
  isTimerLocked = false,
  isManualEntryBlocked = false,
  selectedDateApprovedLeave = null,
  isOnApprovedLeaveForSelectedDate = false,
  isApprovedLeaveDate,
  isCalendarOpen,
  setIsCalendarOpen,
  overtimeEnabled,
  workingDays,
  effectiveLogEditDays,
  today,
  logsTotals,
  selectedProjectId,
  tasksWithRemaining,
  isLoadingTasks = false,
  selectedTask,
  workflowStatuses,
  allowedTransitions,
  declareOutcome,
  setDeclareOutcome,
  selectedOutcomeStatusId,
  setSelectedOutcomeStatusId,
  dependencyWarning,
  descValue,
  selectedDate,
  totalHoursForSelectedDate,
  onAddLog,
  cancelEdit,
  navigate,
}: LogSubmissionFormCardProps) {
  const { t } = useTranslation(["logs", "common"]);
  const { profile } = useAuth();
  const isTaskBasedMode = isTaskTimerEligibleRole(profile?.role) && profile?.task_timer_enabled !== false;
  const restrictLogs = isTaskBasedMode || profile?.restrict_logs !== false;
  const isFormDisabled = isLocked || isOnApprovedLeaveForSelectedDate;
  const hasNoProjects = (!projects || projects.length === 0) && profile?.role !== "admin";
  const tCategory = (c: string) =>
    t(`logs:categories.${c}`, {
      defaultValue: c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()),
    });
  const tPriority = (p: string) => t(`common:priorities.${p}`, { defaultValue: p });

  const formRef = useRef<HTMLFormElement>(null);
  const currentTaskId = form.watch("task_id");

  const handleInvalidSubmit = (errors: Record<string, any>) => {
    const formEl = formRef.current;
    if (!formEl) return;
    requestAnimationFrame(() => {
      const firstInvalid =
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]') ||
        formEl.querySelector<HTMLElement>('[id$="-form-item-message"]') ||
        (() => {
          const firstKey = Object.keys(errors || {})[0];
          return firstKey ? formEl.querySelector<HTMLElement>(`[name="${firstKey}"]`) : null;
        })();
      if (!firstInvalid) return;
      firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
      if (typeof firstInvalid.focus === "function") {
        firstInvalid.focus({ preventScroll: true });
      }
    });
  };

  if (isManualEntryBlocked) {
    return (
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-6 min-w-0">
        <div className="flex flex-col items-center text-center py-6 px-3 space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center">
            <Timer className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="text-[15.5px] font-semibold tracking-[-0.02em] text-[#17171a] dark:text-foreground">
              {t("common:taskTimer.manualBlockedTitle", {
                defaultValue: "Task Based Logs Active",
              })}
            </h2>
            <p className="text-[13px] text-[#66666d] dark:text-muted-foreground leading-relaxed">
              {t("common:taskTimer.manualBlockedDesc", {
                defaultValue:
                  "Manual hour entry is disabled for your account. Start a timer on one of your assigned tasks, then click Pause or Finish to log your recorded time.",
              })}
            </p>
          </div>
          <Button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="gap-1.5 h-[38px] rounded-[10px] px-4 text-[12.5px] font-semibold bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white"
          >
            <span>
              {t("common:taskTimer.goToTasks", { defaultValue: "Go to My Tasks" })}
            </span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-5 min-w-0">
      <h2 className="text-[16px] font-semibold tracking-[-0.02em] leading-[1.3]">
        {editId ? t("logs:submit.form.editTitle") : t("logs:submit.form.addTitle")}
      </h2>

      <Form {...form}>
        <form ref={formRef} onSubmit={form.handleSubmit(onAddLog, handleInvalidSubmit)} className="space-y-4">
          {hasNoProjects && (
            <div className="bg-amber-50 dark:bg-amber-950/20 p-3.5 rounded-[10px] border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-[12.5px] font-medium">
                {t("logs:submit.form.noProjectsBanner")}
              </p>
            </div>
          )}

          {/* 2-column grid matching the prototype */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="project_id"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("logs:submit.form.projectRequired")}
                  </FormLabel>
                  <Select
                    onValueChange={(val) => {
                      if (isTimerLocked) return;
                      field.onChange(val);
                      if (!val) {
                        form.setValue("task_id", null);
                      }
                    }}
                    value={field.value || ""}
                    disabled={isFormDisabled || isTimerLocked}
                  >
                    <FormControl>
                      <SelectTrigger className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
                        <SelectValue placeholder={t("logs:submit.form.selectProject")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {projects.length > 0 ? (
                        projects.map((p: any) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))
                      ) : (
                        <div className="p-2 text-xs text-muted-foreground text-center">
                          {t("logs:submit.form.noProjectsBanner")}
                        </div>
                      )}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("logs:submit.form.category")}
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value} disabled={isFormDisabled}>
                    <FormControl>
                      <SelectTrigger className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
                        <SelectValue placeholder={t("logs:submit.form.selectCategory")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {tCategory(c)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="hours"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel className="text-[12px] font-medium text-[#17171a] dark:text-foreground flex items-center gap-1.5">
                    <span>{t("logs:submit.form.durationHours")}</span>
                    {isTimerLocked && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#FDECE3] text-[#EB5A1E] px-1.5 py-0.5 text-[10px] font-semibold">
                        <Lock className="h-2.5 w-2.5" />
                        Locked
                      </span>
                    )}
                  </FormLabel>
                  <FormControl>
                    <DurationInput
                      value={Number(field.value) || 0}
                      onChange={field.onChange}
                      disabled={isFormDisabled || isTimerLocked}
                      inputClassName="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="log_date"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                    {t("logs:submit.form.logDate")}
                  </FormLabel>
                  <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant="outline"
                          className={cn(
                            "w-full h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border ps-3 text-start font-normal bg-white dark:bg-background text-[13px]",
                            !field.value && "text-muted-foreground"
                          )}
                          disabled={isLocked || isTimerLocked}
                        >
                          {field.value ? (
                            formatDate(parseISO(field.value), "dd/MM/yyyy")
                          ) : (
                            <span>{t("logs:submit.form.pickDate")}</span>
                          )}
                          <CalendarIcon className="ms-auto h-4 w-4 text-[#66666d]" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={field.value ? parseISO(field.value) : undefined}
                        onSelect={(date) => {
                          if (date) {
                            field.onChange(format(date, "yyyy-MM-dd"));
                            setIsCalendarOpen(false);
                          }
                        }}
                        disabled={(date) => {
                          const dateStr = format(date, "yyyy-MM-dd");
                          const day = date.getDay();

                          if (!overtimeEnabled) {
                            if (day === 0) return true;
                            if (day === 6 && workingDays === 5) return true;
                          }

                          if (!isWithinLogEditWindow(dateStr, today, effectiveLogEditDays, workingDays)) return true;
                          if (isApprovedLeaveDate?.(dateStr)) return true;
                          if ((logsTotals[dateStr] || 0) >= 24) return true;
                          if (date > new Date()) return true;

                          return false;
                        }}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {/* Task Selection */}
          {selectedProjectId ? (
            <div className="space-y-2">
              <span className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
                {t("logs:submit.form.taskRequired")}
              </span>

              {isLoadingTasks ? (
                <div className="p-3.5 rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/30 flex items-center gap-2.5 text-[#66666d] dark:text-muted-foreground">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <p className="text-[12.5px] font-medium">
                    {t("logs:submit.form.loadingTasks")}
                  </p>
                </div>
              ) : restrictLogs && tasksWithRemaining.length === 0 ? (
                <div className="bg-amber-50 dark:bg-amber-950/20 p-3.5 rounded-[10px] border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-[12.5px] font-medium">
                    {t("logs:submit.form.cannotSubmitWithoutTask")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {tasksWithRemaining.map((task: any) => {
                    const selected = currentTaskId === task.id;
                    return (
                      <div
                        key={task.id}
                        className={`flex items-center justify-between p-2.5 border rounded-[9px] transition-colors ${isTimerLocked ? "cursor-not-allowed opacity-75" : "cursor-pointer"} ${
                          selected
                            ? "border-primary bg-primary/5"
                            : "border-[#ebebeb] dark:border-border hover:bg-[#f9f9f8] dark:hover:bg-muted/50"
                        }`}
                        onClick={() => {
                          if (isTimerLocked) return;
                          form.setValue("task_id", selected ? null : task.id, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                              selected ? "border-primary" : "border-[#d9d9dd]"
                            }`}
                          >
                            {selected && <div className="w-2 h-2 rounded-full bg-primary" />}
                          </div>
                          <span className="text-[13px] font-medium truncate text-[#17171a] dark:text-foreground">
                            {task.parent?.title ? `${task.parent.title} / ${task.title}` : task.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ms-2">
                          {task.remaining_hours !== null && (
                            <span className="text-[11.5px] text-[#66666d] tabular-nums">
                              {t("logs:submit.form.hoursLeft", { hours: formatHours(task.remaining_hours) })}
                            </span>
                          )}
                          <Badge className={PRIORITY_COLORS[task.priority] || ""}>
                            {tPriority(task.priority)}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}

                  {!restrictLogs && !isTimerLocked && (
                    <div
                      key="other-task-option"
                      className={`flex items-center justify-between p-2.5 border rounded-[9px] cursor-pointer transition-colors ${
                        currentTaskId === "other"
                          ? "border-primary bg-primary/5"
                          : "border-[#ebebeb] dark:border-border hover:bg-[#f9f9f8] dark:hover:bg-muted/50"
                      }`}
                      onClick={() =>
                        form.setValue("task_id", currentTaskId === "other" ? null : "other", {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                            currentTaskId === "other" ? "border-primary" : "border-[#d9d9dd]"
                          }`}
                        >
                          {currentTaskId === "other" && <div className="w-2 h-2 rounded-full bg-primary" />}
                        </div>
                        <span className="text-[13px] font-medium truncate text-[#17171a] dark:text-foreground">
                          {t("logs:submit.form.otherTask")}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {form.formState.errors.task_id && (
                <p className="text-xs font-medium text-destructive mt-1">
                  {form.formState.errors.task_id.message as string}
                </p>
              )}
            </div>
          ) : !selectedProjectId ? (
            <div className="space-y-1.5">
              <span className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
                {t("logs:submit.form.taskRequired")}
              </span>
              <div className="h-[41px] rounded-[9px] border border-[#d9d9dd] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 px-3 flex items-center text-[13px] text-[#66666d] dark:text-muted-foreground">
                Select a project first
              </div>
            </div>
          ) : null}

          {/* Workflow Status Selection for Other Task */}
          {currentTaskId === "other" && workflowStatuses && workflowStatuses.length > 0 && (
            <div className="space-y-3 p-4 border border-[#ebebeb] dark:border-border rounded-[11px] bg-[#f9f9f8] dark:bg-muted/30">
              <div>
                <p className="text-[13px] font-semibold text-[#17171a] dark:text-foreground">
                  {t("logs:submit.form.selectTaskState")}
                </p>
                <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground mt-0.5">
                  {t("logs:submit.form.selectTaskStateSub")}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {workflowStatuses
                  .filter((s: any) => !s.retired)
                  .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
                  .map((status: any) => {
                    const isSelected = selectedOutcomeStatusId === status.id;
                    return (
                      <div
                        key={status.id}
                        onClick={() => setSelectedOutcomeStatusId(status.id)}
                        className={`flex items-center justify-between p-3 border rounded-[9px] cursor-pointer transition-all ${
                          isSelected
                            ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                            : "bg-white dark:bg-card hover:bg-[#f9f9f8] border-[#ebebeb] dark:border-border"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                              isSelected ? "border-primary" : "border-[#d9d9dd]"
                            }`}
                          >
                            {isSelected && <div className="w-2 h-2 rounded-full bg-primary" />}
                          </div>
                          <span className="text-[13px] font-medium truncate">
                            {status.name.replace(/_/g, " ")}
                          </span>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10.5px] font-semibold shrink-0 ${
                            status.category === "done"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : status.category === "in_progress"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-gray-100 text-gray-700 border-gray-200"
                          }`}
                        >
                          {status.category === "todo"
                            ? t("logs:submit.form.stateTodo")
                            : status.category === "in_progress"
                            ? t("logs:submit.form.stateInProgress")
                            : t("logs:submit.form.stateDone")}
                        </Badge>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Task Status Transition */}
          {selectedTask &&
            selectedTask.id !== "other" &&
            selectedTask.status_id &&
            workflowStatuses &&
            allowedTransitions.length > 0 && (
              <div className="space-y-3 p-4 border border-[#ebebeb] dark:border-border rounded-[11px] bg-[#f9f9f8] dark:bg-muted/30">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="emp-declare-outcome"
                    checked={declareOutcome}
                    onChange={(e) => {
                      setDeclareOutcome(e.target.checked);
                      if (!e.target.checked) setSelectedOutcomeStatusId("");
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 accent-primary"
                  />
                  <label htmlFor="emp-declare-outcome" className="text-[13px] cursor-pointer select-none">
                    <span className="font-medium text-[#17171a] dark:text-foreground">
                      {t("logs:submit.form.changeTaskStatus")}
                    </span>
                    <span className="block text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                      {t("logs:submit.form.changeTaskStatusSub")}
                    </span>
                  </label>
                </div>

                {declareOutcome && (
                  <div className="ms-7 space-y-2">
                    <p className="text-[12.5px]">
                      <span className="text-[#66666d]">{t("logs:submit.form.willMovePrefix")}</span>{" "}
                      <span className="font-medium text-[#17171a] dark:text-foreground">
                        {selectedTask.parent?.title
                          ? `${selectedTask.parent.title} / ${selectedTask.title}`
                          : selectedTask.title}
                      </span>{" "}
                      <span className="text-[#66666d]">{t("logs:submit.form.willMoveSuffix")}</span>
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className={getStatusColor(workflowStatuses, selectedTask.status_id)}>
                        {getStatusDisplay(workflowStatuses, selectedTask.status_id).name}
                      </Badge>
                      <span className="text-[#66666d] rtl:inline-block rtl:rotate-180">→</span>
                      {allowedTransitions.length === 1 ? (
                        <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
                          {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
                        </Badge>
                      ) : (
                        <Select value={selectedOutcomeStatusId} onValueChange={setSelectedOutcomeStatusId}>
                          <SelectTrigger className="w-[220px] h-9 rounded-[8px] bg-white dark:bg-card">
                            <SelectValue placeholder={t("logs:submit.form.whichStagePlaceholder")} />
                          </SelectTrigger>
                          <SelectContent>
                            {allowedTransitions.map((s: any) => (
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

                {dependencyWarning && (
                  <div className="ms-7 bg-yellow-50 border border-yellow-200 rounded-[8px] p-3 text-[12.5px] text-yellow-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-yellow-700 shrink-0" />
                    <span className="font-medium">{dependencyWarning}</span>
                  </div>
                )}
              </div>
            )}

          {/* Description + Submit Button */}
          {(Boolean(currentTaskId) || !selectedProjectId) && (
            <>
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                      {t("logs:submit.form.description")}
                    </FormLabel>
                    <FormControl>
                      <ClassicEditor
                        value={field.value || ""}
                        onChange={field.onChange}
                        rows={4}
                        variant="full"
                        placeholder={t("logs:submit.form.descriptionPlaceholder")}
                        disabled={isFormDisabled || (!selectedProjectId && !editId)}
                      />
                    </FormControl>
                    <div className="flex justify-between items-center pt-0.5">
                      <FormMessage />
                      <span
                        className={`text-[11px] tabular-nums ${
                          getPlainTextLength(descValue) > 0 && getPlainTextLength(descValue) < 20
                            ? "text-destructive"
                            : "text-[#66666d] dark:text-muted-foreground"
                        }`}
                      >
                        {t("logs:submit.form.charsMin", {
                          count: formatNumber(getPlainTextLength(descValue)),
                          min: formatNumber(20),
                        })}
                      </span>
                    </div>
                  </FormItem>
                )}
              />

              {isLocked ? (
                <div className="bg-[#f9f9f8] dark:bg-muted/40 p-5 rounded-[12px] border border-dashed border-[#d9d9dd] dark:border-border flex flex-col items-center text-center space-y-2.5">
                  <div className="p-2.5 bg-primary/10 rounded-full">
                    <Lock className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className="text-[13.5px] font-semibold">{t("logs:submit.form.dailyLimitReachedTitle")}</p>
                    <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground mt-0.5">
                      {t("logs:submit.form.dailyLimitReachedDesc", {
                        date: formatDate(parseISO(selectedDate), "MMM do"),
                      })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/logs/my")}
                    className="rounded-[9px]"
                  >
                    {t("logs:submit.form.goToMyLogs")}
                  </Button>
                </div>
              ) : isOnApprovedLeaveForSelectedDate ? (
                <div className="bg-purple-50/70 dark:bg-purple-950/20 p-5 rounded-[12px] border border-dashed border-purple-200 dark:border-purple-800 flex flex-col items-center text-center space-y-2.5">
                  <div className="p-2.5 bg-purple-100 dark:bg-purple-900/40 rounded-full">
                    <CalendarOff className="h-5 w-5 text-purple-700 dark:text-purple-300" />
                  </div>
                  <div>
                    <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                      {t("logs:submit.form.approvedLeaveTitle")}
                    </p>
                    <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground mt-0.5">
                      {selectedDateApprovedLeave?.start_time && selectedDateApprovedLeave?.end_time
                        ? t("logs:submit.form.approvedHourlyLeaveDesc", {
                            start: toArabicDigits(String(selectedDateApprovedLeave.start_time).slice(0, 5)),
                            end: toArabicDigits(String(selectedDateApprovedLeave.end_time).slice(0, 5)),
                          })
                        : t("logs:submit.form.approvedFullLeaveDesc", {
                            leaveType:
                              selectedDateApprovedLeave?.leave_types?.name ||
                              t("logs:submit.form.defaultLeaveType"),
                            date: formatDate(parseISO(selectedDate), "MMM do, yyyy"),
                          })}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 pt-1">
                  {editId && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={cancelEdit}
                      className="h-[42px] rounded-[10px] px-4 text-[13px] font-medium border-[#ebebeb] dark:border-border"
                    >
                      {t("logs:submit.form.cancelEdit")}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    className="flex-1 h-[42px] rounded-[10px] text-[13px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
                    disabled={
                      (!selectedProjectId && !editId) ||
                      (!overtimeEnabled && totalHoursForSelectedDate >= 24 && !editId)
                    }
                  >
                    {editId ? t("logs:submit.form.updateEntry") : t("logs:submit.form.addEntry")}
                  </Button>
                </div>
              )}
            </>
          )}
        </form>
      </Form>
    </section>
  );
}
