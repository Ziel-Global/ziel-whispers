import { toArabicDigits } from "@/lib/formatters";

export const TASK_TIMER_ELIGIBLE_ROLES = [
  "employee",
  "project_manager",
  "hr_manager",
] as const;

export type TaskTimerEligibleRole = (typeof TASK_TIMER_ELIGIBLE_ROLES)[number];

export type TaskTimerStatus = "running" | "paused" | "completed" | "logged";

export interface TaskTimerSession {
  id: string;
  tenant_id: string;
  user_id: string;
  project_id: string;
  task_id: string;
  work_date: string;
  status: TaskTimerStatus;
  is_resumable?: boolean;
  started_at: string;
  last_resumed_at: string | null;
  ended_at: string | null;
  accumulated_seconds: number;
  daily_log_id: string | null;
  logged_hours: number | null;
  logged_at: string | null;
  pause_reason: string | null;
  created_at: string;
  updated_at: string;
  tasks?: {
    id?: string;
    title?: string;
    translations?: Record<string, any> | null;
    status_id?: string | null;
    estimated_hours?: number | null;
    workflow_statuses?: { category?: string | null; name?: string | null } | null;
  } | null;
  projects?: {
    id?: string;
    name?: string;
    translations?: Record<string, any> | null;
  } | null;
}

/**
 * True when a timer session has been paused or finished and still requires
 * the user to save its log entry before resuming, finishing, or starting another task.
 */
export function isPendingLogSession(
  session?: Pick<TaskTimerSession, "status"> | null
): boolean {
  if (!session) return false;
  return session.status === "paused" || session.status === "completed";
}

/**
 * True when a paused timer session's log entry has been saved and the task
 * is unlocked to either Resume (starting a fresh segment) or Finish (returning to Idle).
 */
export function isResumablePausedSession(
  session?: Pick<TaskTimerSession, "status" | "is_resumable"> | null
): boolean {
  if (!session) return false;
  return session.status === "logged" && session.is_resumable === true;
}

/**
 * Strictly allows only employee, project_manager, and hr_manager.
 * Excludes admin, client, client member, and Platform SSAs.
 */
export function isTaskTimerEligibleRole(role?: string | null): boolean {
  if (!role) return false;
  return (TASK_TIMER_ELIGIBLE_ROLES as readonly string[]).includes(role);
}

/**
 * Converts tracked seconds to exact whole hours and minutes (nearest minute,
 * enforcing a minimum of 1 minute and a maximum of 24 hours).
 */
export function secondsToHoursAndMinutes(totalSeconds: number): {
  hours: number;
  minutes: number;
  totalMinutes: number;
} {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const roundedMinutes = Math.round(safeSeconds / 60);
  const clampedMinutes = Math.min(24 * 60, Math.max(1, roundedMinutes));
  return {
    hours: Math.floor(clampedMinutes / 60),
    minutes: clampedMinutes % 60,
    totalMinutes: clampedMinutes,
  };
}

/**
 * Splits a decimal hours value (e.g. 1.3333) into whole hours and minutes (1h 20m).
 */
export function decimalHoursToHoursAndMinutes(
  decimalHours: number,
  maxHours = 24
): {
  hours: number;
  minutes: number;
} {
  const safe = Number.isFinite(decimalHours) && decimalHours > 0 ? decimalHours : 0;
  const totalMinutes = Math.min(maxHours * 60, Math.round(safe * 60));
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
}

/**
 * Converts whole hours + minutes into exact 4-decimal hours for DB storage.
 */
export function hoursAndMinutesToDecimal(
  hours: number,
  minutes: number,
  maxHours = 24
): number {
  const safeH = Math.max(0, Math.min(maxHours, Math.floor(Number.isFinite(hours) ? hours : 0)));
  const safeM = safeH >= maxHours ? 0 : Math.max(0, Math.min(59, Math.floor(Number.isFinite(minutes) ? minutes : 0)));
  const totalMinutes = Math.min(maxHours * 60, safeH * 60 + safeM);
  return Number((totalMinutes / 60).toFixed(4));
}

