import { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { useServerClock } from "@/hooks/useServerClock";
import {
  computeElapsedSeconds,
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

  // Fetch all active / unlogged timer sessions for the current user
  const { data: sessions = [], isLoading } = useQuery<TaskTimerSession[]>({
    queryKey: [TASK_TIMERS_QUERY_KEY, user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("task_timer_sessions")
        .select(
          "*, tasks(id, title, translations, status_id, workflow_statuses(category, name)), projects(id, name, translations)"
        )
        .eq("user_id", user!.id)
        .in("status", ["running", "paused", "completed"])
        .order("updated_at", { ascending: false });
      if (error) {
        // Gracefully return empty if table hasn't been migrated yet
        if (/task_timer_sessions/i.test(error.message || "")) return [];
        throw error;
      }
      return (data || []) as TaskTimerSession[];
    },
    enabled: isEligible,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  // Check if user is a collaborator on any tasks so TaskTimerControl works seamlessly everywhere
  const { data: collaboratorTaskIdList = [] } = useQuery<string[]>({
    queryKey: ["my-collaborator-task-ids", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_collaborators")
        .select("task_id")
        .eq("user_id", user!.id);
      if (error) return [];
      return (data || []).map((r: any) => r.task_id as string);
    },
    enabled: isEligible,
    staleTime: 30_000,
  });

  const collaboratorTaskIds = useMemo(
    () => new Set(collaboratorTaskIdList),
    [collaboratorTaskIdList]
  );

  const isCollaboratorOnTask = useCallback(
    (taskId: string) => collaboratorTaskIds.has(taskId),
    [collaboratorTaskIds]
  );

  // Check if user currently has an open attendance session (clocked in)
  const { data: isClockedIn = false } = useQuery<boolean>({
    queryKey: ["my-open-attendance-for-timer", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("id")
        .eq("user_id", user!.id)
        .not("clock_in", "is", null)
        .is("clock_out", null)
        .limit(1);
      if (error) return false;
      return (data || []).length > 0;
    },
    enabled: isEligible,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const hasRunningTimer = useMemo(
    () => sessions.some((s) => s.status === "running"),
    [sessions]
  );

  // Live 1-second server-anchored tick ONLY when at least one timer is running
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
    sessions.forEach((s) => {
      map.set(s.task_id, s);
    });
    return map;
  }, [sessions]);

  const invalidateTimers = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [TASK_TIMERS_QUERY_KEY, user?.id] });
  }, [queryClient, user?.id]);

  const startMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const { data, error } = await (supabase.rpc as any)("start_task_timer", {
        p_task_id: taskId,
      });
      if (error) throw error;
      return data as TaskTimerSession;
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
      const { data, error } = await (supabase.rpc as any)("pause_task_timer", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      return data as TaskTimerSession;
    },
    onSuccess: () => {
      invalidateTimers();
      toast.info("Task timer paused");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to pause task timer");
    },
  });

  const resumeMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const { data, error } = await (supabase.rpc as any)("resume_task_timer", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      return data as TaskTimerSession;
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
      const { data, error } = await (supabase.rpc as any)("complete_task_timer", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      return data as TaskTimerSession;
    },
    onSuccess: () => {
      invalidateTimers();
      toast.success("Task timer completed. You can now submit your log.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to complete task timer");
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
      const { data, error } = await (supabase.rpc as any)("mark_task_timer_session_logged", {
        p_session_id: sessionId,
        p_daily_log_id: dailyLogId,
        p_logged_hours: loggedHours,
      });
      if (error) throw error;
      return data as TaskTimerSession;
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

  const navigateToSubmitLog = useCallback(
    (session: Pick<TaskTimerSession, "id">) => {
      navigate(`/logs/submit?timerSessionId=${encodeURIComponent(session.id)}`);
    },
    [navigate]
  );

  const isMutating =
    startMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    completeMutation.isPending;

  const runningCount = useMemo(
    () => sessions.filter((s) => s.status === "running").length,
    [sessions]
  );

  return {
    userId: user?.id ?? null,
    isEligible,
    isLoading,
    isClockedIn,
    isCollaboratorOnTask,
    sessions,
    runningCount,
    hasRunningTimer,
    nowMs,
    isMutating,
    getSessionForTask,
    getElapsedSeconds,
    startTimer: (taskId: string) => startMutation.mutateAsync(taskId),
    pauseTimer: (sessionId: string) => pauseMutation.mutateAsync(sessionId),
    resumeTimer: (sessionId: string) => resumeMutation.mutateAsync(sessionId),
    completeTimer: (sessionId: string) => completeMutation.mutateAsync(sessionId),
    markSessionLogged: (args: {
      sessionId: string;
      dailyLogId: string;
      loggedHours: number;
    }) => markLoggedMutation.mutateAsync(args),
    navigateToSubmitLog,
  };
}
