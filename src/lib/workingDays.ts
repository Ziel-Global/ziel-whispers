/**
 * Single source of truth for per-user Working Days schedule logic.
 *
 * Day-of-week encoding follows JS Date.getDay() and PostgreSQL EXTRACT(DOW):
 *   0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday,
 *   4 = Thursday, 5 = Friday, 6 = Saturday
 */

import { eachDayOfInterval, format, isAfter, parseISO } from "date-fns";

export interface WeekdayOption {
  value: number;
  label: string;
  shortLabel: string;
}

export const WEEKDAYS: readonly WeekdayOption[] = [
  { value: 0, label: "Sunday", shortLabel: "Sun" },
  { value: 1, label: "Monday", shortLabel: "Mon" },
  { value: 2, label: "Tuesday", shortLabel: "Tue" },
  { value: 3, label: "Wednesday", shortLabel: "Wed" },
  { value: 4, label: "Thursday", shortLabel: "Thu" },
  { value: 5, label: "Friday", shortLabel: "Fri" },
  { value: 6, label: "Saturday", shortLabel: "Sat" },
] as const;

export const WORKING_DAY_COUNT_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;

export const DEFAULT_WORKING_DAYS_COUNT = 5;
export const DEFAULT_WORKING_DAYS_OF_WEEK: number[] = [1, 2, 3, 4, 5];

/**
 * Derive a default array of weekdays from a legacy working_days count (5 or 6, or 1..7).
 */
export function defaultWorkingDaysOfWeekForCount(count: number = 5): number[] {
  const n = Math.max(1, Math.min(7, Math.round(Number(count) || 5)));
  if (n === 5) return [1, 2, 3, 4, 5]; // Mon-Fri
  if (n === 6) return [1, 2, 3, 4, 5, 6]; // Mon-Sat
  if (n === 7) return [0, 1, 2, 3, 4, 5, 6]; // Sun-Sat
  // For 1..4 default to starting from Monday
  return Array.from({ length: n }, (_, i) => i + 1);
}

/**
 * Normalize a user's working_days_of_week into a clean, sorted, unique array of 0..6.
 * Falls back cleanly to Mon-Fri / Mon-Sat if working_days_of_week is missing.
 */
