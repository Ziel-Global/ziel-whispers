import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DurationInput } from "@/components/ui/duration-input";
import { Badge } from "@/components/ui/badge";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { ListPlus, Calendar as CalendarIcon, Lock, AlertTriangle, CalendarOff, Timer, ArrowRight, Loader2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn, getPlainTextLength } from "@/lib/utils";
import { formatDate, formatHours, formatNumber, toArabicDigits } from "@/lib/formatters";
import { CATEGORIES, isWithinLogEditWindow } from "@/utils/logDateUtils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLanguageMeta, getLocalizedText } from "@/lib/localizedContent";
import { isTaskTimerEligibleRole } from "@/lib/taskTimer";
import { PRIORITY_COLORS, getStatusDisplay, getStatusColor } from "@/lib/workflow";

export interface LogSubmissionFormCardProps {
  form: any;
  projects: any[];
  editId: string | null;
  isLocked: boolean;
  isTimerLocked?: boolean;
  isManualEntryBlocked?: boolean;
  selectedDateApprovedLeave?: any;
  isOnApprovedLeaveForSelectedDate?: boolean;
  isApprovedLeaveDate?: (dateStr: string) => boolean;
  isCalendarOpen: boolean;
  setIsCalendarOpen: (open: boolean) => void;
  overtimeEnabled: boolean;
  workingDays: number;
  workingDaysOfWeek?: number[];
  isTodayNonWorkingDay?: boolean;
  isSelectedDateNonWorkingDay?: boolean;
  effectiveLogEditDays: number;
  today: string;
  logsTotals: Record<string, number>;
  selectedProjectId: string;
  tasksWithRemaining: any[];
  isLoadingTasks?: boolean;
  selectedTask: any;
  workflowStatuses: any[] | null;
  allowedTransitions: any[];
  declareOutcome: boolean;
  setDeclareOutcome: (v: boolean) => void;
  selectedOutcomeStatusId: string;
  setSelectedOutcomeStatusId: (id: string) => void;
  dependencyWarning: string;
  descValue: string;
  descTranslated?: string;
  setDescTranslated?: (v: string) => void;
  selectedDate: string;
  totalHoursForSelectedDate: number;
  onAddLog: (data: any) => Promise<void>;
  cancelEdit: () => void;
  navigate: (path: string) => void;
}

