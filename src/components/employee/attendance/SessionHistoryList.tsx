import { AlertTriangle, Clock, Coffee, PlusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import type {
  AttendanceBreakSummaryDto,
  AttendanceExtensionDto,
  AttendanceObligationSummaryDto,
} from "@/lib/api/attendance";
import {
  formatCompactDuration,
  formatSessionEndReason,
  formatTimeInZone12h,
} from "./attendanceFormatting";

export interface SessionHistoryListProps {
  sessions: any[];
  extensions?: AttendanceExtensionDto[];
  obligations?: AttendanceObligationSummaryDto[];
  breaks?: AttendanceBreakSummaryDto[];
  defaultTimeZone?: string;
  localizeMode: (mode?: string | null) => string;
  formatDuration: (secs: number) => string;
  /** Optional server-clamped elapsed seconds for whichever session is currently open */
  activeElapsedSeconds?: number;
  activeSessionId?: string | null;
  compact?: boolean;
}

export function SessionHistoryList({
  sessions,
  extensions = [],
  obligations = [],
  breaks = [],
  defaultTimeZone = "Asia/Karachi",
  localizeMode,
  formatDuration,
  activeElapsedSeconds,
  activeSessionId,
  compact = false,
}: SessionHistoryListProps) {
  if (!sessions.length) return null;

  const sorted = [...sessions].sort((a, b) =>
    String(a.clock_in || "").localeCompare(String(b.clock_in || ""))
  );

  const extensionsByAtt = new Map<string, AttendanceExtensionDto[]>();
  for (const ext of extensions) {
    const arr = extensionsByAtt.get(ext.attendance_id) ?? [];
    arr.push(ext);
    extensionsByAtt.set(ext.attendance_id, arr);
  }

  const obligationsByAtt = new Map<string, AttendanceObligationSummaryDto[]>();
  for (const ob of obligations) {
    const arr = obligationsByAtt.get(ob.attendance_id) ?? [];
    arr.push(ob);
    obligationsByAtt.set(ob.attendance_id, arr);
  }

  const breaksByAtt = new Map<string, AttendanceBreakSummaryDto[]>();
  for (const brk of breaks) {
    const arr = breaksByAtt.get(brk.attendance_id) ?? [];
    arr.push(brk);
    breaksByAtt.set(brk.attendance_id, arr);
  }

  const getSessionSeconds = (rec: any) => {
    if (!rec.clock_in) return 0;
    const isCurrentOpen =
      rec.id === activeSessionId &&
      (rec.status === "ACTIVE" || rec.status === "CLOSING" || !rec.clock_out);
    if (isCurrentOpen && typeof activeElapsedSeconds === "number") {
      return activeElapsedSeconds;
    }
    const endIso = rec.effective_end_at || rec.clock_out;
    const endMs = endIso ? Date.parse(endIso) : Date.now();
    return Math.max(0, Math.floor((endMs - Date.parse(rec.clock_in)) / 1000));
  };

  // Total worked time across split blocks strictly excludes gaps between blocks
  const totalWorkedSeconds = sorted.reduce((sum, rec) => sum + getSessionSeconds(rec), 0);

  return (
    <div className="space-y-2.5 text-start">
      {sorted.length > 1 && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-[11.5px] text-muted-foreground">
          <span className="font-medium text-foreground">
            {sorted.length} split sessions
          </span>
          <span className="tabular-nums">
            Total worked: <strong className="text-foreground">{formatCompactDuration(totalWorkedSeconds)}</strong>{" "}
            <span>(gaps excluded)</span>
          </span>
        </div>
      )}

      {sorted.map((rec, idx) => {
        const tz = rec.iana_timezone || defaultTimeZone;
        const effectiveEndIso = rec.effective_end_at || rec.clock_out || null;
        const statusInfo = formatSessionEndReason(rec.closure_reason, rec.status);
        const sessionExts = extensionsByAtt.get(rec.id) ?? [];
        const sessionObs = obligationsByAtt.get(rec.id) ?? [];
        const sessionBreaks = breaksByAtt.get(rec.id) ?? [];
        const totalBreakSecs = sessionBreaks.reduce((sum, b) => {
          if (!b.start_at) return sum;
          const bEnd = b.end_at ? Date.parse(b.end_at) : Date.now();
          return sum + Math.max(0, Math.floor((bEnd - Date.parse(b.start_at)) / 1000));
        }, 0);
        const pendingCount = sessionObs.filter((o) => o.status === "PENDING_LOG").length;
        const missedCount = sessionObs.filter((o) => o.status === "MISSED_LOG").length;
        const durationSecs = getSessionSeconds(rec);
        const wasExtended =
          sessionExts.length > 0 ||
          (rec.initial_expected_end_at &&
            rec.confirmed_end_at &&
            rec.confirmed_end_at !== rec.initial_expected_end_at);

        // Compute unworked gap after previous split block
        let gapSeconds = 0;
        if (idx > 0) {
          const prevEnd = sorted[idx - 1].effective_end_at || sorted[idx - 1].clock_out;
          if (prevEnd && rec.clock_in) {
            gapSeconds = Math.max(
              0,
              Math.floor((Date.parse(rec.clock_in) - Date.parse(prevEnd)) / 1000)
            );
          }
        }

        return (
          <div key={rec.id} className="space-y-1.5">
            {idx > 0 && gapSeconds >= 60 && (
              <div className="flex items-center justify-center gap-2 text-[10.5px] text-muted-foreground py-0.5">
                <span className="h-px flex-1 bg-border" />
                <span>Unworked gap · {formatCompactDuration(gapSeconds)} (excluded)</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}

            <div className="rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {sorted.length > 1 && (
                    <Badge variant="outline" className="text-[10px] font-semibold">
                      Session {idx + 1}
                    </Badge>
                  )}
                  <PortalStatusBadge tone={statusInfo.tone}>
                    {statusInfo.label}
                  </PortalStatusBadge>
                  <Badge variant="secondary" className="text-[10px] capitalize">
                    {localizeMode(rec.work_mode)}
                  </Badge>
                </div>

                <span
                  className="text-[12px] font-semibold tabular-nums text-foreground"
                  dir="ltr"
                >
                  {formatDuration(durationSecs)}
                </span>
              </div>

              <dl
                className={`grid gap-2.5 text-start ${
                  compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
                }`}
              >
                <div>
                  <dt className="text-[10.5px] text-muted-foreground">Clock-In</dt>
                  <dd className="text-[12px] font-semibold text-foreground tabular-nums mt-0.5">
                    {formatTimeInZone12h(rec.clock_in, tz)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10.5px] text-muted-foreground">
                    {effectiveEndIso ? "Effective End" : "Expected End"}
                  </dt>
                  <dd className="text-[12px] font-semibold text-foreground tabular-nums mt-0.5">
                    {effectiveEndIso
                      ? formatTimeInZone12h(effectiveEndIso, tz)
                      : formatTimeInZone12h(rec.confirmed_end_at, tz)}
                  </dd>
                </div>
                {rec.initial_expected_end_at && (
                  <div>
                    <dt className="text-[10.5px] text-muted-foreground">Initial Planned End</dt>
                    <dd className="text-[12px] font-medium text-muted-foreground tabular-nums mt-0.5">
                      {formatTimeInZone12h(rec.initial_expected_end_at, tz)}
                    </dd>
                  </div>
                )}
                {rec.confirmed_end_at && effectiveEndIso && (
                  <div>
                    <dt className="text-[10.5px] text-muted-foreground">Confirmed End</dt>
                    <dd className="text-[12px] font-medium text-muted-foreground tabular-nums mt-0.5">
                      {formatTimeInZone12h(rec.confirmed_end_at, tz)}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Extensions, Breaks & Pending/Missed Obligations */}
              {(wasExtended || totalBreakSecs > 0 || pendingCount > 0 || missedCount > 0) && (
                <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-border/60">
                  {wasExtended && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10.5px] font-medium">
                      <PlusCircle className="h-3 w-3" />
                      Extended{sessionExts.length > 1 ? ` (${sessionExts.length}×)` : ""} to{" "}
                      {formatTimeInZone12h(rec.confirmed_end_at, tz)}
                    </span>
                  )}
                  {totalBreakSecs > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-[10.5px] font-medium">
                      <Coffee className="h-3 w-3" />
                      Break {formatCompactDuration(totalBreakSecs)} · Net{" "}
                      {formatCompactDuration(Math.max(0, durationSecs - totalBreakSecs))}
                    </span>
                  )}
                  {pendingCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[10.5px] font-medium">
                      <Clock className="h-3 w-3" />
                      {pendingCount} pending log{pendingCount === 1 ? "" : "s"}
                    </span>
                  )}
                  {missedCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-2 py-0.5 text-[10.5px] font-medium">
                      <AlertTriangle className="h-3 w-3" />
                      {missedCount} missed log{missedCount === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
              )}

              {rec.notes && (
                <p className="text-[11.5px] text-muted-foreground pt-0.5">
                  <strong className="font-medium text-foreground">Notes:</strong> {rec.notes}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
