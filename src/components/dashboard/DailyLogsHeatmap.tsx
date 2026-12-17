import React from "react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDate, toArabicDigits } from "@/lib/formatters";

export interface HeatmapCell {
  count: number;
  dateStr?: string;
}

export interface HeatmapRow {
  label: string;
  cells: HeatmapCell[];
}

export interface DailyLogsHeatmapProps {
  rows?: HeatmapRow[];
  weekDays?: string[];
}

const EMPTY_ROWS: HeatmapRow[] = [
  { label: "3 Wks Ago", cells: Array.from({ length: 7 }, () => ({ count: 0 })) },
  { label: "2 Wks Ago", cells: Array.from({ length: 7 }, () => ({ count: 0 })) },
  { label: "Last Week", cells: Array.from({ length: 7 }, () => ({ count: 0 })) },
  { label: "This Week", cells: Array.from({ length: 7 }, () => ({ count: 0 })) },
];

export function getHeatmapColor(count: number, maxCount = 30): string {
  if (count <= 0) return "#F3E9E3";
  const ceiling = Math.max(3, maxCount);
  const ratio = count / ceiling;
  if (ratio <= 0.34) return "#F6C29E";
  if (ratio <= 0.67) return "#F19257";
  return "#EB5A1E";
}

export function DailyLogsHeatmap({
  rows = EMPTY_ROWS,
  weekDays,
}: DailyLogsHeatmapProps) {
  const { t } = useTranslation("dashboard");
  const resolvedWeekDays = weekDays || (t("heatmap.weekdays", { returnObjects: true }) as string[]);

  const maxCount = Math.max(
    0,
    ...rows.flatMap((r) => r.cells.map((c) => c.count || 0))
  );
  const ceiling = Math.max(3, maxCount);
  const lowMax = Math.max(1, Math.floor(ceiling * 0.34));
  const midMax = Math.max(lowMax + 1, Math.floor(ceiling * 0.67));

  const localizeRowLabel = (label: string) => {
    if (label === "3 Wks Ago") return t("heatmap.weeks.3wks");
    if (label === "2 Wks Ago") return t("heatmap.weeks.2wks");
    if (label === "Last Week") return t("heatmap.weeks.last");
    if (label === "This Week") return t("heatmap.weeks.this");
    return toArabicDigits(label);
  };

  return (
    <TooltipProvider delayDuration={100}>
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] shadow-sm font-sans min-w-0 h-full flex flex-col justify-between">
        {/* Header & Legend */}
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2.5">
          <div className="text-[14.5px] font-bold text-[#17171A]">{t("heatmap.title")}</div>

          {/* Legend */}
          <div className="flex items-center gap-2 text-[11.5px] text-[#8B8B92]">
            <span>{t("heatmap.low")}</span>
            <div className="flex items-center gap-[3px]">
              <div className="w-[16px] h-[9px] rounded-[3px] bg-[#F3E9E3]" title={t("heatmap.logsCount", { count: toArabicDigits("0") as any })} />
              <div className="w-[16px] h-[9px] rounded-[3px] bg-[#F6C29E]" title={t("heatmap.logsCount", { count: toArabicDigits(`1 - ${lowMax}`) as any })} />
              <div className="w-[16px] h-[9px] rounded-[3px] bg-[#F19257]" title={t("heatmap.logsCount", { count: toArabicDigits(`${lowMax + 1} - ${midMax}`) as any })} />
              <div className="w-[16px] h-[9px] rounded-[3px] bg-[#EB5A1E]" title={t("heatmap.logsCount", { count: toArabicDigits(`${midMax + 1}+`) as any })} />
            </div>
            <span>{t("heatmap.high")}</span>
          </div>
        </div>

        {/* Grid Matrix: 80px label column + 7 weekday columns */}
        <div className="grid grid-cols-[80px_repeat(7,1fr)] gap-2 items-center min-w-0">
          {/* Header Row: Empty top-start cell + Weekday labels */}
          <div />
          {resolvedWeekDays.map((d) => (
            <div key={d} className="text-center text-[12px] text-[#8B8B92] font-semibold">
              {d}
            </div>
          ))}

          {/* Data Rows */}
          {rows.map((row, rIdx) => (
            <React.Fragment key={row.label || rIdx}>
              {/* Row Label */}
              <div className="text-[11.5px] text-[#8B8B92] font-medium whitespace-nowrap truncate">
                {localizeRowLabel(row.label)}
              </div>

              {/* 7 Cell Blocks */}
              {row.cells.slice(0, 7).map((cell, cIdx) => {
                const bg = getHeatmapColor(cell.count, maxCount);
                const countStr = t("heatmap.logsCount", { count: toArabicDigits(cell.count) as any });
                const formattedDate = cell.dateStr
                  ? formatDate(new Date(`${cell.dateStr}T00:00:00`), "MMM d, yyyy")
                  : null;

                return (
                  <Tooltip key={cIdx}>
                    <TooltipTrigger asChild>
                      <div
                        className="h-[34px] rounded-[8px] transition-transform duration-150 hover:scale-105 cursor-pointer shadow-none"
                        style={{ backgroundColor: bg }}
                      />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-[11px] whitespace-normal">
                      {formattedDate ? `${formattedDate}: ${countStr}` : countStr}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
    </TooltipProvider>
  );
}
