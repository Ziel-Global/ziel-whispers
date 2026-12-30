/**
 * Ziel One (v1.4) — Shared Canonical Work Session Contracts & Pure Utilities
 * ----------------------------------------------------------------------------
 * Spec Sections: Sec. 9, 10.1 (E22), 10.3, 12.2, 12.3 (#7), 12.7
 * Frozen in Foundation PR (E2-T01) so Developer A and Developer B share exact
 * TypeScript DTOs, Section 12.7 error codes, and clamping utilities without conflicts.
 */

export type WorkSessionErrorCode =
  | "NO_ACTIVE_ATTENDANCE"
  | "PENDING_LOG"
  | "TIMER_ALREADY_RUNNING"
  | "ON_BREAK"
  | "SESSION_CLOSING"
  | "SESSION_EXPIRED"
  | "LOG_DEADLINE_EXPIRED"
  | "EXTENSION_LIMIT"
  | "CONFIRM_REQUIRED"
  | "STALE_STATE"
  | "INVALID_CATEGORY"
  | "INVALID_DESCRIPTION"
  | "TASK_UNAVAILABLE"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "IDEMPOTENCY_CONFLICT"
  | "OFFLINE"
  | "UNKNOWN_OUTCOME"
  | "CONFIGURATION_ERROR"
  | "SERVICE_UNAVAILABLE";

export type AttendanceLifecycleStatus = "ACTIVE" | "CLOSING" | "CLOSED";

export type AttendanceClosureReason =
  | "EXPLICIT_CLOCK_OUT"
  | "AUTO_CUTOFF"
  | "ADMIN_TERMINATION"
  | "EXCEPTION_CLOSURE"
  | "HOURLY_LEAVE"
  | "LEGACY_MIGRATION";

export type LoggingObligationStatus =
  | "PENDING_LOG"
  | "DRAFT_SAVED"
  | "MISSED_LOG"
  | "RECONCILED";

export type ReconciliationReviewState =
  | "OPEN"
  | "IN_REVIEW"
  | "ESCALATED"
  | "RESOLVED"
  | "REJECTED";

export interface CanonicalPolicy {
  id: string;
  name: string;
  scope_type: "org" | "group" | "employee";
  version: number;
  iana_timezone: string;
  planned_duration_seconds: number;
  max_continuous_seconds: number;
  allow_declared_end: boolean;
  extension_increments_minutes: number[];
  reminder_before_end_minutes: number[];
  log_grace_minutes: number;
  auto_submit_valid_drafts: boolean;
  approval_enabled: boolean;
  manual_logs_enabled: boolean;
  breaks_enabled: boolean;
  reference_shift_start: string | null;
  reference_shift_end: string | null;
}

export interface CanonicalAttendance {
  id: string;
  date: string;
  status: AttendanceLifecycleStatus;
  work_mode: string;
  clock_in: string;
  initial_expected_end_at: string | null;
  confirmed_end_at: string | null;
  max_end_at: string | null;
  effective_cutoff_at: string | null;
  effective_end_at: string | null;
  logging_deadline_at: string | null;
  closure_reason: AttendanceClosureReason | null;
  iana_timezone: string;
  policy_version: number | null;
  version: number;
}

export interface CanonicalBreak {
  id: string;
  attendance_id: string;
  start_at: string;
  version: number;
}

export interface CanonicalRunningTimer {
  id: string;
  attendance_id: string | null;
  project_id: string;
  project_name: string | null;
  task_id: string;
  task_title: string | null;
  started_at: string;
  last_resumed_at: string | null;
  accumulated_seconds: number;
  version: number;
}

export interface CanonicalPendingObligation {
  id: string;
  timer_session_id: string;
  attendance_id: string | null;
  project_id: string;
  project_name: string | null;
  task_id: string;
  task_title: string | null;
  original_work_date: string;
  captured_seconds: number;
  status: LoggingObligationStatus;
  deadline_at: string | null;
  version: number;
  created_at: string;
}

export interface CanonicalResumableContinuation {
  id: string;
  task_id: string;
  task_title: string | null;
  project_id: string;
  project_name: string | null;
  latest_timer_session_id: string | null;
  updated_at: string;
}

export interface CanonicalOpenException {
  id: string;
  exception_type: string;
  original_work_date: string;
  captured_seconds: number;
  review_state: ReconciliationReviewState;
  task_id: string | null;
  task_title: string | null;
  project_id: string | null;
  project_name: string | null;
  employee_explanation: string | null;
  created_at: string;
}

export interface AllowedSessionActions {
  can_clock_in: boolean;
  can_extend: boolean;
  can_start_break: boolean;
  can_end_break: boolean;
  can_clock_out: boolean;
  can_start_timer: boolean;
}

export interface CanonicalWorkState {
  server_now: string;
  policy_conflict: string | null;
  policy: CanonicalPolicy | null;
  attendance: CanonicalAttendance | null;
  active_break: CanonicalBreak | null;
  running_timer: CanonicalRunningTimer | null;
  pending_obligations: CanonicalPendingObligation[];
  pending_count: number;
  resumable_continuations: CanonicalResumableContinuation[];
  drafts_count: number;
  open_exceptions: CanonicalOpenException[];
  allowed_actions: AllowedSessionActions;
}

export interface ErrorGuidance {
  code: string;
  message: string;
  actionLabel?: string;
  actionType?:
    | "clock_in"
    | "recover_pending"
    | "switch_task"
    | "end_break"
    | "open_exceptions"
    | "refresh"
    | "retry";
}

