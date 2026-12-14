import React from "react";
import { useTranslation } from "react-i18next";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import {
  Clock,
  Flame,
  CheckCircle,
  Calendar,
  AlertTriangle,
  Scale,
  Compass,
} from "lucide-react";

export interface PersonalKpiCardsProps {
  monthUtilizationPct: number;
  utilizationColors: { bg: string; text: string; label: string };
  monthLoggedHours: number;
  netMonthCapacity: number;
  attendanceRate: number;
  punctualityRate: number;
  logStreak: number;
  tasksDueCounts: { dueToday: number; dueThisWeek: number; overdue: number };
  onTimeDeliveryRate: number;
  estimateAccuracy: number;
  leaveBalances: any[];
  annualLeaveEntitlement: number;
  attendanceOnly?: boolean;
  onNavigateToTasks?: () => void;
  onNavigateToLeave?: () => void;
}

export function PersonalKpiCards({
  monthUtilizationPct,
  utilizationColors,
  monthLoggedHours,
  netMonthCapacity,
  attendanceRate,
  punctualityRate,
  logStreak,
  tasksDueCounts,
  onTimeDeliveryRate,
  estimateAccuracy,
  leaveBalances,
  annualLeaveEntitlement,
  attendanceOnly = false,
  onNavigateToTasks,
  onNavigateToLeave,
}: PersonalKpiCardsProps) {
  const { t } = useTranslation("dashboard");
  const { isRtl } = useLanguage();
  const arrow = isRtl ? "←" : "→";
  const currentMonthLabel = formatDate(new Date(), "MMMM yyyy");

  if (attendanceOnly) {
    return (
      <section aria-label={t("employee.personalKpi.attendanceRateMonth")}>
        <header className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-[16px] font-semibold tracking-[-0.016em]">Work overview</h2>
          <span className="text-[11px] text-[#66666d] tabular-nums">{currentMonthLabel}</span>
        </header>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
              <PortalFeatureIcon tone="neutral" size="sm">
                <Calendar className="h-4 w-4" />
              </PortalFeatureIcon>
              <span>{t("employee.personalKpi.attendanceRateMonth")}</span>
            </div>
            <div>
              <div className="text-[28px] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
                {formatPercent(attendanceRate)}
              </div>
              <p className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.presentDaysMonth")}
              </p>
            </div>
            <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d]">
              {attendanceRate >= 90
                ? t("employee.personalKpi.strongConsistency")
                : t("employee.personalKpi.trackCheckIns")}
            </div>
          </div>

          <div className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
              <PortalFeatureIcon tone="success" size="sm">
                <Clock className="h-4 w-4" />
              </PortalFeatureIcon>
              <span>{t("employee.personalKpi.onTimePunctuality")}</span>
            </div>
            <div>
              <div className="text-[28px] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#236a41] dark:text-emerald-400">
                {formatPercent(punctualityRate)}
              </div>
              <p className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.onTimeClockInRate")}
              </p>
            </div>
            <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d]">
              {punctualityRate >= 90
                ? t("employee.personalKpi.excellentArrival")
                : t("employee.personalKpi.watchLateMornings")}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Utilization ring calculation
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = Math.max(
    0,
    circumference - (circumference * Math.min(100, monthUtilizationPct)) / 100
  );

  // Leave balances total calculation
  const totalAllocated =
    leaveBalances.reduce((s, b) => s + (Number(b.allocated) || 0), 0) || annualLeaveEntitlement;
  const totalUsed = leaveBalances.reduce((s, b) => s + (Number(b.used) || 0), 0);
  const remainingLeave = Math.max(0, totalAllocated - totalUsed);

  const utilTone =
    monthUtilizationPct >= 75 && monthUtilizationPct <= 85
      ? "positive"
      : monthUtilizationPct > 105
      ? "negative"
      : "pending";

  const cardBase =
    "rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-[15px] flex flex-col gap-2.5 min-w-0 transition-colors";

  return (
    <section aria-label="Work overview">
      <header className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-[16px] font-semibold tracking-[-0.016em]">Work overview</h2>
        <span className="text-[11px] text-[#66666d] dark:text-muted-foreground tabular-nums">
          {currentMonthLabel}
        </span>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. My Utilization % */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="brand" size="sm">
              <Compass className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.myUtilization")}</span>
          </div>

          <div className="flex items-center justify-between gap-2 my-0.5">
            <div className="min-w-0">
              <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
                {formatPercent(monthUtilizationPct)}
              </div>
              <div className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.targetRange", {
                  min: formatPercent(75),
                  max: formatPercent(85),
                })}
              </div>
            </div>

            <div className="relative flex items-center justify-center shrink-0">
              <svg width="52" height="52" className="-rotate-90">
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  className="stroke-[#ebebeb] dark:stroke-white/10"
                  strokeWidth="5"
                  fill="transparent"
                />
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  className={
                    monthUtilizationPct >= 75 && monthUtilizationPct <= 85
                      ? "stroke-[#236a41]"
                      : monthUtilizationPct > 105
                      ? "stroke-[#a32f34]"
                      : monthUtilizationPct >= 50
                      ? "stroke-[#17171a] dark:stroke-white"
                      : "stroke-primary"
                  }
                  strokeWidth="5"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  fill="transparent"
                />
              </svg>
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border">
            <PortalStatusBadge tone={utilTone}>{utilizationColors.label}</PortalStatusBadge>
          </div>
        </div>

        {/* 2. Month Hours Paced */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="dark" size="sm">
              <Clock className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.monthHoursPaced")}</span>
          </div>

          <div className="my-0.5">
            <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
              {formatHours(monthLoggedHours, 1)}{" "}
              <span className="text-[12px] text-[#66666d] font-normal tracking-normal">
                {t("employee.personalKpi.netCapacity", { cap: formatHours(netMonthCapacity, 0) })}
              </span>
            </div>
            <div className="w-full bg-[#ebebeb] dark:bg-white/10 rounded-full h-[5px] mt-2.5 overflow-hidden">
              <div
                className="bg-primary h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(100, (monthLoggedHours / (netMonthCapacity || 1)) * 100)}%`,
                }}
              />
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d] flex justify-between gap-2 tabular-nums">
            <span>
              {t("employee.personalKpi.remainingHours", {
                hours: formatHours(Math.max(0, netMonthCapacity - monthLoggedHours), 1),
              })}
            </span>
            <span className="font-semibold text-[#17171a] dark:text-foreground">
              {netMonthCapacity > 0
                ? t("employee.personalKpi.percentPaced", {
                    pct: formatPercent(Math.round((monthLoggedHours / netMonthCapacity) * 100)),
                  })
                : formatPercent(0)}
            </span>
          </div>
        </div>

        {/* 3. Attendance & Punctuality */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="neutral" size="sm">
              <Calendar className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.attendancePunctuality")}</span>
          </div>

          <div className="grid grid-cols-2 gap-2 my-0.5">
            <div>
              <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
                {formatPercent(attendanceRate)}
              </div>
              <div className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.attendance")}
              </div>
            </div>
            <div>
              <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#236a41] dark:text-emerald-400">
                {formatPercent(punctualityRate)}
              </div>
              <div className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.onTimeRate")}
              </div>
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d]">
            {punctualityRate >= 90
              ? t("employee.personalKpi.excellentArrival")
              : t("employee.personalKpi.watchLateMornings")}
          </div>
        </div>

        {/* 4. Logging Streak */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="brand" size="sm">
              <Flame className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.loggingStreak")}</span>
          </div>

          <div className="my-0.5">
            <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground flex items-baseline gap-1.5">
              {formatNumber(logStreak)}
              <span className="text-[12px] font-normal tracking-normal text-[#66666d]">
                {logStreak === 1
                  ? t("employee.personalKpi.day")
                  : t("employee.personalKpi.consecutiveDays")}
              </span>
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d] flex items-center justify-between gap-2">
            <span>{t("employee.personalKpi.dailyLogDiscipline")}</span>
            <span className="text-primary font-semibold inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              {logStreak > 5
                ? t("employee.personalKpi.onFire")
                : t("employee.personalKpi.keepGoing")}
            </span>
          </div>
        </div>

        {/* 5. Tasks Due Radar */}
        <div
          role="button"
          tabIndex={0}
          onClick={onNavigateToTasks}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") onNavigateToTasks?.();
          }}
          className={`${cardBase} cursor-pointer hover:border-[#d9d9dd]`}
        >
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="warning" size="sm">
              <AlertTriangle className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.tasksDueRadar")}</span>
          </div>

          <div className="flex items-center justify-between gap-2 my-0.5">
            <div>
              <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
                {formatNumber(tasksDueCounts.dueToday)}
              </div>
              <div className="text-[11px] text-[#66666d] mt-0.5">
                {t("employee.personalKpi.dueToday")}
              </div>
            </div>
            <div className="text-end space-y-1">
              <div className="text-[13px] font-semibold text-[#66666d] tabular-nums">
                {t("employee.personalKpi.thisWeek", {
                  count: formatNumber(tasksDueCounts.dueThisWeek) as any,
                })}
              </div>
              {tasksDueCounts.overdue > 0 && (
                <PortalStatusBadge tone="negative">
                  {t("employee.personalKpi.overdueCount", {
                    count: formatNumber(tasksDueCounts.overdue) as any,
                  })}
                </PortalStatusBadge>
              )}
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d] flex justify-between items-center">
            <span>{t("employee.personalKpi.clickToOpenTasks")}</span>
            <span className="text-primary font-semibold">
              {t("employee.personalKpi.view")} {arrow}
            </span>
          </div>
        </div>

        {/* 6. On-Time Delivery % */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="success" size="sm">
              <CheckCircle className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.onTimeDelivery")}</span>
          </div>

          <div className="my-0.5">
            <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
              {formatPercent(onTimeDeliveryRate)}
            </div>
            <div className="text-[11px] text-[#66666d] mt-0.5">
              {t("employee.personalKpi.tasksCompletedByDue")}
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d]">
            {onTimeDeliveryRate >= 85
              ? t("employee.personalKpi.highPredictability")
              : t("employee.personalKpi.deadlinesSlipping")}
          </div>
        </div>

        {/* 7. Estimate Accuracy */}
        <div className={cardBase}>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="neutral" size="sm">
              <Scale className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.estimateAccuracy")}</span>
          </div>

          <div className="my-0.5">
            <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
              {toArabicDigits(`${estimateAccuracy}x`)}
            </div>
            <div className="text-[11px] text-[#66666d] mt-0.5">
              {t("employee.personalKpi.loggedVsEstimated", { ideal: toArabicDigits("1.0") })}
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d]">
            {estimateAccuracy <= 1.1 && estimateAccuracy >= 0.9
              ? t("employee.personalKpi.spotOn")
              : estimateAccuracy > 1.2
              ? t("employee.personalKpi.tendencyOverrun")
              : t("employee.personalKpi.paddedQuick")}
          </div>
        </div>

        {/* 8. Leave Entitlement */}
        <div
          role="button"
          tabIndex={0}
          onClick={onNavigateToLeave}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") onNavigateToLeave?.();
          }}
          className={`${cardBase} cursor-pointer hover:border-[#d9d9dd]`}
        >
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#66666d]">
            <PortalFeatureIcon tone="neutral" size="sm">
              <Calendar className="h-4 w-4" />
            </PortalFeatureIcon>
            <span className="truncate">{t("employee.personalKpi.leaveEntitlement")}</span>
          </div>

          <div className="my-0.5">
            <div className="text-[clamp(22px,2.2vw,28px)] font-semibold tracking-[-0.035em] leading-[1.15] tabular-nums text-[#17171a] dark:text-foreground">
              {formatNumber(remainingLeave)}{" "}
              <span className="text-[12px] font-normal tracking-normal text-[#66666d]">
                {t("employee.personalKpi.daysLeft")}
              </span>
            </div>
            <div className="text-[11px] text-[#66666d] mt-0.5">
              {t("employee.personalKpi.daysUsedYear", {
                used: formatNumber(totalUsed),
                total: formatNumber(totalAllocated),
              })}
            </div>
          </div>

          <div className="mt-auto pt-2 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d] flex justify-between items-center">
            <span>{t("employee.personalKpi.annualBalance")}</span>
            <span className="text-primary font-semibold">
              {t("employee.personalKpi.apply")} {arrow}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
