import React from "react";
import { parseISO } from "date-fns";
import { PortalSectionCard } from "@/components/portal/PortalSectionCard";
import { formatDate, formatHours } from "@/lib/formatters";

export interface RecentWorkLogsChartProps {
  recentDailyHours: { date: string; hours: number }[];
  shiftHours: number;
}

export function RecentWorkLogsChart({
  recentDailyHours,
  shiftHours,
}: RecentWorkLogsChartProps) {
  const totalHours = recentDailyHours.reduce((sum, day) => sum + day.hours, 0);
  const maxHours = Math.max(shiftHours || 8, ...recentDailyHours.map((d) => d.hours), 1);

  const periodStart = recentDailyHours[0]?.date;
  const periodEnd = recentDailyHours[recentDailyHours.length - 1]?.date;

  return (
    <PortalSectionCard
      title="Recent work logs"
      subtitle="Submitted hours over the last seven workdays"
      className="flex flex-col"
    >
      <p className="flex items-baseline gap-2 pb-2.5 border-b border-[#ebebeb] dark:border-border text-[12px] text-[#66666d]">
        <strong className="text-[24px] font-semibold tracking-[-0.04em] text-[#17171a] dark:text-foreground tabular-nums">
          {formatHours(totalHours, 1)}
        </strong>
        <span>logged</span>
      </p>

      <ul
        aria-label="Submitted hours by workday"
        className="grid grid-cols-7 gap-2 sm:gap-3 mt-4 p-0 list-none flex-1 items-end"
      >
        {recentDailyHours.map((day) => {
          const pct = Math.min(100, Math.round((day.hours / maxHours) * 100));
          const parsed = parseISO(day.date);
          return (
            <li
              key={day.date}
              aria-label={`${formatDate(parsed, "d MMM")}, ${formatHours(day.hours, 1)}`}
              className="grid gap-1.5 justify-items-center min-w-0 text-[11px] text-[#66666d] tabular-nums"
            >
              <span className="font-semibold text-[#17171a] dark:text-foreground text-[11px]">
                {formatHours(day.hours, 1)}
              </span>
              <span
                aria-hidden="true"
                className="flex items-end w-full max-w-[46px] h-[112px] bg-[#f9f9f8] dark:bg-muted/50 rounded-[6px] overflow-hidden"
              >
                <span
                  className="block w-full bg-primary rounded-t-[6px] transition-all duration-500"
                  style={{ height: `${pct}%` }}
                />
              </span>
              <time dateTime={day.date} className="text-[11px] text-[#66666d]">
                {formatDate(parsed, "d")}
              </time>
            </li>
          );
        })}
      </ul>

      {periodStart && periodEnd && (
        <p className="mt-2.5 text-[11px] text-[#66666d] text-center">
          {formatDate(parseISO(periodStart), "d MMM")} – {formatDate(parseISO(periodEnd), "d MMM")}
        </p>
      )}
    </PortalSectionCard>
  );
}
