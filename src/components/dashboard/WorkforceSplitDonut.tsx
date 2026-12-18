import React from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatNumber, toArabicDigits } from "@/lib/formatters";

export interface WorkforceSplitDonutProps {
  totalEmployees?: number;
  onsiteCount?: number;
  remoteCount?: number;
  growthPct?: string;
}

export function WorkforceSplitDonut({
  totalEmployees = 0,
  onsiteCount = 0,
  remoteCount = 0,
  growthPct,
}: WorkforceSplitDonutProps) {
  const { t } = useTranslation("dashboard");
  const totalCheckedIn = onsiteCount + remoteCount;
  const onsiteDeg = totalCheckedIn > 0 ? Math.round((onsiteCount / totalCheckedIn) * 360) : 0;
  const donutBackground =
    totalCheckedIn === 0
      ? "#F3E9E3"
      : `conic-gradient(#EB5A1E 0deg ${onsiteDeg}deg, #F6D3B8 ${onsiteDeg}deg 360deg)`;

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] flex flex-col justify-between shadow-sm min-w-0 h-full font-sans">
      {/* Title */}
      <div className="flex items-center gap-[6px] text-[14.5px] font-bold text-[#17171A] mb-[16px]">
        {t("workforce.title")}
        <TooltipProvider delayDuration={150}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center text-[#C6C6CC] hover:text-[#8B8B92] transition-colors focus:outline-none"
                aria-label="Workforce split definition"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[240px] whitespace-normal break-words text-[11px] leading-snug font-normal">
              Active workforce staff headcount (excludes admins &amp; clients) and today&apos;s live On-site vs. Remote check-in split.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Metric summary */}
      <div>
        <div className="text-[28px] font-bold tracking-[-0.5px] text-[#17171A]">{formatNumber(totalEmployees)}</div>
        <div className="flex items-center gap-[6px] text-[12px] text-[#8B8B92] mt-[3px]">
          {t("workforce.totalEmployees")}
          {growthPct && <span className="text-[#1FAA59] font-bold">{toArabicDigits(growthPct)}</span>}
        </div>
      </div>

      {/* Donut Chart Ring */}
      <div className="flex-1 flex items-center justify-center p-[10px_0]">
        <div
          className="w-[170px] h-[170px] rounded-full flex items-center justify-center relative shadow-sm transition-all duration-500"
          style={{ background: donutBackground }}
        >
          {/* Inner cutout hole */}
          <div className="w-[96px] h-[96px] rounded-full bg-white flex flex-col items-center justify-center shadow-inner">
            <span className="text-[20px] font-bold text-[#17171A] leading-none">{formatNumber(totalEmployees)}</span>
            <span className="text-[10px] text-[#8B8B92] font-medium mt-0.5">{t("workforce.staff")}</span>
          </div>
        </div>
      </div>

      {/* Legend list */}
      <div className="flex flex-col gap-[10px] mt-[6px]">
        <div className="flex items-center justify-between text-[13px]">
          <div className="flex items-center gap-[8px]">
            <span className="w-[9px] h-[9px] rounded-full bg-[#EB5A1E]" />
            <span>{t("workforce.onsite")}</span>
          </div>
          <span className="font-bold text-[#17171A]">{formatNumber(onsiteCount)}</span>
        </div>

        <div className="flex items-center justify-between text-[13px]">
          <div className="flex items-center gap-[8px]">
            <span className="w-[9px] h-[9px] rounded-full bg-[#F6D3B8]" />
            <span>{t("workforce.remote")}</span>
          </div>
          <span className="font-bold text-[#17171A]">{formatNumber(remoteCount)}</span>
        </div>
      </div>
    </div>
  );
}
