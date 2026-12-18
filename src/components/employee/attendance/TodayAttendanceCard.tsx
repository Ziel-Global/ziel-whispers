import React from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CalendarOff, Loader2, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { formatPKTTime } from "@/hooks/useWorkSettings";
import { formatHourlyLeaveWindow } from "@/lib/hourlyLeave";

export interface TodayAttendanceCardProps {
  todayFormatted: string;
  isLoading: boolean;
  hasOpenSession: boolean;
  isOpenSessionFromDifferentDay: boolean;
  openSession: any | null;
  todayRecord: any | null;
  todayFirstRecord: any | null;
  todayRecords: any[];
  isOnApprovedLeaveToday: boolean;
  activeHourlyLeave: any | null;
  todayApprovedLeave: any | null;
  canClockIn: boolean;
  canClockInRemote: boolean;
  featuresLogs: boolean;
  featuresLeave: boolean;
  elapsed: number;
  workMode: string;
  setWorkMode: (val: string) => void;
  notes: string;
  setNotes: (val: string) => void;
  loading: boolean;
  formatDuration: (secs: number) => string;
  localizeMode: (mode?: string | null) => string;
  onClockIn: () => void;
  onClockOutClick: () => void;
}

export function TodayAttendanceCard({
  todayFormatted,
  isLoading,
  hasOpenSession,
  isOpenSessionFromDifferentDay,
  openSession,
  todayRecord,
  todayFirstRecord,
  todayRecords,
  isOnApprovedLeaveToday,
  activeHourlyLeave,
  todayApprovedLeave,
  canClockIn,
  canClockInRemote,
  featuresLogs,
  featuresLeave,
  elapsed,
  workMode,
  setWorkMode,
  notes,
  setNotes,
  loading,
  formatDuration,
  localizeMode,
  onClockIn,
  onClockOutClick,
}: TodayAttendanceCardProps) {
  const { t } = useTranslation("attendance");

  const totalWorkedSeconds = todayRecords.reduce((sum: number, s: any) => {
    if (!s.clock_in || !s.clock_out) return sum;
    return sum + Math.max(0, Math.floor((new Date(s.clock_out).getTime() - new Date(s.clock_in).getTime()) / 1000));
  }, 0);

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
          {/* State 1: Active Open Session */}
          {hasOpenSession && (
            <div className="w-full flex flex-col items-center gap-3.5 py-2">
              {isOpenSessionFromDifferentDay && (
                <div className="flex items-start gap-2 rounded-[10px] border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-500/30 px-3 py-2.5 w-full text-start text-[12px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <p>
                    {t("my.openSessionDifferentDay", {
                      time: toArabicDigits(formatPKTTime(openSession!.clock_in!)),
                      date: formatDate(new Date(openSession!.clock_in!), "MMM d"),
                    })}
                  </p>
                </div>
              )}

              <p
                role="timer"
                dir="ltr"
                className="text-[clamp(34px,4.5vw,50px)] font-medium tracking-[-0.045em] leading-[1.1] tabular-nums text-[#17171a] dark:text-foreground"
              >
                {formatDuration(elapsed)}
              </p>

              <PortalStatusBadge tone="positive">
                {t("my.activeSession", { mode: localizeMode(openSession?.work_mode) })}
              </PortalStatusBadge>

              {openSession?.clock_in && (
                <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground">
                  {t("my.calendar.clockInLabel")}{" "}
                  <span className="font-medium text-[#17171a] dark:text-foreground">
                    {toArabicDigits(formatPKTTime(openSession.clock_in))}
                  </span>
                </p>
              )}

              {!featuresLogs && (
                <Button
                  onClick={onClockOutClick}
                  disabled={loading}
                  variant="destructive"
                  className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold mt-1"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 me-2 animate-spin" />
                  ) : (
                    <LogOut className="h-4 w-4 me-2" />
                  )}
                  {t("my.clockOut")}
                </Button>
              )}
            </div>
          )}

          {/* State 2: Clocked Out Today */}
          {!hasOpenSession && todayRecord && (
            <div className="w-full flex flex-col items-center gap-2.5 py-2">
              <PortalStatusBadge tone="positive">{t("my.clockedOut")}</PortalStatusBadge>
              <p className="text-[13px] text-[#66666d] dark:text-muted-foreground">
                {toArabicDigits(formatPKTTime((todayFirstRecord || todayRecord).clock_in!))} —{" "}
                {todayRecord.clock_out ? toArabicDigits(formatPKTTime(todayRecord.clock_out)) : "—"}
              </p>
              {todayRecord.clock_in && todayRecord.clock_out && (
                <p className="text-[13px] font-medium text-[#17171a] dark:text-foreground tabular-nums">
                  {t("my.duration")}{" "}
                  <span dir="ltr">{formatDuration(totalWorkedSeconds)}</span>
                </p>
              )}
            </div>
          )}

          {/* State 3: Approved Leave Today */}
          {!hasOpenSession && isOnApprovedLeaveToday && (
            <div className="w-full flex flex-col items-center text-center gap-3 py-2">
              <div className="w-11 h-11 rounded-[12px] bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 flex items-center justify-center">
                <CalendarOff className="h-5 w-5" />
              </div>
              <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border-none rounded-full px-3 py-1 text-[11px]">
                {activeHourlyLeave
                  ? t("my.hourlyLeaveBadge", { window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)) })
                  : (todayApprovedLeave as any)?.leave_types?.name || t("my.approvedLeaveFallback")}
              </Badge>
              <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                {activeHourlyLeave ? t("my.clockInPausedHourly") : t("my.clockInDisabledLeave")}
              </p>
              <p className="text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.5]">
                {activeHourlyLeave ? (
                  t("my.hourlyLeaveDesc", { window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)) })
                ) : todayApprovedLeave.start_date === todayApprovedLeave.end_date ? (
                  t("my.fullLeaveDescSingle", {
                    start: formatDate(new Date(todayApprovedLeave.start_date + "T00:00:00"), "MMM d, yyyy"),
                  })
                ) : (
                  t("my.fullLeaveDescRange", {
                    start: formatDate(new Date(todayApprovedLeave.start_date + "T00:00:00"), "MMM d, yyyy"),
                    end: formatDate(new Date(todayApprovedLeave.end_date + "T00:00:00"), "MMM d, yyyy"),
                  })
                )}
              </p>
              <Button disabled className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold mt-1">
                <LogIn className="h-4 w-4 me-2" />
                {activeHourlyLeave ? t("my.clockInPausedBtn") : t("my.clockInDisabledBtn")}
              </Button>
            </div>
          )}

          {/* State 4: Clock-In Form */}
          {canClockIn && (
            <div className="w-full text-start space-y-3.5">
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                  {t("my.workModeLabel")} <span className="text-primary">*</span>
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
                    <span>{featuresLeave ? t("my.remoteNotEnabledWithWfh") : t("my.remoteNotEnabled")}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                  {t("my.notesLabel")}
                </Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("my.notesPlaceholder")}
                  rows={3}
                  className="rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px] min-h-[76px]"
                />
              </div>

              <Button
                onClick={onClockIn}
                disabled={loading}
                className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 me-2 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4 me-2" />
                )}
                {t("my.clockIn")}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
