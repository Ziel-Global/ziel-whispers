import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  FileText,
  CalendarCheck,
  Check,
  ArrowRight,
  ShieldAlert,
  Loader2,
  UserCheck,
  Users,
  Building2,
  Monitor,
  Calendar,
  Info,
  AlertCircle,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { getAvatarUrl, getInitials } from "@/lib/utils";
import { formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import { useQuery } from "@tanstack/react-query";
import { getLateDeductionSummary, fmtMinutes, waiveReasonLabel, countUnwaivedLateDays } from "@/lib/lateDeductions";

export interface EmployeeDailyStripProps {
  todayAttendance: any;
  todayApprovedLeave?: any;
  todayHourlyLeaveCap?: {
    maxRegularHours: number;
    shiftHours: number;
    workHours: number;
    leaveHoursInShift: number;
  } | null;
  loadingAttendance: boolean;
  todayStandup: any;
  todaySubmittedHours: number;
  todayDraftCount: number;
  shiftHours: number;
  shiftStart: string;
  shiftEnd: string;
  unacknowledgedAutoClockout: any;
  hasTeammates?: boolean;
  teamStatus?: any[];
  onStandupComplete: () => void;
  isStandupPending: boolean;
  onAcknowledgeAutoClockout: (id: string) => void;
  attendanceOnly?: boolean;
  leaveBalances?: any[];
  annualLeaveEntitlement?: number;
}

export function EmployeeDailyStrip({
  todayAttendance,
  todayHourlyLeaveCap = null,
  todayStandup,
  todaySubmittedHours,
  todayDraftCount,
  shiftHours,
  unacknowledgedAutoClockout,
  hasTeammates = true,
  teamStatus = [],
  onStandupComplete,
  isStandupPending,
  onAcknowledgeAutoClockout,
  attendanceOnly = false,
  leaveBalances = [],
  annualLeaveEntitlement = 0,
}: EmployeeDailyStripProps) {
  const navigate = useNavigate();
  const { t } = useTranslation("dashboard");

  const isClockedIn = !!todayAttendance?.clock_in && !todayAttendance?.clock_out;
  const isClockedOut = !!todayAttendance?.clock_out;

  // Today's lateness from the late-deduction summary (minutes_late lives on the day's first
  // session, while todayAttendance is the latest one). Shown only while the feature is on.
  const { data: lateSummary } = useQuery({
    queryKey: ["late-deduction-summary", "current"],
    queryFn: () => getLateDeductionSummary(),
    enabled: !!todayAttendance?.date,
    retry: false,
  });
  const todayLate = lateSummary?.settings.enabled
    ? lateSummary.history.find((h) => h.date === todayAttendance?.date && h.minutes_late > 0 && (h.counted || h.waived))
    : undefined;
  const lateMinutesToNextDay = lateSummary ? Math.max(0, lateSummary.day_length_minutes - lateSummary.carry_minutes) : 0;
  const showLateTile = !!lateSummary?.settings.enabled;
  const lateCarryPct = lateSummary?.day_length_minutes
    ? Math.min(100, Math.round((lateSummary.carry_minutes / lateSummary.day_length_minutes) * 100))
    : 0;
  // Same math as PersonalKpiCards: "used" already includes late-deduction days.
  const leaveTotal = leaveBalances.reduce((s, b) => s + (Number(b.allocated) || 0), 0) || annualLeaveEntitlement;
  const leaveRemaining = Math.max(0, leaveTotal - leaveBalances.reduce((s, b) => s + (Number(b.used) || 0), 0));
  const lateCount = countUnwaivedLateDays(lateSummary?.history);
  const effectiveShiftHours = todayHourlyLeaveCap ? todayHourlyLeaveCap.maxRegularHours : shiftHours;
  const progressPct =
    effectiveShiftHours > 0
      ? Math.min(100, Math.round((todaySubmittedHours / effectiveShiftHours) * 100))
      : 100;

  const activeTeamMembers = teamStatus.filter(
    (m: any) => !!m.attendance?.clock_in && !m.attendance?.clock_out
  );
  const onsiteCount = activeTeamMembers.filter(
    (m: any) => m.attendance?.work_mode === "onsite" || m.attendance?.work_mode === "office"
  ).length;
  const remoteCount = activeTeamMembers.filter(
    (m: any) => m.attendance?.work_mode === "remote" || m.attendance?.work_mode === "wfh"
  ).length;
  const outOfSessionCount = Math.max(0, teamStatus.length - onsiteCount - remoteCount);

  return (
    <div className="space-y-3">
      {/* Auto Clock-Out Acknowledgment Warning Banner */}
      {unacknowledgedAutoClockout && (
        <div className="bg-[#f9f9f8] dark:bg-amber-950/30 border border-[#d9d9dd] dark:border-amber-500/30 text-[#17171a] dark:text-amber-200 rounded-[12px] p-4 flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-primary shrink-0" />
            <div>
              <p className="text-[13px] font-semibold">{t("employee.strip.autoClockoutTitle")}</p>
              <p className="text-[12px] text-[#66666d] dark:text-amber-300">
                {t("employee.strip.autoClockoutDesc", {
                  date: toArabicDigits(unacknowledgedAutoClockout.date),
                })}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-[36px] rounded-[10px] border-[#d9d9dd] text-[12px] font-semibold shrink-0"
            onClick={() => onAcknowledgeAutoClockout(unacknowledgedAutoClockout.id)}
          >
            {t("employee.strip.acknowledge")}
          </Button>
        </div>
      )}

      {/* 3-Column Daily Quick Cards Grid (Today's Shift now lives in the Hero) */}
      <div
        className={`grid grid-cols-1 ${
          attendanceOnly
            ? showLateTile ? "md:grid-cols-2" : "md:grid-cols-1"
            : showLateTile ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"
        } gap-3.5`}
      >
        {/* Card: Late Arrivals (only while late deduction is on) */}
        {showLateTile && lateSummary && (
          <section
            role="button"
            tabIndex={0}
            onClick={() => navigate("/leave/my")}
            onKeyDown={(e) => { if (e.key === "Enter") navigate("/leave/my"); }}
            title={[
              `Late this year: ${fmtMinutes(lateSummary.counted_minutes)} (${lateCount} times)`,
              `Leave days deducted: ${lateSummary.days_deducted}`,
              lateSummary.days_restored > 0 && `Restored: ${lateSummary.days_restored}`,
              lateSummary.waived_minutes > 0 && `Waived: ${fmtMinutes(lateSummary.waived_minutes)}`,
              todayLate?.waived && `Today waived: ${waiveReasonLabel(todayLate.waiver_reason)}`,
              lateSummary.days_uncovered > 0 && `Not covered (no leave left): ${lateSummary.days_uncovered}`,
            ].filter(Boolean).join("\n")}
            className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col gap-2.5 min-w-0 cursor-pointer hover:border-[#d9d9dd] transition-colors text-start"
          >
            <div className="flex items-center justify-between gap-2">
              <PortalFeatureIcon tone="warning">
                <AlertCircle className="h-[18px] w-[18px]" />
              </PortalFeatureIcon>
              <PortalStatusBadge tone={todayLate && !todayLate.waived ? "negative" : "neutral"}>
                {todayLate
                  ? todayLate.waived
                    ? "Waived today"
                    : `Late ${fmtMinutes(todayLate.minutes_late)} today`
                  : isClockedIn || isClockedOut
                  ? "On time today"
                  : "No lateness"}
              </PortalStatusBadge>
            </div>

            <h2 className="text-[15px] font-semibold tracking-[-0.016em]">Late Arrivals</h2>

            <p className="text-[clamp(22px,2.3vw,30px)] font-semibold leading-[1.1] tracking-[-0.035em] tabular-nums text-[#17171a] dark:text-foreground">
              {leaveRemaining}/{leaveTotal}{" "}
              <small className="text-[12px] font-normal tracking-normal text-[#66666d] dark:text-muted-foreground">
                leave left
              </small>
            </p>

            <div className="grid grid-cols-4 gap-1 text-center">
              {[
                [fmtMinutes(lateSummary.counted_minutes), "late"],
                [`${lateCount}×`, "times"],
                [String(lateSummary.days_deducted), "days cut"],
                [fmtMinutes(lateSummary.waived_minutes), "waived"],
              ].map(([v, l]) => (
                <div key={l} className="rounded-md bg-[#f9f9f8] dark:bg-white/5 py-1 leading-tight">
                  <p className="text-xs font-semibold text-foreground">{v}</p>
                  <p className="text-[10px] text-muted-foreground">{l}</p>
                </div>
              ))}
            </div>

            <div className="mt-auto space-y-1">
              <div className="w-full bg-red-500/10 rounded-full h-[5px] overflow-hidden">
                <div className="h-full bg-red-500 transition-all duration-500" style={{ width: `${lateCarryPct}%` }} />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-red-700 dark:text-red-300 truncate">
                  {fmtMinutes(lateMinutesToNextDay)} more late = 1 day cut
                </span>
                {lateSummary.days_uncovered > 0 && (
                  <span className="font-medium text-red-600 shrink-0">{lateSummary.days_uncovered} not covered</span>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Card 1: Work Logging Today */}
        {!attendanceOnly && (
          <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col gap-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <PortalFeatureIcon tone="brand">
                <FileText className="h-[18px] w-[18px]" />
              </PortalFeatureIcon>
              {todayDraftCount > 0 ? (
                <PortalStatusBadge tone="pending">
                  {t(todayDraftCount > 1 ? "employee.strip.drafts" : "employee.strip.draft", {
                    count: formatNumber(todayDraftCount) as any,
                  })}
                </PortalStatusBadge>
              ) : (
                <PortalStatusBadge
                  tone={todaySubmittedHours >= effectiveShiftHours ? "positive" : "pending"}
                >
                  {todaySubmittedHours >= effectiveShiftHours
                    ? t("employee.strip.submitted")
                    : t("employee.strip.pending")}
                </PortalStatusBadge>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <h2 className="text-[15px] font-semibold tracking-[-0.016em]">
                {t("employee.strip.workLogging")}
              </h2>
              {todayHourlyLeaveCap && todayHourlyLeaveCap.leaveHoursInShift > 0 && (
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="text-[#66666d] hover:text-[#17171a] transition-colors"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs text-xs">
                      {t("employee.strip.targetReducedTooltip", {
                        leave: formatHours(todayHourlyLeaveCap.leaveHoursInShift, 1),
                        work: formatHours(todayHourlyLeaveCap.workHours, 1),
                        max: formatHours(todayHourlyLeaveCap.maxRegularHours, 1),
                      })}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>

            <p className="text-[clamp(22px,2.3vw,30px)] font-semibold leading-[1.1] tracking-[-0.035em] tabular-nums text-[#17171a] dark:text-foreground">
              {formatHours(todaySubmittedHours, 1)}{" "}
              <small className="text-[12px] font-normal tracking-normal text-[#66666d] dark:text-muted-foreground">
                / {formatHours(effectiveShiftHours, 1)} ({formatPercent(progressPct)})
              </small>
            </p>

            <div className="w-full bg-[#ebebeb] dark:bg-white/10 rounded-full h-[5px] overflow-hidden mt-0.5">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  progressPct >= 100 ? "bg-[#236a41]" : "bg-primary"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <footer className="mt-auto pt-1 flex items-center justify-between min-h-[37px]">
              <Button
                size="sm"
                className="h-[36px] rounded-[10px] px-3.5 text-[12px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
                onClick={() => navigate("/logs/submit")}
              >
                <FileText className="h-3.5 w-3.5 me-1.5" />
                {t("employee.logWork")}
              </Button>
            </footer>
          </section>
        )}

        {/* Card 2: Daily Standup / Check-in */}
        {!attendanceOnly && (
          <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col gap-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <PortalFeatureIcon tone="success">
                {!hasTeammates ? (
                  <UserCheck className="h-[18px] w-[18px]" />
                ) : (
                  <CalendarCheck className="h-[18px] w-[18px]" />
                )}
              </PortalFeatureIcon>

              {todayStandup?.is_done ? (
                <PortalStatusBadge tone="positive">
                  {!hasTeammates ? t("employee.strip.checkedIn") : t("employee.strip.submitted")}
                </PortalStatusBadge>
              ) : !hasTeammates ? (
                <PortalStatusBadge tone="neutral">
                  {t("employee.strip.soloContributor")}
                </PortalStatusBadge>
              ) : !isClockedIn ? (
                <PortalStatusBadge tone="neutral">
                  {t("employee.strip.notClockedIn")}
                </PortalStatusBadge>
              ) : (
                <PortalStatusBadge tone="pending">
                  {t("employee.strip.pending")}
                </PortalStatusBadge>
              )}
            </div>

            <h2 className="text-[15px] font-semibold tracking-[-0.016em]">
              {!hasTeammates ? t("employee.strip.dailyCheckIn") : t("employee.strip.dailyStandup")}
            </h2>

            <p className="text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.55]">
              {todayStandup?.is_done
                ? t("employee.strip.standupDoneDesc")
                : !hasTeammates
                ? t("employee.strip.soloDesc")
                : !isClockedIn
                ? t("employee.strip.clockInStandupDesc")
                : t("employee.strip.confirmStandupDesc")}
            </p>

            <footer className="mt-auto pt-1 flex items-center min-h-[37px]">
              {!todayStandup?.is_done ? (
                !isClockedIn ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-[36px] rounded-[10px] px-3.5 text-[12px] font-medium border-[#ebebeb] hover:bg-[#f9f9f8]"
                    onClick={() => navigate("/attendance/my")}
                  >
                    {t("employee.strip.clockInFirst")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className={`h-[36px] rounded-[10px] px-4 text-[12px] font-semibold text-white shrink-0 ${
                      !hasTeammates ? "bg-sky-600 hover:bg-sky-700" : "bg-purple-600 hover:bg-purple-700"
                    }`}
                    onClick={onStandupComplete}
                    disabled={isStandupPending}
                  >
                    {isStandupPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin me-1.5" />
                    ) : (
                      <Check className="h-3.5 w-3.5 me-1.5" />
                    )}
                    {!hasTeammates ? t("employee.strip.checkIn") : t("employee.strip.markDone")}
                  </Button>
                )
              ) : (
                <span className="text-[12px] text-[#66666d] dark:text-muted-foreground inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#236a41]" />
                  {!hasTeammates
                    ? t("employee.strip.alignmentConfirmed")
                    : t("employee.strip.standupCompleted")}
                </span>
              )}
            </footer>
          </section>
        )}

        {/* Card 3: Team Today */}
        <Dialog>
          <DialogTrigger asChild>
            <section
              role="button"
              tabIndex={0}
              className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 sm:px-[18px] flex flex-col gap-2.5 min-w-0 cursor-pointer hover:border-[#d9d9dd] transition-colors text-start"
            >
              <div className="flex items-center justify-between gap-2">
                <PortalFeatureIcon tone="dark">
                  <Users className="h-[18px] w-[18px]" />
                </PortalFeatureIcon>

                <div className="flex ps-2" aria-hidden="true">
                  {teamStatus.slice(0, 3).map((member: any) => (
                    <Avatar
                      key={member.id}
                      className="h-[27px] w-[27px] -ms-2 border-2 border-white dark:border-card"
                    >
                      <AvatarImage src={getAvatarUrl(member.avatar_url)} alt="" />
                      <AvatarFallback className="text-[9px] font-medium bg-[#f9f9f8] text-[#17171a]">
                        {getInitials(member.full_name)}
                      </AvatarFallback>
                    </Avatar>
                  ))}
                  {teamStatus.length > 3 && (
                    <span className="h-[27px] w-[27px] -ms-2 rounded-full border-2 border-white dark:border-card bg-[#f6f5f3] text-[#66666d] text-[9px] font-semibold grid place-items-center">
                      +{formatNumber(teamStatus.length - 3)}
                    </span>
                  )}
                </div>
              </div>

              <h2 className="text-[15px] font-semibold tracking-[-0.016em]">
                {t("employee.strip.teamToday")}
              </h2>

              <p className="text-[clamp(22px,2.3vw,30px)] font-semibold leading-[1.1] tracking-[-0.035em] tabular-nums text-[#17171a] dark:text-foreground">
                {formatNumber(activeTeamMembers.length)}{" "}
                <small className="text-[12px] font-normal tracking-normal text-[#66666d] dark:text-muted-foreground">
                  / {formatNumber(teamStatus.length)} · {formatNumber(onsiteCount)}{" "}
                  {t("employee.strip.onsite")} · {formatNumber(remoteCount)}{" "}
                  {t("employee.strip.remote")}
                </small>
              </p>

              <footer className="mt-auto pt-1 flex items-center min-h-[37px]">
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
                  {t("employee.strip.view")} <ArrowRight className="h-3.5 w-3.5 rtl-flip" />
                </span>
              </footer>
            </section>
          </DialogTrigger>

          <DialogContent className="p-0 rounded-[14px] border-[#ebebeb] overflow-hidden sm:max-w-[530px]">
            <DialogHeader className="px-5 py-4 bg-[#f9f9f8] dark:bg-muted/40 border-b border-[#ebebeb] dark:border-border">
              <div className="flex items-center gap-2.5">
                <PortalFeatureIcon tone="brand" className="bg-white border border-[#ebebeb]">
                  <Users className="h-5 w-5" />
                </PortalFeatureIcon>
                <div>
                  <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
                    {t("employee.strip.teamStatusToday")}
                  </DialogTitle>
                  <p className="text-[12px] text-[#66666d] mt-0.5">
                    {t("employee.strip.totalCount", {
                      count: formatNumber(teamStatus.length) as any,
                    })}
                  </p>
                </div>
              </div>
            </DialogHeader>

            <div className="px-5 pt-4">
              <dl className="grid grid-cols-3 gap-2">
                <div className="rounded-[9px] border border-[#ebebeb] dark:border-border p-2.5 bg-white dark:bg-card">
                  <dt className="text-[10px] text-[#66666d]">{t("employee.strip.onsite")}</dt>
                  <dd className="text-[19px] font-medium tabular-nums text-[#17171a] dark:text-foreground">
                    {formatNumber(onsiteCount)}
                  </dd>
                </div>
                <div className="rounded-[9px] border border-[#ebebeb] dark:border-border p-2.5 bg-white dark:bg-card">
                  <dt className="text-[10px] text-[#66666d]">{t("employee.strip.remote")}</dt>
                  <dd className="text-[19px] font-medium tabular-nums text-[#17171a] dark:text-foreground">
                    {formatNumber(remoteCount)}
                  </dd>
                </div>
                <div className="rounded-[9px] border border-[#ebebeb] dark:border-border p-2.5 bg-white dark:bg-card">
                  <dt className="text-[10px] text-[#66666d]">{t("employee.strip.notClockedIn")}</dt>
                  <dd className="text-[19px] font-medium tabular-nums text-[#17171a] dark:text-foreground">
                    {formatNumber(outOfSessionCount)}
                  </dd>
                </div>
              </dl>
            </div>

            <ScrollArea className="max-h-[55vh] px-5 pb-4 pt-2">
              <div className="divide-y divide-[#ebebeb] dark:divide-border">
                {!teamStatus || teamStatus.length === 0 ? (
                  <div className="py-8 text-center text-[#66666d] text-[13px]">
                    {t("employee.strip.noTeamMembers")}
                  </div>
                ) : (
                  teamStatus.map((member: any) => {
                    const clockedIn = !!member.attendance?.clock_in;
                    const mode = member.attendance?.work_mode;

                    return (
                      <div key={member.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar className="h-[34px] w-[34px] border border-[#ebebeb] shrink-0">
                            <AvatarImage src={getAvatarUrl(member.avatar_url)} />
                            <AvatarFallback className="text-[11px] font-medium bg-[#f9f9f8]">
                              {getInitials(member.full_name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-[12px] font-medium truncate">{member.full_name}</p>
                            <p className="text-[11px] text-[#66666d] truncate">
                              {member.designation || t("employee.strip.teamMember")}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {member.onLeave ? (
                            <Badge className="bg-[#fdf3e3] text-[#a9720b] hover:bg-[#fdf3e3] border-none inline-flex items-center gap-1 text-[10px] font-medium">
                              <Calendar className="h-3 w-3" />{" "}
                              {t("employee.strip.onLeaveWithType", { type: member.onLeave })}
                            </Badge>
                          ) : !clockedIn ? (
                            <PortalStatusBadge tone="neutral">
                              {t("employee.strip.notClockedIn")}
                            </PortalStatusBadge>
                          ) : member.attendance.clock_out ? (
                            <PortalStatusBadge tone="neutral">
                              {t("employee.strip.clockedOut")}
                            </PortalStatusBadge>
                          ) : mode === "onsite" || mode === "office" ? (
                            <PortalStatusBadge tone="positive">
                              <Building2 className="h-3 w-3" /> {t("employee.strip.onsite")}
                            </PortalStatusBadge>
                          ) : (
                            <PortalStatusBadge tone="positive">
                              <Monitor className="h-3 w-3" /> {t("employee.strip.remote")}
                            </PortalStatusBadge>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