const DEFAULT_GUIDANCE_BY_CODE: Record<WorkSessionErrorCode, Omit<ErrorGuidance, "code">> = {
  NO_ACTIVE_ATTENDANCE: {
    message: "Clock in before starting a task.",
    actionLabel: "Clock In",
    actionType: "clock_in",
  },
  PENDING_LOG: {
    message: "Complete the pending log before starting another timer.",
    actionLabel: "Complete Pending Log",
    actionType: "recover_pending",
  },
  TIMER_ALREADY_RUNNING: {
    message: "You already have a running timer.",
    actionLabel: "Pause, Log & Switch",
    actionType: "switch_task",
  },
  ON_BREAK: {
    message: "End your break before starting a task.",
    actionLabel: "End Break",
    actionType: "end_break",
  },
  SESSION_CLOSING: {
    message: "Your working session has ended. Complete remaining pending logs before the deadline.",
    actionLabel: "Complete Pending Log",
    actionType: "recover_pending",
  },
  SESSION_EXPIRED: {
    message: "Your working session has expired. Start a fresh session when eligible.",
    actionLabel: "Clock In",
    actionType: "clock_in",
  },
  LOG_DEADLINE_EXPIRED: {
    message: "The logging window has closed. This work has been marked as a missed log.",
    actionLabel: "View Exception",
    actionType: "open_exceptions",
  },
  EXTENSION_LIMIT: {
    message: "Select an end time after the current end and no later than the maximum end.",
  },
  CONFIRM_REQUIRED: {
    message: "Your session has changed. Review the latest details before confirming.",
    actionLabel: "Refresh",
    actionType: "refresh",
  },
  STALE_STATE: {
    message: "Your session has changed. Review the latest details.",
    actionLabel: "Refresh",
    actionType: "refresh",
  },
  INVALID_CATEGORY: {
    message: "Please select an active work category.",
  },
  INVALID_DESCRIPTION: {
    message: "Please enter a meaningful description (10–2,000 characters).",
  },
  TASK_UNAVAILABLE: {
    message: "This task is no longer available for new work.",
    actionLabel: "Refresh",
    actionType: "refresh",
  },
  FORBIDDEN: {
    message: "You do not have permission to perform this action.",
  },
  NOT_FOUND: {
    message: "The requested record was not found.",
    actionLabel: "Refresh",
    actionType: "refresh",
  },
  IDEMPOTENCY_CONFLICT: {
    message: "This action could not be repeated safely. Refresh and try again.",
    actionLabel: "Refresh",
    actionType: "refresh",
  },
  OFFLINE: {
    message: "Connection lost. We cannot confirm this action yet.",
    actionLabel: "Retry",
    actionType: "retry",
  },
  UNKNOWN_OUTCOME: {
    message: "Connection interrupted. Checking server state before retrying safely.",
    actionLabel: "Retry",
    actionType: "retry",
  },
  CONFIGURATION_ERROR: {
    message: "The session could not be started or finalised. Please contact your administrator.",
  },
  SERVICE_UNAVAILABLE: {
    message: "Service temporarily unavailable. Please try again shortly.",
    actionLabel: "Retry",
    actionType: "retry",
  },
};

/**
 * Generates a unique client operation idempotency key per logical user click.
 */
export function createOperationKey(command: string): string {
  const normalized = command.replace(/[^a-z0-9_-]/gi, "_").toLowerCase().slice(0, 32) || "op";
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${normalized}:${uuid}`;
}

/**
 * Computes exact live elapsed integer seconds anchored to serverNowMs and
 * strictly clamped to cutoffIso (confirmed_end_at / max_end_at) so UI timers
 * never visually run past the server boundary (Spec Sec. 9 & 12.7).
 */
export function computeClampedElapsedSeconds(params: {
  startIso: string | null | undefined;
  baseSeconds?: number;
  serverNowMs: number;
  cutoffIso?: string | null;
}): number {
  const base = Math.max(0, Math.floor(Number.isFinite(params.baseSeconds) ? Number(params.baseSeconds) : 0));
  if (!params.startIso) return base;

  const startMs = Date.parse(params.startIso);
  if (Number.isNaN(startMs)) return base;

  let effectiveNowMs = params.serverNowMs;
  if (params.cutoffIso) {
    const cutoffMs = Date.parse(params.cutoffIso);
    if (!Number.isNaN(cutoffMs)) {
      effectiveNowMs = Math.min(effectiveNowMs, cutoffMs);
    }
  }

  const delta = Math.max(0, Math.floor((effectiveNowMs - startMs) / 1000));
  return base + delta;
}

/**
 * Formats canonical integer seconds as HH:MM:SS (display-only; never mutates stored seconds).
 */
export function formatExactSecondsClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats canonical integer seconds as human-readable "Xh Ym" or "Xs" without imposing a 1m floor.
 */
export function formatExactSecondsHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe === 0) return "0s";
  if (safe < 60) return `${safe}s`;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return secs > 0 && mins < 5 ? `${mins}m ${secs}s` : `${mins}m`;
}

/**
 * Resolves user-facing Section 12.7 error guidance from an API error code.
 */
export function getErrorGuidance(code: string | undefined, serverMessage?: string): ErrorGuidance {
  const key = (code || "") as WorkSessionErrorCode;
  const match = DEFAULT_GUIDANCE_BY_CODE[key];
  if (match) {
    return {
      code: key,
      message: serverMessage?.trim() || match.message,
      actionLabel: match.actionLabel,
      actionType: match.actionType,
    };
  }
  return {
    code: code || "API_ERROR",
    message: serverMessage?.trim() || "Action could not be completed. Please refresh and try again.",
  };
}
