import { exportToCSV } from "@/lib/exportEngine";
import { formatHours } from "@/lib/formatters";
import type { ActivityPeriod, ActivitySession, ExceptionKey } from "./types";

export const DEFAULT_ACTIVITY_TIMEZONE = "Asia/Karachi";
export const PKT_TIMEZONE = DEFAULT_ACTIVITY_TIMEZONE;
export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
export const PKT_OFFSET_STR = "+05:00";

function resolveTz(timeZone?: string | null): string {
  const candidate = (timeZone || "").trim();
  if (candidate) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
      return candidate;
    } catch {
      // fall through
    }
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_ACTIVITY_TIMEZONE;
  } catch {
    return DEFAULT_ACTIVITY_TIMEZONE;
  }
}

export const EXCEPTION_META: {
  key: ExceptionKey;
  label: string;
  icon: "clock" | "alert" | "calendar" | "file" | "users";
}[] = [
  { key: "over", label: "Over estimated effort", icon: "clock" },
  { key: "overdue", label: "Overdue tasks", icon: "alert" },
  { key: "long", label: "In progress over 5 working days", icon: "calendar" },
  { key: "stale", label: "No recent task activity", icon: "clock" },
  { key: "estimate", label: "Tasks without estimates", icon: "file" },
  { key: "blocked", label: "Unresolved blockers", icon: "alert" },
  { key: "noLog", label: "Assigned staff without task logs", icon: "users" },
];

export const PROJECT_PALETTE = [
  "#ec581f",
  "#f5a080",
  "#525961",
  "#a9aeb3",
  "#d98e67",
  "#a7998f",
  "#e4c7b2",
  "#626e79",
];

/** Converts epoch ms to YYYY-MM-DD in the given IANA timezone */
export function toDateStringInZone(ms: number, timeZone?: string | null): string {
  if (!Number.isFinite(ms)) return "";
  const tz = resolveTz(timeZone);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** Converts epoch ms to YYYY-MM-DD in the active timezone (backwards-compatible name) */
export function toPKTDateString(ms: number, timeZone?: string | null): string {
  return toDateStringInZone(ms, timeZone);
}

/** Formats epoch ms as 12-hour AM/PM (e.g. "8:30 AM") in the given IANA timezone */
export function formatTimeInZone12hMs(
  ms: number | null | undefined,
  timeZone?: string | null
): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const tz = resolveTz(timeZone);
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: tz,
  }).format(new Date(ms));
}

/** Formats epoch ms as 12-hour AM/PM in the given IANA timezone (backwards-compatible name) */
export function formatPKTTimeHM(
  ms: number | null | undefined,
  timeZone?: string | null
): string {
  return formatTimeInZone12hMs(ms, timeZone);
}

/** Returns UTC epoch ms for 00:00:00 of dateStr (YYYY-MM-DD) in the given IANA timezone */
export function getZonedMidnightMs(dateStr: string, timeZone?: string | null): number {
  const tz = resolveTz(timeZone);
  const [y, m, d] = dateStr.split("-").map(Number);
  const guess = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0);
  const offsetOf = (atMs: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(atMs));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") === 24 ? 0 : get("hour"),
      get("minute"),
      get("second")
    );
    return asUtc - atMs;
  };
  const first = guess - offsetOf(guess);
  return guess - offsetOf(first);
}

/** Formats YYYY-MM-DD as "22 Dec" */
export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const ts = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ts)) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(ts));
}

/** Formats YYYY-MM-DD as "22 December 2026" */
export function formatFullDate(dateStr: string): string {
  const ts = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ts)) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ts));
}

/** Formats epoch ms as "22 Dec 8:30 AM" in the given IANA timezone */
export function formatStampInZone12hMs(
  ms: number | null | undefined,
  timeZone?: string | null
): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return `${formatShortDate(toDateStringInZone(ms, timeZone))} ${formatTimeInZone12hMs(ms, timeZone)}`;
}

/** Backwards-compatible alias using dynamic timezone and 12-hour AM/PM */
export function formatPKTStampHM(
  ms: number | null | undefined,
  timeZone?: string | null
): string {
  return formatStampInZone12hMs(ms, timeZone);
}

/** Adds delta days to a YYYY-MM-DD date string */
export function addDays(dateStr: string, delta: number): string {
  const ts = Date.parse(`${dateStr}T00:00:00Z`);
  return new Date(ts + delta * 86400000).toISOString().slice(0, 10);
}

/** Returns [from, to] in YYYY-MM-DD (PKT) for a preset or custom period */
export function getPeriodRange(
  period: ActivityPeriod,
  todayPKT: string,
  customFrom: string,
  customTo: string
): [string, string] {
  if (period === "Today") return [todayPKT, todayPKT];
  if (period === "Yesterday") {
    const y = addDays(todayPKT, -1);
    return [y, y];
  }
  if (period === "This week") {
    const dow = new Date(Date.parse(`${todayPKT}T00:00:00Z`)).getUTCDay();
    const mondayOffset = (dow + 6) % 7;
    return [addDays(todayPKT, -mondayOffset), todayPKT];
  }
  if (period === "This month") {
    return [`${todayPKT.slice(0, 8)}01`, todayPKT];
  }
  const f = customFrom || todayPKT;
  const t = customTo || f;
  return f <= t ? [f, t] : [t, f];
}

