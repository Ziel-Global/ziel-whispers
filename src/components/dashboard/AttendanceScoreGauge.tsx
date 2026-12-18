import React from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatNumber } from "@/lib/formatters";

export interface AttendanceScoreGaugeProps {
  score?: number;
  isWeekend?: boolean;
  scoreChange?: string;
  recommendationTitle?: string;
  recommendationDesc?: string;
}

export function AttendanceScoreGauge({
  score = 0,
  isWeekend = false,
  recommendationTitle,
  recommendationDesc,
}: AttendanceScoreGaugeProps) {
  const { t } = useTranslation("dashboard");
  // Arc length calculations for 180-degree gauge (R=90, Arc length ~ 282.7)
  const arcLength = 282.7;
  const clampedScore = Math.min(100, Math.max(0, score));
  const strokeDashoffset = arcLength - (arcLength * clampedScore) / 100;

  const dynamicDetails =
    isWeekend && clampedScore === 0
      ? {
          title: "Weekend / Non-Working Day",
          description: "No scheduled shifts today. Attendance score tracks live check-ins on working days.",
        }
      : clampedScore >= 90
      ? { title: t("gauge.greatTitle"), description: t("gauge.greatDesc") }
      : clampedScore >= 75
      ? { title: t("gauge.goodTitle"), description: t("gauge.goodDesc") }
      : clampedScore >= 60
      ? { title: t("gauge.fairTitle"), description: t("gauge.fairDesc") }
      : { title: t("gauge.criticalTitle"), description: t("gauge.criticalDesc") };

  const displayTitle = recommendationTitle || dynamicDetails.title;
  const displayDesc = recommendationDesc || dynamicDetails.description;

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] flex flex-col justify-between shadow-sm font-sans h-full">
      {/* Title */}
      <div className="flex items-center gap-1.5 text-[14.5px] font-bold text-[#17171A] mb-[20px]">
        {t("gauge.title")}
        <TooltipProvider delayDuration={150}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center text-[#C6C6CC] hover:text-[#8B8B92] transition-colors focus:outline-none"
                aria-label="Attendance score definition"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[240px] whitespace-normal break-words text-[11px] leading-snug">
              Live today snapshot: percentage of active workforce staff who have clocked in today (PKT).
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Semi-circle Arc Gauge */}
      <div className="flex justify-center py-[6px] pb-[8px]">
        <div className="relative w-[220px] h-[152px]">
          <svg width="220" height="140" viewBox="0 0 220 140" className="absolute top-0 left-0">
            <path
              d="M 20 120 A 90 90 0 0 1 200 120"
              fill="none"
              stroke="#F3E9E3"
              strokeWidth="14"
              strokeLinecap="round"
            />
            <path
              d="M 20 120 A 90 90 0 0 1 200 120"
              fill="none"
              stroke="#EB5A1E"
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={arcLength}
              strokeDashoffset={strokeDashoffset}
              className="transition-all duration-1000 ease-out"
            />
          </svg>

          {/* Centered Score Display */}
          <div className="absolute top-[56px] left-0 right-0 h-[40px] leading-[40px] flex items-center justify-center">
            <span className="text-[40px] font-bold text-[#17171A] leading-none">{formatNumber(clampedScore)}</span>
          </div>
          <div className="absolute top-[128px] left-0 right-0 text-center text-[12.5px] text-[#8B8B92]">
            {t("gauge.ofPoints", { total: formatNumber(100) })}
          </div>
        </div>
      </div>

      {/* Recommendation Sub-Card with Dynamic Text */}
      <div className="bg-[#F6F5F3] rounded-[12px] p-[16px] flex-1 flex flex-col gap-2">
        <div className="font-bold text-[13.5px] text-[#17171A]">{displayTitle}</div>
        <div className="text-[12.5px] text-[#8B8B92] leading-[1.5]">{displayDesc}</div>
      </div>
    </div>
  );
}
