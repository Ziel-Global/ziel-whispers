import { attendanceApi } from "@/lib/api/attendance";

/**
 * Late-arrival leave deductions. All rules live in the DB
 * (migration 20271209000000_late_arrival_deductions.sql); these call api-attendance.
 */

export type WaiveReason = "rain" | "traffic" | "other";

export const WAIVE_REASONS: { value: WaiveReason; label: string }[] = [
  { value: "rain", label: "Rain" },
  { value: "traffic", label: "Traffic" },
  { value: "other", label: "Other genuine reason" },
];

export const waiveReasonLabel = (r?: string | null) =>
  WAIVE_REASONS.find((x) => x.value === r)?.label ?? r ?? "";

export interface LateDeductionPeriod {
  enabled_on: string;
  disabled_on: string | null;
}

export interface LateDeductionSettings {
  enabled: boolean;
  enabled_on: string | null;
  day_length_minutes: number;
}

export interface LateHistoryRow {
  attendance_id: string;
  date: string;
  minutes_late: number;
  counted: boolean;
  waived: boolean;
  waiver_reason: string | null;
  waiver_note: string | null;
  waived_by: string | null;
  waived_at: string | null;
}

export interface LateDeductionRow {
  id: string;
  deducted_at: string;
  day_length_minutes: number;
  is_uncovered: boolean;
  status: "active" | "reversed";
  reversal_kind: "auto" | "manual" | null;
  reversal_reason: string | null;
  reversed_at: string | null;
}

export interface LateDeductionSummary {
  leave_year: number;
  settings: LateDeductionSettings;
  day_length_minutes: number;
  counted_minutes: number;
  carry_minutes: number;
  waived_minutes: number;
  days_deducted: number;
  days_uncovered: number;
  days_restored: number;
  history: LateHistoryRow[];
  deductions: LateDeductionRow[];
}

export interface LateReportRow {
  user_id: string;
  full_name: string;
  department: string;
  counted_minutes: number;
  waived_minutes: number;
  days_deducted: number;
  days_restored: number;
  days_uncovered: number;
}

export const getLateDeductionSettings = async (): Promise<LateDeductionSettings> => {
  const res = await attendanceApi.getLateDeductionSettings();
  return res.settings as LateDeductionSettings;
};

export const setLateDeductionEnabled = async (enabled: boolean): Promise<LateDeductionSettings> => {
  const res = await attendanceApi.setLateDeductionEnabled(enabled);
  return res.settings as LateDeductionSettings;
};

export const getLateDeductionSummary = async (
  userId?: string,
  year?: number
): Promise<LateDeductionSummary> => {
  const res = await attendanceApi.getLateDeductionSummary(userId, year);
  return res.summary as LateDeductionSummary;
};

export const getLateDeductionReport = async (
  year: number,
  from?: string,
  to?: string,
  department?: string
): Promise<LateReportRow[]> => {
  const res = await attendanceApi.getLateDeductionReport(year, from, to, department);
  return (res.rows ?? []) as LateReportRow[];
};

export const waiveLateAttendance = async (
  attendanceId: string,
  reason: WaiveReason,
  note?: string
): Promise<string> => {
  const res = await attendanceApi.waiveLate(attendanceId, reason, note);
  return res.result;
};

export const unwaiveLateAttendance = async (
  attendanceId: string,
  reason: string
): Promise<void> => {
  await attendanceApi.unwaiveLate(attendanceId, reason);
};

export const reverseLateDeduction = async (
  deductionId: string,
  reason: string
): Promise<void> => {
  await attendanceApi.reverseLateDeduction(deductionId, reason);
};

/**
 * Leave days taken for lateness per user (active, covered deductions) in a leave year.
 */
export async function fetchLateDeductionDays(
  leaveYear: number,
  userId?: string
): Promise<Record<string, number>> {
  try {
    const res = await attendanceApi.getLateDeductionDays(leaveYear, userId);
    return res.daysByUser ?? {};
  } catch {
    return {};
  }
}

/**
 * On/off periods for the current tenant.
 */
export async function fetchLateDeductionPeriods(
  _tenantId?: string | null
): Promise<LateDeductionPeriod[]> {
  try {
    const res = await attendanceApi.getLateDeductionPeriods();
    return res.periods ?? [];
  } catch {
    return [];
  }
}

/** True when a YYYY-MM-DD date falls inside any active/historical enabled period. */
export function isDateInLateDeductionPeriods(
  date: string | null | undefined,
  periods: LateDeductionPeriod[] | null | undefined
): boolean {
  if (!date || !periods || periods.length === 0) return false;
  return periods.some(
    (p) => date >= p.enabled_on && (!p.disabled_on || date < p.disabled_on)
  );
}

/** Count of counted late arrivals that have NOT been waived (matches counted_minutes). */
export function countUnwaivedLateDays(history?: LateHistoryRow[] | null): number {
  if (!history || history.length === 0) return 0;
  return history.filter((h) => h.counted && !h.waived).length;
}

/** Minutes → "5h 20m" */
export function fmtMinutes(total: number): string {
  const m = Math.max(0, Math.round(total || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
