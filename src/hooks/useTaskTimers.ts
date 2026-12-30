import { useEffect, useMemo, useState, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { logsApi } from "@/lib/api/logs";
import { tasksApi } from "@/lib/api/tasks";
import { getErrorGuidance } from "@/lib/api/sessionContracts";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { useServerClock } from "@/hooks/useServerClock";
import {
  computeElapsedSeconds,
  isPendingLogSession,
  isResumablePausedSession,
  isTaskTimerEligibleRole,
  type TaskTimerSession,
} from "@/lib/taskTimer";

export const TASK_TIMERS_QUERY_KEY = "my-task-timers";

/** The step waiting for the open quick-log window, used by "Pause, Log & Switch". */
export const afterQuickLog: { run: (() => void) | null } = { run: null };

export function useTaskTimers() {
  const { user, profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const queryClient = useQueryClient();
  const { openQuickLog, refreshState, runIdempotentCommand } = useWorkSession();
  const { offsetMs } = useServerClock();

  const isEligible = Boolean(
    user?.id &&
      !isSSA &&
      profile?.status === "active" &&
      isTaskTimerEligibleRole(profile?.role) &&
      profile?.task_timer_enabled !== false &&
      !features.isAttendanceOnly &&
      features.projects &&
      features.logs
  );

  // Fetch active/unlogged timer sessions, collaborator task IDs, open attendance,
  // and cumulative task time / live task estimates in one call
  const { data: timerData, isLoading, refetch: refetchTimers } = useQuery({
    queryKey: [TASK_TIMERS_QUERY_KEY, user?.id],
    queryFn: async () => logsApi.getMyTimers(),
    enabled: isEligible,
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const sessions = timerData?.sessions ?? [];
  const collaboratorTaskIdList = timerData?.collaboratorTaskIds ?? [];
  const isClockedIn = timerData?.isClockedIn ?? false;
  const priorLoggedSecondsByTask = timerData?.priorLoggedSecondsByTask ?? {};
  const taskLoggedHoursByTask = timerData?.taskLoggedHoursByTask ?? {};

  const collaboratorTaskIds = useMemo(
    () => new Set(collaboratorTaskIdList),
    [collaboratorTaskIdList]
  );

  const isCollaboratorOnTask = useCallback(
    (taskId: string) => collaboratorTaskIds.has(taskId),
    [collaboratorTaskIds]
  );

  const runningSession = useMemo(
    () => sessions.find((s) => s.status === "running") ?? null,
    [sessions]
  );

  const pendingLogSession = useMemo(
    () => sessions.find((s) => isPendingLogSession(s)) ?? null,
    [sessions]
  );

  const hasRunningTimer = Boolean(runningSession);

  // Live 1-second server-anchored tick ONLY when a timer is running
  const [nowMs, setNowMs] = useState(() => Date.now() + offsetMs);

  useEffect(() => {
    setNowMs(Date.now() + offsetMs);
    if (!hasRunningTimer) return;
    const interval = setInterval(() => {
      setNowMs(Date.now() + offsetMs);
    }, 1000);
    return () => clearInterval(interval);
  }, [hasRunningTimer, offsetMs]);

  const sessionsByTaskId = useMemo(() => {
    const map = new Map<string, TaskTimerSession>();
    // Prioritize active/pending sessions over paused-logged resumable markers
    for (const s of sessions) {
      if (isResumablePausedSession(s) && !map.has(s.task_id)) {
        map.set(s.task_id, s);
      }
    }
    for (const s of sessions) {
      if (!isResumablePausedSession(s)) {
        map.set(s.task_id, s);
      }
    }
    return map;
  }, [sessions]);

  const invalidateTimers = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
  }, [queryClient, user?.id]);

  // Opens the quick-log window; without it the shared fallback opens the submit page
  const navigateToSubmitLog = useCallback(
    (session: Pick<TaskTimerSession, "id">) => openQuickLog(session.id),
    [openQuickLog]
  );

  const onCommandError = (err: any) => {
    toast.error(getErrorGuidance(err?.code, err?.message).message);
    // The screen may be out of date, so show what the server has now
    invalidateTimers();
    void refreshState();
  };

  const startMutation = useMutation({
    mutationFn: async (taskId: string) =>
      (await runIdempotentCommand("start_timer", (key) => logsApi.startTimer(taskId, key))).data.session,
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task timer started");
    },
    onError: onCommandError,
  });

  const pauseMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      (await runIdempotentCommand("pause_timer", (key) => logsApi.pauseTimer(sessionId, key))).data.session,
    onSuccess: (pausedSession) => {
      invalidateTimers();
      if (pausedSession?.id) navigateToSubmitLog(pausedSession);
    },
    onError: onCommandError,
  });

  const resumeMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      (await runIdempotentCommand("resume_timer", (key) => logsApi.resumeTimer(sessionId, key))).data.session,
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task timer resumed");
    },
    onError: onCommandError,
  });

  const completeMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      (await runIdempotentCommand("finish_timer", (key) => logsApi.completeTimer(sessionId, key))).data.session,
    onSuccess: (completedSession) => {
      invalidateTimers();
      if (completedSession?.id) navigateToSubmitLog(completedSession);
    },
    onError: onCommandError,
  });

  const finishPausedMutation = useMutation({
    mutationFn: async (taskId: string) =>
      (await runIdempotentCommand("finish_paused", (key) => logsApi.finishPausedTimer(taskId, key))).data.finished,
    onSuccess: () => {
      invalidateTimers();
      toast.success("Timer finished");
    },
    onError: onCommandError,
  });

  const completeTaskMutation = useMutation({
    mutationFn: async (taskId: string) =>
      (await runIdempotentCommand("complete_task", (key) => tasksApi.completeTask(taskId, key))).data,
    onSuccess: ({ session }) => {
      invalidateTimers();
      for (const key of ["project-tasks", "my-project-tasks", "tasks", "my-day-tasks"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast.success("Task completed");
      if (session && isPendingLogSession(session)) navigateToSubmitLog(session);
    },
    onError: onCommandError,
  });

  /** Pauses the running task, waits for its log, then runs the next step. */
  const pauseLogAndSwitch = async (next: () => void) => {
    if (!runningSession) return next();
    afterQuickLog.run = next;
    try {
      await pauseMutation.mutateAsync(runningSession.id);
    } catch {
      afterQuickLog.run = null; // the error is already shown
    }
  };

  const markLoggedMutation = useMutation({
    mutationFn: async ({
      sessionId,
      dailyLogId,
      loggedHours,
    }: {
      sessionId: string;
      dailyLogId: string;
      loggedHours: number;
    }) => {
      const res = await logsApi.markTimerLogged(sessionId, dailyLogId, loggedHours);
      return res.session;
    },
    onSuccess: () => {
      invalidateTimers();
    },
  });

  const getSessionForTask = useCallback(
    (taskId: string) => sessionsByTaskId.get(taskId) ?? null,
    [sessionsByTaskId]
  );

  const getElapsedSeconds = useCallback(
    (session: TaskTimerSession) => computeElapsedSeconds(session, nowMs),
    [nowMs]
  );

  const getPriorLoggedSeconds = useCallback(
    (taskId: string) => Math.max(0, Number(priorLoggedSecondsByTask[taskId] || 0)),
    [priorLoggedSecondsByTask]
  );

  const getTaskLoggedHours = useCallback(
    (taskId: string) => Math.max(0, Number(taskLoggedHoursByTask[taskId] || 0)),
    [taskLoggedHoursByTask]
  );

  const isMutating =
    startMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    completeMutation.isPending ||
    finishPausedMutation.isPending ||
    completeTaskMutation.isPending;

  const runningCount = runningSession ? 1 : 0;

  return {
    userId: user?.id ?? null,
    isEligible,
    isLoading,
    isClockedIn,
    isCollaboratorOnTask,
    sessions,
    runningSession,
    pendingLogSession,
    runningCount,
    hasRunningTimer,
    nowMs,
    isMutating,
    getSessionForTask,
    getElapsedSeconds,
    getPriorLoggedSeconds,
    getTaskLoggedHours,
    refetchTimers,
    startTimer: (taskId: string) => startMutation.mutate(taskId),
    pauseTimer: (sessionId: string) => pauseMutation.mutate(sessionId),
    resumeTimer: (sessionId: string) => resumeMutation.mutate(sessionId),
    finishRunningTimer: (sessionId: string) => completeMutation.mutate(sessionId),
    completeTask: (taskId: string) => completeTaskMutation.mutate(taskId),
    pauseLogAndSwitch,
    finishPausedTimer: (taskId: string) => finishPausedMutation.mutate(taskId),
    markSessionLogged: (args: {
      sessionId: string;
      dailyLogId: string;
      loggedHours: number;
    }) => markLoggedMutation.mutateAsync(args),
    navigateToSubmitLog,
  };
}