/** Counts Mon–Fri weekdays inclusive between a and b */
export function countWeekdaysInclusive(a: string | null, b: string): number {
  if (!a || a > b) return 0;
  let days = 0;
  let cur = a;
  let guard = 0;
  while (cur <= b && guard < 1500) {
    const dow = new Date(Date.parse(`${cur}T00:00:00Z`)).getUTCDay();
    if (dow !== 0 && dow !== 6) days++;
    cur = addDays(cur, 1);
    guard++;
  }
  return days;
}

/**
 * Formats total minutes using the platform's hour + minute format (NEVER seconds).
 * Zero renders as "0h 0m" or platform formatHours(0) = "0h".
 */
export function formatMinutesHM(totalMinutes: number | null | undefined, lang?: string): string {
  const mins = Math.max(0, Math.round(Number(totalMinutes ?? 0)));
  if (mins === 0) return formatHours(0, 1, lang);
  return formatHours(mins / 60, 1, lang);
}

/** Formats session range as "8:30 AM – 5:15 PM" or "8:30 AM – Now" in dynamic timezone */
export function formatSessionRangeHM(
  session: ActivitySession,
  fallbackTimeZone?: string | null
): string {
  if (session.startAt == null) return "Logged manually";
  const tz = session.ianaTimezone || fallbackTimeZone;
  return `${formatTimeInZone12hMs(session.startAt, tz)} – ${
    session.running ? "Now" : formatTimeInZone12hMs(session.endAt, tz)
  }`;
}

/** Splits a timed session across local midnight boundaries in its IANA timezone */
export function splitSessionAcrossPKTDays(
  session: ActivitySession,
  nowMs: number,
  fallbackTimeZone?: string | null
): ActivitySession[] {
  if (session.startAt == null) {
    return session.durationMinutes > 0 || session.running ? [session] : [];
  }
  const tz = session.ianaTimezone || fallbackTimeZone;
  const end = session.running ? nowMs : session.endAt ?? session.startAt;
  const start = session.startAt;
  if (end <= start) {
    return session.running ? [{ ...session, durationMinutes: 0, durationSeconds: session.durationSeconds ?? 0 }] : [];
  }
  const startDay = toDateStringInZone(start, tz);
  const endDay = toDateStringInZone(end, tz);
  if (startDay === endDay) {
    return [
      {
        ...session,
        date: startDay,
        endAt: end,
      },
    ];
  }

  // Span across local day boundaries proportionally to durationMinutes / durationSeconds
  const totalSpanMs = Math.max(1, end - start);
  const parts: ActivitySession[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor < end && guard < 14) {
    const d = toDateStringInZone(cursor, tz);
    let nextMidnight = getZonedMidnightMs(addDays(d, 1), tz);
    if (nextMidnight <= cursor) nextMidnight = cursor + 86400000;
    const stop = Math.min(end, nextMidnight);
    const fraction = (stop - cursor) / totalSpanMs;
    const partMins = Math.round(session.durationMinutes * fraction);
    const partSecs = Math.round((session.durationSeconds ?? session.durationMinutes * 60) * fraction);
    parts.push({
      ...session,
      id: `${session.id}:${d}`,
      date: d,
      startAt: cursor,
      endAt: stop,
      durationMinutes: partMins,
      durationSeconds: partSecs,
      running: session.running && stop === end,
    });
    cursor = stop;
    guard++;
  }
  return parts;
}

/** Returns the most recent session from a list (prioritizing running sessions) */
export function getLatestSession(sessions: ActivitySession[]): ActivitySession | undefined {
  if (!sessions.length) return undefined;
  return sessions.slice().sort((a, b) => {
    const runDiff = Number(b.running) - Number(a.running);
    if (runDiff !== 0) return runDiff;
    const endDiff = (b.endAt ?? 0) - (a.endAt ?? 0);
    if (endDiff !== 0) return endDiff;
    return b.date.localeCompare(a.date);
  })[0];
}

/** Exports filtered period sessions to CSV using 12-hour dynamic timezone */
export function exportTeamActivityCSV(
  records: ActivitySession[],
  rangeStart: string,
  fallbackTimeZone?: string | null
): boolean {
  if (!records.length) return false;
  const rows = records.map((r) => {
    const tz = resolveTz(r.ianaTimezone || fallbackTimeZone);
    return {
      Employee: r.userName,
      Project: r.projectName,
      "Task ID": r.task?.shortCode ?? "",
      Task: r.task?.title ?? "General / Unlinked",
      Date: r.date,
      "Time Zone": tz,
      Start: r.startAt != null ? formatStampInZone12hMs(r.startAt, tz) : "—",
      End: r.running
        ? "Running"
        : r.endAt != null
        ? formatStampInZone12hMs(r.endAt, tz)
        : "—",
      Duration: formatMinutesHM(r.durationMinutes),
      "Session state": r.running ? "Running" : r.statusLabel,
      "Task status": r.task?.statusName ?? "—",
      Description: r.description,
    };
  });
  exportToCSV(rows, `Ziel_One_Team_Activity_${rangeStart}.csv`);
  return true;
}
