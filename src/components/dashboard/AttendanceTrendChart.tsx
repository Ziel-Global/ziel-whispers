import React, { useState } from "react";
import { Info, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatPercent, isArabicActive, toArabicDigits } from "@/lib/formatters";

export interface AttendanceTrendItem {
  name: string;
  attendancePct: number;
  late: number;
  heightPct: number;
}

export interface AttendanceTrendChartProps {
  data?: AttendanceTrendItem[];
  selectedYear?: string;
  displayYear?: number;
  yearsList?: string[];
  onYearChange?: (year: string) => void;
}

const EMPTY_TREND_MONTHS: AttendanceTrendItem[] = [
  { name: "Jan", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Feb", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Mar", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Apr", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "May", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Jun", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Jul", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Aug", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Sep", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Oct", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Nov", attendancePct: 0, late: 0, heightPct: 0 },
  { name: "Dec", attendancePct: 0, late: 0, heightPct: 0 },
];

export function AttendanceTrendChart({
  data = EMPTY_TREND_MONTHS,
  selectedYear = "This Year",
  displayYear,
  yearsList = ["This Year", "2025", "2024"],
  onYearChange,
}: AttendanceTrendChartProps) {
  const { t } = useTranslation("dashboard");
  const localizedMonths = t("trend.months", { returnObjects: true }) as string[];
  const formatYearLabel = (y: string) => (y === "This Year" ? t("trend.thisYear") : toArabicDigits(y));
  const resolvedYear = displayYear ?? (selectedYear === "This Year" ? new Date().getFullYear() : Number(selectedYear) || new Date().getFullYear());
  const dateSeparator = isArabicActive() ? "، " : ", ";

  // Automatically detect the current present month (0-indexed: Sept = 8)
  const currentMonthIdx = Math.min(11, Math.max(0, new Date().getMonth()));
  const [activeIdx, setActiveIdx] = useState<number>(currentMonthIdx);
  const [yearDropdownOpen, setYearDropdownOpen] = useState(false);

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] flex flex-col justify-between shadow-sm min-w-0 h-full font-sans">
      {/* Top Header Controls - Only Year Dropdown */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2.5">
        <div className="flex items-center gap-1.5 text-[14.5px] font-bold text-[#17171A]">
          {t("trend.title")}
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center text-[#C6C6CC] hover:text-[#8B8B92] transition-colors focus:outline-none"
                  aria-label="Attendance trend definition"
                >
                  <Info className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[250px] whitespace-normal break-words text-[11px] leading-snug font-normal">
                Monthly average attendance rate (present staff-days ÷ expected working staff-days) and total late daily log submissions for the selected year.
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        {/* Year Selector Dropdown Only */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setYearDropdownOpen(!yearDropdownOpen)}
            className="flex items-center gap-1.5 border border-black/[0.08] rounded-[9px] px-3 py-1.75 text-[12.5px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] transition-colors"
          >
            {formatYearLabel(selectedYear)}
            <ChevronDown className="h-3 w-3 text-[#4B4B52]" />
          </button>
          {yearDropdownOpen && (
            <div className="absolute top-full end-0 mt-1 bg-white border border-black/[0.08] rounded-[9px] shadow-lg p-1 min-w-[110px] z-30">
              {yearsList.map((y) => (
                <div
                  key={y}
                  onClick={() => {
                    if (onYearChange) onYearChange(y);
                    setYearDropdownOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-[6px] text-[12px] font-medium text-[#4B4B52] hover:bg-[#F6F5F3] cursor-pointer"
                >
                  {formatYearLabel(y)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chart Layout Container */}
      <div className="flex-1 flex items-stretch gap-3.5 min-h-[220px] pt-2">
        {/* Y-Axis Ticks */}
        <div className="flex flex-col justify-between text-[11.5px] text-[#B0B0B6] pb-5 text-end shrink-0 select-none font-medium">
          <span>{formatPercent(100)}</span>
          <span>{formatPercent(75)}</span>
          <span>{formatPercent(50)}</span>
          <span>{formatPercent(25)}</span>
          <span>{toArabicDigits(0)}</span>
        </div>

        {/* 12 Bar Columns Container - On mouse leave, reverts to present month */}
        <div
          onMouseLeave={() => setActiveIdx(currentMonthIdx)}
          className="flex-1 grid grid-cols-12 items-end gap-2 relative pt-20 min-w-0"
        >
          {data.map((m, idx) => {
            const isHighlighted = idx === activeIdx;
            const barColor = isHighlighted ? "#EB5A1E" : "#F6ECE5";
            const labelColor = isHighlighted ? "#17171A" : "#8B8B92";
            const labelWeight = isHighlighted ? 700 : 500;
            const monthLabel = Array.isArray(localizedMonths) && localizedMonths[idx] ? localizedMonths[idx] : m.name;

            return (
              <div
                key={m.name}
                onMouseEnter={() => setActiveIdx(idx)}
                className="flex flex-col items-center gap-2 h-full justify-end relative cursor-pointer group"
              >
                {/* Floating Tooltip */}
                {isHighlighted && (
                  <div className="absolute bottom-full mb-2.5 bg-[#17171A] text-white rounded-[9px] p-3 text-[11.5px] whitespace-nowrap z-20 shadow-[0_8px_18px_rgba(0,0,0,0.18)] left-1/2 -translate-x-1/2 pointer-events-none">
                    <div className="font-bold mb-1 text-white">{monthLabel}{dateSeparator}{toArabicDigits(resolvedYear)}</div>
                    <div className="flex justify-between gap-4 text-white/70">
                      <span>{t("trend.attendance")}</span>
                      <span className="text-white font-semibold">{formatPercent(m.attendancePct)}</span>
                    </div>
                    <div className="flex justify-between gap-4 text-white/70">
                      <span>{t("trend.lateLogs")}</span>
                      <span className="text-white font-semibold">{toArabicDigits(m.late)}</span>
                    </div>
                  </div>
                )}

                {/* Bar */}
                <div
                  className="w-full max-w-[26px] rounded-t-[6px] transition-colors duration-200"
                  style={{
                    backgroundColor: barColor,
                    height: `${m.heightPct}%`,
                    minHeight: "4px",
                  }}
                />

                {/* X-Axis Month Label */}
                <div
                  className="text-[11.5px] transition-colors duration-200"
                  style={{ color: labelColor, fontWeight: labelWeight }}
                >
                  {monthLabel}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