export function LogSubmissionFormCard({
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
  workingDaysOfWeek,
  isTodayNonWorkingDay = false,
  isSelectedDateNonWorkingDay = false,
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
  descTranslated = "",
  setDescTranslated,
  selectedDate,
  totalHoursForSelectedDate,
  onAddLog,
  cancelEdit,
  navigate,
}: LogSubmissionFormCardProps) {
  const { t } = useTranslation(["logs", "common"]);
  const { profile } = useAuth();
  const { language } = useLanguage();
  const activeMeta = getLanguageMeta(language);
  const isTaskBasedMode = isTaskTimerEligibleRole(profile?.role) && profile?.task_timer_enabled !== false;
  const restrictLogs = isTaskBasedMode || profile?.restrict_logs !== false;
  const resolvedWorkingDaysOfWeek = normalizeWorkingDaysOfWeek(workingDaysOfWeek, workingDays);
  const isFormDisabled = isLocked || isOnApprovedLeaveForSelectedDate || isSelectedDateNonWorkingDay;
  const hasNoProjects = (!projects || projects.length === 0) && profile?.role !== "admin";
  const tCategory = (c: string) =>
    t(`logs:categories.${c}`, { defaultValue: c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) });
  const tPriority = (p: string) => t(`common:priorities.${p}`, { defaultValue: p });

  const formRef = useRef<HTMLFormElement>(null);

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
      <Card className="p-6 border-2 border-primary/5 shadow-lg bg-card/50 backdrop-blur-sm">
        <div className="flex flex-col items-center text-center py-6 px-4 space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center">
            <Timer className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="text-base font-semibold text-foreground">
              {t("common:taskTimer.manualBlockedTitle", {
                defaultValue: "Task Based Logs Active",
              })}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {t("common:taskTimer.manualBlockedDesc", {
                defaultValue:
                  "Manual hour entry is disabled for your account. Start a timer on one of your assigned tasks, then click Pause or Finish to log your recorded time.",
              })}
            </p>
          </div>
          <Button
            type="button"
            onClick={() => navigate("/projects")}
            className="gap-1.5 bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white rounded-button"
          >
            <span>
              {t("common:taskTimer.goToTasks", { defaultValue: "Go to My Tasks" })}
            </span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 border-2 border-primary/5 shadow-lg bg-card/50 backdrop-blur-sm">
      <div className="flex items-center gap-2 mb-6">
        <div className="p-2 bg-primary rounded-lg text-primary">
          <ListPlus className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-semibold">
          {editId ? t("logs:submit.form.editTitle") : t("logs:submit.form.addTitle")}
        </h2>
      </div>

      <Form {...form}>
        <form ref={formRef} onSubmit={form.handleSubmit(onAddLog, handleInvalidSubmit)} className="space-y-6">
          {hasNoProjects && (
            <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-sm font-medium">
                {t("logs:submit.form.noProjectsBanner")}
              </p>
            </div>
          )}

          {isSelectedDateNonWorkingDay && (
            <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200">
              <CalendarOff className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-sm font-medium">
                {selectedDate === today
                  ? "Today is a non-working day on your schedule. You cannot submit logs for today, but you can pick a past working day from the Log Date selector to submit missed logs."
                  : "The selected date is a non-working day on your schedule. Please choose one of your assigned working days."}
              </p>
            </div>
          )}

          {!isSelectedDateNonWorkingDay && isTodayNonWorkingDay && (
            <div className="bg-blue-50 dark:bg-blue-950/20 p-3.5 rounded-xl border border-blue-200 dark:border-blue-800 flex items-center gap-3 text-blue-800 dark:text-blue-200">
              <CalendarOff className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <p className="text-xs font-medium">
                Today is a non-working day on your schedule. You can still submit missed logs for your recent working days.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField
              control={form.control}
              name="project_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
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
                      <SelectTrigger className="bg-background">
                        <SelectValue placeholder={t("logs:submit.form.selectProject")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {projects.length > 0 ? (
                        projects.map((p: any) => (
                          <SelectItem key={p.id} value={p.id}>
                            {getLocalizedText(p.name, p.translations, "name", language)}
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
                <FormItem>
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {t("logs:submit.form.category")}
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value} disabled={isFormDisabled}>
                    <FormControl>
                      <SelectTrigger className="bg-background">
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
                <FormItem>
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <span>{t("logs:submit.form.durationHours")}</span>
                    {isTimerLocked && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#FDECE3] text-[#EB5A1E] px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal">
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
                      inputClassName="bg-background"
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
                <FormItem className="flex flex-col">
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                    {t("logs:submit.form.logDate")}
                  </FormLabel>
                  <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant={"outline"}
                          className={cn(
                            "w-full ps-3 text-start font-normal bg-background h-10",
                            !field.value && "text-muted-foreground"
                          )}
                          disabled={isLocked || isTimerLocked}
                        >
                          {field.value ? formatDate(parseISO(field.value), "PPP") : <span>{t("logs:submit.form.pickDate")}</span>}
                          <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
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

                          if (!overtimeEnabled && !isWorkingDay(dateStr, resolvedWorkingDaysOfWeek)) {
                            return true;
                          }

                          if (!isWithinLogEditWindow(dateStr, today, effectiveLogEditDays, resolvedWorkingDaysOfWeek)) return true;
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

          {selectedProjectId && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("logs:submit.form.taskRequired")}
                </span>
              </div>

              {isLoadingTasks ? (
                <div className="p-4 rounded-xl border border-border bg-muted/30 flex items-center gap-3 text-muted-foreground">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <p className="text-sm font-medium">
                    {t("logs:submit.form.loadingTasks")}
                  </p>
                </div>
              ) : restrictLogs && tasksWithRemaining.length === 0 ? (
                <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-sm font-medium">
                    {t("logs:submit.form.cannotSubmitWithoutTask")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {tasksWithRemaining.map((task: any) => (
                    <div
                      key={task.id}
                      className={`flex items-center justify-between p-2.5 border rounded-md transition-colors ${isTimerLocked ? "cursor-not-allowed opacity-75" : "cursor-pointer"} ${form.watch("task_id") === task.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                        }`}
                      onClick={() => {
                        if (isTimerLocked) return;
                        form.setValue(
                          "task_id",
                          form.watch("task_id") === task.id ? null : task.id,
                          { shouldDirty: true, shouldValidate: true }
                        );
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${form.watch("task_id") === task.id ? "border-primary" : "border-muted-foreground"
                            }`}
                        >
                          {form.watch("task_id") === task.id && <div className="w-2 h-2 rounded-full bg-primary" />}
                        </div>
                        <span className="text-sm font-medium truncate">
                          {task.parent?.title
                            ? `${getLocalizedText(task.parent.title, task.parent.translations, "title", language)} / ${getLocalizedText(task.title, task.translations, "title", language)}`
                            : getLocalizedText(task.title, task.translations, "title", language)}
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
                  ))}

                  {/* Other task option — only available when Require Assigned Tasks is disabled */}
                  {!restrictLogs && !isTimerLocked && (
                    <div
                      key="other-task-option"
                      className={`flex items-center justify-between p-2.5 border rounded-md cursor-pointer transition-colors ${form.watch("task_id") === "other" ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                        }`}
                      onClick={() =>
                        form.setValue(
                          "task_id",
                          form.watch("task_id") === "other" ? null : "other",
                          { shouldDirty: true, shouldValidate: true }
                        )
                      }
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${form.watch("task_id") === "other" ? "border-primary" : "border-muted-foreground"
                            }`}
                        >
                          {form.watch("task_id") === "other" && <div className="w-2 h-2 rounded-full bg-primary" />}
                        </div>
                        <span className="text-sm font-medium truncate">{t("logs:submit.form.otherTask")}</span>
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
          )}

          {/* Workflow Status Selection for Other Task */}
          {form.watch("task_id") === "other" && workflowStatuses && workflowStatuses.length > 0 && (
            <div className="space-y-3 p-4 border rounded-lg bg-muted/30">
              <div>
                <p className="text-sm font-semibold text-foreground">{t("logs:submit.form.selectTaskState")}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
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
                        className={`flex items-center justify-between p-3 border rounded-lg cursor-pointer transition-all ${isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-xs"
                          : "bg-white hover:bg-muted/50 border-border"
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors ${isSelected ? "border-primary" : "border-muted-foreground"
                              }`}
                          >
                            {isSelected && <div className="w-2 h-2 rounded-full bg-primary" />}
                          </div>
                          <span className="text-sm font-medium truncate">{status.name.replace(/_/g, " ")}</span>
                        </div>

                        <Badge
                          variant="outline"
                          className={`text-[10.5px] font-semibold shrink-0 ${status.category === "done"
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

          {selectedTask && selectedTask.id !== "other" && selectedTask.status_id && workflowStatuses && allowedTransitions.length > 0 && (
            <div className="space-y-3 p-4 border rounded-lg bg-muted/30">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="declare-outcome"
                  checked={declareOutcome}
                  onChange={(e) => {
                    setDeclareOutcome(e.target.checked);
                    if (!e.target.checked) setSelectedOutcomeStatusId("");
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300"
                />
                <label htmlFor="declare-outcome" className="text-sm cursor-pointer select-none">
                  <span className="font-medium">{t("logs:submit.form.changeTaskStatus")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t("logs:submit.form.changeTaskStatusSub")}
                  </span>
                </label>
              </div>

              {declareOutcome && (
                <div className="ms-7 space-y-2">
                  <p className="text-sm">
                    <span className="text-muted-foreground">{t("logs:submit.form.willMovePrefix")}</span>{" "}
                    <span className="font-medium">
                      {selectedTask.parent?.title
                        ? `${getLocalizedText(selectedTask.parent.title, selectedTask.parent.translations, "title", language)} / ${getLocalizedText(selectedTask.title, selectedTask.translations, "title", language)}`
                        : getLocalizedText(selectedTask.title, selectedTask.translations, "title", language)}
                    </span>{" "}
                    <span className="text-muted-foreground">{t("logs:submit.form.willMoveSuffix")}</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <Badge className={getStatusColor(workflowStatuses, selectedTask.status_id)}>
                      {getStatusDisplay(workflowStatuses, selectedTask.status_id).name}
                    </Badge>
                    <span className="text-muted-foreground rtl:inline-block rtl:rotate-180">→</span>
                    {allowedTransitions.length === 1 ? (
                      <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
                        {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
                      </Badge>
                    ) : (
                      <Select value={selectedOutcomeStatusId} onValueChange={setSelectedOutcomeStatusId}>
                        <SelectTrigger className="w-[220px] h-9">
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
                <div className="ms-7 bg-yellow-50 border border-yellow-200 rounded-md p-3 text-sm text-yellow-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-yellow-700 shrink-0" />
                  <span className="font-medium">{dependencyWarning}</span>
                </div>
              )}
            </div>
          )}

          {Boolean(form.watch("task_id")) && (
            <>
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {t("logs:submit.form.description")}
                    </FormLabel>
                    <FormControl>
                      {language === "en" || !setDescTranslated ? (
                        <ClassicEditor
                          value={field.value || ""}
                          onChange={field.onChange}
                          rows={3}
                          variant="full"
                          placeholder={t("logs:submit.form.descriptionPlaceholder")}
                          disabled={isFormDisabled}
                        />
                      ) : (
                        <div className="space-y-2.5">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  EN
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {t("common:localizedField.english")}
                                </span>
                              </div>
                              <span
                                className={`text-[10px] font-mono ${getPlainTextLength(descValue) < 20 ? "text-destructive" : "text-muted-foreground"
                                  }`}
                              >
                                {t("logs:submit.form.charsMin", {
                                  count: formatNumber(getPlainTextLength(descValue)),
                                  min: formatNumber(20),
                                })}
                              </span>
                            </div>
                            <div dir="ltr">
                              <ClassicEditor
                                value={field.value || ""}
                                onChange={field.onChange}
                                rows={3}
                                variant="full"
                                placeholder={t("logs:submit.form.descriptionPlaceholder")}
                                disabled={isFormDisabled}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                  {activeMeta.shortCode}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {activeMeta.nativeName}
                                </span>
                              </div>
                              <span
                                className={`text-[10px] font-mono ${getPlainTextLength(descTranslated) < 20 ? "text-destructive" : "text-muted-foreground"
                                  }`}
                              >
                                {t("logs:submit.form.charsMin", {
                                  count: formatNumber(getPlainTextLength(descTranslated)),
                                  min: formatNumber(20),
                                })}
                              </span>
                            </div>
                            <div dir={activeMeta.dir}>
                              <ClassicEditor
                                value={descTranslated}
                                onChange={setDescTranslated}
                                rows={3}
                                variant="full"
                                placeholder={t("logs:submit.form.descriptionPlaceholder")}
                                disabled={isFormDisabled}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </FormControl>
                    <div className="flex justify-between items-center px-1">
                      <FormMessage />
                      {(language === "en" || !setDescTranslated) && (
                        <span
                          className={`text-[10px] font-mono ${getPlainTextLength(descValue) < 20 ? "text-destructive" : "text-muted-foreground"
                            }`}
                        >
                          {t("logs:submit.form.charsMin", {
                            count: formatNumber(getPlainTextLength(descValue)),
                            min: formatNumber(20),
                          })}
                        </span>
                      )}
                    </div>
                  </FormItem>
                )}
              />

              {isLocked ? (
                <div className="bg-muted p-6 rounded-xl border-2 border-dashed flex flex-col items-center text-center space-y-3">
                  <div className="p-3 bg-primary/10 rounded-full">
                    <Lock className="h-6 w-6 text-primary" />
                  </div>
                  <div>
                    <p className="font-bold">{t("logs:submit.form.dailyLimitReachedTitle")}</p>
                    <p className="text-sm text-muted-foreground">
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
                    className="rounded-button"
                  >
                    {t("logs:submit.form.goToMyLogs")}
                  </Button>
                </div>
              ) : isOnApprovedLeaveForSelectedDate ? (
                <div className="bg-purple-50/70 dark:bg-purple-950/20 p-6 rounded-xl border-2 border-dashed border-purple-200 dark:border-purple-800 flex flex-col items-center text-center space-y-3">
                  <div className="p-3 bg-purple-100 dark:bg-purple-900/40 rounded-full">
                    <CalendarOff className="h-6 w-6 text-purple-700 dark:text-purple-300" />
                  </div>
                  <div>
                    <p className="font-bold text-foreground">{t("logs:submit.form.approvedLeaveTitle")}</p>
                    <p className="text-sm text-muted-foreground mt-1">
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
                <div className="flex justify-end gap-3 pt-2">
                  {editId && (
                    <Button type="button" variant="ghost" onClick={cancelEdit} className="rounded-button">
                      {t("logs:submit.form.cancelEdit")}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    className="rounded-button px-8"
                    disabled={!overtimeEnabled && totalHoursForSelectedDate >= 24 && !editId}
                  >
                    {editId ? t("logs:submit.form.updateEntry") : t("logs:submit.form.addEntry")}
                  </Button>
                </div>
              )}
            </>
          )}
        </form>
      </Form>
    </Card>
  );
}
