import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { calculateShiftHoursPerDay } from "@/lib/metrics";
import { getTenantWorkingDayMinutes } from "@/lib/hourlyLeave";
import { normalizeWorkingDaysOfWeek } from "@/lib/workingDays";

type WorkSettings = {
  shiftStart: string;
  shiftEnd: string;
  /** Net daily work hours (shift length minus break) for capacity & utilization */
  shiftHours: number;
  /** Tenant default shift start/end (ignores per-employee custom shifts) */
  tenantShiftStart: string;
  tenantShiftEnd: string;
  /** Gross tenant working-day length in minutes (end - start, break NOT deducted) */
  tenantWorkingDayMinutes: number;
  /** Gross tenant working-day length in hours */
  tenantWorkingDayHours: number;
  hasCustomShift: boolean;
  annualLeaveEntitlement: number;
  timezone: string;
  workingDays: number;
  workingDaysOfWeek: number[];
  graceMinutes: number;
  breakMinutes: number;
  expectedDailyHours: number;
  onsiteLatitude: number;
  onsiteLongitude: number;
  geofenceRadiusMeters: number;
  geofenceEnabled: boolean;
  onsiteIp: string;
  onsiteIpEnabled: boolean;
};

/**
 * Resolves work settings for the current user.
 * All values come from the database (system_settings is seeded with defaults via migration).
 */
export function useWorkSettings() {
  const { user } = useAuth();

  const { data: globalSettings } = useQuery({
    queryKey: ["system-settings-global"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("key, value")
        .in("key", [
          "default_shift_start",
          "default_shift_end",
          "annual_leave_entitlement",
          "timezone",
          "late_grace_minutes",
          "default_break_minutes",
          "expected_daily_hours",
          "onsite_latitude",
          "onsite_longitude",
          "onsite_radius_meters",
          "geofence_enabled",
          "onsite_ip",
          "onsite_ip_enabled",
        ]);
      const map: Record<string, string> = {};
      (data || []).forEach((s) => {
        map[s.key] = s.value;
      });
      return map;
    },
    staleTime: 30000,
    refetchInterval: 30000,
  });

  const { data: userShift } = useQuery({
    queryKey: ["user-shift-info", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("users")
        .select("shift_start, shift_end, has_custom_shift, working_days, working_days_of_week")
        .eq("id", user!.id)
        .single();
      return data;
    },
    enabled: !!user?.id,
  });

  const hasCustomShift = !!(userShift as any)?.has_custom_shift;
  // Settings come from DB (seeded). Empty strings used only while loading; UI uses formatTime12h which guards.
  const shiftStart = hasCustomShift
    ? (userShift?.shift_start ?? "")
    : (globalSettings?.default_shift_start ?? "");
  const shiftEnd = hasCustomShift
    ? (userShift?.shift_end ?? "")
    : (globalSettings?.default_shift_end ?? "");
  const annualLeaveEntitlement = Number(globalSettings?.annual_leave_entitlement ?? 0);
  const timezone = "Asia/Karachi";
  const graceMinutes = Number(globalSettings?.late_grace_minutes ?? 15);
  const breakMinutes = Number(globalSettings?.default_break_minutes ?? 60);

  const onsiteLatitude = Number(globalSettings?.onsite_latitude ?? 33.712417);
  const onsiteLongitude = Number(globalSettings?.onsite_longitude ?? 73.039444);
  const geofenceRadiusMeters = Number(globalSettings?.onsite_radius_meters ?? 300);
  const geofenceEnabled = globalSettings?.geofence_enabled !== "false";

  const onsiteIp = globalSettings?.onsite_ip ?? "110.93.223.225";
  const onsiteIpEnabled = globalSettings?.onsite_ip_enabled !== "false";

  const tenantShiftStart = globalSettings?.default_shift_start ?? "09:00";
  const tenantShiftEnd = globalSettings?.default_shift_end ?? "18:00";
  const tenantWorkingDayMinutes = getTenantWorkingDayMinutes(tenantShiftStart, tenantShiftEnd);
  const tenantWorkingDayHours = Math.round((tenantWorkingDayMinutes / 60) * 100) / 100;
  const shiftHours = calculateShiftHoursPerDay(
    shiftStart || tenantShiftStart,
    shiftEnd || tenantShiftEnd,
    breakMinutes
    );
  const workingDaysCount = Number((userShift as any)?.working_days || 5);
  const workingDaysOfWeek = normalizeWorkingDaysOfWeek(
    (userShift as any)?.working_days_of_week,
    workingDaysCount
  );

  const resolved: WorkSettings = {
    shiftStart,
    shiftEnd,
    shiftHours,
    tenantShiftStart,
    tenantShiftEnd,
    tenantWorkingDayMinutes,
    tenantWorkingDayHours,
    hasCustomShift,
    annualLeaveEntitlement,
    timezone,
    workingDays: workingDaysOfWeek.length,
    workingDaysOfWeek,
    graceMinutes,
    breakMinutes,
    expectedDailyHours: Number(globalSettings?.expected_daily_hours ?? 8),
    onsiteLatitude,
    onsiteLongitude,
    geofenceRadiusMeters,
    geofenceEnabled,
    onsiteIp,
    onsiteIpEnabled,
  };

  return resolved;
}

