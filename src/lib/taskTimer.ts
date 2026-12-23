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
    workflow_statuses?: { category?: string | null; name?: string | null } | null;
  } | null;
  projects?: {
    id?: string;
    name?: string;
    translations?: Record<string, any> | null;
  } | null;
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
 * Rounds tracked seconds to the nearest 15-minute (0.25h) increment,
 * enforcing a minimum floor of 0.25h to match daily_logs.hours constraints.
 */
export function roundSecondsToLogHours(totalSeconds: number): number {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const quarterHours = Math.round(safeSeconds / 900);
  const hours = Math.max(0.25, quarterHours * 0.25);
  return Math.min(24, Number(hours.toFixed(2)));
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
