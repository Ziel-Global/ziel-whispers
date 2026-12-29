import { exportToCSV } from "@/lib/exportEngine";
import { formatHours } from "@/lib/formatters";
import type { ActivityPeriod, ActivitySession, ExceptionKey } from "./types";

export const PKT_TIMEZONE = "Asia/Karachi";
export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
export const PKT_OFFSET_STR = "+05:00";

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

/** Converts epoch ms to YYYY-MM-DD in PKT (UTC+5) */
export function toPKTDateString(ms: number): string {
  return new Date(ms + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** Formats epoch ms as HH:mm in PKT (no seconds) */
export function formatPKTTimeHM(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: PKT_TIMEZONE,
  }).format(new Date(ms));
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

/** Formats epoch ms as "22 Dec · HH:mm" in PKT */
export function formatPKTStampHM(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return `${formatShortDate(toPKTDateString(ms))} ${formatPKTTimeHM(ms)}`;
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

/** Formats session range as "HH:mm – HH:mm" or "HH:mm – Now" (PKT, no seconds) */
export function formatSessionRangeHM(session: ActivitySession): string {
  if (session.startAt == null) return "Logged manually";
  return `${formatPKTTimeHM(session.startAt)} – ${
    session.running ? "Now" : formatPKTTimeHM(session.endAt)
  }`;
}

/** Splits a timed session across PKT midnight boundaries if it spans multiple days */
export function splitSessionAcrossPKTDays(
  session: ActivitySession,
  nowMs: number
): ActivitySession[] {
  if (session.startAt == null) {
    return session.durationMinutes > 0 || session.running ? [session] : [];
  }
  const end = session.running ? nowMs : session.endAt ?? session.startAt;
  const start = session.startAt;
  if (end <= start) {
    return session.running ? [{ ...session, durationMinutes: 0, durationSeconds: session.durationSeconds ?? 0 }] : [];
  }
  const startDay = toPKTDateString(start);
  const endDay = toPKTDateString(end);
  if (startDay === endDay) {
    return [
      {
        ...session,
        date: startDay,
        endAt: end,
      },
    ];
  }

  // Span across PKT day boundaries proportionally to durationMinutes / durationSeconds
  const totalSpanMs = Math.max(1, end - start);
  const parts: ActivitySession[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor < end && guard < 14) {
    const d = toPKTDateString(cursor);
    const nextMidnight = Date.parse(`${addDays(d, 1)}T00:00:00${PKT_OFFSET_STR}`);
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

/** Exports filtered period sessions to CSV using hours + minutes (no seconds) */
export function exportTeamActivityCSV(
  records: ActivitySession[],
  rangeStart: string
): boolean {
  if (!records.length) return false;
  const rows = records.map((r) => ({
    Employee: r.userName,
    Project: r.projectName,
    "Task ID": r.task?.shortCode ?? "",
    Task: r.task?.title ?? "General / Unlinked",
    Date: r.date,
    "Start (PKT)": r.startAt != null ? formatPKTStampHM(r.startAt) : "—",
    "End (PKT)": r.running
      ? "Running"
      : r.endAt != null
      ? formatPKTStampHM(r.endAt)
      : "—",
    Duration: formatMinutesHM(r.durationMinutes),
    "Session state": r.running ? "Running" : r.statusLabel,
    "Task status": r.task?.statusName ?? "—",
    Description: r.description,
  }));
  exportToCSV(rows, `Ziel_One_Team_Activity_${rangeStart}.csv`);
  return true;
}