/**
 * Format any HH:mm time string to 12-hour display (e.g. "9:00 AM").
 * The single source of truth for time display across the app.
 */
export function formatTime12h(time: string | undefined | null): string {
  if (!time) return "--";
  const parts = time.split(":");
  if (parts.length < 2) return "--";
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return "--";
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${m.toString().padStart(2, "0")} ${suffix}`;
}

/**
 * Shift times are stored as PKT wall-clock ("10:00"). Show them in the user's device timezone,
 * 12-hour (PKT user: "10:00 AM"; Dubai user: "9:00 AM"). Admin settings screens keep formatTime12h.
 */
export function formatShiftTimeLocal(time: string | undefined | null): string {
  if (!time) return "--";
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "--";
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = new Date(`${getPKTDateString()}T${pad(h)}:${pad(m)}:00+05:00`);
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}

/** @deprecated use formatTime12h */
export const formatShiftTime = formatTime12h;

/**
 * Format lateness.
 * Accepts either a single total minutes number, or two args (hours, minutes).
 * Examples: `formatLateness(75)` -> "1h 15m"; `formatLateness(1, 15)` -> "1h 15m".
 */
export function formatLateness(totalOrHours: number, minutes?: number): string {
  let totalMinutes = 0;
  if (typeof minutes === "number") {
    const h = Number(totalOrHours) || 0;
    const m = Number(minutes) || 0;
    totalMinutes = h * 60 + m;
  } else {
    totalMinutes = Number(totalOrHours) || 0;
  }

  if (totalMinutes === 0) return "0m";
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Pakistan Standard Time (PKT) is UTC+5.
 */
const PKT_OFFSET_HOURS = 5;

/** 
 * Gets "Today" in PKT (Asia/Karachi) regardless of local browser time. 
 * Format: YYYY-MM-DD
 */
export function getPKTDateString(baseDate: Date = new Date()): string {
  const utc = baseDate.getTime() + (baseDate.getTimezoneOffset() * 60000);
  const pktDate = new Date(utc + (3600000 * PKT_OFFSET_HOURS));
  const year = pktDate.getFullYear();
  const month = String(pktDate.getMonth() + 1).padStart(2, "0");
  const day = String(pktDate.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Gets "Now" in PKT (Asia/Karachi) as an ISO-like string with offset.
 * Example: 2026-04-21T14:30:00+05:00
 */
export function getPKTISOString(baseDate: Date = new Date()): string {
  const utc = baseDate.getTime() + (baseDate.getTimezoneOffset() * 60000);
  const pktDate = new Date(utc + (3600000 * PKT_OFFSET_HOURS));
  
  const year = pktDate.getFullYear();
  const month = String(pktDate.getMonth() + 1).padStart(2, "0");
  const day = String(pktDate.getDate()).padStart(2, "0");
  const hours = String(pktDate.getHours()).padStart(2, "0");
  const minutes = String(pktDate.getMinutes()).padStart(2, "0");
  const seconds = String(pktDate.getSeconds()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+05:00`;
}

/**
 * Formats a Date or ISO string into a 12-hour time in the user's device timezone (e.g. "09:30 AM").
 * Display only — lateness/deadline rules stay on PKT.
 */
export function formatPKTTime(dateInput: Date | string | null | undefined): string {
  if (!dateInput) return "--";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(date.getTime())) return "--";

  const options: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  };
  return new Intl.DateTimeFormat("en-US", options).format(date);
}

