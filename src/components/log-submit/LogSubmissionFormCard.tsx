import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { ListPlus, Calendar as CalendarIcon, Lock, AlertTriangle, CalendarOff } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn, MISC_PROJECT_ID, getPlainTextLength } from "@/lib/utils";
import { CATEGORIES, isWithinLogEditWindow } from "@/utils/logDateUtils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { useAuth } from "@/contexts/AuthContext";
import { PRIORITY_COLORS, getStatusDisplay, getStatusColor } from "@/lib/workflow";

export interface LogSubmissionFormCardProps {
  form: any;
  projects: any[];
  editId: string | null;
  isLocked: boolean;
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
  selectedTask: any;
  workflowStatuses: any[] | null;
  allowedTransitions: any[];
  declareOutcome: boolean;
  setDeclareOutcome: (v: boolean) => void;
  selectedOutcomeStatusId: string;
  setSelectedOutcomeStatusId: (id: string) => void;
  dependencyWarning: string;
  descValue: string;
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
  const { profile } = useAuth();
  const restrictLogs = profile?.restrict_logs !== false;
  const resolvedWorkingDaysOfWeek = normalizeWorkingDaysOfWeek(workingDaysOfWeek, workingDays);
  const isFormDisabled = isLocked || isOnApprovedLeaveForSelectedDate || isSelectedDateNonWorkingDay;
  const hasNoProjects = (!projects || projects.length === 0) && profile?.role !== "admin";

