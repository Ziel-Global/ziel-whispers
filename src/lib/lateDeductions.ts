import { supabase } from "@/integrations/supabase/client";

/**
 * Late-arrival leave deductions. All rules live in the DB
 * (migration 20271209000000_late_arrival_deductions.sql); these are thin RPC wrappers.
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

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase.rpc as any)(fn, args);
  if (error) throw new Error(error.message || `${fn} failed`);
  return data as T;
}

export const getLateDeductionSettings = () => rpc<LateDeductionSettings>("get_late_deduction_settings");

export const setLateDeductionEnabled = (enabled: boolean) =>
  rpc<LateDeductionSettings>("set_late_deduction_enabled", { p_enabled: enabled });

export const getLateDeductionSummary = (userId?: string, year?: number) =>
  rpc<LateDeductionSummary>("get_late_deduction_summary", { p_user_id: userId ?? null, p_year: year ?? null });

export const getLateDeductionReport = (year: number, from?: string, to?: string, department?: string) =>
  rpc<LateReportRow[]>("get_late_deduction_report", {
    p_year: year,
    p_from: from || null,
    p_to: to || null,
    p_department: department && department !== "all" ? department : null,
  });

export const waiveLateAttendance = (attendanceId: string, reason: WaiveReason, note?: string) =>
  rpc<string>("waive_late_attendance", { p_attendance_id: attendanceId, p_reason: reason, p_note: note?.trim() || null });

export const unwaiveLateAttendance = (attendanceId: string, reason: string) =>
  rpc<void>("unwaive_late_attendance", { p_attendance_id: attendanceId, p_reason: reason.trim() });

export const reverseLateDeduction = (deductionId: string, reason: string) =>
  rpc<void>("reverse_late_deduction", { p_deduction_id: deductionId, p_reason: reason.trim() });

/**
 * Leave days taken for lateness per user (active, covered deductions) in a leave year.
 * Added on top of approved-leave usage wherever a balance is shown, so every screen agrees
 * with the DB balance (get_leave_balance). Returns {} if the feature tables don't exist yet.
 */
export async function fetchLateDeductionDays(leaveYear: number, userId?: string): Promise<Record<string, number>> {
  let q = (supabase.from as any)("late_deductions")
    .select("user_id")
    .eq("leave_year", leaveYear)
    .eq("status", "active")
    .eq("is_uncovered", false);
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error) return {};
  const out: Record<string, number> = {};
  (data || []).forEach((r: { user_id: string }) => {
    out[r.user_id] = (out[r.user_id] || 0) + 1;
  });
  return out;
}

/**
 * On/off periods for the current tenant (RLS enforces tenant_id = user_tenant_id();
 * passing tenantId adds an explicit client-side tenant filter as defense in depth).
 */
export async function fetchLateDeductionPeriods(tenantId?: string | null): Promise<LateDeductionPeriod[]> {
  let q = (supabase.from as any)("late_deduction_periods").select("enabled_on, disabled_on");
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data, error } = await q;
  if (error) return [];
  return (data || []) as LateDeductionPeriod[];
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