/**
 * Checks if the current time is past the shift start time (in PKT).
 * Matches the logic in the database trigger calculate_late_clockin.
 * Pass a `clockInDate` to check a historical clock-in instead of "now".
 */
export function getLatenessInfo(shiftStart: string, graceMinutes: number = 15, workingDays: number = 5, clockInDate?: Date) {
  if (!shiftStart) return { isLate: false, minutesLate: 0 };
  
  const parts = shiftStart.split(":");
  if (parts.length < 2) return { isLate: false, minutesLate: 0 };
  
  const refDate = clockInDate || new Date();
  // getTimezoneOffset is in minutes. PKT is UTC+5, so offset 300 mins.
  const utc = refDate.getTime() + (refDate.getTimezoneOffset() * 60000);
  const pktNow = new Date(utc + (3600000 * 5));
  
  // Skip weekends (0=Sun, 6=Sat in JS)
  const day = pktNow.getDay();
  if (day === 0 || (day === 6 && workingDays === 5)) {
    return { isLate: false, minutesLate: 0 };
  }
  
  const shiftStartTime = new Date(pktNow);
  shiftStartTime.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
  
  const diffMs = pktNow.getTime() - shiftStartTime.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  
  return {
    isLate: diffMins > graceMinutes,
    minutesLate: diffMins,
  };
}

/**
 * Calculates whether an attendance record's clock-in is late.
 * Uses the attendance date (from the `clockIn` timestamp) to build the
 * shift start reference, correctly handling night shifts where clock-in
 * may roll over to the next calendar day.
 */
export function isAttendanceLate(clockIn: string, shiftStart: string, graceMinutes: number = 15, workingDays: number = 5): { isLate: boolean; minutesLate: number } {
  if (!clockIn || !shiftStart) return { isLate: false, minutesLate: 0 };

  const parts = shiftStart.split(":");
  if (parts.length < 2) return { isLate: false, minutesLate: 0 };

  const clockInDate = new Date(clockIn);
  const utc = clockInDate.getTime() + (clockInDate.getTimezoneOffset() * 60000);
  const pktTime = new Date(utc + (3600000 * 5));

  const day = pktTime.getDay();
  if (day === 0 || (day === 6 && workingDays === 5)) {
    return { isLate: false, minutesLate: 0 };
  }

  const attendanceDate = clockIn.substring(0, 10);
  const shiftStartPkt = new Date(attendanceDate + "T" + shiftStart + ":00+05:00");

  const diffMs = pktTime.getTime() - shiftStartPkt.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  return {
    isLate: diffMins > graceMinutes,
    minutesLate: diffMins,
  };
}

/** Grace minutes after shift end before a same-day log submission counts as late.
 *  Minute precision: shift end 19:00 → 19:05:59 is on time, 19:06:00 is late. */
export const LOG_SUBMISSION_GRACE_MINUTES = 5;

/** True when `time` is past the grace window that starts at `shiftEndDeadline`'s minute. */
export function isPastLogGrace(time: Date, shiftEndDeadline: Date): boolean {
  return time.getTime() >= shiftEndDeadline.getTime() + (LOG_SUBMISSION_GRACE_MINUTES + 1) * 60000;
}

/**
 * Checks whether a daily log submission was late.
 * If a logDate is provided and is before the submission date, it is always late
 * (the log was due on its log_date and was submitted on a later day).
 * Otherwise, compares the submitted_at time against shift end + grace (in PKT).
 */
export function isLogSubmissionLate(submittedAt: string, shiftEnd: string, logDate?: string): boolean {
  if (!submittedAt || !shiftEnd) return false;

  if (logDate) {
    const subDate = submittedAt.substring(0, 10);
    if (logDate < subDate) return true;
  }

  const parts = shiftEnd.split(":");
  if (parts.length < 2) return false;

  const submittedDate = new Date(submittedAt);
  const utc = submittedDate.getTime() + (submittedDate.getTimezoneOffset() * 60000);
  const pktTime = new Date(utc + (3600000 * 5));

  const deadline = new Date(pktTime);
  deadline.setHours(Number(parts[0]), Number(parts[1]), 0, 0);

  return isPastLogGrace(pktTime, deadline);
}
