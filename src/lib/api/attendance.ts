import { apiGet, apiPost, apiPut, apiPatch } from "./client";
import type { CanonicalWorkState } from "./sessionContracts";

export interface AttendanceExtensionDto {
  id: string;
  attendance_id: string;
  old_confirmed_end_at: string;
  new_confirmed_end_at: string;
  reason: string | null;
  created_at: string;
}

export interface AttendanceObligationSummaryDto {
  id: string;
  attendance_id: string;
  status: string;
  captured_seconds: number;
  deadline_at: string | null;
}

export interface ClockOutPreviewDto {
  server_now: string;
  attendance_id: string;
  status: "ACTIVE" | "CLOSING" | "CLOSED";
  version: number;
  clock_in: string;
  confirmed_end_at: string | null;
  max_end_at: string | null;
  effective_end_at: string | null;
  logging_deadline_at: string | null;
  iana_timezone: string;
  has_running_timer: boolean;
  running_timer: {
    id: string;
    task_id: string;
    project_id: string;
    task_title: string | null;
    project_name: string | null;
    live_seconds: number;
  } | null;
  has_active_break: boolean;
  active_break: {
    id: string;
    start_at: string;
    elapsed_seconds: number;
  } | null;
  pending_obligations: Array<{
    id: string;
    timer_session_id: string;
    project_id: string;
    task_id: string;
    task_title: string | null;
    project_name: string | null;
    original_work_date: string;
    captured_seconds: number;
    deadline_at: string | null;
  }>;
  pending_count: number;
  draft_count: number;
  valid_draft_count: number;
  log_grace_minutes: number;
  auto_submit_valid_drafts: boolean;
  requires_confirmation: boolean;
}

export interface AttendanceBreakSummaryDto {
  id: string;
  attendance_id: string;
  start_at: string;
  end_at: string | null;
  closure_reason: string | null;
}

export interface MyTodayAttendanceResponse {
  openSession: any | null;
  todayRecords: any[];
  extensions?: AttendanceExtensionDto[];
  obligations?: AttendanceObligationSummaryDto[];
  breaks?: AttendanceBreakSummaryDto[];
  isTodayHoliday: boolean;
  todayApprovedLeaves: any[];
  hasApprovedWfh: boolean;
}

export interface MyMonthAttendanceResponse {
  monthRecords: any[];
  monthExtensions?: AttendanceExtensionDto[];
  monthObligations?: AttendanceObligationSummaryDto[];
  monthBreaks?: AttendanceBreakSummaryDto[];
  monthLogs: any[];
  monthLeaves: any[];
  monthWfh: any[];
}

export interface AdminAttendanceDayResponse {
  from?: string;
  to?: string;
  records: any[];
  openSessions: any[];
  activeUsers: any[];
  waivers: Record<string, any>;
  fullDayLeaveUserIds: string[];
  extensions?: AttendanceExtensionDto[];
  breaks?: AttendanceBreakSummaryDto[];
  obligations?: AttendanceObligationSummaryDto[];
}

export interface AdminAttendanceDetailDto {
  attendance: any;
  extensions: Array<AttendanceExtensionDto & { actor?: { full_name?: string } | null }>;
  breaks: AttendanceBreakSummaryDto[];
  timerSegments: Array<{
    id: string;
    task_id: string;
    project_id: string;
    status: string;
    started_at: string;
    ended_at: string | null;
    effective_end_at: string | null;
    accumulated_seconds: number;
    closure_reason: string | null;
    tasks?: { title?: string } | null;
    projects?: { name?: string } | null;
  }>;
  obligations: Array<{
    id: string;
    timer_session_id: string;
    project_id: string;
    task_id: string;
    original_work_date: string;
    captured_seconds: number;
    status: string;
    deadline_at: string | null;
    reconciled_outcome: string | null;
    tasks?: { title?: string } | null;
    projects?: { name?: string } | null;
  }>;
  linkedLogs: Array<{
    id: string;
    log_date: string;
    category: string;
    hours: number;
    exact_seconds: number | null;
    status: string;
    source: string;
    submitted_by_actor: string | null;
    description: string | null;
    submitted_at: string | null;
    voided_at: string | null;
    projects?: { name?: string } | null;
    tasks?: { title?: string } | null;
  }>;
  auditTrail: Array<{
    id: string;
    action: string;
    command: string | null;
    reason: string | null;
    created_at: string;
    actor_id: string | null;
    metadata: Record<string, any> | null;
    actor?: { full_name?: string } | null;
  }>;
}

