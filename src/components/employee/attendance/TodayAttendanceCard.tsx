import React from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CalendarOff,
  Clock,
  Coffee,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Play,
  PlusCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import type { WorkingPolicyDto } from "@/lib/api/settings";
import type {
  AttendanceBreakSummaryDto,
  AttendanceExtensionDto,
  AttendanceObligationSummaryDto,
} from "@/lib/api/attendance";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { formatHourlyLeaveWindow } from "@/lib/hourlyLeave";
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatTimeInZone12h,
  resolveDeclaredLocalTimeToUtcIso,
} from "./attendanceFormatting";
import { SessionHistoryList } from "./SessionHistoryList";

export interface TodayAttendanceCardProps {
  todayFormatted: string;
  isLoading: boolean;
  hasOpenSession: boolean;
  isOpenSessionFromDifferentDay: boolean;
  openSession: any | null;
  todayRecord: any | null;
  todayFirstRecord: any | null;
  todayRecords: any[];
  todayExtensions?: AttendanceExtensionDto[];
  todayObligations?: AttendanceObligationSummaryDto[];
  todayBreaks?: AttendanceBreakSummaryDto[];
  activeBreak?: { id: string; attendance_id: string; start_at: string } | null;
  breakBusy?: boolean;
  isOnApprovedLeaveToday: boolean;
  activeHourlyLeave: any | null;
  todayApprovedLeave: any | null;
  canClockIn: boolean;
  canClockInRemote: boolean;
  featuresLogs: boolean;
  featuresLeave: boolean;
  elapsed: number;
  serverNowMs: number;
  closingCountdownSeconds?: number | null;
  resolvedPolicy?: WorkingPolicyDto | null;
  policyConflict?: boolean;
  policyConflictMessage?: string | null;
  policyTimezone: string;
  workMode: string;
  setWorkMode: (val: string) => void;
  declaredEndTime: string;
  setDeclaredEndTime: (val: string) => void;
  notes: string;
  setNotes: (val: string) => void;
  loading: boolean;
  isOffline?: boolean;
  formatDuration: (secs: number) => string;
  localizeMode: (mode?: string | null) => string;
  onClockIn: () => void;
  onClockOutClick: () => void;
  onExtendClick: () => void;
  onStartBreak?: () => void;
  onEndBreak?: () => void;
}

