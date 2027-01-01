import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coffee,
  FileText,
  FolderKanban,
  Play,
  Timer,
} from "lucide-react";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { Button } from "@/components/ui/button";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";

export interface EmployeeLiveSessionRowProps {
  todayAttendanceRecords: any[];
  todayBreaks: Array<{ id: string; attendance_id: string; start_at: string; end_at: string | null }>;
  todayLogs: any[];
  todayObligations: Array<{
    id: string;
    attendance_id: string | null;
    timer_session_id: string;
    project_id: string;
    task_id: string;
    original_work_date: string;
    captured_seconds: number;
    status: string;
    deadline_at: string | null;
    tasks?: { title?: string } | null;
    projects?: { name?: string } | null;
  }>;
  attendanceOnly?: boolean;
}

export function EmployeeLiveSessionRow({
  todayAttendanceRecords,
  todayBreaks,
  todayLogs,
  todayObligations,
  attendanceOnly = false,
}: EmployeeLiveSessionRowProps) {
  const navigate = useNavigate();
  const { t } = useTranslation(["attendance", "common"]);
  const {
    state,
    serverNowMs,
    attendanceElapsedSeconds,
    runningTimerElapsedSeconds,
    closingCountdownSeconds,
    openQuickLog,
    openClockOutFlow,
  } = useWorkSession();

  const activeAtt = state?.attendance ?? null;
  const runningTimer = state?.running_timer ?? null;
  const activeBreak = state?.active_break ?? null;

  // Compute separated daily work stats (exact integer seconds; unverified never mixed with confirmed)
  const stats = useMemo(() => {
    // 1. Net Attendance today across all split sessions (minus breaks, clamped for active session)
    const grossSeconds = todayAttendanceRecords.reduce((sum, rec) => {
      if (!rec.clock_in) return sum;
      if (
        activeAtt &&
        rec.id === activeAtt.id &&
        (activeAtt.status === "ACTIVE" || activeAtt.status === "CLOSING")
      ) {
        return sum + attendanceElapsedSeconds;
      }
      const endIso = rec.effective_end_at || rec.clock_out;
      const endMs = endIso ? Date.parse(endIso) : serverNowMs;
      return sum + Math.max(0, Math.floor((endMs - Date.parse(rec.clock_in)) / 1000));
    }, 0);

    // If an active session started yesterday (overnight) and isn't in todayAttendanceRecords, include its live elapsed
    const hasActiveInToday =
      !activeAtt || todayAttendanceRecords.some((r) => r.id === activeAtt.id);
    const totalGrossSeconds = hasActiveInToday
      ? grossSeconds
      : grossSeconds + attendanceElapsedSeconds;

    const breakSeconds = todayBreaks.reduce((sum, b) => {
      if (!b.start_at) return sum;
      const bEnd = b.end_at ? Date.parse(b.end_at) : serverNowMs;
      return sum + Math.max(0, Math.floor((bEnd - Date.parse(b.start_at)) / 1000));
    }, 0);

    const netAttendanceSeconds = Math.max(0, totalGrossSeconds - breakSeconds);

    // 2. Confirmed Work (Submitted + Approved + Reconciled logs today, excluding voided/rejected)
    const logSecs = (l: any) =>
      l.exact_seconds != null ? Number(l.exact_seconds) : Math.round(Number(l.hours || 0) * 3600);

    const activeLogs = todayLogs.filter((l) => !l.voided_at && l.status !== "voided" && l.status !== "rejected");
    const confirmedSeconds = activeLogs
      .filter((l) => l.status === "submitted" || l.status === "approved")
      .reduce((sum, l) => sum + logSecs(l), 0);

    const draftLogs = activeLogs.filter((l) => l.status === "draft");
    const draftSeconds = draftLogs.reduce((sum, l) => sum + logSecs(l), 0);

    // 3. Pending & Missed Unverified (prefer canonical live pending_obligations when present)
    const livePending = state?.pending_obligations ?? [];
    const pendingObs =
      livePending.length > 0
        ? livePending
        : todayObligations.filter((o) => o.status === "PENDING_LOG");
    const pendingSeconds =
      pendingObs.reduce((sum, o: any) => sum + Number(o.captured_seconds || 0), 0) +
      (runningTimer ? runningTimerElapsedSeconds : 0);

    const missedObs = todayObligations.filter((o) => o.status === "MISSED_LOG");
    const missedSeconds = missedObs.reduce((sum, o) => sum + Number(o.captured_seconds || 0), 0);

    // 4. Unallocated Net Attendance
    const allocatedSeconds = confirmedSeconds + draftSeconds + pendingSeconds + missedSeconds;
    const unallocatedSeconds = Math.max(0, netAttendanceSeconds - allocatedSeconds);

    return {
      netAttendanceSeconds,
      breakSeconds,
      confirmedSeconds,
      draftCount: draftLogs.length,
      draftSeconds,
      pendingCount: pendingObs.length,
      pendingSeconds,
      missedCount: missedObs.length,
      missedSeconds,
      unallocatedSeconds,
      firstPendingId: pendingObs[0]?.id,
    };
  }, [
    todayAttendanceRecords,
    todayBreaks,
    todayLogs,
    todayObligations,
    activeAtt,
    attendanceElapsedSeconds,
    serverNowMs,
    state?.pending_obligations,
    runningTimer,
    runningTimerElapsedSeconds,
  ]);

  if (attendanceOnly) return null;

  const hasActions = stats.pendingCount > 0 || stats.draftCount > 0 || stats.missedCount > 0;

  return (
    <div className="space-y-3.5">
      {/* Row 1: Dedicated Active Task Card + Separated Daily Work Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,0.95fr)_minmax(0,1.45fr)] gap-3.5">
        {/* Active Task Card */}
        <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <PortalFeatureIcon tone={runningTimer ? "success" : activeBreak ? "neutral" : "brand"}>
                {activeBreak ? (
                  <Coffee className="h-[18px] w-[18px]" />
                ) : (
                  <Timer className="h-[18px] w-[18px]" />
                )}
              </PortalFeatureIcon>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-semibold tracking-[-0.016em] truncate">
                  Active Task
                </h2>
                <p className="text-[11.5px] text-muted-foreground truncate">
                  {runningTimer
                    ? runningTimer.project_name || "Active Project"
                    : activeBreak
                    ? "Currently on break"
                    : activeAtt?.status === "CLOSING"
                    ? "Wrap-up logging window"
                    : "No task timer running"}
                </p>
              </div>
            </div>
            <PortalStatusBadge
              tone={
                runningTimer
                  ? "positive"
                  : activeBreak || activeAtt?.status === "CLOSING"
                  ? "pending"
                  : "neutral"
              }
            >
              {runningTimer
                ? "Running"
                : activeBreak
                ? "On Break"
                : activeAtt?.status === "CLOSING"
                ? "Wrap-up"
                : "Idle"}
            </PortalStatusBadge>
          </div>

          {runningTimer ? (
            <div className="space-y-1.5">
              <div className="text-[13.5px] font-semibold text-foreground line-clamp-1">
                {runningTimer.task_title || "Active Task"}
              </div>
              <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums leading-none text-foreground" dir="ltr">
                {formatExactSecondsClock(runningTimerElapsedSeconds)}
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-muted-foreground leading-relaxed">
              {activeBreak
                ? "Task timers pause while you are on a break. End your break on My Attendance to resume."
                : activeAtt
                ? "Pick a task in My Projects to start capturing exact work time for this session."
                : "Clock in first, then start a task timer in My Projects to track your work."}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            {runningTimer ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => navigate("/my-projects")}
                  className="h-8 text-xs flex-1 gap-1"
                >
                  <FolderKanban className="h-3.5 w-3.5" />
                  Open My Projects
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openClockOutFlow()}
                  className="h-8 text-xs gap-1 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
                >
                  Clock Out
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate(activeBreak ? "/attendance/my" : "/my-projects")}
                className="h-8 text-xs w-full gap-1.5"
              >
                {activeBreak ? (
                  <>
                    <Clock className="h-3.5 w-3.5" />
                    Return to My Attendance
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 text-primary" />
                    Start a Task Timer in My Projects
                  </>
                )}
              </Button>
            )}
          </div>
        </section>

        {/* Separated Today's Work Stats (Unverified Never Mixed With Confirmed) */}
        <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-[14.5px] font-semibold tracking-[-0.016em]">
                {t("attendance:breakdown.title", { defaultValue: "Today's Work Breakdown" })}
              </h2>
              <p className="text-[11.5px] text-muted-foreground">
                {t("attendance:breakdown.subtitle", {
                  defaultValue: "Confirmed work is kept strictly separate from drafts and unverified captures.",
                })}
              </p>
            </div>
            {stats.breakSeconds > 0 && (
              <span className="text-[11px] font-medium text-sky-700 bg-sky-50 dark:bg-sky-950/40 dark:text-sky-300 px-2.5 py-1 rounded-full">
                {t("attendance:breakdown.breaksDeducted", {
                  duration: formatCompactDuration(stats.breakSeconds),
                  defaultValue: `Breaks deducted: ${formatCompactDuration(stats.breakSeconds)}`,
                })}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="rounded-[10px] border border-border/70 bg-[#f9f9f8] dark:bg-muted/40 p-2.5">
              <div className="text-[10.5px] text-muted-foreground">
                {t("attendance:breakdown.netAttendance", { defaultValue: "Net Attendance" })}
              </div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5 text-foreground">
                {formatCompactDuration(stats.netAttendanceSeconds)}
              </div>
            </div>

            <div className="rounded-[10px] border border-emerald-200/80 bg-emerald-50/60 dark:bg-emerald-950/20 p-2.5">
              <div className="text-[10.5px] text-emerald-800 dark:text-emerald-300">
                {t("attendance:breakdown.confirmedWork", { defaultValue: "Confirmed Work" })}
              </div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5 text-emerald-700 dark:text-emerald-300">
                {formatCompactDuration(stats.confirmedSeconds)}
              </div>
            </div>

            <div className="rounded-[10px] border border-blue-200/80 bg-blue-50/60 dark:bg-blue-950/20 p-2.5">
              <div className="text-[10.5px] text-blue-800 dark:text-blue-300">
                {t("attendance:breakdown.draftsCount", {
                  count: stats.draftCount,
                  defaultValue: `Drafts (${stats.draftCount})`,
                })}
              </div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5 text-blue-700 dark:text-blue-300">
                {formatCompactDuration(stats.draftSeconds)}
              </div>
            </div>

            <div className="rounded-[10px] border border-amber-200/80 bg-amber-50/60 dark:bg-amber-950/20 p-2.5">
              <div className="text-[10.5px] text-amber-800 dark:text-amber-300">
                {t("attendance:breakdown.pendingMissed", { defaultValue: "Pending / Missed" })}
              </div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5 text-amber-800 dark:text-amber-300">
                {formatCompactDuration(stats.pendingSeconds + stats.missedSeconds)}
              </div>
              {(stats.pendingCount > 0 || stats.missedCount > 0) && (
                <div className="text-[10px] text-amber-700/90 mt-0.5">
                  {t("attendance:breakdown.unverified", { defaultValue: "Unverified" })}
                </div>
              )}
            </div>

            <div className="rounded-[10px] border border-border/70 bg-[#f9f9f8] dark:bg-muted/40 p-2.5 col-span-2 sm:col-span-1">
              <div className="text-[10.5px] text-muted-foreground">
                {t("attendance:breakdown.unallocated", { defaultValue: "Unallocated" })}
              </div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5 text-foreground">
                {formatCompactDuration(stats.unallocatedSeconds)}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Row 2: Actionable Next Action Cards */}
      {hasActions ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {stats.pendingCount > 0 && (
            <div className="rounded-[12px] border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-800 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                    {stats.pendingCount} pending log{stats.pendingCount === 1 ? "" : "s"} to complete
                  </div>
                  <div className="text-[11px] text-amber-800/90 dark:text-amber-300 mt-0.5">
                    {typeof closingCountdownSeconds === "number"
                      ? `Wrap-up closes in ${formatExactSecondsClock(closingCountdownSeconds)}`
                      : `${formatCompactDuration(stats.pendingSeconds)} captured awaiting description`}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => openQuickLog(stats.firstPendingId)}
                className="h-8 text-xs gap-1 bg-[#EB5A1E] hover:bg-[#C64715] text-white shrink-0"
              >
                Log Now
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          )}

          {stats.draftCount > 0 && (
            <div className="rounded-[12px] border border-blue-200 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-800 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <FileText className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                    {stats.draftCount} saved draft{stats.draftCount === 1 ? "" : "s"} ready
                  </div>
                  <div className="text-[11px] text-blue-800/90 dark:text-blue-300 mt-0.5">
                    {formatCompactDuration(stats.draftSeconds)} ready for review &amp; submission
                  </div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate("/logs/submit")}
                className="h-8 text-xs gap-1 shrink-0 bg-white dark:bg-background"
              >
                Review
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          )}

          {stats.missedCount > 0 && (
            <div className="rounded-[12px] border border-red-200 bg-red-50/70 dark:bg-red-950/30 dark:border-red-800 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-red-950 dark:text-red-200">
                    {stats.missedCount} missed log exception{stats.missedCount === 1 ? "" : "s"}
                  </div>
                  <div className="text-[11px] text-red-800/90 dark:text-red-300 mt-0.5">
                    {formatCompactDuration(stats.missedSeconds)} read-only · pending manager review
                  </div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate("/leave/my")}
                className="h-8 text-xs gap-1 shrink-0 bg-white dark:bg-background"
              >
                View
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-[12px] border border-emerald-200/80 bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>All caught up — no pending work logs, unsubmitted drafts, or missed-log exceptions.</span>
        </div>
      )}
    </div>
  );
}
