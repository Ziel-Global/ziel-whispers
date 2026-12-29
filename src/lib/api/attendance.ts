import { apiGet, apiPost, apiPut, apiPatch } from "./client";

export interface MyTodayAttendanceResponse {
  openSession: any | null;
  todayRecords: any[];
  isTodayHoliday: boolean;
  todayApprovedLeaves: any[];
  hasApprovedWfh: boolean;
}

export interface MyMonthAttendanceResponse {
  monthRecords: any[];
  monthLogs: any[];
  monthLeaves: any[];
  monthWfh: any[];
}

export interface AdminAttendanceDayResponse {
  records: any[];
  openSessions: any[];
  activeUsers: any[];
  waivers: Record<string, any>;
  fullDayLeaveUserIds: string[];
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

  clockIn: (payload: {
    date: string;
    clock_in: string;
    work_mode: string;
    notes?: string | null;
    translations?: any;
    log_reminder_time?: string | null;
    ip_address?: string | null;
  }) => apiPost<{ clockedIn: boolean }>("/api-attendance/clock-in", payload),

  clockOut: (id: string, payload: { clock_out: string; date?: string }) =>
    apiPost<{ clockedOut: boolean }>(`/api-attendance/clock-out/${id}`, payload),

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
      employee_label?: string;
      date?: string;
    }
  ) => apiPatch<{ id: string }>(`/api-attendance/admin/${id}`, payload),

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