export function TodayAttendanceCard({
  todayFormatted,
  isLoading,
  hasOpenSession,
  isOpenSessionFromDifferentDay,
  openSession,
  todayRecords,
  todayExtensions = [],
  todayObligations = [],
  todayBreaks = [],
  activeBreak = null,
  breakBusy = false,
  isOnApprovedLeaveToday,
  activeHourlyLeave,
  todayApprovedLeave,
  canClockIn,
  canClockInRemote,
  featuresLogs,
  featuresLeave,
  elapsed,
  serverNowMs,
  closingCountdownSeconds,
  resolvedPolicy,
  policyConflict = false,
  policyConflictMessage,
  policyTimezone,
  workMode,
  setWorkMode,
  declaredEndTime,
  setDeclaredEndTime,
  notes,
  setNotes,
  loading,
  isOffline = false,
  formatDuration,
  localizeMode,
  onClockIn,
  onClockOutClick,
  onExtendClick,
  onStartBreak,
  onEndBreak,
}: TodayAttendanceCardProps) {
  const { t } = useTranslation("attendance");

  const sessionTz = openSession?.iana_timezone || policyTimezone;
  const isClosing = openSession?.status === "CLOSING";
  const breaksEnabled = resolvedPolicy?.breaks_enabled ?? true;
  const activeBreakElapsed = activeBreak?.start_at
    ? Math.max(0, Math.floor((serverNowMs - Date.parse(activeBreak.start_at)) / 1000))
    : 0;

  const canExtendActiveSession = Boolean(
    hasOpenSession &&
      !isClosing &&
      openSession?.max_end_at &&
      (!openSession?.confirmed_end_at ||
        Date.parse(openSession.confirmed_end_at) < Date.parse(openSession.max_end_at))
  );

  // Compute live preview of expected end & cap for clock-in form
  const plannedSeconds = resolvedPolicy?.planned_duration_seconds ?? 32400;
  const maxSeconds = resolvedPolicy?.max_continuous_seconds ?? 43200;
  const previewMaxEndMs = serverNowMs + maxSeconds * 1000;
  const declaredUtcIso = declaredEndTime
    ? resolveDeclaredLocalTimeToUtcIso(declaredEndTime, serverNowMs, policyTimezone)
    : null;
  const declaredMs = declaredUtcIso ? Date.parse(declaredUtcIso) : null;
  const declaredWillClamp = Boolean(declaredMs && declaredMs > previewMaxEndMs);
  const previewExpectedEndMs = declaredMs
    ? Math.min(declaredMs, previewMaxEndMs)
    : Math.min(serverNowMs + plannedSeconds * 1000, previewMaxEndMs);

  const completedTodayCount = todayRecords.filter(
    (r) => r.status === "CLOSED" || Boolean(r.clock_out)
  ).length;

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 flex flex-col items-center text-center gap-4 min-w-0">
      {/* Card Intro Header */}
      <div className="w-full text-start border-b border-[#ebebeb] dark:border-border pb-3.5">
        <h2 className="text-[16px] font-semibold tracking-[-0.02em] leading-[1.3]">
          {t("my.todayAttendanceTitle", { defaultValue: "Today’s attendance" })}
        </h2>
        <p className="text-[12px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
          {todayFormatted}
        </p>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center gap-4 w-full py-6">
          <Skeleton className="h-10 w-44" />
          <Skeleton className="h-6 w-36 rounded-full" />
          <Skeleton className="h-10 w-full rounded-[10px]" />
        </div>
      ) : (
        <>
          {/* Policy Conflict Blocker */}
          {policyConflict && !hasOpenSession && (
            <div className="w-full flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3.5 py-3 text-start text-[12px] text-red-900 dark:text-red-200">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Clock-in paused due to a policy conflict</p>
                <p className="leading-[1.45]">
                  {policyConflictMessage ||
                    "Multiple working policies are assigned to your department. Please contact an administrator to select one effective policy."}
                </p>
              </div>
            </div>
          )}

          {/* State 1: Active or Closing Open Session */}
          {hasOpenSession && (
            <div className="w-full flex flex-col items-center gap-3.5 py-1">
              {isOpenSessionFromDifferentDay && (
                <div className="flex items-start gap-2 rounded-[10px] border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-500/30 px-3 py-2.5 w-full text-start text-[12px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <p>
                    {t("my.openSessionDifferentDay", {
                      time: formatTimeInZone12h(openSession!.clock_in!, sessionTz),
                      date: formatDate(new Date(openSession!.clock_in!), "MMM d"),
                    })}
                  </p>
                </div>
              )}

              {isClosing && (
                <div className="flex items-start gap-2 rounded-[10px] border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 w-full text-start text-[12px] text-amber-900 dark:text-amber-200">
                  <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Wrap-up logging window active</p>
                    <p className="text-[11.5px] mt-0.5">
                      Your attendance end time is frozen. Finish any pending work logs
                      {typeof closingCountdownSeconds === "number"
                        ? ` within ${formatDuration(closingCountdownSeconds)}`
                        : " before the window closes"}
                      .
                    </p>
                  </div>
                </div>
              )}

              <p
                role="timer"
                dir="ltr"
                className="text-[clamp(34px,4.5vw,50px)] font-medium tracking-[-0.045em] leading-[1.1] tabular-nums text-[#17171a] dark:text-foreground"
              >
                {formatDuration(elapsed)}
              </p>

              <PortalStatusBadge tone={isClosing ? "pending" : "positive"}>
                {isClosing
                  ? "Wrap-up window"
                  : t("my.activeSession", { mode: localizeMode(openSession?.work_mode) })}
              </PortalStatusBadge>

              {/* Authoritative Session Boundaries */}
              <div className="w-full rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 p-3 grid grid-cols-3 gap-2 text-start text-[11.5px]">
                <div>
                  <div className="text-[#66666d] dark:text-muted-foreground">Clock-In</div>
                  <div className="font-semibold text-[#17171a] dark:text-foreground tabular-nums mt-0.5">
                    {formatTimeInZone12h(openSession?.clock_in, sessionTz)}
                  </div>
                </div>
                <div>
                  <div className="text-[#66666d] dark:text-muted-foreground">Expected End</div>
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                    {formatTimeInZone12h(
                      openSession?.confirmed_end_at || openSession?.initial_expected_end_at,
                      sessionTz
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[#66666d] dark:text-muted-foreground">Safety Cap</div>
                  <div className="font-semibold text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                    {formatTimeInZone12h(openSession?.max_end_at, sessionTz)}
                  </div>
                </div>
              </div>

              {/* Active Break Banner */}
              {activeBreak && !isClosing && (
                <div className="w-full rounded-[10px] border border-blue-200 bg-blue-50/90 dark:bg-blue-950/30 dark:border-blue-800 px-3.5 py-2.5 text-start text-[12px] text-blue-900 dark:text-blue-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Coffee className="h-4 w-4 text-blue-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold">On Break</div>
                      <div className="text-[11px] opacity-85 tabular-nums">
                        Started {formatTimeInZone12h(activeBreak.start_at, sessionTz)} ·{" "}
                        {formatDuration(activeBreakElapsed)}
                      </div>
                    </div>
                  </div>
                  {onEndBreak && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={breakBusy || isOffline}
                      onClick={onEndBreak}
                      className="h-8 gap-1 bg-blue-600 hover:bg-blue-700 text-white text-xs shrink-0"
                    >
                      {breakBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      End Break
                    </Button>
                  )}
                </div>
              )}

              {/* Self-Extension & Break Actions */}
              {!isClosing && (
                <div className="w-full space-y-2">
                  <div className={breaksEnabled && !activeBreak && onStartBreak ? "grid grid-cols-1 sm:grid-cols-2 gap-2" : ""}>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canExtendActiveSession || isOffline}
                      onClick={onExtendClick}
                      className="w-full h-[39px] rounded-[10px] text-[12.5px] font-semibold gap-1.5"
                    >
                      <PlusCircle className="h-4 w-4 text-primary" />
                      Continue Working
                    </Button>

                    {breaksEnabled && !activeBreak && onStartBreak && (
                      <Tooltip delayDuration={200}>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={breakBusy || isOffline}
                            onClick={onStartBreak}
                            className="w-full h-[39px] rounded-[10px] text-[12.5px] font-semibold gap-1.5"
                          >
                            {breakBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Coffee className="h-4 w-4 text-blue-600" />
                            )}
                            Take a Break
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[240px] text-xs">
                          Pauses any running task timer and deducts break time from net attendance.
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>

                  {!canExtendActiveSession && openSession?.max_end_at && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      Maximum continuous session cap reached ({formatTimeInZone12h(openSession.max_end_at, sessionTz)}).
                    </p>
                  )}
                </div>
              )}

              {/* Clock Out is always accessible regardless of logs mode */}
              <Button
                onClick={onClockOutClick}
                disabled={loading || isOffline}
                variant={isClosing ? "default" : "destructive"}
                className={
                  isClosing
                    ? "w-full h-[41px] rounded-[10px] text-[13px] font-semibold bg-[#EB5A1E] hover:bg-[#C64715] text-white"
                    : "w-full h-[41px] rounded-[10px] text-[13px] font-semibold"
                }
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 me-2 animate-spin" />
                ) : (
                  <LogOut className="h-4 w-4 me-2" />
                )}
                {isClosing ? "Complete Wrap-Up / Clock Out" : t("my.clockOut")}
              </Button>
            </div>
          )}

          {/* State 2: Approved Leave Today */}
          {!hasOpenSession && isOnApprovedLeaveToday && (
            <div className="w-full flex flex-col items-center text-center gap-3 py-2">
              <div className="w-11 h-11 rounded-[12px] bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 flex items-center justify-center">
                <CalendarOff className="h-5 w-5" />
              </div>
              <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border-none rounded-full px-3 py-1 text-[11px]">
                {activeHourlyLeave
                  ? t("my.hourlyLeaveBadge", {
                      window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)),
                    })
                  : (todayApprovedLeave as any)?.leave_types?.name ||
                    t("my.approvedLeaveFallback")}
              </Badge>
              <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                {activeHourlyLeave
                  ? t("my.clockInPausedHourly")
                  : t("my.clockInDisabledLeave")}
              </p>
              <p className="text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.5]">
                {activeHourlyLeave ? (
                  t("my.hourlyLeaveDesc", {
                    window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)),
                  })
                ) : todayApprovedLeave.start_date === todayApprovedLeave.end_date ? (
                  t("my.fullLeaveDescSingle", {
                    start: formatDate(
                      new Date(todayApprovedLeave.start_date + "T00:00:00"),
                      "MMM d, yyyy"
                    ),
                  })
                ) : (
                  t("my.fullLeaveDescRange", {
                    start: formatDate(
                      new Date(todayApprovedLeave.start_date + "T00:00:00"),
                      "MMM d, yyyy"
                    ),
                    end: formatDate(
                      new Date(todayApprovedLeave.end_date + "T00:00:00"),
                      "MMM d, yyyy"
                    ),
                  })
                )}
              </p>
              <Button
                disabled
                className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold mt-1"
              >
                <LogIn className="h-4 w-4 me-2" />
                {activeHourlyLeave ? t("my.clockInPausedBtn") : t("my.clockInDisabledBtn")}
              </Button>
            </div>
          )}

          {/* State 3: Flexible Clock-In / Split-Shift Form */}
          {canClockIn && (
            <div className="w-full text-start space-y-3.5">
              {completedTodayCount > 0 && (
                <div className="rounded-[10px] border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800 px-3 py-2 text-[12px] text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {completedTodayCount} session{completedTodayCount === 1 ? "" : "s"} completed today
                  </span>
                  <span className="text-[11px] opacity-85">Start another split session below</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                  {t("my.workModeLabel")}
                </Label>
                <Select value={workMode} onValueChange={setWorkMode}>
                  <SelectTrigger className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
                    <SelectValue placeholder={t("my.selectModePlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="onsite">{t("my.onsite")}</SelectItem>
                    <SelectItem value="remote" disabled={!canClockInRemote}>
                      {t("my.remote")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                {!canClockInRemote && (
                  <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground flex items-start gap-1.5 pt-0.5 leading-[1.45]">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>
                      {featuresLeave
                        ? t("my.remoteNotEnabledWithWfh")
                        : t("my.remoteNotEnabled")}
                    </span>
                  </p>
                )}
              </div>

              {/* Optional Declared Expected End (when policy permits) */}
              {(resolvedPolicy?.allow_declared_end ?? true) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Label className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                        Expected End Time (optional)
                      </Label>
                      <Tooltip delayDuration={150}>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground"
                            aria-label="Expected End Time info"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="z-[100] max-w-[260px] text-xs leading-relaxed">
                          Leave blank to use your policy&apos;s default planned duration ({formatCompactDuration(plannedSeconds)} from clock-in), or pick a custom end time up to the {formatCompactDuration(maxSeconds)} safety cap.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    {declaredEndTime && (
                      <button
                        type="button"
                        onClick={() => setDeclaredEndTime("")}
                        className="text-[11px] text-primary hover:underline"
                      >
                        Reset to default
                      </button>
                    )}
                  </div>
                  <Input
                    type="time"
                    value={declaredEndTime}
                    onChange={(e) => setDeclaredEndTime(e.target.value)}
                    className="h-[39px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]"
                  />
                  <div className="rounded-[9px] bg-[#f9f9f8] dark:bg-muted/40 border border-[#ebebeb] dark:border-border px-3 py-2 text-[11px] text-[#66666d] dark:text-muted-foreground space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span>Expected end ({policyTimezone}):</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatDateTimeInZone12h(
                          new Date(previewExpectedEndMs).toISOString(),
                          policyTimezone
                        )}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Max safety cap:</span>
                      <strong className="text-amber-700 dark:text-amber-400 tabular-nums">
                        {formatDateTimeInZone12h(
                          new Date(previewMaxEndMs).toISOString(),
                          policyTimezone
                        )}
                      </strong>
                    </div>
                    {declaredWillClamp && (
                      <p className="text-amber-700 dark:text-amber-400 pt-0.5">
                        Selected time exceeds the continuous cap and will be clamped to the safety cap.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                  {t("my.notesLabel")}
                </Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("my.notesPlaceholder")}
                  rows={2}
                  className="rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px] min-h-[64px]"
                />
              </div>

              <Button
                onClick={onClockIn}
                disabled={loading || isOffline || policyConflict}
                className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 me-2 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4 me-2" />
                )}
                {completedTodayCount > 0 ? "Start Split Session" : t("my.clockIn")}
              </Button>
            </div>
          )}

          {/* Today's Sessions Breakdown (shown when there are recorded blocks today) */}
          {todayRecords.length > 0 && (
            <div className="w-full pt-3 border-t border-[#ebebeb] dark:border-border space-y-2 text-start">
              <div className="text-[12px] font-semibold text-[#17171a] dark:text-foreground">
                Today&apos;s session{todayRecords.length === 1 ? "" : "s"} ({todayRecords.length})
              </div>
              <SessionHistoryList
                sessions={todayRecords}
                extensions={todayExtensions}
                obligations={todayObligations}
                breaks={todayBreaks}
                defaultTimeZone={policyTimezone}
                localizeMode={localizeMode}
                formatDuration={formatDuration}
                activeElapsedSeconds={elapsed}
                activeSessionId={openSession?.id ?? null}
                compact
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
