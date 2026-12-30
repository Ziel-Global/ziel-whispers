import type { CaseType } from "@/lib/api/reconciliation";
import type { ReconciliationReviewState } from "@/lib/api/sessionContracts";

export const CASE_TYPE_LABEL: Record<CaseType, string> = {
  MISSED_LOG_AUTO_CUTOFF: "Missed log (session ended)",
  MISSED_LOG_CLOCK_OUT: "Missed log (clocked out)",
  FORGOTTEN_START: "Forgot to start timer",
  ATTENDANCE_DISCREPANCY: "Attendance is wrong",
  SUBMITTED_LOG_CORRECTION: "Log correction",
  OFFBOARDING_PENDING: "Left with unlogged time",
};

export const CASE_STATE: Record<ReconciliationReviewState, { label: string; tone: "pending" | "positive" | "negative" }> = {
  OPEN: { label: "Waiting for review", tone: "pending" },
  IN_REVIEW: { label: "In review", tone: "pending" },
  ESCALATED: { label: "Passed to admin", tone: "pending" },
  RESOLVED: { label: "Approved", tone: "positive" },
  REJECTED: { label: "Rejected", tone: "negative" },
};

export const isOpenCase = (state: ReconciliationReviewState) => state !== "RESOLVED" && state !== "REJECTED";

/** Log descriptions are stored as HTML, so typed text must be escaped first. */
export const textToHtml = (text: string) =>
  text.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");

/** ISO time to the value of a datetime-local input, in Pakistan time, and back. */
export const toPktInput = (iso: string | null | undefined) =>
  iso ? new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(0, 16) : "";
export const fromPktInput = (value: string) => new Date(`${value}:00+05:00`).toISOString();

/** Where a session, timer, log or review notification opens. Null means it has no page of its own. */
export function sessionNotificationPath(type: string, meta: any, role?: string | null): string | null {
  const kind = type.split(".")[0];
  if (kind === "exception") {
    const isManager = role === "admin" || role === "hr_manager" || role === "project_manager";
    const caseParam = meta?.case_id ? `case=${encodeURIComponent(meta.case_id)}` : "";
    if (meta?.review && isManager) return `/exceptions${caseParam && `?${caseParam}`}`;
    return `/leave/my?tab=corrections${caseParam && `&${caseParam}`}`;
  }
  if (type === "timer.revoked" || type === "log.pending_reminder") {
    return meta?.timer_session_id
      ? `/logs/submit?timerSessionId=${encodeURIComponent(meta.timer_session_id)}`
      : "/logs/submit";
  }
  if (type === "log.approved" || type === "log.rejected" || type === "log.auto_submitted") return "/logs/my";
  if (type === "session.ending_soon" || /^attendance\.(auto_cutoff|terminated|corrected)$/.test(type)) return "/attendance/my";
  return null;
}
