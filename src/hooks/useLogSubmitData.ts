import { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TASK_TIMERS_QUERY_KEY } from "@/hooks/useTaskTimers";
import {
  isTaskTimerEligibleRole,
  roundSecondsToLogHours,
  type TaskTimerSession,
} from "@/lib/taskTimer";
import { useWorkSettings, getPKTDateString, getPKTISOString, isPastLogGrace } from "@/hooks/useWorkSettings";
import { useServerClock } from "@/hooks/useServerClock";
import {
  addDaysToDateStr,
  formatHourlyLeaveWindow,
  getActiveHourlyLeave,
  getDailyRegularLogCap,
  getFullDayLeaveForDate,
  getHourlyLeaveAdjustedLogDeadlineMs,
} from "@/lib/hourlyLeave";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { MISC_PROJECT_ID, formatDecimal, getPlainTextLength } from "@/lib/utils";
import { declareStageOutcome, getAllowedTransitions, getStatusDisplay } from "@/lib/workflow";
import { getUnfinishedDependencies, isDependencyWarnTarget } from "@/lib/dependencies";
import { getMinDateStr, getPreviousWorkingDay, isWithinLogEditWindow } from "@/utils/logDateUtils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";

export function useLogSubmitData() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const timerSessionId = searchParams.get("timerSessionId");
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { shiftStart, shiftEnd: resolvedShiftEnd, workingDays, workingDaysOfWeek, expectedDailyHours, breakMinutes } = useWorkSettings();
  const overtimeEnabled = profile?.overtime_enabled ?? false;

  const prefilledTimerIdRef = useRef<string | null>(null);
  const outcomePrefilledTimerIdRef = useRef<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [selectedDraftIds, setSelectedDraftIds] = useState<Set<string>>(new Set());
  const [bulkDeleteDraftOpen, setBulkDeleteDraftOpen] = useState(false);
  const transitionsRef = useRef<any[]>([]);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [declareOutcome, setDeclareOutcome] = useState(false);
  const [selectedOutcomeStatusId, setSelectedOutcomeStatusId] = useState<string>("");
  const [dependencyWarning, setDependencyWarning] = useState("");

  // Prevent leaving or closing the page while logs are actively being submitted
  useEffect(() => {
    if (!submitting) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
      return "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [submitting]);

  const today = getPKTDateString();
  const isTaskBasedMode = Boolean(
    isTaskTimerEligibleRole(profile?.role) && profile?.task_timer_enabled !== false
  );

  // 0. Task Based Logs session pre-fill (?timerSessionId=... or auto-attach pending session in Task Based mode)
  const { data: activeTimerSession = null } = useQuery<TaskTimerSession | null>({
    queryKey: ["log-submit-timer-session", user?.id, timerSessionId, isTaskBasedMode],
    queryFn: async () => {
      if (!user?.id) return null;
      if (!timerSessionId && !isTaskBasedMode) return null;

      let query = (supabase as any)
        .from("task_timer_sessions")
        .select("*, tasks(id, title, translations), projects(id, name, translations)")
        .eq("user_id", user.id)
        .in("status", ["paused", "completed"]);

      if (timerSessionId) {
        query = query.eq("id", timerSessionId);
      } else {
        query = query.order("updated_at", { ascending: false }).limit(1);
      }

      const { data, error } = await query.maybeSingle();
      if (error || !data) return null;
      return data as TaskTimerSession;
    },
    enabled: !!user?.id && (!!timerSessionId || isTaskBasedMode),
    staleTime: 10_000,
  });

  const clearTimerPrefill = () => {
    prefilledTimerIdRef.current = null;
    outcomePrefilledTimerIdRef.current = null;
    if (searchParams.has("timerSessionId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("timerSessionId");
      setSearchParams(next, { replace: true });
    }
  };

  // 1. Fetch draft logs from database (and attach any linked task timer session for edit locking)
  const { data: allPendingLogs = [] } = useQuery({
    queryKey: ["my-draft-logs", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("daily_logs")
        .select("*, projects(name), tasks(title)")
        .eq("user_id", user!.id)
        .eq("status", "draft")
        .order("created_at", { ascending: true });
      const drafts = (data || []) as any[];
      if (drafts.length === 0) return [];

      const draftIds = drafts.map((d) => d.id);
      const { data: linkedTimers } = await (supabase as any)
        .from("task_timer_sessions")
        .select("id, daily_log_id, project_id, task_id, accumulated_seconds, logged_hours")
        .eq("user_id", user!.id)
        .in("daily_log_id", draftIds);

      const timerByDraftId: Record<string, any> = {};
      (linkedTimers || []).forEach((ts: any) => {
        if (ts.daily_log_id) timerByDraftId[ts.daily_log_id] = ts;
      });

      return drafts.map((d) => ({
        ...d,
        _timer_session: timerByDraftId[d.id] || null,
      }));
    },
    enabled: !!user?.id,
  });

  // 3. Per-employee log edit days override
  const { data: perEmployeeLogEditDays } = useQuery({
    queryKey: ["my-log-edit-days", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("users").select("log_edit_days").eq("id", user!.id).single();
      return data?.log_edit_days ?? null;
    },
    enabled: !!user?.id,
  });

  const effectiveLogEditDays = perEmployeeLogEditDays ?? 1;
  const minDate = getMinDateStr(10);

  // 3b. Approved leave requests overlapping the editable date range (+1 day for overnight)
  const { data: approvedLeaves = [] } = useQuery({
    queryKey: ["my-approved-leaves-range", user?.id, minDate, today],
    queryFn: async () => {
      const maxD = addDaysToDateStr(today, 1);
      const { data } = await supabase
        .from("leave_requests")
        .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .gte("end_date", minDate)
        .lte("start_date", maxD);
      return (data || []) as any[];
    },
    enabled: !!user?.id,
    staleTime: 30000,
    refetchInterval: 30000,
  });

  const { serverNowMs } = useServerClock(approvedLeaves);

  const activeHourlyLeaveNow = useMemo(
    () => getActiveHourlyLeave(approvedLeaves, serverNowMs),
    [approvedLeaves, serverNowMs]
  );

  const getApprovedFullDayLeaveForDate = (dateStr: string) =>
    getFullDayLeaveForDate(approvedLeaves, dateStr);

  const getDailyCapForDate = (dateStr: string) =>
    getDailyRegularLogCap(approvedLeaves, dateStr, shiftStart, resolvedShiftEnd, breakMinutes);

  // 4. Log totals for recent range
  const { data: logsTotals = {}, isFetched: logsTotalsFetched } = useQuery({
    queryKey: ["my-logs-totals-range", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("daily_logs")
        .select("log_date, hours")
        .eq("user_id", user!.id)
        .eq("status", "submitted")
        .gte("log_date", minDate);

      const totals: Record<string, number> = {};
      data?.forEach((l: any) => {
        totals[l.log_date] = (totals[l.log_date] || 0) + Number(l.hours);
      });
      return totals;
    },
    staleTime: 30000,
    enabled: !!user?.id,
  });

  // Default to the previous working day (same one the missing-log alert checks) while it has
  // nothing submitted. Once anything is submitted for it, the page defaults to today
  // (or, if today is a non-working day and overtime is not enabled, falls back to the most recent
  // valid working day within the edit window so the user can still submit missed logs).
  const profileWorkingDaysOfWeek = normalizeWorkingDaysOfWeek(
    profile?.working_days_of_week ?? workingDaysOfWeek,
    profile?.working_days || workingDays || 5
  );
  const missed = getPreviousWorkingDay(profileWorkingDaysOfWeek);
  const createdAtDate = profile?.created_at ? profile.created_at.split("T")[0] : null;
  const isTodayNonWorkingDay = !overtimeEnabled && !isWorkingDay(today, profileWorkingDaysOfWeek);
  const missedDate =
    logsTotalsFetched && perEmployeeLogEditDays !== undefined &&
      profile && profile.role !== "admin" && !missed.isNonWorkingToday &&
      !(createdAtDate && missed.targetDateStr <= createdAtDate) &&
      !logsTotals[missed.targetDateStr] &&
      isWithinLogEditWindow(missed.targetDateStr, today, effectiveLogEditDays, profileWorkingDaysOfWeek)
      ? missed.targetDateStr
      : isTodayNonWorkingDay &&
        isWithinLogEditWindow(missed.targetDateStr, today, effectiveLogEditDays, profileWorkingDaysOfWeek)
        ? missed.targetDateStr
        : null;
  const defaultDate = missedDate ?? today;

  // 5. Form schema (Task Based Logs always enforces assigned tasks only)
  const restrictLogs = isTaskBasedMode || profile?.restrict_logs !== false;
  const schema = z.object({
    project_id: z
      .string()
      .min(1, "Please select a project")
      .refine((v) => v !== MISC_PROJECT_ID, "Please select an assigned project"),
    category: z.string().min(1, "Category is required"),
    hours: z.number().min(0.016, "Min 1 minute").max(24, "Max 24 hours"),
    description: z.string().refine((v) => getPlainTextLength(v) >= 20, "Min 20 characters"),
    log_date: z.string().min(1, "Date is required").refine((v) => {
      if (overtimeEnabled) return true;
      return isWorkingDay(v, profileWorkingDaysOfWeek);
    }, "Cannot submit logs on a non-working day").refine((v) => {
      return isWithinLogEditWindow(v, today, effectiveLogEditDays, profileWorkingDaysOfWeek);
    }, "You are not allowed to edit logs for this date").refine((v) => {
      if (overtimeEnabled) return true;
      const total = logsTotals[v] || 0;
      return total < 24;
    }, "This day already has the maximum hours logged"),
    task_id: z.string().nullable().optional(),
  }).refine((data) => {
    if (data.project_id && data.project_id !== MISC_PROJECT_ID) {
      if (restrictLogs) {
        // Require Assigned Tasks: must select an assigned task; 'other' is not allowed
        return !!data.task_id && data.task_id !== "other";
      }
      return !!data.task_id;
    }
    return false;
  }, {
    message: restrictLogs ? "Please select an assigned task" : "Please select a task (or 'Other')",
    path: ["task_id"],
  });

  // 6. User projects query
  const { data: projects = [] } = useQuery({
    queryKey: ["my-projects", user?.id],
    queryFn: async () => {
      const { data: memberships } = await supabase
        .from("project_members")
        .select("project_id, projects(id, name, status)")
        .eq("user_id", user!.id)
        .is("removed_at", null);
      return (memberships || [])
        .map((m: any) => m.projects)
        .filter((p: any) => p && p.status === "active")
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
    },
    enabled: !!user?.id,
  });

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { project_id: "", category: "", hours: 1, description: "", log_date: today, task_id: null },
  });

  const appliedMissedDate = useRef(false);
  useEffect(() => {
    if (!missedDate || appliedMissedDate.current || editId) return;
    appliedMissedDate.current = true;
    if (form.getValues("log_date") === today) form.setValue("log_date", missedDate);
  }, [missedDate, editId, today, form]);

  const descValue = form.watch("description");
  const selectedDate = form.watch("log_date");
  const selectedProjectId = form.watch("project_id");

  // Only drafts for the selected date are shown and submitted.
  const pendingLogs = useMemo(
    () => allPendingLogs.filter((l: any) => l.log_date === selectedDate),
    [allPendingLogs, selectedDate]
  );
  useEffect(() => setSelectedDraftIds(new Set()), [selectedDate]);

  const declaredTaskIds = useMemo(() => {
    const ids: string[] = [];
    pendingLogs.forEach((l: any) => {
      if (l.declared_outcome_status_id && l.task_id && !ids.includes(l.task_id)) ids.push(l.task_id);
    });
    return ids;
  }, [pendingLogs]);

  // Fetch declared moves for tasks
  const { data: declaredMoves = [] } = useQuery({
    queryKey: ["logsubmit-declared-moves", declaredTaskIds.join(",")],
    queryFn: async () => {
      if (declaredTaskIds.length === 0) return [];
      const { data: tasks } = await supabase
        .from("tasks")
        .select("id, title, status_id, projects(workflow_template_id)")
        .in("id", declaredTaskIds);
      const templateIds = [...new Set((tasks || []).map((t: any) => t.projects?.workflow_template_id).filter(Boolean))] as string[];
      const { data: statuses } = templateIds.length > 0
        ? await supabase.from("workflow_statuses").select("id, name, color").in("workflow_template_id", templateIds)
        : { data: [] as any[] };
      const targetByTask: Record<string, string> = {};
      pendingLogs.forEach((l: any) => {
        if (l.declared_outcome_status_id && l.task_id && !targetByTask[l.task_id]) targetByTask[l.task_id] = l.declared_outcome_status_id;
      });
      return (tasks || []).map((t: any) => ({
        taskId: t.id,
        title: t.title,
        fromStatusId: t.status_id,
        toStatusId: targetByTask[t.id] || "",
        statuses: statuses || [],
      }));
    },
    enabled: declaredTaskIds.length > 0,
  });


  // 7. Workflow statuses query
  const { data: workflowStatuses } = useQuery({
    queryKey: ["logsubmit-workflow", selectedProjectId],
    queryFn: async () => {
      const { data: proj } = await supabase
        .from("projects")
        .select("workflow_template_id")
        .eq("id", selectedProjectId!)
        .single();
      if (!proj?.workflow_template_id) return null;
      const [statusesRes, transitionsRes] = await Promise.all([
        supabase.from("workflow_statuses").select("*").eq("workflow_template_id", proj.workflow_template_id),
        supabase.from("workflow_transitions").select("*").eq("workflow_template_id", proj.workflow_template_id),
      ]);
      transitionsRef.current = transitionsRes.data || [];
      return statusesRes.data || [];
    },
    enabled: !!selectedProjectId && selectedProjectId !== MISC_PROJECT_ID,
  });

  // 8. User project role query
  const { data: logSubmitUserRoleId } = useQuery({
    queryKey: ["logsubmit-user-project-role", selectedProjectId, user?.id],
    queryFn: async () => {
      if (!user?.id || !selectedProjectId) return null;
      const { data } = await supabase
        .from("project_members")
        .select("project_role_id")
        .eq("project_id", selectedProjectId)
        .eq("user_id", user.id)
        .is("removed_at", null)
        .maybeSingle();
      return data?.project_role_id ?? null;
    },
    enabled: !!user?.id && !!selectedProjectId && selectedProjectId !== MISC_PROJECT_ID,
  });

  const isLogSubmitSystemAdmin = profile?.role === "admin" || profile?.role === "project_manager";

  const editingLog = useMemo(() =>
    editId ? allPendingLogs.find((l: any) => l.id === editId) : null,
    [editId, allPendingLogs]
  );
  const editingTaskId = editingLog?.task_id || null;
  const editingTimerSession = editingLog?._timer_session || null;
  const isTimerLocked = Boolean(
    (!editId && activeTimerSession) || (editId && editingTimerSession)
  );
  const lockedTimerHours = !editId && activeTimerSession
    ? roundSecondsToLogHours(activeTimerSession.accumulated_seconds)
    : editId && editingTimerSession
    ? (Number(editingTimerSession.logged_hours) || roundSecondsToLogHours(editingTimerSession.accumulated_seconds))
    : null;

  // 9. Available tasks query
  const { data: availableTasks = [] } = useQuery({
    queryKey: ["my-project-tasks", selectedProjectId, user?.id, workflowStatuses, editingTaskId],
    queryFn: async () => {
      const doneStatusIds = (workflowStatuses || [])
        .filter((s: any) => s.category === "done")
        .map((s: any) => s.id);

      const inProgressStatusIds = new Set(
        (workflowStatuses || [])
          .filter((s: any) => s.category === "in_progress")
          .map((s: any) => s.id)
      );

      // Check sprints for this project to find active sprint(s)
      const { data: sprintsData, error: sprintsError } = await supabase
        .from("sprints")
        .select("id, status")
        .eq("project_id", selectedProjectId!);

      if (sprintsError) {
        console.error("my-project-tasks sprints", sprintsError);
      }

      const activeSprintIds = new Set(
        (sprintsData || [])
          .filter((s: any) => s.status === "active")
          .map((s: any) => s.id)
      );
      const hasActiveSprint = activeSprintIds.size > 0;

      // Do not embed parent via PostgREST (PGRST200 / schema-cache issues).
      // Fetch assigned tasks, then load parent titles in a second query (RLS allows
      // reading parents when the user is assigned to a child).
      let query = supabase
        .from("tasks")
        .select("id, title, priority, estimated_hours, status, status_id, is_flagged, parent_id, sprint_id")
        .eq("project_id", selectedProjectId!)
        .eq("assigned_to", user!.id)
        .order("title");

      if (doneStatusIds.length > 0 && !editingTaskId) {
        query = query.not("status_id", "in", `(${doneStatusIds.join(",")})`);
      }

      const { data: tasks, error: tasksError } = await query;
      if (tasksError) {
        console.error("my-project-tasks", tasksError);
        toast.error(tasksError.message || "Failed to load tasks");
        return [];
      }
      if (!tasks) return [];

      const filteredTasks = tasks.filter((t: any) => {
        const isEditingThisTask = Boolean(editingTaskId && t.id === editingTaskId);
        if (!isEditingThisTask) {
          if (t.status_id && doneStatusIds.includes(t.status_id)) return false;
          if (t.status && ["completed", "done"].includes(String(t.status).toLowerCase())) return false;
        }

        // If an active sprint exists for this project:
        // Show tasks in the active sprint + any tasks in progress (Option B / Union)
        if (hasActiveSprint) {
          const inActiveSprint = t.sprint_id && activeSprintIds.has(t.sprint_id);
          const inProgress = (t.status_id && inProgressStatusIds.has(t.status_id)) ||
            String(t.status || "").toLowerCase() === "in_progress";

          return inActiveSprint || inProgress || isEditingThisTask;
        }

        // When no active sprint exists: show all assigned tasks (non-done, plus editing task)
        return true;
      });

      if (filteredTasks.length === 0) return [];

      const parentIds = [
        ...new Set(
          filteredTasks.map((t: any) => t.parent_id).filter((id: string | null): id is string => !!id)
        ),
      ];
      const parentTitleById: Record<string, string> = {};
      if (parentIds.length > 0) {
        const { data: parents, error: parentsError } = await supabase
          .from("tasks")
          .select("id, title")
          .in("id", parentIds);
        if (parentsError) {
          console.error("my-project-tasks parents", parentsError);
        } else {
          (parents || []).forEach((p: any) => {
            parentTitleById[p.id] = p.title;
          });
        }
      }

      const taskIds = filteredTasks.map((t: any) => t.id);
      const { data: logs } = await supabase
        .from("daily_logs")
        .select("task_id, hours")
        .in("task_id", taskIds)
        .neq("status", "draft");
      const loggedMap: Record<string, number> = {};
      (logs || []).forEach((l: any) => {
        loggedMap[l.task_id] = (loggedMap[l.task_id] || 0) + Number(l.hours || 0);
      });
      return filteredTasks.map((t: any) => ({
        ...t,
        parent: t.parent_id && parentTitleById[t.parent_id]
          ? { title: parentTitleById[t.parent_id] }
          : null,
        logged_hours: loggedMap[t.id] || 0,
      }));
    },
    enabled: !!selectedProjectId && selectedProjectId !== MISC_PROJECT_ID && !!user?.id && workflowStatuses !== undefined,
  });

  // 10. Date logs query for currently selected date
  const { data: dateLogs = [] } = useQuery({
    queryKey: ["my-logs-date", user?.id, selectedDate],
    queryFn: async () => {
      if (!selectedDate) return [];
      const { data } = await supabase
        .from("daily_logs")
        .select("*, projects(name)")
        .eq("user_id", user!.id)
        .eq("log_date", selectedDate)
        .eq("status", "submitted")
        .order("created_at", { ascending: false });
      return data || [];
    },
    enabled: !!user?.id && !!selectedDate,
  });

  const submittedHours = useMemo(() => dateLogs.reduce((sum, l) => sum + Number(l.hours), 0), [dateLogs]);
  const pendingHoursForSelectedDate = useMemo(() =>
    pendingLogs.filter((p: any) => p.log_date === selectedDate && p.id !== editId).reduce((sum: number, l: any) => sum + Number(l.hours), 0),
    [pendingLogs, selectedDate, editId]
  );

  const totalHoursForSelectedDate = submittedHours + pendingHoursForSelectedDate;
  const logsAreAllForToday = useMemo(() =>
    pendingLogs.length > 0 && pendingLogs.every((log: any) => log.log_date === today),
    [pendingLogs, today]
  );

  const tasksWithRemaining = useMemo(() => {
    const pendingMap: Record<string, number> = {};
    allPendingLogs.forEach((l: any) => {
      if (l.task_id) {
        pendingMap[l.task_id] = (pendingMap[l.task_id] || 0) + Number(l.hours || 0);
      }
    });
    return availableTasks.map((t: any) => ({
      ...t,
      remaining_hours: t.estimated_hours
        ? Math.max(t.estimated_hours - (t.logged_hours || 0) - (pendingMap[t.id] || 0), 0)
        : null,
    }));
  }, [availableTasks, allPendingLogs]);

  const selectedTaskId = form.watch("task_id");
  const selectedTask = selectedTaskId ? availableTasks.find((t: any) => t.id === selectedTaskId) : null;

  const allowedTransitions = useMemo(() => {
    if (!selectedTask?.status_id || !workflowStatuses) return [];
    return getAllowedTransitions(
      workflowStatuses,
      transitionsRef.current,
      selectedTask.status_id,
      logSubmitUserRoleId ?? null,
      isLogSubmitSystemAdmin
    );
  }, [selectedTask?.status_id, workflowStatuses, logSubmitUserRoleId, isLogSubmitSystemAdmin]);

  useEffect(() => {
    if (declareOutcome && allowedTransitions.length === 1) {
      setSelectedOutcomeStatusId(allowedTransitions[0].id);
    }
  }, [declareOutcome, allowedTransitions]);

  // Apply Task Timer pre-fill once per timerSessionId
  useEffect(() => {
    if (!activeTimerSession || editId) return;
    if (prefilledTimerIdRef.current === activeTimerSession.id) return;
    prefilledTimerIdRef.current = activeTimerSession.id;

    const roundedHours = roundSecondsToLogHours(activeTimerSession.accumulated_seconds);
    form.setValue("log_date", today, { shouldValidate: true });
    form.setValue("project_id", activeTimerSession.project_id, { shouldValidate: true });
    form.setValue("task_id", activeTimerSession.task_id, { shouldValidate: true });
    form.setValue("hours", roundedHours, { shouldValidate: true });
  }, [activeTimerSession, editId, form, today]);

  // When pre-filled from a Completed timer, pre-check Declare Stage Outcome with a suggested status
  useEffect(() => {
    if (!activeTimerSession || activeTimerSession.status !== "completed" || editId) return;
    if (outcomePrefilledTimerIdRef.current === activeTimerSession.id) return;
    if (!selectedTask || selectedTask.id !== activeTimerSession.task_id) return;
    if (selectedTask.is_flagged || allowedTransitions.length === 0) return;

    outcomePrefilledTimerIdRef.current = activeTimerSession.id;
    setDeclareOutcome(true);
    const doneTransition = allowedTransitions.find((st: any) => st.category === "done");
    if (doneTransition) {
      setSelectedOutcomeStatusId(doneTransition.id);
    } else if (allowedTransitions.length === 1) {
      setSelectedOutcomeStatusId(allowedTransitions[0].id);
    }
  }, [activeTimerSession, editId, selectedTask, allowedTransitions]);

  // When 'other' is selected, automatically ensure a default status is selected
  useEffect(() => {
    if (selectedTaskId === "other" && workflowStatuses && workflowStatuses.length > 0) {
      const activeStatuses = workflowStatuses.filter((s: any) => !s.retired);
      const exists = activeStatuses.some((s: any) => s.id === selectedOutcomeStatusId);
      if (!exists) {
        const defaultStatus = activeStatuses.find((s: any) => s.category === "in_progress") || activeStatuses[0];
        if (defaultStatus) {
          setSelectedOutcomeStatusId(defaultStatus.id);
        }
      }
    }
  }, [selectedTaskId, workflowStatuses, selectedOutcomeStatusId]);

  const pendingOutcomeStatusId = declareOutcome
    ? (selectedOutcomeStatusId || (allowedTransitions.length === 1 ? allowedTransitions[0].id : ""))
    : "";

  useEffect(() => {
    if (!pendingOutcomeStatusId || !selectedTask?.id || !workflowStatuses) {
      setDependencyWarning("");
      return;
    }
    const targetStatus = workflowStatuses.find((s: any) => s.id === pendingOutcomeStatusId);
    if (!targetStatus || !isDependencyWarnTarget(targetStatus.category)) {
      setDependencyWarning("");
      return;
    }
    let cancelled = false;
    getUnfinishedDependencies(selectedTask.id, workflowStatuses).then((deps) => {
      if (cancelled) return;
      setDependencyWarning(
        deps.length > 0 ? `Unfinished dependencies: ${deps.map((d) => d.title).join(", ")}` : ""
      );
    });
    return () => {
      cancelled = true;
    };
  }, [pendingOutcomeStatusId, selectedTask?.id, workflowStatuses]);

  const isLocked = !overtimeEnabled && profile?.role !== "admin" && (
    selectedDate === today
      ? submittedHours > 0
      : submittedHours >= 8
  );

  const selectedDateFullDayLeave = getApprovedFullDayLeaveForDate(selectedDate);
  const selectedDateApprovedLeave = activeHourlyLeaveNow || selectedDateFullDayLeave;
  const isOnApprovedLeaveForSelectedDate =
    !!activeHourlyLeaveNow || (!!selectedDateFullDayLeave && profile?.role !== "admin");
  const selectedDateCap = getDailyCapForDate(selectedDate);

  const isManualEntryBlocked = isTaskBasedMode && !activeTimerSession && !editId;

  const onAddLog = async (data: any) => {
    if (isTaskBasedMode && !activeTimerSession && !editId) {
      toast.error("Task Based Logs is active. Please start and pause or finish a task timer to add a log entry.");
      return;
    }
    if (activeHourlyLeaveNow) {
      toast.error(`Work log actions are paused during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    if (profile?.role !== "admin" && getApprovedFullDayLeaveForDate(data.log_date)) {
      toast.error("You cannot add work logs on an approved full-day leave.");
      return;
    }
    const enforcedHours =
      lockedTimerHours !== null ? lockedTimerHours : Number(data.hours);
    const currentHours = enforcedHours;
    const maxDaily = 24;
    const prevEditHours = editingLog && editingLog.log_date === data.log_date ? Number(editingLog.hours) : 0;
    const effectivePending = Math.max(0, pendingHoursForSelectedDate - prevEditHours);

    if (submittedHours + effectivePending + currentHours > maxDaily + 0.01 && profile?.role !== "admin") {
      toast.error(`You can only log up to ${maxDaily} hours per day. You have already logged ${formatDecimal(submittedHours)}h and have ${formatDecimal(effectivePending)}h pending.`);
      return;
    }

    // Enforce daily regular hours cap when approved timed hourly leave exists on data.log_date
    const dateCap = getDailyCapForDate(data.log_date);
    let markAsOvertime = false;
    if (dateCap) {
      const projectedTotal = submittedHours + effectivePending + currentHours;
      const isReducingDraft = !!editingLog && currentHours < prevEditHours;
      if (projectedTotal > dateCap.maxRegularHours + 0.001 && !isReducingDraft) {
        if (overtimeEnabled) {
          markAsOvertime = true;
        } else {
          toast.error(
            `Regular work logs (${formatDecimal(projectedTotal)}h) exceed the ${formatDecimal(dateCap.maxRegularHours)}h cap for ${data.log_date} (${formatDecimal(dateCap.workHours)}h work hours minus ${formatDecimal(dateCap.leaveHoursInShift)}h approved hourly leave).`
          );
          return;
        }
      }
    }
    if (declareOutcome && allowedTransitions.length > 1 && !selectedOutcomeStatusId) {
      toast.error("Select the stage that actually happened before adding the log.");
      return;
    }
    if (declareOutcome && selectedTask?.is_flagged) {
      toast.error(`Cannot declare stage outcome for "${selectedTask.title}" — it is blocked by an active blocker.`);
      return;
    }
    const isOther = data.task_id === "other";
    if (isOther && !selectedOutcomeStatusId && workflowStatuses && workflowStatuses.length > 0) {
      toast.error("Please select a status for the task before adding the log.");
      return;
    }
    const declaredTarget = isOther
      ? (selectedOutcomeStatusId || null)
      : (declareOutcome
        ? (selectedOutcomeStatusId || (allowedTransitions.length === 1 ? allowedTransitions[0].id : ""))
        : "");

    try {
      const resolvedProjectId = !editId && activeTimerSession
        ? activeTimerSession.project_id
        : editId && editingTimerSession
        ? editingTimerSession.project_id
        : data.project_id;
      const resolvedTaskIdRaw = !editId && activeTimerSession
        ? activeTimerSession.task_id
        : editId && editingTimerSession
        ? editingTimerSession.task_id
        : (isOther ? null : (data.task_id || null));

      if (!resolvedProjectId || resolvedProjectId === MISC_PROJECT_ID) {
        toast.error("Please select an assigned project.");
        return;
      }
      const finalTaskId = resolvedTaskIdRaw;
      const cleanProjectId = resolvedProjectId;

      if (editId) {
        const hoursStatusId = isOther ? (declaredTarget || null) : (selectedTask?.status_id || null);
        const { error } = await supabase.from("daily_logs").update({
          project_id: cleanProjectId,
          category: data.category,
          hours: enforcedHours,
          description: data.description,
          log_date: data.log_date,
          task_id: finalTaskId,
          hours_status_id: hoursStatusId,
          declared_transition_to: declaredTarget || null,
          declared_outcome_status_id: declaredTarget || null,
        }).eq("id", editId).eq("status", "draft");
        if (error) throw error;
        setEditId(null);
        toast.success("Log updated");
      } else {
        const hoursStatusId = isOther ? (declaredTarget || null) : (selectedTask?.status_id || null);
        const { data: insertedLog, error } = await supabase
          .from("daily_logs")
          .insert({
            user_id: user!.id,
            project_id: cleanProjectId,
            category: data.category,
            hours: enforcedHours,
            description: data.description,
            log_date: data.log_date,
            status: "draft",
            is_late: false,
            is_overtime: markAsOvertime,
            task_id: finalTaskId,
            hours_status_id: hoursStatusId,
            declared_transition_to: declaredTarget || null,
            declared_outcome_status_id: declaredTarget || null,
          })
          .select("id")
          .single();
        if (error) throw error;

        // Link & archive active Task Timer session if this draft was pre-filled from a timer
        if (activeTimerSession && insertedLog?.id) {
          const { error: timerErr } = await (supabase.rpc as any)("mark_task_timer_session_logged", {
            p_session_id: activeTimerSession.id,
            p_daily_log_id: insertedLog.id,
            p_logged_hours: enforcedHours,
          });
          if (timerErr) {
            console.error("Failed to mark timer session logged:", timerErr);
            // Roll back the orphaned draft so the user never ends up with an unlinked draft
            await supabase
              .from("daily_logs")
              .delete()
              .eq("id", insertedLog.id)
              .eq("status", "draft");
            throw timerErr;
          }
          queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
          queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
          clearTimerPrefill();
        }
        toast.success("Log added to list");
      }
      queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      form.reset({ ...form.getValues(), hours: 1, description: "", task_id: null });
      setDeclareOutcome(false);
      setSelectedOutcomeStatusId("");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const startEdit = (log: any) => {
    setEditId(log.id);
    const isOtherLog = !log.task_id && log.project_id && log.project_id !== MISC_PROJECT_ID && (log.declared_outcome_status_id || log.declared_transition_to);
    setDeclareOutcome(isOtherLog ? false : !!log.declared_outcome_status_id);
    setSelectedOutcomeStatusId(log.declared_outcome_status_id || log.hours_status_id || "");
    form.reset({
      project_id: log.project_id || "",
      category: log.category,
      hours: log.hours,
      description: log.description,
      log_date: log.log_date,
      task_id: log.task_id || (isOtherLog ? "other" : null),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditId(null);
    setDeclareOutcome(false);
    setSelectedOutcomeStatusId("");
    prefilledTimerIdRef.current = null;
    outcomePrefilledTimerIdRef.current = null;
    form.reset({ project_id: "", category: "", hours: 1, description: "", log_date: defaultDate, task_id: null });
  };

  const removePendingLog = async (logId: string) => {
    if (activeHourlyLeaveNow) {
      toast.error(`Cannot delete drafts during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    try {
      const { error } = await supabase.from("daily_logs").delete().eq("id", logId).eq("status", "draft");
      if (error) throw error;
      if (editId === logId) cancelEdit();
      prefilledTimerIdRef.current = null;
      outcomePrefilledTimerIdRef.current = null;
      queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
      queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleBulkDeleteDrafts = async () => {
    if (activeHourlyLeaveNow) {
      toast.error(`Cannot delete drafts during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    const ids = Array.from(selectedDraftIds);
    if (!ids.length) return;
    const { error } = await supabase.from("daily_logs").delete().in("id", ids).eq("status", "draft");
    if (error) { toast.error(error.message); return; }
    toast.success(`${ids.length} draft log${ids.length > 1 ? "s" : ""} deleted`);
    setSelectedDraftIds(new Set());
    setBulkDeleteDraftOpen(false);
    prefilledTimerIdRef.current = null;
    outcomePrefilledTimerIdRef.current = null;
    queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
    queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
    queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
  };

  const handleSubmitAll = async () => {
    if (pendingLogs.length === 0) return;
    if (activeHourlyLeaveNow) {
      toast.error(`Cannot submit work logs during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    setSubmitting(true);
    try {
      const nowPKTStr = getPKTISOString(new Date(serverNowMs));
      const nowPKT = new Date(serverNowMs);
      const todayStr = getPKTDateString(new Date(serverNowMs));

      const isLateForDate = (logDate: string): boolean => {
        // If approved hourly leave affects this date's log deadline, use max(shift end + 30m, leave end + 30m)
        const adjustedDeadlineMs = getHourlyLeaveAdjustedLogDeadlineMs(
          logDate,
          shiftStart,
          resolvedShiftEnd,
          approvedLeaves
        );
        if (adjustedDeadlineMs !== null) {
          return serverNowMs > adjustedDeadlineMs;
        }
        if (logDate < todayStr) return true;
        if (resolvedShiftEnd && resolvedShiftEnd.includes(":")) {
          const shiftEndTrimmed = resolvedShiftEnd.substring(0, 5);
          const todayDeadline = new Date(`${todayStr}T${shiftEndTrimmed}:00+05:00`);
          if (shiftStart && resolvedShiftEnd < shiftStart) {
            todayDeadline.setDate(todayDeadline.getDate() + 1);
          }
          return isPastLogGrace(nowPKT, todayDeadline);
        }
        return false;
      };

      const overtimeFlags: Record<string, boolean> = {};
      const logsByDate: Record<string, any[]> = {};
      pendingLogs.forEach((log: any) => {
        if (!logsByDate[log.log_date]) logsByDate[log.log_date] = [];
        logsByDate[log.log_date].push(log);
      });

      for (const [date, dLogs] of Object.entries(logsByDate)) {
        const dateCap = getDailyCapForDate(date);
        const regularThreshold = dateCap ? dateCap.maxRegularHours : 8;
        const existingTotal = logsTotals[date] || 0;
        let runningTotal = existingTotal;

        for (const log of dLogs) {
          const logHours = Number(log.hours);
          const exceedsCap = runningTotal >= regularThreshold || runningTotal + logHours > regularThreshold + 0.001;
          if (dateCap && exceedsCap && !overtimeEnabled) {
            toast.error(
              `Cannot submit: regular logs for ${date} exceed the ${formatDecimal(dateCap.maxRegularHours)}h cap after approved hourly leave. Please reduce regular hours.`
            );
            setSubmitting(false);
            return;
          }
          if (overtimeEnabled) {
            overtimeFlags[log.id] = log.is_overtime || exceedsCap;
          }
          runningTotal += logHours;
        }
      }

      const createdOtherTasks: Record<string, { taskId: string; statusId: string | null }> = {};
      const otherProjectLogs = pendingLogs.filter(
        (l: any) => l.project_id && !l.task_id && (l.declared_outcome_status_id || l.declared_transition_to)
      );
      if (otherProjectLogs.length > 0) {
        await Promise.all(
          otherProjectLogs.map(async (log: any) => {
            const targetStatusId = log.declared_outcome_status_id || log.declared_transition_to || log.hours_status_id || null;
            let rpcData: any;
            let rpcError: any;

            // 1. Try 3-parameter RPC (includes selected workflow status_id)
            const res3 = await supabase.rpc(
              "create_task_for_other_log" as any,
              {
                p_project_id: log.project_id,
                p_description: log.description || "",
                p_status_id: targetStatusId,
              }
            );

            if (res3.error && (res3.error.code === "PGRST202" || res3.error.message?.includes("schema cache"))) {
              // 2. Graceful fallback if database schema cache has not yet reloaded the 3-parameter function
              const res2 = await supabase.rpc(
                "create_task_for_other_log" as any,
                {
                  p_project_id: log.project_id,
                  p_description: log.description || "",
                }
              );
              rpcData = res2.data;
              rpcError = res2.error;
            } else {
              rpcData = res3.data;
              rpcError = res3.error;
            }

            if (rpcError) throw rpcError;
            const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
            if (row?.task_id) {
              createdOtherTasks[log.id] = {
                taskId: row.task_id,
                statusId: row.status_id || null,
              };
            }
          })
        );
      }

      const touchedTaskIds = [...new Set(
        pendingLogs.filter((l: any) => l.task_id).map((l: any) => l.task_id)
      )] as string[];
      const taskStatusMap: Record<string, string | null> = {};
      if (touchedTaskIds.length > 0) {
        const { data: taskStatuses } = await supabase
          .from("tasks")
          .select("id, status_id")
          .in("id", touchedTaskIds);
        (taskStatuses || []).forEach((t: any) => { taskStatusMap[t.id] = t.status_id; });
      }

      await Promise.all(
        pendingLogs.map(async (log: any) => {
          const createdTask = createdOtherTasks[log.id];
          const resolvedTaskId = createdTask ? createdTask.taskId : (log.task_id || null);
          const activeStatusId = createdTask
            ? createdTask.statusId
            : (log.task_id ? (taskStatusMap[log.task_id] || null) : null);
          const transitionTarget = log.declared_transition_to || log.declared_outcome_status_id || null;

          const { error } = await supabase.from("daily_logs").update({
            status: "submitted",
            is_late: isLateForDate(log.log_date),
            is_overtime: overtimeFlags[log.id] || false,
            submitted_at: nowPKTStr,
            task_id: resolvedTaskId,
            status_id: activeStatusId,
            hours_status_id: log.hours_status_id || activeStatusId,
            declared_transition_to: transitionTarget,
          }).eq("id", log.id).eq("status", "draft");
          if (error) throw error;
        })
      );

      const outcomeErrors: string[] = [];
      const declaredByTask: Record<string, string> = {};
      for (const log of pendingLogs) {
        if (log.declared_outcome_status_id && log.task_id && !declaredByTask[log.task_id]) {
          declaredByTask[log.task_id] = log.declared_outcome_status_id;
        }
      }
      await Promise.all(
        Object.entries(declaredByTask).map(async ([taskId, toStatusId]) => {
          const { error } = await declareStageOutcome(taskId, toStatusId, "admin");
          if (error) outcomeErrors.push(error.message);
        })
      );
      const movedTasks = declaredMoves.filter((m: any) => m.toStatusId);
      const outcomeApplied = movedTasks.length > 0 && outcomeErrors.length === 0;

      const hasTodayLogs = pendingLogs.some((log: any) => log.log_date === todayStr);

      const { data: openSession } = await supabase
        .from("attendance")
        .select("*")
        .eq("user_id", user!.id)
        .is("clock_out", null)
        .not("clock_in", "is", null)
        .order("clock_in", { ascending: false })
        .limit(1)
        .maybeSingle();

      let clockedOut = false;
      if (openSession && hasTodayLogs && openSession.date === todayStr) {
        const { error: clockOutError } = await supabase
          .from("attendance")
          .update({ clock_out: nowPKTStr })
          .eq("id", openSession.id);
        if (clockOutError) throw clockOutError;

        await supabase.from("audit_logs").insert({
          actor_id: user!.id,
          action: "attendance.clocked_out",
          target_entity: "attendance",
          target_id: openSession.id,
          metadata: {
            clock_out: nowPKTStr,
            date: openSession.date,
            trigger: "log_submission",
          },
        });
        clockedOut = true;
      }

      await supabase.from("audit_logs").insert({
        actor_id: user!.id,
        action: "log.bulk_submitted",
        target_entity: "daily_logs",
        metadata: { count: pendingLogs.length }
      });

      setDeclareOutcome(false);
      setSelectedOutcomeStatusId("");

      const movedText = movedTasks.length === 1
        ? ` · moved to ${getStatusDisplay(movedTasks[0].statuses, movedTasks[0].toStatusId).name}`
        : ` · moved ${movedTasks.length} tasks to next stage`;
      const baseMsg = `${pendingLogs.length} log${pendingLogs.length > 1 ? "s" : ""} submitted${clockedOut ? " and clocked out" : ""}${outcomeApplied ? movedText : ""}`;

      if (outcomeErrors.length > 0) {
        toast.warning(`Logs submitted, but the stage move failed: ${outcomeErrors.join("; ")}`);
      } else {
        toast.success(`${baseMsg} successfully`);
      }

      // Submitting the missed day unlocks today; any other date keeps the missed day as default.
      form.reset({ project_id: "", category: "", hours: 1, description: "", log_date: selectedDate === missedDate ? today : defaultDate, task_id: null });
      queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      await queryClient.invalidateQueries({ queryKey: ["my-logs-date"] });
      await queryClient.invalidateQueries({ queryKey: ["my-logs"] });
      await queryClient.invalidateQueries({ queryKey: ["my-logs-totals-range"] });
      await queryClient.invalidateQueries({ queryKey: ["my-project-tasks"] });
      await queryClient.invalidateQueries({ queryKey: ["project-tasks"] });
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      await queryClient.invalidateQueries({ queryKey: ["missing-log-check"] });
      await queryClient.invalidateQueries({ queryKey: ["my-day-logs"] });
      await queryClient.invalidateQueries({ queryKey: ["my-month-logs"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      if (clockedOut) {
        await queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
        await queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
        await queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
        await queryClient.invalidateQueries({ queryKey: ["dashboard-team-today"] });
        await queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
        await queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
      }
      setShowSubmitConfirm(false);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const effectiveExpectedDailyHours = selectedDateCap ? selectedDateCap.maxRegularHours : expectedDailyHours;
  const progressPercentage =
    effectiveExpectedDailyHours > 0
      ? Math.min((totalHoursForSelectedDate / effectiveExpectedDailyHours) * 100, 100)
      : 100;
  const remainingHoursForTarget = Math.max(effectiveExpectedDailyHours - totalHoursForSelectedDate, 0);

  return {
    navigate,
    user,
    profile,
    shiftStart,
    resolvedShiftEnd,
    workingDays,
    workingDaysOfWeek: profileWorkingDaysOfWeek,
    isTodayNonWorkingDay,
    isSelectedDateNonWorkingDay: !overtimeEnabled && !isWorkingDay(selectedDate, profileWorkingDaysOfWeek),
    expectedDailyHours,
    effectiveExpectedDailyHours,
    overtimeEnabled,
    submitting,
    deleteConfirmId,
    setDeleteConfirmId,
    selectedDraftIds,
    setSelectedDraftIds,
    bulkDeleteDraftOpen,
    setBulkDeleteDraftOpen,
    isCalendarOpen,
    setIsCalendarOpen,
    deleteId,
    setDeleteId,
    editId,
    showSubmitConfirm,
    setShowSubmitConfirm,
    declareOutcome,
    setDeclareOutcome,
    selectedOutcomeStatusId,
    setSelectedOutcomeStatusId,
    dependencyWarning,
    today,
    pendingLogs,
    declaredMoves,
    effectiveLogEditDays,
    logsTotals,
    projects,
    form,
    descValue,
    selectedDate,
    selectedProjectId,
    workflowStatuses,
    availableTasks,
    dateLogs,
    submittedHours,
    pendingHoursForSelectedDate,
    totalHoursForSelectedDate,
    logsAreAllForToday,
    tasksWithRemaining,
    selectedTask,
    allowedTransitions,
    isLocked,
    selectedDateApprovedLeave,
    isOnApprovedLeaveForSelectedDate,
    isApprovedLeaveDate: (dateStr: string) => profile?.role !== "admin" && !!getApprovedFullDayLeaveForDate(dateStr),
    activeHourlyLeaveNow,
    selectedDateCap,
    onAddLog,
    activeTimerSession,
    isTaskBasedMode,
    isTimerLocked,
    isManualEntryBlocked,
    clearTimerPrefill,
    startEdit,
    cancelEdit,
    removePendingLog,
    handleBulkDeleteDrafts,
    handleSubmitAll,
    progressPercentage,
    remainingHoursForTarget,
  };
}