  return (
    <Card className="p-6 border-2 border-primary/5 shadow-lg bg-card/50 backdrop-blur-sm">
      <div className="flex items-center gap-2 mb-6">
        <div className="p-2 bg-primary rounded-lg text-primary">
          <ListPlus className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-semibold">
          {editId ? "Edit Log Entry" : "Add New Log Entry"}
        </h2>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onAddLog)} className="space-y-6">
          {hasNoProjects && (
            <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-sm font-medium">
                You are not assigned to any project, so you cannot submit logs.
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
                    Project (Required) *
                  </FormLabel>
                  <Select
                    onValueChange={(val) => {
                      field.onChange(val);
                      if (!val) {
                        form.setValue("task_id", null);
                      }
                    }}
                    value={field.value || ""}
                    disabled={isFormDisabled}
                  >
                    <FormControl>
                      <SelectTrigger className="bg-background">
                        <SelectValue placeholder="Select project" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {projects.map((p: any) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={MISC_PROJECT_ID}>Miscellaneous</SelectItem>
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
                    Category
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value} disabled={isFormDisabled}>
                    <FormControl>
                      <SelectTrigger className="bg-background">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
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
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Duration (Hours)
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max={24}
                      className="bg-background"
                      {...field}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      disabled={isFormDisabled}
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
                    Log Date
                  </FormLabel>
                  <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant={"outline"}
                          className={cn(
                            "w-full pl-3 text-left font-normal bg-background h-10",
                            !field.value && "text-muted-foreground"
                          )}
                          disabled={isLocked}
                        >
                          {field.value ? format(parseISO(field.value), "PPP") : <span>Pick a date</span>}
                          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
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

          {selectedProjectId && selectedProjectId !== MISC_PROJECT_ID && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Task (Required) *
                </span>
              </div>

              {restrictLogs && tasksWithRemaining.length === 0 ? (
                <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-sm font-medium">
                    You cannot submit logs until you are assigned a task.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {tasksWithRemaining.map((t: any) => (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between p-2.5 border rounded-md cursor-pointer transition-colors ${form.watch("task_id") === t.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                        }`}
                      onClick={() =>
                        form.setValue(
                          "task_id",
                          form.watch("task_id") === t.id ? null : t.id,
                          { shouldDirty: true, shouldValidate: true }
                        )
                      }
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${form.watch("task_id") === t.id ? "border-primary" : "border-muted-foreground"
                            }`}
                        >
                          {form.watch("task_id") === t.id && <div className="w-2 h-2 rounded-full bg-primary" />}
                        </div>
                        <span className="text-sm font-medium truncate">
                          {t.parent?.title ? `${t.parent.title} / ${t.title}` : t.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        {t.remaining_hours !== null && (
                          <span className="text-xs text-muted-foreground">{t.remaining_hours}h left</span>
                        )}
                        <Badge className={PRIORITY_COLORS[t.priority] || ""}>{t.priority}</Badge>
                      </div>
                    </div>
                  ))}

                  {/* Other task option — only available when Require Assigned Tasks is disabled */}
                  {!restrictLogs && (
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
                        <span className="text-sm font-medium truncate">Other</span>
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
                <p className="text-sm font-semibold text-foreground">Select Task State</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Choose the workflow status for this new task.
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
                            ? "To do"
                            : status.category === "in_progress"
                              ? "In progress"
                              : "Done"}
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
                  <span className="font-medium">Change Task Status</span>
                  <span className="block text-xs text-muted-foreground">
                    Tick this to move the task to its next stage when you submit this log.
                  </span>
                </label>
              </div>

              {declareOutcome && (
                <div className="ml-7 space-y-2">
                  <p className="text-sm">
                    <span className="text-muted-foreground">Your log will move</span>{" "}
                    <span className="font-medium">
                      {selectedTask.parent?.title
                        ? `${selectedTask.parent.title} / ${selectedTask.title}`
                        : selectedTask.title}
                    </span>{" "}
                    <span className="text-muted-foreground">to the next stage:</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <Badge className={getStatusColor(workflowStatuses, selectedTask.status_id)}>
                      {getStatusDisplay(workflowStatuses, selectedTask.status_id).name}
                    </Badge>
                    <span className="text-muted-foreground">→</span>
                    {allowedTransitions.length === 1 ? (
                      <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
                        {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
                      </Badge>
                    ) : (
                      <Select value={selectedOutcomeStatusId} onValueChange={setSelectedOutcomeStatusId}>
                        <SelectTrigger className="w-[220px] h-9">
                          <SelectValue placeholder="Which stage actually happened?" />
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
                <div className="ml-7 bg-yellow-50 border border-yellow-200 rounded-md p-3 text-sm text-yellow-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-yellow-700 shrink-0" />
                  <span className="font-medium">{dependencyWarning}</span>
                </div>
              )}
            </div>
          )}

          {(selectedProjectId === MISC_PROJECT_ID || Boolean(form.watch("task_id"))) && (
            <>
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Description
                    </FormLabel>
                    <FormControl>
                      <ClassicEditor
                        value={field.value || ""}
                        onChange={field.onChange}
                        rows={3}
                        variant="full"
                        placeholder="Explain your progress..."
                        disabled={isFormDisabled}
                      />
                    </FormControl>
                    <div className="flex justify-between items-center px-1">
                      <FormMessage />
                      <span
                        className={`text-[10px] font-mono ${getPlainTextLength(descValue) < 20 ? "text-destructive" : "text-muted-foreground"
                          }`}
                      >
                        {getPlainTextLength(descValue)} / 20 chars min
                      </span>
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
                    <p className="font-bold">Daily Limit Reached</p>
                    <p className="text-sm text-muted-foreground">
                      You have already submitted logs for {format(parseISO(selectedDate), "MMM do")}.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/logs/my")}
                    className="rounded-button"
                  >
                    Go to My Logs
                  </Button>
                </div>
              ) : isOnApprovedLeaveForSelectedDate ? (
                <div className="bg-purple-50/70 dark:bg-purple-950/20 p-6 rounded-xl border-2 border-dashed border-purple-200 dark:border-purple-800 flex flex-col items-center text-center space-y-3">
                  <div className="p-3 bg-purple-100 dark:bg-purple-900/40 rounded-full">
                    <CalendarOff className="h-6 w-6 text-purple-700 dark:text-purple-300" />
                  </div>
                  <div>
                    <p className="font-bold text-foreground">Approved Leave — Log Entry Disabled</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {selectedDateApprovedLeave?.start_time && selectedDateApprovedLeave?.end_time ? (
                        <>
                          You are currently in an approved hourly leave window (
                          <strong>
                            {String(selectedDateApprovedLeave.start_time).slice(0, 5)} – {String(selectedDateApprovedLeave.end_time).slice(0, 5)} PKT
                          </strong>
                          ). Work log actions are paused until the window ends.
                        </>
                      ) : (
                        <>
                          You have an approved{" "}
                          <strong>{selectedDateApprovedLeave?.leave_types?.name || "leave"}</strong> covering{" "}
                          <strong>{format(parseISO(selectedDate), "MMM do, yyyy")}</strong>. You cannot add work logs on approved leave days.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end gap-3 pt-2">
                  {editId && (
                    <Button type="button" variant="ghost" onClick={cancelEdit} className="rounded-button">
                      Cancel Edit
                    </Button>
                  )}
                  <Button
                    type="submit"
                    className="rounded-button px-8"
                    disabled={!overtimeEnabled && totalHoursForSelectedDate >= 24 && !editId}
                  >
                    {editId ? "Update Log Entry" : "Add Log Entry"}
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