export const attendanceApi = {
  getMyToday: (today: string) =>
    apiGet<MyTodayAttendanceResponse>("/api-attendance/me/today", { today }),

  getMyMonth: (monthStart: string, monthEnd: string, includeLogs = true) =>
    apiGet<MyMonthAttendanceResponse>("/api-attendance/me/month", {
      monthStart,
      monthEnd,
      includeLogs: includeLogs ? "true" : "false",
    }),

  getMyDayLogs: (date: string) =>
    apiGet<{ logs: any[] }>("/api-attendance/me/day-logs", { date }),

  clockIn: (
    payload: {
      work_mode: string;
      declared_end_at?: string | null;
      notes?: string | null;
      translations?: any;
      ip_address?: string | null;
      // Legacy optional fields (ignored server-side in favor of authoritative UTC clock)
      date?: string;
      clock_in?: string;
      log_reminder_time?: string | null;
    },
    idempotencyKey?: string
  ) =>
    apiPost<{
      clockedIn: boolean;
      attendance?: any;
      clamped_to_cap?: boolean;
      state?: CanonicalWorkState;
    }>("/api-attendance/clock-in", payload, { idempotencyKey }),

  extendSession: (
    id: string,
    payload: {
      expected_version?: number;
      add_minutes?: number | null;
      new_end_at?: string | null;
      reason?: string | null;
    },
    idempotencyKey?: string
  ) =>
    apiPost<{
      extended: boolean;
      extension_id: string;
      attendance: any;
      state?: CanonicalWorkState;
    }>(`/api-attendance/sessions/${id}/extend`, payload, { idempotencyKey }),

  clockOut: (id: string, payload: { clock_out?: string; date?: string; expected_version?: number; timer_action?: "PAUSE" | "STOP"; submit_drafts?: boolean }) =>
    apiPost<{ clockedOut: boolean; status?: string; state?: CanonicalWorkState }>(`/api-attendance/clock-out/${id}`, payload),

  previewClockOut: (attendanceId?: string) =>
    apiGet<{ preview: ClockOutPreviewDto }>("/api-attendance/sessions/clock-out/preview", {
      attendanceId: attendanceId || undefined,
    }),

  confirmClockOut: (
    id: string,
    payload: {
      expected_version?: number;
      timer_action?: "PAUSE" | "STOP";
      confirm: boolean;
      submit_drafts?: boolean;
    },
    idempotencyKey?: string
  ) =>
    apiPost<{
      status: "CLOSING" | "CLOSED";
      attendance_id: string;
      effective_end_at: string;
      logging_deadline_at?: string;
      pending_count?: number;
      missed_count?: number;
      frozen_timer?: any;
      closed_result?: any;
      state?: CanonicalWorkState;
    }>(`/api-attendance/sessions/${id}/clock-out`, payload, { idempotencyKey }),

  closeWithMissedLog: (
    id: string,
    payload: { expected_version?: number; confirm: boolean },
    idempotencyKey?: string
  ) =>
    apiPost<{
      status: "CLOSED";
      attendance_id: string;
      effective_end_at: string;
      missed_count: number;
      state?: CanonicalWorkState;
    }>(`/api-attendance/sessions/${id}/close-with-missed-log`, payload, { idempotencyKey }),

  startBreak: (
    payload: { attendance_id?: string; expected_version?: number },
    idempotencyKey?: string
  ) =>
    apiPost<{
      break: AttendanceBreakSummaryDto;
      frozen_timer?: any;
      state?: CanonicalWorkState;
    }>("/api-attendance/breaks/start", payload, { idempotencyKey }),

  endBreak: (payload: { break_id?: string }, idempotencyKey?: string) =>
    apiPost<{
      break: AttendanceBreakSummaryDto;
      duration_seconds: number;
      state?: CanonicalWorkState;
    }>("/api-attendance/breaks/end", payload, { idempotencyKey }),

  safePauseOnSignOut: (idempotencyKey?: string) =>
    apiPost<{
      paused_timer?: any;
      attendance_remains_open: boolean;
      attendance_id?: string | null;
    }>("/api-attendance/sign-out-safe-pause", {}, { idempotencyKey }),

  // Auto-clockout alerts
  getUnackedAutoClockouts: () =>
    apiGet<{ displayLabel: string; unackedRecords: Array<{ id: string; date: string; clock_in: string }> }>(
      "/api-attendance/auto-clockouts/unacked"
    ),

  ackAutoClockout: (attendanceId: string) =>
    apiPost<{ acknowledged: boolean }>(`/api-attendance/auto-clockouts/${attendanceId}/ack`, {}),

  // Admin
  getAdminDay: (date: string) =>
    apiGet<AdminAttendanceDayResponse>("/api-attendance/admin/day", { date }),

  getAdminRange: (from: string, to: string) =>
    apiGet<AdminAttendanceDayResponse>("/api-attendance/admin/range", { from, to }),

  getAdminSessionDetail: (id: string) =>
    apiGet<{ detail: AdminAttendanceDetailDto }>(`/api-attendance/admin/${id}/detail`),

  terminateAdminSession: (
    id: string,
    payload: {
      effective_end_at?: string | null;
      reason: string;
      evidence?: string | null;
    },
    idempotencyKey?: string
  ) =>
    apiPost<{
      terminated: boolean;
      attendance: any;
      missed_count: number;
    }>(`/api-attendance/admin/${id}/terminate`, payload, { idempotencyKey }),

  getLatestWorkModes: () =>
    apiGet<{ modes: Record<string, string> }>("/api-attendance/admin/latest-modes"),

  updateAdminRecord: (
    id: string,
    payload: {
      clock_in: string;
      clock_out: string | null;
      work_mode: string;
      notes: string | null;
      translations?: any;
      reason: string;
      evidence?: string | null;
      expected_version?: number;
      employee_label?: string;
      date?: string;
    },
    idempotencyKey?: string
  ) =>
    apiPatch<{ id: string; corrected?: boolean; attendance?: any }>(
      `/api-attendance/admin/${id}`,
      payload,
      { idempotencyKey }
    ),

  // Late deductions & waivers
  getLateDeductionSettings: () =>
    apiGet<{ settings: any }>("/api-attendance/late-deductions/settings"),

  setLateDeductionEnabled: (enabled: boolean) =>
    apiPut<{ settings: any }>("/api-attendance/late-deductions/settings", { enabled }),

  getLateDeductionSummary: (userId?: string, year?: number) =>
    apiGet<{ summary: any }>("/api-attendance/late-deductions/summary", {
      userId: userId || undefined,
      year: year ?? undefined,
    }),

  getLateDeductionReport: (year: number, from?: string, to?: string, department?: string) =>
    apiGet<{ rows: any[] }>("/api-attendance/late-deductions/report", {
      year,
      from: from || undefined,
      to: to || undefined,
      department: department && department !== "all" ? department : undefined,
    }),

  waiveLate: (attendanceId: string, reason: string, note?: string) =>
    apiPost<{ result: string }>("/api-attendance/late-deductions/waive", {
      attendance_id: attendanceId,
      reason,
      note: note?.trim() || null,
    }),

  unwaiveLate: (attendanceId: string, reason: string) =>
    apiPost<{ unwaived: boolean }>("/api-attendance/late-deductions/unwaive", {
      attendance_id: attendanceId,
      reason: reason.trim(),
    }),

  reverseLateDeduction: (deductionId: string, reason: string) =>
    apiPost<{ reversed: boolean }>("/api-attendance/late-deductions/reverse", {
      deduction_id: deductionId,
      reason: reason.trim(),
    }),

  getLateDeductionDays: (leaveYear: number, userId?: string) =>
    apiGet<{ daysByUser: Record<string, number> }>("/api-attendance/late-deductions/days", {
      leaveYear,
      userId: userId || undefined,
    }),

  getLateDeductionPeriods: () =>
    apiGet<{ periods: Array<{ enabled_on: string; disabled_on: string | null }> }>(
      "/api-attendance/late-deductions/periods"
    ),
};
