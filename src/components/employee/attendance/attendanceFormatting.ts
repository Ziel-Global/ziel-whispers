export function formatTimeInZone12h(
  isoUtc?: string | null,
  timeZone = "Asia/Karachi"
): string {
  if (!isoUtc) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }
}

export function formatDateTimeInZone12h(
  isoUtc?: string | null,
  timeZone = "Asia/Karachi"
): string {
  if (!isoUtc) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }
}

export function formatCompactDuration(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return `${remSecs}s`;
}

export function formatSessionEndReason(
  closureReason?: string | null,
  status?: string | null
): { label: string; tone: "positive" | "pending" | "negative" | "neutral" } {
  if (status === "ACTIVE") return { label: "Active", tone: "positive" };
  if (status === "CLOSING") return { label: "Wrap-up window", tone: "pending" };
  switch (closureReason) {
    case "EXPLICIT_CLOCK_OUT":
    case "MANUAL":
      return { label: "Clocked out", tone: "neutral" };
    case "AUTO_CUTOFF":
      return { label: "Auto-closed at cutoff", tone: "pending" };
    case "EXCEPTION_CLOSURE":
      return { label: "Closed with missed log", tone: "negative" };
    case "ADMIN_TERMINATION":
      return { label: "Ended by admin", tone: "negative" };
    case "HOURLY_LEAVE":
      return { label: "Paused for leave", tone: "neutral" };
    default:
      return { label: "Completed", tone: "neutral" };
  }
}

/**
 * Compute an ISO UTC timestamp corresponding to an employee-selected HH:mm local time
 * in the given IANA timezone, picking today (or tomorrow if the selected time is earlier
 * than or equal to the current local clock time, supporting overnight sessions).
 */
export function resolveDeclaredLocalTimeToUtcIso(
  hhmm: string,
  baseNowMs: number,
  timeZone: string
): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const targetHour = Number(match[1]);
  const targetMinute = Number(match[2]);
  if (targetHour > 23 || targetMinute > 59) return null;

  const baseDate = new Date(baseNowMs);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(baseDate);

  const getPart = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const curYear = getPart("year");
  const curMonth = getPart("month");
  const curDay = getPart("day");
  const curHour = getPart("hour");
  const curMinute = getPart("minute");

  const currentTotalMin = curHour * 60 + curMinute;
  const targetTotalMin = targetHour * 60 + targetMinute;
  const deltaMinutes =
    targetTotalMin > currentTotalMin
      ? targetTotalMin - currentTotalMin
      : 24 * 60 - currentTotalMin + targetTotalMin;

  // Approximate exact UTC by offsetting from baseNowMs, then refine by checking formatted local time
  let candidateMs = Math.floor(baseNowMs / 60000) * 60000 + deltaMinutes * 60000;

  // Single DST refinement pass: verify formatted local HH:mm matches targetHour:targetMinute
  const checkParts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(candidateMs));
  const cHour = Number(checkParts.find((p) => p.type === "hour")?.value ?? targetHour);
  const cMin = Number(checkParts.find((p) => p.type === "minute")?.value ?? targetMinute);
  let diffMin = targetHour * 60 + targetMinute - (cHour * 60 + cMin);
  if (diffMin > 720) diffMin -= 1440;
  if (diffMin < -720) diffMin += 1440;
  candidateMs += diffMin * 60000;

  // Guard against edge case where candidate ended up <= baseNowMs
  if (candidateMs <= baseNowMs && curYear > 0 && curMonth > 0 && curDay > 0) {
    candidateMs += 24 * 60 * 60 * 1000;
  }

  return new Date(candidateMs).toISOString();
}
