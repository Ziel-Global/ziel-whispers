import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Calendar, Clock, FileText, LogOut, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { PersonalAppraisalSummaryModal } from "./PersonalAppraisalSummaryModal";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { formatShiftTimeLocal, useWorkSettings } from "@/hooks/useWorkSettings";
import { formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";

export interface EmployeeDashboardHeroProps {
  profile: any;
  todayAttendance: any;
  todayApprovedLeave?: any;
  shiftStart: string;
  shiftEnd: string;
  shiftHours: number;
  attendanceOnly?: boolean;
  isEmployeePortal?: boolean;
  appraisalProps: {
    monthUtilizationPct: number;
    monthLoggedHours: number;
    netMonthCapacity: number;
    attendanceRate: number;
    punctualityRate: number;
    completedTasksCount: number;
    onTimeDeliveryRate: number;
    estimateAccuracy: number;
    projectsCount: number;
  };
}

export function EmployeeDashboardHero({
  profile,
  todayAttendance,
  todayApprovedLeave = null,
  shiftStart,
  shiftEnd,
  shiftHours,
  attendanceOnly = false,
  isEmployeePortal = false,
  appraisalProps,
}: EmployeeDashboardHeroProps) {
  const navigate = useNavigate();
  const { t } = useTranslation("dashboard");
  const {
    state: sessionState,
    attendanceElapsedSeconds,
    closingCountdownSeconds,
    isOffline,
    openClockOutFlow,
    openExtendSessionModal,
  } = useWorkSession();
  const { resolvedPolicy, timezone: policyTz } = useWorkSettings();

  const liveAtt = sessionState?.attendance ?? null;
  const activeBreak = sessionState?.active_break ?? null;
  const effectiveAtt = liveAtt ?? todayAttendance;
  const tz = effectiveAtt?.iana_timezone || resolvedPolicy?.iana_timezone || policyTz || "Asia/Karachi";

  const isClosing = liveAtt?.status === "CLOSING";
  // When authoritative WorkSessionContext state is loaded, trust it so hero flips immediately on clock-out
  const isClockedIn = sessionState
    ? Boolean(liveAtt && (liveAtt.status === "ACTIVE" || liveAtt.status === "CLOSING"))
    : Boolean(todayAttendance?.clock_in && !todayAttendance?.clock_out);
  const isClockedOut =
    !isClockedIn &&
    Boolean(todayAttendance?.clock_in || todayAttendance?.clock_out || todayAttendance?.effective_end_at);
  const isOnApprovedLeave = !isClockedIn && !isClockedOut && !!todayApprovedLeave;

  const elapsed = formatExactSecondsClock(attendanceElapsedSeconds);

  const localizeWorkMode = (mode?: string) => {
    if (mode === "onsite" || mode === "office") return t("employee.strip.onsite");
    if (mode === "remote" || mode === "wfh") return t("employee.strip.remote");
    return mode || "";
  };

  const shiftBadgeLabel = isClosing
    ? "Wrap-up window"
    : activeBreak
    ? "On Break"
    : isClockedIn
    ? `${t("employee.strip.activeNow")} · ${localizeWorkMode(effectiveAtt?.work_mode)}`
    : isClockedOut
    ? t("employee.strip.completed")
    : isOnApprovedLeave
    ? t("employee.strip.onLeave")
    : t("employee.strip.notClockedIn");

  const refStart = resolvedPolicy?.reference_shift_start || shiftStart;
  const refEnd = resolvedPolicy?.reference_shift_end || shiftEnd;
  const plannedHours = resolvedPolicy
    ? Math.round((resolvedPolicy.planned_duration_seconds / 3600) * 10) / 10
    : shiftHours;

  const todayFormatted = formatDate(new Date(), "EEEE, d MMMM yyyy");

  return (
    <header
      className={
        isEmployeePortal
          ? "-mx-4 sm:-mx-6 md:-mx-8 px-4 sm:px-6 md:px-8 py-5 md:py-[22px] border-b border-[#ebebeb] dark:border-border grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)] items-center gap-5 lg:gap-7"
          : "pb-5 border-b border-[#ebebeb] dark:border-border grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)] items-center gap-5 lg:gap-7"
      }
    >
      {/* Left: Date, Greeting, Intro, Primary Actions */}
      <div className="min-w-0">
        <p className="inline-flex items-center gap-1.5 mb-2.5 text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.35]">
          <Calendar className="h-[15px] w-[15px] text-primary shrink-0" />
          <span>{todayFormatted}</span>
        </p>

        <h1 className="text-[clamp(26px,2.7vw,36px)] font-semibold leading-[1.18] tracking-[-0.035em] mb-1.5">
          {t("employee.welcome", {
            name: profile?.full_name?.split(" ")[0] || t("employee.there"),
          })}
        </h1>

        <p className="text-[13px] text-[#66666d] dark:text-muted-foreground leading-[1.5] mb-4">
          {attendanceOnly ? t("employee.subtitleAttendanceOnly") : t("employee.subtitleFull")}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {attendanceOnly ? (
            <Button
              size="sm"
              className="h-[40px] rounded-[10px] px-4 text-[12px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
              onClick={() => navigate("/attendance/my")}
            >
              <Clock className="h-4 w-4 me-1.5" />
              {t("employee.myAttendance")}
            </Button>
          ) : (
            <>
              <PersonalAppraisalSummaryModal profile={profile} {...appraisalProps} />
              <Button
                size="sm"
                className="h-[40px] rounded-[10px] px-4 text-[12px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
                onClick={() => navigate("/logs/submit")}
              >
                <FileText className="h-4 w-4 me-1.5" />
                {t("employee.logWork")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Right: Dark High-Contrast "Today's Shift" Card */}
      <section
        aria-label={t("employee.strip.todaysShift")}
        className="min-w-0 rounded-[14px] border border-[#17171a] bg-[#17171a] text-white p-4 sm:px-[19px] sm:py-4"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <PortalFeatureIcon tone="heroDark" className="w-[33px] h-[33px]">
            <Clock className="h-[18px] w-[18px]" />
          </PortalFeatureIcon>
          <p className="text-[14px] font-semibold text-white me-auto">
            {t("employee.strip.todaysShift")}
          </p>
          <PortalStatusBadge tone="dark">{shiftBadgeLabel}</PortalStatusBadge>
        </div>

        <div className="grid grid-cols-[auto_minmax(16px,1fr)_auto] gap-2.5 items-center my-3.5">
          <div className="grid gap-0.5">
            <span className="text-[10px] text-[#c3c3c3]">
              {isClockedIn ? "Clocked in" : "Ref. shift (info)"}
            </span>
            <strong className="text-[clamp(17px,1.6vw,22px)] font-semibold tracking-[-0.04em] whitespace-nowrap leading-[1.05] text-white tabular-nums">
              {isClockedIn
                ? formatTimeInZone12h(effectiveAtt?.clock_in, tz)
                : toArabicDigits(formatShiftTimeLocal(refStart))}
            </strong>
          </div>

          <span
            aria-hidden="true"
            className="relative h-px mx-1 mt-2.5 bg-[#626262] before:content-[''] before:absolute before:-top-[3px] before:-left-[3px] before:w-[7px] before:h-[7px] before:rounded-full before:bg-primary after:content-[''] after:absolute after:-top-[3px] after:-right-[3px] after:w-[7px] after:h-[7px] after:rounded-full after:bg-[#999] after:border after:border-[#d9d9dd]"
          />

          <div className="grid gap-0.5 text-end">
            <span className="text-[10px] text-[#c3c3c3]">
              {isClockedIn ? "Expected end" : "Ref. end (info)"}
            </span>
            <strong className="text-[clamp(17px,1.6vw,22px)] font-semibold tracking-[-0.04em] whitespace-nowrap leading-[1.05] text-white tabular-nums">
              {isClockedIn && (effectiveAtt?.confirmed_end_at || effectiveAtt?.initial_expected_end_at)
                ? formatTimeInZone12h(effectiveAtt.confirmed_end_at || effectiveAtt.initial_expected_end_at, tz)
                : toArabicDigits(formatShiftTimeLocal(refEnd))}
            </strong>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-[#414141]">
          <div className="text-[11px] text-[#c3c3c3] tabular-nums">
            {isClosing ? (
              <span className="text-amber-300 font-medium">
                Wrap-up closes{" "}
                {typeof closingCountdownSeconds === "number"
                  ? `in ${formatExactSecondsClock(closingCountdownSeconds)}`
                  : "soon"}
              </span>
            ) : isClockedIn ? (
              <span className="inline-flex items-center gap-1.5 flex-wrap">
                <span className="text-white font-semibold text-[12px]">{toArabicDigits(elapsed)}</span>
                {effectiveAtt?.max_end_at && (
                  <span>· Cap {formatTimeInZone12h(effectiveAtt.max_end_at, tz)}</span>
                )}
                <span className="opacity-75">· {tz}</span>
              </span>
            ) : isClockedOut ? (
              <span>
                Ended at{" "}
                {formatTimeInZone12h(todayAttendance?.effective_end_at || todayAttendance?.clock_out, tz)}
                {" · "}
                {tz}
              </span>
            ) : isOnApprovedLeave ? (
              <span className="text-purple-300 font-medium">
                {t("employee.strip.approvedLeaveToday", {
                  type:
                    (todayApprovedLeave as any)?.leave_types?.name ||
                    t("employee.strip.approvedLeaveFallback"),
                })}
              </span>
            ) : (
              <span>
                {formatHours(plannedHours, 0)} planned · {tz}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isClockedIn && !isClosing && (
              <Button
                size="sm"
                disabled={isOffline}
                onClick={openExtendSessionModal}
                className="h-[34px] rounded-[9px] px-2.5 text-[11.5px] font-medium bg-[#303033] hover:bg-[#414145] text-white border border-[#636369]"
              >
                <PlusCircle className="h-3.5 w-3.5 me-1" />
                Extend
              </Button>
            )}
            <Button
              size="sm"
              disabled={isOnApprovedLeave || (isClockedIn && isOffline)}
              onClick={() => (isClockedIn ? openClockOutFlow() : navigate("/attendance/my"))}
              className={
                isClockedIn
                  ? "h-[34px] rounded-[9px] px-3 text-[11.5px] font-semibold bg-[#EB5A1E] hover:bg-[#C64715] text-white border border-[#EB5A1E]"
                  : isClockedOut
                  ? "h-[34px] rounded-[9px] px-3 text-[11.5px] font-medium bg-[#303033] hover:bg-[#414145] text-white border border-[#636369]"
                  : "h-[34px] rounded-[9px] px-3 text-[11.5px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground border border-primary"
              }
            >
              {isClockedIn ? (
                <LogOut className="h-3.5 w-3.5 me-1.5" />
              ) : (
                <Clock className="h-3.5 w-3.5 me-1.5" />
              )}
              {isClosing
                ? "Wrap Up"
                : isClockedIn
                ? t("employee.strip.endShift")
                : isClockedOut
                ? "Split Shift / Summary"
                : isOnApprovedLeave
                ? t("employee.strip.onLeave")
                : t("employee.strip.clockIn")}
            </Button>
          </div>
        </footer>
      </section>
    </header>
  );
}
