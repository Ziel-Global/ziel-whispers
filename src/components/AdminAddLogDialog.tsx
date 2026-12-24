import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { declareStageOutcome } from "@/lib/workflow";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus } from "lucide-react";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { MISC_PROJECT_ID } from "@/lib/utils";
import { translateError } from "@/lib/errorTranslator";
import { CATEGORIES } from "@/utils/logDateUtils";
import { isWorkingDay } from "@/lib/workingDays";
import { useEmployeeProjectTasks } from "@/hooks/useEmployeeProjectTasks";
import { TaskOutcomeSelector } from "@/components/log-submit/TaskOutcomeSelector";
import { tx } from "@/components/admin/kit";

type AddLogValues = {
  user_id: string;
  project_id: string;
  task_id?: string | null;
  category: string;
  hours: number;
  description?: string;
  log_date: string;
};

/** With `preset` the form opens at once, already filled, and has no button of its own. */
export function AdminAddLogDialog({ employees, preset }: { employees: any[]; preset?: { user: string; date: string; onClose: () => void } }) {
  const { t } = useTranslation(["logs", "common"]);
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpenState] = useState(!!preset);
  const setOpen = (value: boolean) => {
    setOpenState(value);
    if (!value) preset?.onClose();
  };
  const [submitting, setSubmitting] = useState(false);
  const [declareOutcome, setDeclareOutcome] = useState(false);
  const [selectedOutcomeStatusId, setSelectedOutcomeStatusId] = useState("");

  const schema = useMemo(
    () =>
      z.object({
        user_id: z.string().min(1, t("logs:admin.addModal.validation.selectEmployee")),
        project_id: z.string().min(1, t("logs:admin.addModal.validation.selectProject")),
        task_id: z.string().nullable().optional(),
        category: z.string().min(1, t("logs:admin.addModal.validation.categoryRequired")),
        hours: z
          .number()
          .min(0.25, t("logs:admin.addModal.validation.minHours"))
          .max(24, t("logs:admin.addModal.validation.maxHours")),
        description: z.string().optional(),
        log_date: z.string().min(1, t("logs:admin.addModal.validation.dateRequired")),
      }),
    [t]
  );

  const form = useForm<AddLogValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      user_id: preset?.user || "",
      project_id: "",
      task_id: null,
      category: "",
      hours: 1,
      description: "",
      log_date: preset?.date || getPKTDateString(),
    },
  });

  const tCategory = (c: string) =>
    t(`logs:categories.${c}`, { defaultValue: c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) });

  const selectedUserId = form.watch("user_id");
  const selectedProjectId = form.watch("project_id");
  const selectedTaskId = form.watch("task_id") || null;
  const selectedLogDate = form.watch("log_date");

  const selectedEmployee = employees.find((e) => e.id === selectedUserId);
  const isNonWorkingDayForEmployee =
    !!selectedEmployee &&
    !!selectedLogDate &&
    selectedEmployee.overtime_enabled !== true &&
    !isWorkingDay(selectedLogDate, selectedEmployee.working_days_of_week, selectedEmployee.working_days ?? 5);

  // Reset project, task, and outcome state when employee changes
  useEffect(() => {
    form.setValue("project_id", "");
    form.setValue("task_id", null);
    setDeclareOutcome(false);
    setSelectedOutcomeStatusId("");
  }, [selectedUserId, form]);

  // Reset task and outcome state when project changes
  useEffect(() => {
    form.setValue("task_id", null);
    setDeclareOutcome(false);
    setSelectedOutcomeStatusId("");
  }, [selectedProjectId, form]);

  const { data: userProjects = [], isLoading: loadingProjects } = useQuery({
    queryKey: ["user-projects", selectedUserId],
    queryFn: async () => {
      if (!selectedUserId) return [];
      const { data } = await supabase
        .from("project_members")
        .select("project_id, projects(id, name, status)")
        .eq("user_id", selectedUserId)
        .is("removed_at", null);
      return (data || [])
        .map((m: any) => m.projects)
        .filter((p: any) => p && p.status === "active")
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
    },
    enabled: !!selectedUserId,
  });

  const {
    tasksWithRemaining,
    loadingTasks,
    workflowStatuses,
    selectedTask,
    allowedTransitions,
  } = useEmployeeProjectTasks(selectedUserId, selectedProjectId, selectedTaskId);

  const resetDialogState = () => {
    form.reset({
      user_id: "",
      project_id: "",
      task_id: null,
      category: "",
      hours: 1,
      description: "",
      log_date: getPKTDateString(),
    });
    setDeclareOutcome(false);
    setSelectedOutcomeStatusId("");
  };

  const onSubmit = async (data: AddLogValues) => {
    if (declareOutcome && allowedTransitions.length > 1 && !selectedOutcomeStatusId) {
      toast.error(t("logs:admin.addModal.toasts.selectNextStage"));
      return;
    }
    if (declareOutcome && selectedTask?.is_flagged) {
      toast.error(t("logs:admin.addModal.toasts.blockedTask"));
      return;
    }

    setSubmitting(true);
    try {
      const isAssigned = userProjects.some((p: any) => p.id === data.project_id);
      if (!isAssigned && data.project_id !== MISC_PROJECT_ID) {
        toast.error(t("logs:admin.addModal.toasts.projectNotAssigned"));
        setSubmitting(false);
        return;
      }

      const emp = employees.find((e) => e.id === data.user_id);
      const isOvertimeEnabled = emp?.overtime_enabled === true;

      if (
        emp &&
        !isOvertimeEnabled &&
        !isWorkingDay(data.log_date, emp.working_days_of_week, emp.working_days ?? 5)
      ) {
        toast.error("Cannot add work logs on this employee's non-working day.");
        setSubmitting(false);
        return;
      }

      let isOvertime = false;
      if (isOvertimeEnabled) {
        const { data: existingLogs } = await supabase
          .from("daily_logs")
          .select("hours")
          .eq("user_id", data.user_id)
          .eq("log_date", data.log_date);
        const existingTotal = (existingLogs || []).reduce((sum, l) => sum + Number(l.hours), 0);
        if (existingTotal + data.hours > 8) {
          isOvertime = true;
        }
      }

      const finalTaskId = selectedTask?.id || null;
      const activeStatusId = selectedTask?.status_id || null;
      const declaredTarget =
        declareOutcome && finalTaskId
          ? selectedOutcomeStatusId || (allowedTransitions.length === 1 ? allowedTransitions[0].id : null)
          : null;

      const { error } = await supabase.from("daily_logs").insert({
        user_id: data.user_id,
        project_id: data.project_id === MISC_PROJECT_ID ? null : data.project_id || null,
        task_id: finalTaskId,
        status_id: activeStatusId,
        hours_status_id: activeStatusId,
        declared_transition_to: declaredTarget,
        declared_outcome_status_id: declaredTarget,
        category: data.category,
        hours: data.hours,
        description: data.description || "",
        log_date: data.log_date,
        status: "submitted",
        is_late: false,
        is_overtime: isOvertime,
      } as any);

      if (error) throw error;

      // Advance task stage via validated RPC if admin ticked "Change Task Status"
      if (declaredTarget && finalTaskId) {
        const { error: outcomeError } = await declareStageOutcome(finalTaskId, declaredTarget, "admin");
        if (outcomeError) {
          toast.warning(
            t("logs:admin.addModal.toasts.statusUpdateFailed", { message: translateError(outcomeError) })
          );
        }
      }

      await supabase.from("audit_logs").insert({
        actor_id: currentUser?.id,
        action: "log.admin_added",
        target_entity: "daily_logs",
        target_id: data.user_id,
        metadata: {
          log_date: data.log_date,
          hours: data.hours,
          added_for_user: data.user_id,
          task_id: finalTaskId,
          declared_outcome_status_id: declaredTarget,
        },
      });

      toast.success(t("logs:admin.addModal.toasts.addedSuccess"));
      setOpen(false);
      resetDialogState();
      queryClient.invalidateQueries({ queryKey: ["admin-logs"] });
      queryClient.invalidateQueries({ queryKey: ["project-logs"] });
      queryClient.invalidateQueries({ queryKey: ["employee-project-tasks"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        setOpen(val);
        if (!val) resetDialogState();
      }}
    >
      {!preset && (
        <DialogTrigger asChild>
          <Button>
            <Plus className="w-4 h-4 me-2" /> {t("logs:admin.addModal.button")}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="z1-drawer max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden sm:max-w-lg">
        <DialogHeader className="px-6 pt-6 pb-4 shrink-0 border-b">
          <DialogTitle>{preset ? tx("Add work log") : t("logs:admin.addModal.title")}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0">
            <div className="z1-grid flex-1 overflow-y-auto px-6 py-4 space-y-4">
              <FormField
                control={form.control}
                name="user_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("logs:admin.addModal.employee")}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t("logs:admin.addModal.selectEmployee")} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {employees.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.full_name}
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
                name="log_date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("logs:admin.addModal.date")}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} max={getPKTDateString()} />
                    </FormControl>
                    {isNonWorkingDayForEmployee && (
                      <p className="text-xs font-medium text-destructive">
                        Selected date is a non-working day for {selectedEmployee?.full_name}. Logs cannot be added on non-working days.
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="project_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("logs:admin.addModal.project")}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value} disabled={!selectedUserId}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={
                                !selectedUserId
                                  ? t("logs:admin.addModal.selectEmployeeFirst")
                                  : loadingProjects
                                    ? t("common:loading")
                                    : t("logs:admin.addModal.project")
                              }
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {userProjects.length > 0 ? (
                            <>
                              {userProjects.map((p: any) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.name}
                                </SelectItem>
                              ))}
                              <SelectItem value={MISC_PROJECT_ID}>{t("logs:miscellaneous")}</SelectItem>
                            </>
                          ) : (
                            <div className="p-2 text-xs text-muted-foreground text-center">
                              {selectedUserId
                                ? t("logs:admin.addModal.noAssignedProjects")
                                : t("logs:admin.addModal.pleaseSelectEmployee")}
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
                      <FormLabel>{t("logs:admin.addModal.category")}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("logs:admin.addModal.category")} />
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
              </div>

              {selectedUserId && selectedProjectId && selectedProjectId !== MISC_PROJECT_ID && (
                <div className="z1-full"><TaskOutcomeSelector
                  tasks={tasksWithRemaining}
                  loadingTasks={loadingTasks}
                  selectedTaskId={selectedTaskId}
                  onSelectTask={(tid) => form.setValue("task_id", tid, { shouldDirty: true })}
                  selectedTask={selectedTask}
                  workflowStatuses={workflowStatuses}
                  allowedTransitions={allowedTransitions}
                  declareOutcome={declareOutcome}
                  onDeclareOutcomeChange={setDeclareOutcome}
                  selectedOutcomeStatusId={selectedOutcomeStatusId}
                  onOutcomeStatusChange={setSelectedOutcomeStatusId}
                  required={false}
                  checkboxId="admin-declare-outcome"
                /></div>
              )}

              <FormField
                control={form.control}
                name="hours"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("logs:admin.addModal.hours")}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.25"
                        min="0.25"
                        max="24"
                        {...field}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="z1-full">
                    <FormLabel>{t("logs:admin.addModal.descriptionOptional")}</FormLabel>
                    <FormControl>
                      <ClassicEditor
                        rows={3}
                        variant="full"
                        value={field.value || ""}
                        onChange={field.onChange}
                        placeholder={t("logs:admin.addModal.descriptionPlaceholder")}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <DialogFooter className="px-6 py-4 shrink-0 border-t bg-background">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t("common:cancel")}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? t("common:saving") : preset ? tx("Add log") : t("logs:admin.addModal.saveLog")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
