import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, ApiError } from "@/lib/api/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  computeClampedElapsedSeconds,
  createOperationKey,
  type CanonicalWorkState,
} from "@/lib/api/sessionContracts";

export const WORK_SESSION_QUERY_KEY = "canonical-work-state";

export interface ClockOutFlowOptions {
  submitFirst?: boolean;
}

type QuickLogHandler = (obligationId?: string) => void;
type ClockOutFlowHandler = (options?: ClockOutFlowOptions) => void;
type ExtendSessionHandler = () => void;
type SignOutGuardHandler = (onProceedSignOut: () => Promise<void>) => void;
type SlotRenderer = () => React.ReactNode;

interface WorkSessionContextValue {
  /** Authoritative server state (null while loading or for non-workforce roles) */
  state: CanonicalWorkState | null;
  isLoading: boolean;
  isFetching: boolean;
  isEligible: boolean;
  /** True when browser reports offline or last sync failed due to network error */
  isOffline: boolean;
  /** Monotonic server-anchored current timestamp in ms (immune to local device clock jumps) */
  serverNowMs: number;
  /** Clamped live attendance elapsed seconds (never exceeds confirmed_end_at / max_end_at) */
  attendanceElapsedSeconds: number;
  /** Clamped live running-timer elapsed seconds */
  runningTimerElapsedSeconds: number;
  /** Remaining seconds until logging_deadline_at when CLOSING (null otherwise) */
  closingCountdownSeconds: number | null;
  /** Active in-flight command names (used to freeze duplicate buttons per Sec. 12.7) */
  inFlightCommands: ReadonlySet<string>;
  /** Force immediate authoritative refresh from server */
  refreshState: () => Promise<void>;
  /** Execute an idempotent mutation safely with offline & duplicate-click protection */
  runIdempotentCommand: <T>(
    command: string,
    executor: (idempotencyKey: string) => Promise<T>,
    options?: { reuseKey?: string }
  ) => Promise<{ data: T; idempotencyKey: string }>;

  // Cross-module UI bridge triggers (frozen in E2-T01 so Dev A and Dev B never edit shared files)
  openQuickLog: (obligationId?: string) => void;
  openClockOutFlow: (options?: ClockOutFlowOptions) => void;
  openExtendSessionModal: () => void;
  requestSignOutWithGuard: (onProceedSignOut: () => Promise<void>) => Promise<void>;

  // Handler & slot registration APIs for Dev A (Modules A2) and Dev B (Modules B1–B3)
  registerQuickLogHandler: (handler: QuickLogHandler | null) => void;
  registerClockOutHandler: (handler: ClockOutFlowHandler | null) => void;
  registerExtendSessionHandler: (handler: ExtendSessionHandler | null) => void;
  registerSignOutGuardHandler: (handler: SignOutGuardHandler | null) => void;
  registerPendingBannerSlot: (renderer: SlotRenderer | null) => void;
  registerGlobalModal: (id: string, renderer: SlotRenderer) => () => void;

  // Internal slot consumers read by WorkSessionSlots.tsx
  pendingBannerRenderer: SlotRenderer | null;
  globalModalRenderers: Record<string, SlotRenderer>;
}

const WorkSessionContext = createContext<WorkSessionContextValue | null>(null);

const WORKFORCE_ROLES = new Set(["employee", "project_manager", "hr_manager"]);