/**
 * Parses flexible duration strings (e.g. "1h 20m", "1hr 20min", "8h", "45m", "1:20", or legacy decimal "1.5")
 * into exact 4-decimal hours. Returns null if empty or invalid.
 */
export function parseDurationToDecimalHours(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim().toLowerCase();
  if (!trimmed) return null;

  // Plain decimal / integer number (legacy compatibility: "1", "1.5", "2.25")
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    if (!Number.isFinite(val) || val < 0) return null;
    return Number(val.toFixed(4));
  }

  // Colon format: "1:20" (hours:minutes)
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    const h = Number(colonMatch[1]);
    const m = Number(colonMatch[2]);
    if (m >= 60) return null;
    return Number((h + m / 60).toFixed(4));
  }

  // Human format: "1h 20m", "1hr 20min", "8h", "45m", "2 hrs 15 mins"
  const hmMatch = trimmed.match(
    /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes))?$/
  );
  if (hmMatch && (hmMatch[1] !== undefined || hmMatch[2] !== undefined)) {
    const h = hmMatch[1] !== undefined ? Number(hmMatch[1]) : 0;
    const m = hmMatch[2] !== undefined ? Number(hmMatch[2]) : 0;
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0) return null;
    return Number((h + m / 60).toFixed(4));
  }

  return null;
}

/**
 * Converts tracked seconds to exact minute-precision decimal hours (minimum 1 minute, max 24h).
 */
export function roundSecondsToLogHours(totalSeconds: number): number {
  const { totalMinutes } = secondsToHoursAndMinutes(totalSeconds);
  return Number((totalMinutes / 60).toFixed(4));
}

/**
 * Computes exact elapsed seconds for a timer session anchored to serverNowMs.
 */
export function computeElapsedSeconds(
  session: Pick<TaskTimerSession, "status" | "accumulated_seconds" | "last_resumed_at" | "started_at">,
  serverNowMs: number
): number {
  const base = Math.max(0, Number(session.accumulated_seconds || 0));
  if (session.status !== "running") {
    return base;
  }
  const anchorIso = session.last_resumed_at || session.started_at;
  const anchorMs = Date.parse(anchorIso);
  if (Number.isNaN(anchorMs)) {
    return base;
  }
  const deltaSec = Math.max(0, Math.floor((serverNowMs - anchorMs) / 1000));
  return base + deltaSec;
}

/**
 * Computes cumulative display seconds for a task timer so resuming after a logged
 * pause continues smoothly from prior logged seconds while keeping the current
 * unlogged segment separate for accurate incremental logging.
 */
export function computeCumulativeTimerDisplay(params: {
  session?: Pick<
    TaskTimerSession,
    "status" | "is_resumable" | "accumulated_seconds" | "last_resumed_at" | "started_at"
  > | null;
  priorLoggedSeconds?: number;
  serverNowMs: number;
}): {
  priorSeconds: number;
  segmentSeconds: number;
  totalSeconds: number;
} {
  const priorSeconds = Math.max(
    0,
    Math.floor(Number.isFinite(params.priorLoggedSeconds) ? Number(params.priorLoggedSeconds) : 0)
  );
  const { session, serverNowMs } = params;
  if (!session || isResumablePausedSession(session)) {
    return {
      priorSeconds,
      segmentSeconds: 0,
      totalSeconds: priorSeconds,
    };
  }
  const segmentSeconds = computeElapsedSeconds(session, serverNowMs);
  return {
    priorSeconds,
    segmentSeconds,
    totalSeconds: priorSeconds + segmentSeconds,
  };
}

/**
 * Formats seconds as HH:MM:SS (with Eastern Arabic digits when language is 'ar').
 */
export function formatTimerDuration(totalSeconds: number, language = "en"): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const formatted = `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return language === "ar" ? toArabicDigits(formatted) : formatted;
}