export function normalizeWorkingDaysOfWeek(
  days?: readonly (number | string)[] | null,
  fallbackCount?: number | null
): number[] {
  if (Array.isArray(days) && days.length > 0) {
    const unique = Array.from(
      new Set(
        days
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    if (unique.length > 0) return unique;
  }
  return defaultWorkingDaysOfWeekForCount(Number(fallbackCount) || DEFAULT_WORKING_DAYS_COUNT);
}

/**
 * Get the day of week (0=Sun..6=Sat) for a YYYY-MM-DD date string or Date object.
 * Parses YYYY-MM-DD in UTC-neutral noon/PKT so browser timezone never shifts the calendar day.
 */
export function getDayOfWeek(dateOrStr: Date | string): number {
  if (typeof dateOrStr === "string") {
    const datePart = dateOrStr.slice(0, 10);
    const [y, m, d] = datePart.split("-").map(Number);
    if (!Number.isNaN(y) && !Number.isNaN(m) && !Number.isNaN(d)) {
      return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    }
    return new Date(dateOrStr).getDay();
  }
  return dateOrStr.getDay();
}

export function getWeekdayName(dayOfWeek: number): string {
  return WEEKDAYS.find((w) => w.value === dayOfWeek)?.label ?? "";
}

export function getWeekdayShortName(dayOfWeek: number): string {
  return WEEKDAYS.find((w) => w.value === dayOfWeek)?.shortLabel ?? "";
}

/**
 * Returns true if the given calendar date is one of the user's assigned working days.
 */
export function isWorkingDay(
  dateOrStr: Date | string,
  workingDaysOfWeek?: readonly (number | string)[] | null,
  fallbackCount?: number | null
): boolean {
  const days = normalizeWorkingDaysOfWeek(workingDaysOfWeek, fallbackCount);
  return days.includes(getDayOfWeek(dateOrStr));
}

/**
 * Format a YYYY-MM-DD string shifted by deltaDays without local-timezone drift.
 */
function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Walk backward from `todayStr` (YYYY-MM-DD in PKT) to find the user's most recent
 * assigned working day strictly before `todayStr`.
 */
export function getPreviousWorkingDayForSchedule(
  todayStr: string,
  workingDaysOfWeek?: readonly (number | string)[] | null,
  fallbackCount?: number | null
): {
  todayPKTStr: string;
  dayOfWeek: number;
  isNonWorkingToday: boolean;
  /** @deprecated alias for isNonWorkingToday */
  isWeekend: boolean;
  targetDateStr: string;
  targetDayOfWeek: number;
} {
  const days = normalizeWorkingDaysOfWeek(workingDaysOfWeek, fallbackCount);
  const dayOfWeek = getDayOfWeek(todayStr);
  const isNonWorkingToday = !days.includes(dayOfWeek);

  let targetDateStr = shiftDateStr(todayStr, -1);
  for (let offset = 1; offset <= 7; offset++) {
    const candidate = shiftDateStr(todayStr, -offset);
    if (days.includes(getDayOfWeek(candidate))) {
      targetDateStr = candidate;
      break;
    }
  }

  return {
    todayPKTStr: todayStr,
    dayOfWeek,
    isNonWorkingToday,
    isWeekend: isNonWorkingToday,
    targetDateStr,
    targetDayOfWeek: getDayOfWeek(targetDateStr),
  };
}

/**
 * Returns true if `dateStr` is within `windowDays` assigned working days before `todayStr`.
 */
export function isWithinLogEditWindowForSchedule(
  dateStr: string,
  todayStr: string,
  windowDays: number,
  workingDaysOfWeek?: readonly (number | string)[] | null,
  fallbackCount?: number | null
): boolean {
  if (dateStr === todayStr) return true;
  if (windowDays <= 0) return false;
  if (dateStr >= todayStr) return false;

  const days = normalizeWorkingDaysOfWeek(workingDaysOfWeek, fallbackCount);

  let workingDayCount = 0;
  let offset = 1;
  // Safety cap at 60 calendar days so even 1-day/week schedules with large windows terminate fast
  while (offset <= 366) {
    const cursor = shiftDateStr(todayStr, -offset);
    if (cursor < dateStr) break;

    if (days.includes(getDayOfWeek(cursor))) {
      workingDayCount++;
      if (workingDayCount > windowDays) return false;
    }
    offset++;
  }

  return true;
}

/**
 * Count how many assigned working days fall within [start, end] inclusive,
 * optionally excluding holidays and days prior to joinDate.
 */
export function countWorkingDaysInRange(
  start: string | Date,
  end: string | Date,
  workingDaysOfWeek?: readonly (number | string)[] | null,
  options?: {
    fallbackCount?: number | null;
    holidays?: (string | Date)[];
    joinDate?: string | Date | null;
  }
): number {
  const startDate = typeof start === "string" ? parseISO(start) : start;
  const endDate = typeof end === "string" ? parseISO(end) : end;
  if (isAfter(startDate, endDate)) return 0;

  let effectiveStart = startDate;
  if (options?.joinDate) {
    const parsedJoin =
      typeof options.joinDate === "string" ? parseISO(options.joinDate) : options.joinDate;
    if (isAfter(parsedJoin, effectiveStart)) {
      effectiveStart = parsedJoin;
    }
  }
  if (isAfter(effectiveStart, endDate)) return 0;

  const days = normalizeWorkingDaysOfWeek(workingDaysOfWeek, options?.fallbackCount);
  const holidaySet = new Set(
    (options?.holidays || []).map((h) =>
      typeof h === "string" ? h.slice(0, 10) : format(h, "yyyy-MM-dd")
    )
  );

  return eachDayOfInterval({ start: effectiveStart, end: endDate }).filter((d) => {
    if (!days.includes(d.getDay())) return false;
    if (holidaySet.size > 0 && holidaySet.has(format(d, "yyyy-MM-dd"))) return false;
    return true;
  }).length;
}

/**
 * Human-readable summary of selected working days, e.g. "Mon–Fri", "Sun, Mon, Tue, Wed".
 */
export function formatWorkingDaysSummary(days: readonly number[]): string {
  const clean = normalizeWorkingDaysOfWeek(days);
  if (clean.length === 7) return "Every day (Sun–Sat)";
  if (clean.length === 5 && clean.every((d, i) => d === i + 1)) return "Mon–Fri";
  if (clean.length === 6 && clean.every((d, i) => d === i + 1)) return "Mon–Sat";
  return clean.map(getWeekdayShortName).join(", ");
}

/**
 * Validate that working_days (1..7) and working_days_of_week match in count and values.
 */
export function validateWorkingDaysSelection(
  workingDaysCount: number,
  selectedDays: readonly number[]
): { valid: boolean; error?: string } {
  if (!Number.isInteger(workingDaysCount) || workingDaysCount < 1 || workingDaysCount > 7) {
    return { valid: false, error: "Number of working days must be between 1 and 7." };
  }
  const unique = Array.from(
    new Set(selectedDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  );
  if (unique.length !== workingDaysCount) {
    return {
      valid: false,
      error: `Select exactly ${workingDaysCount} working ${workingDaysCount === 1 ? "day" : "days"} (${unique.length} selected).`,
    };
  }
  return { valid: true };
}