export function WorkSessionProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, isSSA } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const isEligible = Boolean(
    user?.id &&
      !isSSA &&
      profile?.status === "active" &&
      profile?.role &&
      WORKFORCE_ROLES.has(profile.role)
  );

  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [inFlightMap, setInFlightMap] = useState<Record<string, number>>({});

  // Monotonic server-time anchor (serverMs at perfMs) so device clock changes cannot skew elapsed display (D30)
  const anchorRef = useRef<{ serverMs: number; perfMs: number }>({
    serverMs: Date.now(),
    perfMs: typeof performance !== "undefined" ? performance.now() : 0,
  });
  const [serverNowMs, setServerNowMs] = useState<number>(() => Date.now());

  // Cross-module UI handler refs
  const quickLogHandlerRef = useRef<QuickLogHandler | null>(null);
  const clockOutHandlerRef = useRef<ClockOutFlowHandler | null>(null);
  const extendSessionHandlerRef = useRef<ExtendSessionHandler | null>(null);
  const signOutGuardHandlerRef = useRef<SignOutGuardHandler | null>(null);

  const [pendingBannerRenderer, setPendingBannerRenderer] = useState<SlotRenderer | null>(null);
  const [globalModalRenderers, setGlobalModalRenderers] = useState<Record<string, SlotRenderer>>({});

  const {
    data: state = null,
    isLoading,
    isFetching,
    refetch,
  } = useQuery<CanonicalWorkState | null>({
    queryKey: [WORK_SESSION_QUERY_KEY, user?.id],
    queryFn: async () => {
      try {
        const res = await apiGet<{ state: CanonicalWorkState }>("/api-attendance/state");
        setIsOffline(false);
        return res?.state ?? null;
      } catch (err) {
        if (err instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine)) {
          setIsOffline(true);
        }
        // Gracefully tolerate older Edge Function builds during rolling deploy without crashing app
        if (err instanceof ApiError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
    enabled: isEligible,
    staleTime: 10_000,
    refetchInterval: () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return false;
      }
      return 30_000;
    },
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  });

  // Update monotonic anchor whenever authoritative server_now arrives
  useEffect(() => {
    if (!state?.server_now) return;
    const parsed = Date.parse(state.server_now);
    if (Number.isNaN(parsed)) return;
    const perfNow = typeof performance !== "undefined" ? performance.now() : 0;
    anchorRef.current = { serverMs: parsed, perfMs: perfNow };
    setServerNowMs(parsed);
  }, [state?.server_now]);

  // Listen to online/offline events & reconcile immediately on reconnect (Sec. 9 & 12.7)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      setIsOffline(false);
      if (isEligible) void refetch();
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [isEligible, refetch]);

  // Tick 1s monotonically whenever attendance is ACTIVE/CLOSING or a timer is running
  const needsLiveTick = Boolean(
    state?.attendance &&
      (state.attendance.status === "ACTIVE" || state.attendance.status === "CLOSING")
  );

  useEffect(() => {
    if (!needsLiveTick) return;
    const tick = () => {
      const perfNow = typeof performance !== "undefined" ? performance.now() : 0;
      const elapsedSinceSync = Math.max(0, perfNow - anchorRef.current.perfMs);
      setServerNowMs(anchorRef.current.serverMs + elapsedSinceSync);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [needsLiveTick]);

  const refreshState = useCallback(async () => {
    if (!isEligible) return;
    await queryClient.invalidateQueries({ queryKey: [WORK_SESSION_QUERY_KEY, user?.id] });
    await refetch();
  }, [isEligible, queryClient, refetch, user?.id]);

  const runIdempotentCommand = useCallback(
    async <T,>(
      command: string,
      executor: (idempotencyKey: string) => Promise<T>,
      options?: { reuseKey?: string }
    ): Promise<{ data: T; idempotencyKey: string }> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIsOffline(true);
        throw new ApiError("Connection lost. We cannot confirm this action yet.", 503, "OFFLINE");
      }

      const key = options?.reuseKey || createOperationKey(command);
      setInFlightMap((prev) => ({ ...prev, [command]: (prev[command] || 0) + 1 }));

      try {
        const data = await executor(key);
        setIsOffline(false);
        void queryClient.invalidateQueries({ queryKey: [WORK_SESSION_QUERY_KEY, user?.id] });
        return { data, idempotencyKey: key };
      } catch (err) {
        if (err instanceof TypeError) {
          setIsOffline(true);
          throw new ApiError(
            "Connection interrupted. Checking server state before retrying safely.",
            503,
            "UNKNOWN_OUTCOME",
            { idempotency_key: key, command }
          );
        }
        throw err;
      } finally {
        setInFlightMap((prev) => {
          const nextCount = (prev[command] || 1) - 1;
          const next = { ...prev };
          if (nextCount <= 0) delete next[command];
          else next[command] = nextCount;
          return next;
        });
      }
    },
    [queryClient, user?.id]
  );

  // Derived cutoff-clamped elapsed seconds
  const attendanceElapsedSeconds = useMemo(() => {
    const att = state?.attendance;
    if (!att?.clock_in) return 0;
    if (att.status === "CLOSING" || att.status === "CLOSED") {
      return computeClampedElapsedSeconds({
        startIso: att.clock_in,
        serverNowMs,
        cutoffIso: att.effective_end_at || att.effective_cutoff_at,
      });
    }
    return computeClampedElapsedSeconds({
      startIso: att.clock_in,
      serverNowMs,
      cutoffIso: att.effective_cutoff_at || att.confirmed_end_at || att.max_end_at,
    });
  }, [state?.attendance, serverNowMs]);

  const runningTimerElapsedSeconds = useMemo(() => {
    const timer = state?.running_timer;
    if (!timer) return 0;
    const cutoffIso =
      state?.attendance?.effective_cutoff_at ||
      state?.attendance?.confirmed_end_at ||
      state?.attendance?.max_end_at ||
      null;
    return computeClampedElapsedSeconds({
      startIso: timer.last_resumed_at || timer.started_at,
      baseSeconds: timer.accumulated_seconds,
      serverNowMs,
      cutoffIso,
    });
  }, [state?.running_timer, state?.attendance, serverNowMs]);

  const closingCountdownSeconds = useMemo(() => {
    const att = state?.attendance;
    if (!att || att.status !== "CLOSING" || !att.logging_deadline_at) return null;
    const deadlineMs = Date.parse(att.logging_deadline_at);
    if (Number.isNaN(deadlineMs)) return null;
    return Math.max(0, Math.floor((deadlineMs - serverNowMs) / 1000));
  }, [state?.attendance, serverNowMs]);

  const inFlightCommands = useMemo(
    () => new Set<string>(Object.keys(inFlightMap)),
    [inFlightMap]
  );

  // Cross-module UI triggers with clean default fallbacks
  const openQuickLog = useCallback(
    (obligationId?: string) => {
      if (quickLogHandlerRef.current) {
        quickLogHandlerRef.current(obligationId);
        return;
      }
      const target = obligationId
        ? state?.pending_obligations.find((o) => o.id === obligationId)
        : state?.pending_obligations[0];
      if (target?.timer_session_id) {
        navigate(`/logs/submit?timerSessionId=${encodeURIComponent(target.timer_session_id)}`);
      } else {
        navigate("/logs/submit");
      }
    },
    [navigate, state?.pending_obligations]
  );

  const openClockOutFlow = useCallback(
    (options?: ClockOutFlowOptions) => {
      if (clockOutHandlerRef.current) {
        clockOutHandlerRef.current(options);
        return;
      }
      navigate("/attendance/my");
    },
    [navigate]
  );

  const openExtendSessionModal = useCallback(() => {
    if (extendSessionHandlerRef.current) {
      extendSessionHandlerRef.current();
      return;
    }
    navigate("/attendance/my");
  }, [navigate]);

  const requestSignOutWithGuard = useCallback(
    async (onProceedSignOut: () => Promise<void>) => {
      const hasActiveWork = Boolean(
        (state?.attendance &&
          (state.attendance.status === "ACTIVE" || state.attendance.status === "CLOSING")) ||
          state?.running_timer ||
          (state?.pending_count ?? 0) > 0
      );
      if (hasActiveWork && signOutGuardHandlerRef.current) {
        signOutGuardHandlerRef.current(onProceedSignOut);
        return;
      }
      await onProceedSignOut();
    },
    [state?.attendance, state?.running_timer, state?.pending_count]
  );

  const registerQuickLogHandler = useCallback((handler: QuickLogHandler | null) => {
    quickLogHandlerRef.current = handler;
  }, []);

  const registerClockOutHandler = useCallback((handler: ClockOutFlowHandler | null) => {
    clockOutHandlerRef.current = handler;
  }, []);

  const registerExtendSessionHandler = useCallback((handler: ExtendSessionHandler | null) => {
    extendSessionHandlerRef.current = handler;
  }, []);

  const registerSignOutGuardHandler = useCallback((handler: SignOutGuardHandler | null) => {
    signOutGuardHandlerRef.current = handler;
  }, []);

  const registerPendingBannerSlot = useCallback((renderer: SlotRenderer | null) => {
    setPendingBannerRenderer(() => renderer);
  }, []);

  const registerGlobalModal = useCallback((id: string, renderer: SlotRenderer) => {
    setGlobalModalRenderers((prev) => ({ ...prev, [id]: renderer }));
    return () => {
      setGlobalModalRenderers((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    };
  }, []);

  const value = useMemo<WorkSessionContextValue>(
    () => ({
      state,
      isLoading,
      isFetching,
      isEligible,
      isOffline,
      serverNowMs,
      attendanceElapsedSeconds,
      runningTimerElapsedSeconds,
      closingCountdownSeconds,
      inFlightCommands,
      refreshState,
      runIdempotentCommand,
      openQuickLog,
      openClockOutFlow,
      openExtendSessionModal,
      requestSignOutWithGuard,
      registerQuickLogHandler,
      registerClockOutHandler,
      registerExtendSessionHandler,
      registerSignOutGuardHandler,
      registerPendingBannerSlot,
      registerGlobalModal,
      pendingBannerRenderer,
      globalModalRenderers,
    }),
    [
      state,
      isLoading,
      isFetching,
      isEligible,
      isOffline,
      serverNowMs,
      attendanceElapsedSeconds,
      runningTimerElapsedSeconds,
      closingCountdownSeconds,
      inFlightCommands,
      refreshState,
      runIdempotentCommand,
      openQuickLog,
      openClockOutFlow,
      openExtendSessionModal,
      requestSignOutWithGuard,
      registerQuickLogHandler,
      registerClockOutHandler,
      registerExtendSessionHandler,
      registerSignOutGuardHandler,
      registerPendingBannerSlot,
      registerGlobalModal,
      pendingBannerRenderer,
      globalModalRenderers,
    ]
  );

  return (
    <WorkSessionContext.Provider value={value}>
      {children}
    </WorkSessionContext.Provider>
  );
}

export function useWorkSession(): WorkSessionContextValue {
  const ctx = useContext(WorkSessionContext);
  if (!ctx) {
    throw new Error("useWorkSession must be used within a WorkSessionProvider");
  }
  return ctx;
}
