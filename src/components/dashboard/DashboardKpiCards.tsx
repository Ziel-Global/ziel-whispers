import React from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MetricGroup } from "@/components/ui/metric-card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";

export interface DashboardKpiCardsProps {
  stats?: {
    activeEmployees?: number;
    employeesDelta?: number;
    activeProjects?: number;
    projectsDelta?: number;
    todayClockedIn?: number;
    yesterdayClockedIn?: number;
    attendanceDelta?: number;
    pendingLeaves?: number;
    pendingNewLast7d?: number;
  };
  onNavigate: (path: string) => void;
}

function KpiInfoTip({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center text-[#C6C6CC] hover:text-[#8B8B92] transition-colors focus:outline-none"
          aria-label={text}
        >
          <Info className="h-3 w-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[240px] whitespace-normal break-words text-[11px] leading-snug">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

export function DashboardKpiCards({ stats, onNavigate }: DashboardKpiCardsProps) {
  const features = useTenantFeatures();
  const { t } = useTranslation("dashboard");
  const { isRtl } = useLanguage();
  const arrow = isRtl ? "←" : "→";
  const activeEmployees = stats?.activeEmployees ?? 0;
  const employeesDelta = stats?.employeesDelta ?? 0;
  const activeProjects = stats?.activeProjects ?? 0;
  const projectsDelta = stats?.projectsDelta ?? 0;
  const todayClockedIn = stats?.todayClockedIn ?? 0;
  const attendanceDelta = stats?.attendanceDelta ?? 0;
  const pendingLeaves = stats?.pendingLeaves ?? 0;
  const pendingNewLast7d = stats?.pendingNewLast7d ?? 0;

  // Calculate attendance percentage for the donut ring progress
  const attendancePct = activeEmployees > 0 ? Math.round((todayClockedIn / activeEmployees) * 100) : 0;
  const dashoffset = 94.2 - (94.2 * attendancePct) / 100;

  return (
    <TooltipProvider delayDuration={150}>
      <MetricGroup columns={features.isAttendanceOnly ? 2 : 4}>
        {/* Card 1: Active Employees */}
        <div className="p-5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center gap-1.5 text-[#8B8B92] text-xs font-medium whitespace-nowrap">
            {t("kpi.activeEmployees")}
            <KpiInfoTip text="Active workforce staff (employees, HR managers, and project managers) with a join date on or before today. Excludes admins and client accounts." />
          </div>
          <div className="flex items-end justify-between gap-2.5 min-w-0">
            <div className="min-w-0">
              <div className="text-2xl font-bold tracking-tight text-[#17171A]">{formatNumber(activeEmployees)}</div>
              <div className="flex items-center gap-1 text-xs text-[#8B8B92] mt-1 whitespace-nowrap">
                {t("kpi.vsLastWeek")}
                <span className={`font-semibold flex items-center gap-0.5 ${employeesDelta > 0 ? "text-[#1FAA59]" : "text-[#8B8B92]"}`}>
                  {employeesDelta > 0 ? `↑ ${toArabicDigits(employeesDelta)}` : `— ${toArabicDigits(0)}`}
                </span>
              </div>
            </div>
            {/* Bar sparkline */}
            <svg width="56" height="34" viewBox="0 0 56 34" className="shrink-0">
              <rect x="0" y="16" width="10" height="18" rx="2" fill="#EB5A1E" opacity="0.5" />
              <rect x="16" y="8" width="10" height="26" rx="2" fill="#EB5A1E" opacity="0.75" />
              <rect x="32" y="0" width="10" height="34" rx="2" fill="#EB5A1E" />
            </svg>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/employees")}
            className="border-t border-black/[0.06] -mx-5 pt-3 px-5 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:text-[#EB5A1E] transition-colors text-start"
          >
            {t("kpi.seeDetails")} <span className="text-[#EB5A1E]">{arrow}</span>
          </button>
        </div>

        {/* Card 2: Active Projects */}
        {features.projects && (
          <div className="p-5 flex flex-col justify-between gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[#8B8B92] text-xs font-medium whitespace-nowrap">
              {t("kpi.activeProjects")}
              <KpiInfoTip text="Projects currently in Active status (excludes completed, on-hold, and archived projects). Delta shows active projects created in the last 7 days." />
            </div>
            <div className="flex items-end justify-between gap-2.5 min-w-0">
              <div className="min-w-0">
                <div className="text-2xl font-bold tracking-tight text-[#17171A]">{formatNumber(activeProjects)}</div>
                <div className="flex items-center gap-1 text-xs text-[#8B8B92] mt-1 whitespace-nowrap">
                  {t("kpi.vsLastWeek")}
                  <span className={`font-semibold flex items-center gap-0.5 ${projectsDelta > 0 ? "text-[#1FAA59]" : "text-[#8B8B92]"}`}>
                    {projectsDelta > 0 ? `↑ ${toArabicDigits(projectsDelta)}` : `— ${toArabicDigits(0)}`}
                  </span>
                </div>
              </div>
              {/* Sparkline path */}
              <svg width="60" height="30" viewBox="0 0 60 30" className="shrink-0">
                <path d="M2 22 L14 16 L24 24 L36 6 L48 12 L58 4" fill="none" stroke="#EB5A1E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/projects")}
              className="border-t border-black/[0.06] -mx-5 pt-3 px-5 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:text-[#EB5A1E] transition-colors text-start"
            >
              {t("kpi.seeDetails")} <span className="text-[#EB5A1E]">{arrow}</span>
            </button>
          </div>
        )}

        {/* Card 3: Today's Attendance */}
        <div className="p-5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center gap-1.5 text-[#8B8B92] text-xs font-medium whitespace-nowrap">
            {t("kpi.todaysAttendance")}
            <KpiInfoTip text="Distinct active workforce staff who have clocked in today (PKT) compared against yesterday's total check-ins." />
          </div>
          <div className="flex items-end justify-between gap-2.5 min-w-0">
            <div className="min-w-0">
              <div className="text-2xl font-bold tracking-tight text-[#17171A]">
                {formatNumber(todayClockedIn)}<span className="text-base text-[#8B8B92] font-medium">/{formatNumber(activeEmployees)}</span>
              </div>
              <div className="flex items-center gap-1 text-xs text-[#8B8B92] mt-1 whitespace-nowrap">
                <span>{formatPercent(attendancePct)}</span>
                <span>·</span>
                <span
                  className={`font-semibold flex items-center gap-0.5 ${
                    attendanceDelta > 0 ? "text-[#1FAA59]" : attendanceDelta < 0 ? "text-[#E5484D]" : "text-[#8B8B92]"
                  }`}
                >
                  {attendanceDelta > 0
                    ? `↑ ${toArabicDigits(attendanceDelta)}`
                    : attendanceDelta < 0
                    ? `↓ ${toArabicDigits(Math.abs(attendanceDelta))}`
                    : `— ${toArabicDigits(0)}`}
                </span>
                <span>{t("kpi.vsYesterday")}</span>
              </div>
            </div>
            {/* Progress circle */}
            <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0 transform -rotate-90">
              <circle cx="20" cy="20" r="15" fill="none" stroke="#F3E9E3" strokeWidth="5" />
              <circle
                cx="20"
                cy="20"
                r="15"
                fill="none"
                stroke="#EB5A1E"
                strokeWidth="5"
                strokeDasharray="94.2"
                strokeDashoffset={dashoffset}
                strokeLinecap="round"
              />
            </svg>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/attendance")}
            className="border-t border-black/[0.06] -mx-5 pt-3 px-5 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:text-[#EB5A1E] transition-colors text-start"
          >
            {t("kpi.seeDetails")} <span className="text-[#EB5A1E]">{arrow}</span>
          </button>
        </div>

        {/* Card 4: Pending Leave */}
        {features.leave && (
          <div className="p-5 flex flex-col justify-between gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[#8B8B92] text-xs font-medium whitespace-nowrap">
              {t("kpi.pendingLeave")}
              <KpiInfoTip text="Leave requests awaiting admin approval. Sub-label shows how many of these were submitted within the last 7 days." />
            </div>
            <div className="flex items-end justify-between gap-2.5 min-w-0">
              <div className="min-w-0">
                <div className="text-2xl font-bold tracking-tight text-[#17171A]">{formatNumber(pendingLeaves)}</div>
                <div className="flex items-center gap-1 text-xs text-[#8B8B92] mt-1 whitespace-nowrap">
                  <span className={`font-semibold ${pendingNewLast7d > 0 ? "text-[#E5484D]" : "text-[#8B8B92]"}`}>
                    +{toArabicDigits(pendingNewLast7d)}
                  </span>
                  <span>in last 7d</span>
                </div>
              </div>
              {/* Multi-bar graph */}
              <svg width="52" height="30" viewBox="0 0 52 30" className="shrink-0">
                <rect x="0" y="10" width="6" height="20" rx="2" fill="#EB5A1E" opacity="0.35" />
                <rect x="10" y="4" width="6" height="26" rx="2" fill="#EB5A1E" opacity="0.6" />
                <rect x="20" y="14" width="6" height="16" rx="2" fill="#EB5A1E" opacity="0.4" />
                <rect x="30" y="0" width="6" height="30" rx="2" fill="#EB5A1E" />
                <rect x="40" y="8" width="6" height="22" rx="2" fill="#EB5A1E" opacity="0.55" />
              </svg>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/leave/requests")}
              className="border-t border-black/[0.06] -mx-5 pt-3 px-5 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:text-[#EB5A1E] transition-colors text-start"
            >
              {t("kpi.seeDetails")} <span className="text-[#EB5A1E]">{arrow}</span>
            </button>
          </div>
        )}
      </MetricGroup>
    </TooltipProvider>
  );
}
