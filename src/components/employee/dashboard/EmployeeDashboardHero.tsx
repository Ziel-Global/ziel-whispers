import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Calendar, Clock, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { PersonalAppraisalSummaryModal } from "./PersonalAppraisalSummaryModal";
import { formatShiftTimeLocal } from "@/hooks/useWorkSettings";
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

function formatDurationMs(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, "0")).join(":");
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

  const isClockedIn = !!todayAttendance?.clock_in && !todayAttendance?.clock_out;
  const isClockedOut = !!todayAttendance?.clock_out;
  const isOnApprovedLeave = !isClockedIn && !isClockedOut && !!todayApprovedLeave;

  const [elapsed, setElapsed] = useState<string>(() =>
    isClockedIn ? formatDurationMs(Date.now() - new Date(todayAttendance.clock_in).getTime()) : "00:00:00"
  );

  useEffect(() => {
    if (!isClockedIn || !todayAttendance?.clock_in) return;
    const startMs = new Date(todayAttendance.clock_in).getTime();
    const tick = () => setElapsed(formatDurationMs(Date.now() - startMs));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isClockedIn, todayAttendance?.clock_in]);

  const localizeWorkMode = (mode?: string) => {
    if (mode === "onsite" || mode === "office") return t("employee.strip.onsite");
    if (mode === "remote" || mode === "wfh") return t("employee.strip.remote");
    return mode || "";
  };

  const shiftBadgeLabel = isClockedIn
    ? `${t("employee.strip.activeNow")} · ${localizeWorkMode(todayAttendance.work_mode)}`
    : isClockedOut
    ? t("employee.strip.completed")
    : isOnApprovedLeave
    ? t("employee.strip.onLeave")
    : t("employee.strip.notClockedIn");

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
            <span className="text-[10px] text-[#c3c3c3]">Shift starts</span>
            <strong className="text-[clamp(17px,1.6vw,22px)] font-semibold tracking-[-0.04em] whitespace-nowrap leading-[1.05] text-white tabular-nums">
              {toArabicDigits(formatShiftTimeLocal(shiftStart))}
            </strong>
          </div>

          <span
            aria-hidden="true"
            className="relative h-px mx-1 mt-2.5 bg-[#626262] before:content-[''] before:absolute before:-top-[3px] before:-left-[3px] before:w-[7px] before:h-[7px] before:rounded-full before:bg-primary after:content-[''] after:absolute after:-top-[3px] after:-right-[3px] after:w-[7px] after:h-[7px] after:rounded-full after:bg-[#999] after:border after:border-[#d9d9dd]"
          />

          <div className="grid gap-0.5 text-end">
            <span className="text-[10px] text-[#c3c3c3]">Shift ends</span>
            <strong className="text-[clamp(17px,1.6vw,22px)] font-semibold tracking-[-0.04em] whitespace-nowrap leading-[1.05] text-white tabular-nums">
              {toArabicDigits(formatShiftTimeLocal(shiftEnd))}
            </strong>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-[#414141]">
          <div className="text-[11px] text-[#c3c3c3] tabular-nums">
            {isClockedIn ? (
              <span className="inline-flex items-center gap-2">
                <span className="text-white font-semibold text-[12px]">{toArabicDigits(elapsed)}</span>
                <span>
                  ·{" "}
                  {t("employee.strip.clockedInAt", {
                    time: formatDate(new Date(todayAttendance.clock_in), "h:mm a"),
                    mode: localizeWorkMode(todayAttendance.work_mode),
                  })}
                </span>
              </span>
            ) : isClockedOut ? (
              <span>
                {t("employee.strip.shiftEndedAt", {
                  time: formatDate(new Date(todayAttendance.clock_out), "h:mm a"),
                })}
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
              <span>{formatHours(shiftHours, 0)} scheduled</span>
            )}
          </div>

          <Button
            size="sm"
            disabled={isOnApprovedLeave}
            onClick={() => navigate("/attendance/my")}
            className={
              isClockedIn || isClockedOut
                ? "h-[36px] rounded-[10px] px-3 text-[12px] font-medium bg-[#303033] hover:bg-[#414145] text-white border border-[#636369]"
                : "h-[36px] rounded-[10px] px-3 text-[12px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground border border-primary"
            }
          >
            <Clock className="h-3.5 w-3.5 me-1.5" />
            {isClockedIn
              ? t("employee.strip.endShift")
              : isClockedOut
              ? t("employee.strip.viewSummary")
              : isOnApprovedLeave
              ? t("employee.strip.onLeave")
              : t("employee.strip.clockIn")}
          </Button>
        </footer>
      </section>
    </header>
  );
}
