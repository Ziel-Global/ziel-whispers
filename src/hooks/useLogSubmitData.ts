import { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TASK_TIMERS_QUERY_KEY } from "@/hooks/useTaskTimers";
import {
  isTaskTimerEligibleRole,
  roundSecondsToLogHours,
  type TaskTimerSession,
} from "@/lib/taskTimer";
import { useWorkSettings, getPKTDateString, isPastLogGrace } from "@/hooks/useWorkSettings";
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
import { logsApi } from "@/lib/api/logs";
import { getErrorGuidance } from "@/lib/api/sessionContracts";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { toast } from "sonner";
import { MISC_PROJECT_ID, formatDecimal, getPlainTextLength } from "@/lib/utils";
import { getAllowedTransitions, getStatusDisplay } from "@/lib/workflow";
import { getUnfinishedDependencies, isDependencyWarnTarget } from "@/lib/dependencies";
import { getMinDateStr, getPreviousWorkingDay, isWithinLogEditWindow } from "@/utils/logDateUtils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";

export function useLogSubmitData() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const timerSessionId = searchParams.get("timerSessionId");
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { state: workState, refreshState, runIdempotentCommand } = useWorkSession();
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
  const [submitAndClockOut, setSubmitAndClockOut] = useState(false);
  const submitRetryKey = useRef<string | undefined>(undefined);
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
      const res = await logsApi.getPendingTimer(timerSessionId);
      return res.session;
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

  const minDate = getMinDateStr(10);

  // 1-4 & 6. Aggregated Log Submit context (drafts, log_edit_days, approved leaves, recent totals, projects)
  const { data: submitContext, isFetched: submitContextFetched } = useQuery({
    queryKey: ["my-draft-logs", user?.id, minDate, today],
    queryFn: async () => logsApi.getSubmitContext(minDate, today),
    enabled: !!user?.id,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const allPendingLogs = submitContext?.drafts ?? [];
  const perEmployeeLogEditDays = submitContext ? submitContext.perEmployeeLogEditDays : undefined;
  const approvedLeaves = submitContext?.approvedLeaves ?? [];
  const logsTotals = submitContext?.logsTotals ?? {};
  const logsTotalsFetched = submitContextFetched;
  const projects = submitContext?.projects ?? [];

  const effectiveLogEditDays = perEmployeeLogEditDays ?? 1;

  const { serverNowMs } = useServerClock(approvedLeaves);

  const activeHourlyLeaveNow = useMemo(
    () => getActiveHourlyLeave(approvedLeaves, serverNowMs),
    [approvedLeaves, serverNowMs]
  );

  const getApprovedFullDayLeaveForDate = (dateStr: string) =>
    getFullDayLeaveForDate(approvedLeaves, dateStr);

  const getDailyCapForDate = (dateStr: string) =>
    getDailyRegularLogCap(approvedLeaves, dateStr, shiftStart, resolvedShiftEnd, breakMinutes);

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

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { project_id: "", category: "", hours: 1, description: "", log_date: today, task_id: null },
  });

  const appliedMissedDate = useRef(false);
  useEffect(() => {
    if (
      isTaskBasedMode ||
      activeTimerSession ||
      timerSessionId ||
      !missedDate ||
      appliedMissedDate.current ||
      editId
    ) {
      return;
    }
    appliedMissedDate.current = true;
    if (form.getValues("log_date") === today) form.setValue("log_date", missedDate);
  }, [isTaskBasedMode, activeTimerSession, timerSessionId, missedDate, editId, today, form]);

  const descValue = form.watch("description");
  const selectedDate = form.watch("log_date");
  const selectedProjectId = form.watch("project_id");

  // In Task Based Logs mode, the date picker is hidden when idle/running, so keep all
  // unsubmitted drafts visible rather than hiding them behind a date filter.
  const pendingLogs = useMemo(
    () =>
      isTaskBasedMode
        ? allPendingLogs
        : allPendingLogs.filter((l: any) => l.log_date === selectedDate),
    [allPendingLogs, selectedDate, isTaskBasedMode]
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
      const targetByTask: Record<string, string> = {};
      pendingLogs.forEach((l: any) => {
        if (l.declared_outcome_status_id && l.task_id && !targetByTask[l.task_id]) {
          targetByTask[l.task_id] = l.declared_outcome_status_id;
        }
      });
      const res = await logsApi.getDeclaredMoves(declaredTaskIds, targetByTask);
      return res.moves;
    },
    enabled: declaredTaskIds.length > 0,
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

  // 7-9. Aggregated Project Context (workflow statuses, transitions, user project role, available tasks)
  const effectiveContextTaskId = editingTaskId || activeTimerSession?.task_id || null;
  const projectCtxEnabled = !!selectedProjectId && selectedProjectId !== MISC_PROJECT_ID && !!user?.id;
  const {
    data: projectCtx,
    isLoading: isLoadingProjectTasks,
    isFetched: isProjectTasksFetched,
  } = useQuery({
    queryKey: ["my-project-tasks", selectedProjectId, user?.id, effectiveContextTaskId],
    queryFn: async () => {
      const res = await logsApi.getSubmitProjectContext(selectedProjectId!, effectiveContextTaskId);
      transitionsRef.current = res.transitions || [];
      return res;
    },
    enabled: projectCtxEnabled,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const isLoadingTasks =
    projectCtxEnabled && (isLoadingProjectTasks || (!isProjectTasksFetched && !projectCtx));

  const workflowStatuses = projectCtx?.workflowStatuses;
  const logSubmitUserRoleId = projectCtx?.userProjectRoleId ?? null;
  const availableTasks = projectCtx?.availableTasks ?? [];

  // 10. Date logs query for currently selected date
  const { data: dateLogs = [] } = useQuery({
    queryKey: ["my-logs-date", user?.id, selectedDate],
    queryFn: async () => {
      if (!selectedDate) return [];
      const res = await logsApi.getSubmittedDateLogs(selectedDate);
      return res.logs;
    },
    enabled: !!user?.id && !!selectedDate,
  });

  const submittedHours = useMemo(() => dateLogs.reduce((sum, l) => sum + Number(l.hours), 0), [dateLogs]);
  const pendingHoursForSelectedDate = useMemo(() =>
    pendingLogs.filter((p: any) => p.log_date === selectedDate && p.id !== editId).reduce((sum: number, l: any) => sum + Number(l.hours), 0),
    [pendingLogs, selectedDate, editId]
  );

  const totalHoursForSelectedDate = submittedHours + pendingHoursForSelectedDate;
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

      let savedDraftId: string | null = null;
      if (editId) {
        const hoursStatusId = isOther ? (declaredTarget || null) : (selectedTask?.status_id || null);
        await logsApi.updateDraft(editId, {
          project_id: cleanProjectId,
          category: data.category,
          hours: enforcedHours,
          description: data.description,
          log_date: data.log_date,
          task_id: finalTaskId,
          hours_status_id: hoursStatusId,
          declared_transition_to: declaredTarget || null,
          declared_outcome_status_id: declaredTarget || null,
        });
        savedDraftId = editId;
        setEditId(null);
        toast.success("Log updated");
      } else {
        const hoursStatusId = isOther ? (declaredTarget || null) : (selectedTask?.status_id || null);
        const insertedLog = await logsApi.createDraft({
          project_id: cleanProjectId,
          category: data.category,
          hours: enforcedHours,
          description: data.description,
          log_date: data.log_date,
          is_overtime: markAsOvertime,
          task_id: finalTaskId,
          hours_status_id: hoursStatusId,
          declared_transition_to: declaredTarget || null,
          declared_outcome_status_id: declaredTarget || null,
          timer_session_id: activeTimerSession?.id || undefined,
        });
        savedDraftId = insertedLog.id;

        if (activeTimerSession) {
          queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
          queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
          void refreshState();
          clearTimerPrefill();
        }
        toast.success("Log added to list");
      }
      queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      form.reset({ ...form.getValues(), hours: 1, description: "", task_id: null });
      setDeclareOutcome(false);
      setSelectedOutcomeStatusId("");
      return savedDraftId;
    } catch (err: any) {
      toast.error(err.message);
      return null;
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
    form.reset({
      project_id: "",
      category: "",
      hours: 1,
      description: "",
      log_date: isTaskBasedMode ? today : defaultDate,
      task_id: null,
    });
  };

  const removePendingLog = async (logId: string) => {
    if (activeHourlyLeaveNow) {
      toast.error(`Cannot delete drafts during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    try {
      await logsApi.deleteDraft(logId);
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
    try {
      await logsApi.bulkDeleteDrafts(ids);
      toast.success(`${ids.length} draft log${ids.length > 1 ? "s" : ""} deleted`);
      setSelectedDraftIds(new Set());
      setBulkDeleteDraftOpen(false);
      prefilledTimerIdRef.current = null;
      outcomePrefilledTimerIdRef.current = null;
      queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
      queryClient.invalidateQueries({ queryKey: ["log-submit-timer-session", user?.id] });
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSubmitAll = async () => {
    if (pendingLogs.length === 0) return;
    if (activeHourlyLeaveNow) {
      toast.error(`Cannot submit work logs during your approved hourly leave (${formatHourlyLeaveWindow(activeHourlyLeaveNow)}).`);
      return;
    }
    setSubmitting(true);
    try {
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

      const { data: submitRes } = await runIdempotentCommand(
        "submit_logs",
        (key) => {
          submitRetryKey.current = key;
          return logsApi.submitDrafts(
            {
              items: pendingLogs.map((log: any) => ({
                id: log.id,
                is_late: isLateForDate(log.log_date),
                is_overtime: overtimeFlags[log.id] || false,
              })),
              clock_out: submitAndClockOut,
            },
            key
          );
        },
        { reuseKey: submitRetryKey.current }
      );
      submitRetryKey.current = undefined;

      const outcomeErrors = submitRes.outcomeErrors || [];
      const clockedOut = submitRes.clockedOut;
      const movedTasks = declaredMoves.filter((m: any) => m.toStatusId);
      const outcomeApplied = movedTasks.length > 0 && outcomeErrors.length === 0;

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

      // Submitting the missed day unlocks today; in Task Based Logs mode always stay on today.
      form.reset({
        project_id: "",
        category: "",
        hours: 1,
        description: "",
        log_date: isTaskBasedMode ? today : selectedDate === missedDate ? today : defaultDate,
        task_id: null,
      });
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
      void refreshState();
    } catch (err: any) {
      if (err?.code !== "UNKNOWN_OUTCOME") submitRetryKey.current = undefined;
      toast.error(getErrorGuidance(err?.code, err?.message).message);
      void refreshState();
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
    setShowSubmitConfirm: (open: boolean, clockOut = false) => {
      setSubmitAndClockOut(open && clockOut);
      setShowSubmitConfirm(open);
    },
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
    submitAndClockOut,
    // Clocking out needs an open session with no running timer and no unlogged time
    canClockOut: Boolean(workState?.allowed_actions?.can_clock_out && !workState.running_timer && workState.pending_count === 0),
    tasksWithRemaining,
    isLoadingTasks,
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
