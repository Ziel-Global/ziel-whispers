/**
 * Canonical Hourly Leave Time Window, Overlap, Daily Cap, Lateness, and Deadline Engine.
 * All timestamps and date boundaries are strictly evaluated in Asia/Karachi (PKT, UTC+5).
 * Mirrors the exact PostgreSQL logic in 20271130000000_hourly_leave_time_windows.sql.
 */

import { isWorkingDay } from "@/lib/workingDays";

export interface LeaveRequestLike {
  id?: string;
  start_date: string;
  end_date: string;
  days_count?: number | null;
  hours?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  status?: string | null;
  leave_types?: { name?: string | null } | null;
}

export interface TimeWindowMs {
  startMs: number;
  endMs: number;
}

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns 15-minute step time options ["00:00", "00:15", ..., "23:45"] */
export const QUARTER_HOUR_OPTIONS: string[] = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  const m = (i % 4) * 15;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
});

/** Normalize HH:mm:ss or HH:mm to HH:mm */
export function normalizeHHMM(time?: string | null): string | null {
  if (!time) return null;
  const parts = time.trim().split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Format a PKT YYYY-MM-DD date string from any epoch ms */
export function toPKTDateString(ms: number): string {
  const pkt = new Date(ms + PKT_OFFSET_MS);
  const y = pkt.getUTCFullYear();
  const m = String(pkt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(pkt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Add calendar days to a YYYY-MM-DD string safely */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T00:00:00+05:00`).getTime();
  return toPKTDateString(base + days * DAY_MS);
}

/** True if time string is on an exact 15-minute boundary with 0 seconds */
export function isQuarterHourTime(time?: string | null): boolean {
  if (!time) return false;
  const parts = time.trim().split(":");
  if (parts.length < 2) return false;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts.length >= 3 ? Number(parts[2]) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || Number.isNaN(s)) return false;
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 && s === 0 && m % 15 === 0;
}

/**
 * Calculate duration in hours from start_time and end_time (supports overnight windows).
 * Returns null if invalid or start_time === end_time.
 */
export function calculateHourlyDuration(startTime?: string | null, endTime?: string | null): number | null {
  const s = normalizeHHMM(startTime);
  const e = normalizeHHMM(endTime);
  if (!s || !e || s === e) return null;
  const [sh, sm] = s.split(":").map(Number);
  const [eh, em] = e.split(":").map(Number);
  const sMin = sh * 60 + sm;
  const eMin = eh * 60 + em;
  const durMin = eMin > sMin ? eMin - sMin : (1440 - sMin) + eMin;
  return Math.round((durMin / 60) * 100) / 100;
}

/** True if record is a full-day leave (hours is null/undefined) */
export function isFullDayLeave(leave: LeaveRequestLike): boolean {
  return (leave.hours === null || leave.hours === undefined) && (leave.days_count == null || Number(leave.days_count) > 0);
}

/** True if record is a timed hourly leave (has both start_time and end_time) */
export function isTimedHourlyLeave(leave: LeaveRequestLike): boolean {
  return !!normalizeHHMM(leave.start_time) && !!normalizeHHMM(leave.end_time);
}

/** True if record is an old/legacy hourly leave without start_time/end_time */
export function isLegacyHourlyLeave(leave: LeaveRequestLike): boolean {
  return leave.hours !== null && leave.hours !== undefined && !isTimedHourlyLeave(leave);
}

/**
 * Convert a timed hourly leave to exact epoch ms window [startMs, endMs) in PKT.
 * Overnight windows (end_time <= start_time) end on start_date + 1.
 */
export function getLeaveWindowMs(leave: LeaveRequestLike): TimeWindowMs | null {
  const s = normalizeHHMM(leave.start_time);
  const e = normalizeHHMM(leave.end_time);
  if (!leave.start_date || !s || !e) return null;

  const startMs = new Date(`${leave.start_date}T${s}:00+05:00`).getTime();
  const endDate = e > s ? leave.start_date : addDaysToDateStr(leave.start_date, 1);
  const endMs = new Date(`${endDate}T${e}:00+05:00`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;
  return { startMs, endMs };
}

/** Convert a full-day leave to [start_date 00:00 PKT, (end_date + 1) 00:00 PKT) */
export function getFullDayWindowMs(startDate: string, endDate: string): TimeWindowMs | null {
  if (!startDate || !endDate) return null;
  const startMs = new Date(`${startDate}T00:00:00+05:00`).getTime();
  const nextDay = addDaysToDateStr(endDate, 1);
  const endMs = new Date(`${nextDay}T00:00:00+05:00`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;
  return { startMs, endMs };
}

/**
 * Strict half-open interval overlap check: [a.start, a.end) overlaps [b.start, b.end).
 * Back-to-back intervals (e.g. [10:00, 12:00) and [12:00, 14:00)) return FALSE (allowed).
 */
export function windowsOverlap(a: TimeWindowMs, b: TimeWindowMs): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Check if a candidate leave overlaps any existing pending/approved leave */
export function hasOverlappingLeave(
  candidate: LeaveRequestLike,
  existingLeaves: LeaveRequestLike[]
): boolean {
  const candWin = isTimedHourlyLeave(candidate)
    ? getLeaveWindowMs(candidate)
    : getFullDayWindowMs(candidate.start_date, candidate.end_date);
  if (!candWin) return false;

  for (const existing of existingLeaves) {
    if (candidate.id && existing.id === candidate.id) continue;
    if (existing.status && !["pending", "approved"].includes(existing.status)) continue;

    if (isLegacyHourlyLeave(existing)) {
      // Legacy hourly leaves without times do not block timed hourly leaves
      continue;
    }

    const exWin = isTimedHourlyLeave(existing)
      ? getLeaveWindowMs(existing)
      : getFullDayWindowMs(existing.start_date, existing.end_date);
    if (!exWin) continue;

    if (windowsOverlap(candWin, exWin)) {
      return true;
    }
  }
  return false;
}

/**
 * Strict half-open window check: start <= nowMs < end.
 * Exact start IS inside; exact end IS NOT inside (no inclusive BETWEEN).
 */
export function isWithinHourlyLeaveWindow(leave: LeaveRequestLike, nowMs: number): boolean {
  if (leave.status && leave.status !== "approved") return false;
  if (!isTimedHourlyLeave(leave)) return false;
  const win = getLeaveWindowMs(leave);
  if (!win) return false;
  return win.startMs <= nowMs && nowMs < win.endMs;
}

/** Find the currently active approved timed hourly leave at nowMs (strictly start <= now < end) */
export function getActiveHourlyLeave<T extends LeaveRequestLike>(
  leaves: T[],
  nowMs: number
): T | null {
  return leaves.find((l) => isWithinHourlyLeaveWindow(l, nowMs)) || null;
}

/** Find an approved full-day leave covering pktDateStr */
export function getFullDayLeaveForDate<T extends LeaveRequestLike>(
  leaves: T[],
  pktDateStr: string
): T | null {
  return (
    leaves.find(
      (l) =>
        (!l.status || l.status === "approved") &&
        isFullDayLeave(l) &&
        l.start_date <= pktDateStr &&
        l.end_date >= pktDateStr
    ) || null
  );
}

/**
 * Compute shift window [shiftStartMs, shiftEndMs) and shift length in hours (no break deduction).
 * Supports overnight shifts where shiftEnd <= shiftStart.
 */
export function getShiftWindowMs(
  dateStr: string,
  shiftStart: string,
  shiftEnd: string
): { startMs: number; endMs: number; shiftHours: number } | null {
  const s = normalizeHHMM(shiftStart);
  const e = normalizeHHMM(shiftEnd);
  if (!dateStr || !s || !e) return null;
  const startMs = new Date(`${dateStr}T${s}:00+05:00`).getTime();
  const endDate = e > s ? dateStr : addDaysToDateStr(dateStr, 1);
  const endMs = new Date(`${endDate}T${e}:00+05:00`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;
  const shiftHours = Math.round(((endMs - startMs) / 3600000) * 100) / 100;
  return { startMs, endMs, shiftHours };
}

/**
 * Resolve a tenant's gross working-day length in minutes from its default shift
 * (default_shift_end - default_shift_start, break NOT deducted, overnight-aware).
 * Matches `public.get_tenant_working_day_minutes(p_tenant_id)` in PostgreSQL.
 */
export function getTenantWorkingDayMinutes(
  defaultShiftStart?: string | null,
  defaultShiftEnd?: string | null
): number {
  const s = normalizeHHMM(defaultShiftStart || "09:00");
  const e = normalizeHHMM(defaultShiftEnd || "18:00");
  if (!s || !e) return 540;
  const [sh, sm] = s.split(":").map(Number);
  const [eh, em] = e.split(":").map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 540;
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;
  const span = endMins > startMins ? endMins - startMins : (1440 - startMins) + endMins;
  return span > 0 ? span : 540;
}

/**
 * Resolve a tenant's gross working-day length in hours (e.g., 9 for 09:00-18:00, 8.5 for 09:30-18:00).
 */
export function getTenantWorkingDayHours(
  defaultShiftStart?: string | null,
  defaultShiftEnd?: string | null
): number {
  return Math.round((getTenantWorkingDayMinutes(defaultShiftStart, defaultShiftEnd) / 60) * 100) / 100;
}

/**
 * Convert accumulated hourly leave hours to whole leave days + remainder hours
 * using exact integer minutes (avoids floating-point drift on fractional shifts like 8.5h).
 */
export function convertHourlyLeaveToDays(
  totalHours: number,
  workingDayMinutes: number
): { days: number; remainderHours: number } {
  const safeDayMins = workingDayMinutes > 0 ? Math.round(workingDayMinutes) : 540;
  const totalMins = Math.max(0, Math.round((Number(totalHours) || 0) * 60));
  const days = Math.floor(totalMins / safeDayMins);
  const remainderHours = Math.round(((totalMins % safeDayMins) / 60) * 100) / 100;
  return { days, remainderHours };
}

/**
 * Calculate approved timed hourly leave hours overlapping the employee's actual shift on dateStr.
 * Legacy hourly records without times are ignored (contribute 0).
 */
export function getApprovedLeaveHoursInShift(
  leaves: LeaveRequestLike[],
  dateStr: string,
  shiftStart: string,
  shiftEnd: string
): number {
  const shift = getShiftWindowMs(dateStr, shiftStart, shiftEnd);
  if (!shift) return 0;

  let overlapMs = 0;
  for (const l of leaves) {
    if (l.status && l.status !== "approved") continue;
    if (!isTimedHourlyLeave(l)) continue;
    const win = getLeaveWindowMs(l);
    if (!win) continue;
    const ovStart = Math.max(shift.startMs, win.startMs);
    const ovEnd = Math.min(shift.endMs, win.endMs);
    if (ovEnd > ovStart) {
      overlapMs += ovEnd - ovStart;
    }
  }
  const hours = Math.round((overlapMs / 3600000) * 100) / 100;
  return Math.min(shift.shiftHours, hours);
}

/**
 * Compute daily max regular log hours cap when approved timed hourly leave exists on dateStr.
 * Returns null if there are NO approved timed hourly leaves overlapping the shift (no new cap applied).
 * Formula: work hours ((shiftEnd - shiftStart) - breakMinutes) - approved timed leave hours within shift.
 */
export function getDailyRegularLogCap(
  leaves: LeaveRequestLike[],
  dateStr: string,
  shiftStart: string,
  shiftEnd: string,
  breakMinutes: number = 60
): { maxRegularHours: number; shiftHours: number; workHours: number; leaveHoursInShift: number } | null {
  const shift = getShiftWindowMs(dateStr, shiftStart, shiftEnd);
  if (!shift) return null;
  const leaveHoursInShift = getApprovedLeaveHoursInShift(leaves, dateStr, shiftStart, shiftEnd);
  if (leaveHoursInShift <= 0) return null;
  const breakHrs = Math.max(0, breakMinutes) / 60;
  const workHours = Math.max(0, Math.round((shift.shiftHours - breakHrs) * 100) / 100);
  const maxRegularHours = Math.max(0, Math.round((workHours - leaveHoursInShift) * 100) / 100);
  return { maxRegularHours, shiftHours: shift.shiftHours, workHours, leaveHoursInShift };
}

/**
 * Compute effective shift start timestamp (ms) after chaining approved timed hourly leaves
 * covering shift start (including back-to-back leaves).
 */
export function getEffectiveShiftStartMs(
  dateStr: string,
  shiftStart: string,
  shiftEnd: string,
  approvedLeaves: LeaveRequestLike[]
): number | null {
  const shift = getShiftWindowMs(dateStr, shiftStart, shiftEnd);
  if (!shift) return null;

  const timedWindows = approvedLeaves
    .filter((l) => (!l.status || l.status === "approved") && isTimedHourlyLeave(l))
    .map((l) => getLeaveWindowMs(l))
    .filter((w): w is TimeWindowMs => !!w)
    .sort((a, b) => a.startMs - b.startMs);

  let effectiveStart = shift.startMs;
  for (const w of timedWindows) {
    if (w.startMs <= effectiveStart && w.endMs > effectiveStart) {
      effectiveStart = w.endMs;
    }
  }
  return effectiveStart;
}

/**
 * Compute lateness for an attendance clock-in (matching database calculate_late_clockin).
 * - Only first clock-in of the day can be late (`isFirstSessionOfDay`).
 * - Respects weekend workingDays (5 vs 6).
 * - Chains approved timed hourly leaves covering shift start.
 */
export function calculateAttendanceLatenessWithLeaves(params: {
  clockInIso: string;
  attendanceDate: string;
  shiftStart: string;
  shiftEnd: string;
  graceMinutes?: number;
  workingDays?: number;
  workingDaysOfWeek?: number[];
  approvedLeaves?: LeaveRequestLike[];
  isFirstSessionOfDay?: boolean;
  isHoliday?: boolean;
}): { isLate: boolean; minutesLate: number } {
  const {
    clockInIso,
    attendanceDate,
    shiftStart,
    shiftEnd,
    graceMinutes = 15,
    workingDays = 5,
    workingDaysOfWeek,
    approvedLeaves = [],
    isFirstSessionOfDay = true,
    isHoliday = false,
  } = params;

  if (!clockInIso || !attendanceDate || !shiftStart || !shiftEnd || !isFirstSessionOfDay || isHoliday) {
    return { isLate: false, minutesLate: 0 };
  }

  if (!isWorkingDay(attendanceDate, workingDaysOfWeek, workingDays)) {
    return { isLate: false, minutesLate: 0 };
  }

  const effectiveStartMs = getEffectiveShiftStartMs(attendanceDate, shiftStart, shiftEnd, approvedLeaves);
  if (effectiveStartMs === null) return { isLate: false, minutesLate: 0 };

  const clockInMs = new Date(clockInIso).getTime();
  if (Number.isNaN(clockInMs)) return { isLate: false, minutesLate: 0 };

  const diffMins = Math.floor((clockInMs - effectiveStartMs) / 60000);
  if (diffMins > graceMinutes) {
    return { isLate: true, minutesLate: diffMins };
  }
  return { isLate: false, minutesLate: 0 };
}

/**
 * Compute the log submission deadline (ms) for a log_date.
 * - If approved timed hourly leave affects the leave date's log deadline,
 *   deadline = max(shiftEnd + 30 min, leaveEnd + 30 min).
 * - Otherwise, returns null so callers can use standard shift-end grace.
 */
export function getHourlyLeaveAdjustedLogDeadlineMs(
  logDate: string,
  shiftStart: string,
  shiftEnd: string,
  approvedLeaves: LeaveRequestLike[]
): number | null {
  const shift = getShiftWindowMs(logDate, shiftStart, shiftEnd);
  if (!shift) return null;

  let latestLeaveEndMs = 0;
  for (const l of approvedLeaves) {
    if (l.status && l.status !== "approved") continue;
    if (!isTimedHourlyLeave(l)) continue;
    const win = getLeaveWindowMs(l);
    if (!win) continue;
    const overlapsShift = win.startMs < shift.endMs && shift.startMs < win.endMs;
    if (l.start_date === logDate || overlapsShift) {
      if (win.endMs > latestLeaveEndMs) {
        latestLeaveEndMs = win.endMs;
      }
    }
  }

  if (latestLeaveEndMs <= 0) return null;
  const THIRTY_MIN_MS = 30 * 60 * 1000;
  return Math.max(shift.endMs + THIRTY_MIN_MS, latestLeaveEndMs + THIRTY_MIN_MS);
}

/**
 * Find the next upcoming boundary timestamp (startMs or endMs) strictly > nowMs
 * among approved timed hourly leaves so UI timers can re-render exactly on start/end.
 */
export function getNextLeaveBoundaryMs(leaves: LeaveRequestLike[], nowMs: number): number | null {
  let nextMs: number | null = null;
  for (const l of leaves) {
    if (l.status && l.status !== "approved") continue;
    if (!isTimedHourlyLeave(l)) continue;
    const win = getLeaveWindowMs(l);
    if (!win) continue;
    for (const boundary of [win.startMs, win.endMs]) {
      if (boundary > nowMs && (nextMs === null || boundary < nextMs)) {
        nextMs = boundary;
      }
    }
  }
  return nextMs;
}

/** Format an hourly leave window for UI display (e.g. "14:00 – 16:00 PKT (2h)") */
export function formatHourlyLeaveWindow(leave: LeaveRequestLike): string {
  const s = normalizeHHMM(leave.start_time);
  const e = normalizeHHMM(leave.end_time);
  if (s && e) {
    const hrs = leave.hours != null ? Number(leave.hours) : calculateHourlyDuration(s, e);
    const hrsLabel = hrs != null ? ` (${hrs}h)` : "";
    return `${s} – ${e} PKT${hrsLabel}`;
  }
  if (leave.hours != null) {
    return `${leave.hours} hrs`;
  }
  return "";
}

const QUARTER_HOUR_MS = 15 * 60 * 1000;

/**
 * Round an epoch timestamp UP to the next 15-minute boundary in PKT.
 * Exact 15-minute timestamps (e.g. 14:00:00.000) stay unchanged; 14:00:00.001 -> 14:15:00.000.
 */
export function roundUpToNextQuarterHourMs(ms: number): number {
  return Math.ceil(ms / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
}

/** Convert epoch ms to "HH:mm" in PKT (Asia/Karachi) */
export function msToPKTHHMM(ms: number): string {
  const pkt = new Date(ms + PKT_OFFSET_MS);
  const h = String(pkt.getUTCHours()).padStart(2, "0");
  const m = String(pkt.getUTCMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

/** Format "HH:mm" to 12-hour string (e.g. "3:15 PM") */
export function formatHHMM12h(hhmm?: string | null): string {
  const norm = normalizeHHMM(hhmm);
  if (!norm) return "";
  const [h, m] = norm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** True when a shift crosses midnight (shiftEnd <= shiftStart) */
export function isOvernightShift(shiftStart?: string | null, shiftEnd?: string | null): boolean {
  const s = normalizeHHMM(shiftStart);
  const e = normalizeHHMM(shiftEnd);
  if (!s || !e) return false;
  return e <= s;
}

/**
 * For an overnight shift (e.g. 22:00 - 06:00), if `nowMs` is past midnight PKT
 * while yesterday's shift is still active (nowMs < yesterdayShift.endMs),
 * returns yesterday's YYYY-MM-DD starting date. Otherwise returns null.
 */
export function getActiveOvernightShiftDate(
  nowMs: number,
  shiftStart?: string | null,
  shiftEnd?: string | null
): string | null {
  if (!isOvernightShift(shiftStart, shiftEnd)) return null;
  const todayPKT = toPKTDateString(nowMs);
  const yesterdayPKT = addDaysToDateStr(todayPKT, -1);
  const yShift = getShiftWindowMs(yesterdayPKT, shiftStart!, shiftEnd!);
  if (!yShift) return null;
  if (nowMs >= yShift.startMs && nowMs < yShift.endMs) {
    return yesterdayPKT;
  }
  return null;
}

/**
 * Earliest selectable leave date in PKT.
 * For hourly leave on an active overnight shift after midnight, returns the shift's starting date (yesterday).
 */
export function getEarliestSelectableLeaveDate(
  nowMs: number,
  shiftStart?: string | null,
  shiftEnd?: string | null,
  isHourly: boolean = true
): string {
  const todayPKT = toPKTDateString(nowMs);
  if (!isHourly) return todayPKT;
  return getActiveOvernightShiftDate(nowMs, shiftStart, shiftEnd) || todayPKT;
}

/**
 * True when `timeHHMM` falls on the next calendar day (start_date + 1) inside an overnight shift.
 */
export function isTimeNextDayInShift(
  timeHHMM?: string | null,
  shiftStart?: string | null,
  shiftEnd?: string | null
): boolean {
  const t = normalizeHHMM(timeHHMM);
  const s = normalizeHHMM(shiftStart);
  const e = normalizeHHMM(shiftEnd);
  if (!t || !s || !e || e > s) return false;
  return t < s;
}

/**
 * Map a wall-clock HH:mm time within the shift starting on `dateStr` to its exact PKT epoch ms.
 */
export function resolveTimeInShiftMs(
  dateStr: string,
  timeHHMM: string,
  shiftStart: string,
  shiftEnd: string,
  isEndTime: boolean = false
): number | null {
  const t = normalizeHHMM(timeHHMM);
  const s = normalizeHHMM(shiftStart);
  const e = normalizeHHMM(shiftEnd);
  if (!dateStr || !t || !s || !e) return null;

  const overnight = e <= s;
  let targetDate = dateStr;
  if (overnight) {
    // For overnight shift (e.g. 22:00 - 06:00), times < shiftStart (00:00..06:00) are on dateStr + 1
    // Also if shift is 24h (e === s) and isEndTime && t === s, it's on dateStr + 1
    if (t < s || (isEndTime && t === s && e === s)) {
      targetDate = addDaysToDateStr(dateStr, 1);
    }
  }
  const ms = new Date(`${targetDate}T${t}:00+05:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export interface HourlyLeaveSlotAvailability {
  shiftStartHHMM: string;
  shiftEndHHMM: string;
  shiftHours: number;
  shiftStartMs: number;
  shiftEndMs: number;
  earliestStartMs: number;
  earliestStartHHMM: string | null;
  maxRemainingHours: number;
  shiftEnded: boolean;
  hasFullDayConflict: boolean;
  noSlotsLeft: boolean;
  validStartTimes: string[];
  validEndTimes: string[];
}

/**
 * Compute all valid 15-minute start times and end times for an hourly leave request
 * on `dateStr` given employee shift, trusted `serverNowMs`, and existing pending/approved leaves.
 */
export function getValidHourlyLeaveSlots(params: {
  dateStr: string;
  shiftStart: string;
  shiftEnd: string;
  serverNowMs: number;
  existingLeaves: LeaveRequestLike[];
  selectedStartTime?: string | null;
}): HourlyLeaveSlotAvailability | null {
  const { dateStr, shiftStart, shiftEnd, serverNowMs, existingLeaves, selectedStartTime } = params;
  const sNorm = normalizeHHMM(shiftStart);
  const eNorm = normalizeHHMM(shiftEnd);
  if (!dateStr || !sNorm || !eNorm) return null;

  const shift = getShiftWindowMs(dateStr, sNorm, eNorm);
  if (!shift) return null;

  const earliestStartMs = Math.max(shift.startMs, roundUpToNextQuarterHourMs(serverNowMs));
  const shiftEnded = earliestStartMs >= shift.endMs;
  const maxRemainingHours = shiftEnded
    ? 0
    : Math.round(((shift.endMs - earliestStartMs) / 3600000) * 100) / 100;

  // Collect blocking windows from pending/approved full-day and timed hourly leaves
  const blockingWindows: TimeWindowMs[] = [];
  let hasFullDayConflict = false;

  for (const l of existingLeaves) {
    if (l.status && !["pending", "approved"].includes(l.status)) continue;
    if (isLegacyHourlyLeave(l)) continue;

    const win = isTimedHourlyLeave(l)
      ? getLeaveWindowMs(l)
      : getFullDayWindowMs(l.start_date, l.end_date);
    if (!win) continue;

    if (windowsOverlap(win, { startMs: shift.startMs, endMs: shift.endMs })) {
      blockingWindows.push(win);
      if (isFullDayLeave(l) && win.startMs <= shift.startMs && win.endMs >= shift.endMs) {
        hasFullDayConflict = true;
      }
    }
  }

  const overlapsBlocking = (candidate: TimeWindowMs) =>
    blockingWindows.some((bw) => windowsOverlap(candidate, bw));

  // Generate all valid 15-minute start times
  const validStartTimes: string[] = [];
  if (!shiftEnded) {
    for (let t = earliestStartMs; t + QUARTER_HOUR_MS <= shift.endMs; t += QUARTER_HOUR_MS) {
      if (!overlapsBlocking({ startMs: t, endMs: t + QUARTER_HOUR_MS })) {
        validStartTimes.push(msToPKTHHMM(t));
      }
    }
  }

  // Generate all valid 15-minute end times for selectedStartTime
  const validEndTimes: string[] = [];
  if (selectedStartTime && validStartTimes.includes(normalizeHHMM(selectedStartTime) || "")) {
    const startMs = resolveTimeInShiftMs(dateStr, selectedStartTime, sNorm, eNorm, false);
    if (startMs !== null && startMs >= earliestStartMs && startMs < shift.endMs) {
      for (let e = startMs + QUARTER_HOUR_MS; e <= shift.endMs; e += QUARTER_HOUR_MS) {
        if (overlapsBlocking({ startMs, endMs: e })) {
          // Since intervals are contiguous, once we hit a booked leave, no later end time is valid
          break;
        }
        validEndTimes.push(msToPKTHHMM(e));
      }
    }
  }

  return {
    shiftStartHHMM: sNorm,
    shiftEndHHMM: eNorm,
    shiftHours: shift.shiftHours,
    shiftStartMs: shift.startMs,
    shiftEndMs: shift.endMs,
    earliestStartMs,
    earliestStartHHMM: validStartTimes.length > 0 ? validStartTimes[0] : null,
    maxRemainingHours,
    shiftEnded,
    hasFullDayConflict,
    noSlotsLeft: validStartTimes.length === 0,
    validStartTimes,
    validEndTimes,
  };
}

/**
 * Revalidate a selected hourly leave (dateStr, startTime, endTime) at submit time
 * without mutating the user's selection.
 */
export function validateHourlyLeaveSelection(params: {
  dateStr: string;
  startTime: string;
  endTime: string;
  shiftStart: string;
  shiftEnd: string;
  serverNowMs: number;
  existingLeaves: LeaveRequestLike[];
}): { valid: boolean; reason?: string; durationHours?: number } {
  const { dateStr, startTime, endTime, shiftStart, shiftEnd, serverNowMs, existingLeaves } = params;
  const s = normalizeHHMM(startTime);
  const e = normalizeHHMM(endTime);

  if (!dateStr || !s || !e) {
    return { valid: false, reason: "Please select both From and To times." };
  }
  if (!isQuarterHourTime(s) || !isQuarterHourTime(e)) {
    return { valid: false, reason: "Start and end times must be in 15-minute increments." };
  }

  const slots = getValidHourlyLeaveSlots({
    dateStr,
    shiftStart,
    shiftEnd,
    serverNowMs,
    existingLeaves,
    selectedStartTime: s,
  });

  if (!slots) {
    return { valid: false, reason: "Unable to resolve your shift hours for the selected date." };
  }
  if (slots.shiftEnded) {
    return { valid: false, reason: "Your shift for this date has already ended. Please select another date." };
  }

  const startMs = resolveTimeInShiftMs(dateStr, s, slots.shiftStartHHMM, slots.shiftEndHHMM, false);
  const endMs = resolveTimeInShiftMs(dateStr, e, slots.shiftStartHHMM, slots.shiftEndHHMM, true);

  if (startMs === null || endMs === null) {
    return { valid: false, reason: "Selected times are invalid. Please choose again." };
  }
  if (startMs < slots.shiftStartMs || startMs >= slots.shiftEndMs) {
    return { valid: false, reason: "Start time must be within your shift hours. Please choose again." };
  }
  if (startMs < serverNowMs) {
    return { valid: false, reason: "The selected start time has already passed. Please choose a new time." };
  }
  if (endMs <= startMs) {
    return { valid: false, reason: "End time must be after start time. Please choose again." };
  }
  if (endMs > slots.shiftEndMs) {
    return { valid: false, reason: "End time cannot exceed your shift end time. Please choose again." };
  }
  if (!slots.validStartTimes.includes(s) || !slots.validEndTimes.includes(e)) {
    return {
      valid: false,
      reason: "Your selected time slot is no longer available or overlaps an existing leave. Please choose again.",
    };
  }

  const durationHours = Math.round(((endMs - startMs) / 3600000) * 100) / 100;
  return { valid: true, durationHours };
}

/**
 * Format summary line for selected hourly leave, e.g.:
 * "3:15 PM - 5:15 PM · 2 hours" or "11:00 PM - 1:30 AM (next day) · 2.5 hours"
 */
export function formatHourlyLeaveSummary(
  startTime: string,
  endTime: string,
  shiftStart?: string | null,
  shiftEnd?: string | null
): string | null {
  const s = normalizeHHMM(startTime);
  const e = normalizeHHMM(endTime);
  if (!s || !e) return null;
  const dur = calculateHourlyDuration(s, e);
  if (dur === null || dur <= 0) return null;
  const startNextDay = isTimeNextDayInShift(s, shiftStart, shiftEnd);
  const endNextDay = isTimeNextDayInShift(e, shiftStart, shiftEnd) || e <= s;
  const startLabel = `${formatHHMM12h(s)}${startNextDay ? " (next day)" : ""}`;
  const endLabel = `${formatHHMM12h(e)}${endNextDay ? " (next day)" : ""}`;
  const unit = dur === 1 ? "hour" : "hours";
  return `${startLabel} - ${endLabel} · ${dur} ${unit}`;
}
