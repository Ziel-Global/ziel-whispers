import { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { logsApi } from "@/lib/api/logs";
import { useAuth } from "@/contexts/AuthContext";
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

export function useTaskTimers() {
  const { user, profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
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

  const navigateToSubmitLog = useCallback(
    (session: Pick<TaskTimerSession, "id">) => {
      navigate(`/logs/submit?timerSessionId=${encodeURIComponent(session.id)}`);
    },
    [navigate]
  );

  const startMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const res = await logsApi.startTimer(taskId);
      return res.session;
    },
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task timer started");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to start task timer");
    },
  });

  const pauseMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await logsApi.pauseTimer(sessionId);
      return res.session;
    },
    onSuccess: (pausedSession) => {
      invalidateTimers();
      toast.info("Task paused. Please add your log entry for the recorded time.");
      if (pausedSession?.id) {
        navigateToSubmitLog(pausedSession);
      }
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to pause task timer");
    },
  });

  const resumeMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await logsApi.resumeTimer(sessionId);
      return res.session;
    },
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task timer resumed");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to resume task timer");
    },
  });

  const completeMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await logsApi.completeTimer(sessionId);
      return res.session;
    },
    onSuccess: (completedSession) => {
      invalidateTimers();
      toast.success("Task finished. Please add your log entry for the recorded time.");
      if (completedSession?.id) {
        navigateToSubmitLog(completedSession);
      }
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to finish task timer");
    },
  });

  const finishPausedMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const res = await logsApi.finishPausedTimer(taskId);
      return res.finished;
    },
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task finished");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to finish task");
    },
  });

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
    finishPausedMutation.isPending;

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
    startTimer: (taskId: string) => startMutation.mutateAsync(taskId),
    pauseTimer: (sessionId: string) => pauseMutation.mutateAsync(sessionId),
    resumeTimer: (sessionId: string) => resumeMutation.mutateAsync(sessionId),
    finishRunningTimer: (sessionId: string) => completeMutation.mutateAsync(sessionId),
    completeTimer: (sessionId: string) => completeMutation.mutateAsync(sessionId),
    finishPausedTimer: (taskId: string) => finishPausedMutation.mutateAsync(taskId),
    markSessionLogged: (args: {
      sessionId: string;
      dailyLogId: string;
      loggedHours: number;
    }) => markLoggedMutation.mutateAsync(args),
    navigateToSubmitLog,
  };
}
