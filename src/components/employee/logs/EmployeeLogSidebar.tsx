import React from "react";
import { useTranslation } from "react-i18next";
import { parseISO } from "date-fns";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { formatDecimal } from "@/lib/utils";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";

export interface EmployeeLogSidebarProps {
  selectedDate: string;
  expectedDailyHours: number;
  hourlyLeaveCap?: {
    maxRegularHours: number;
    shiftHours: number;
    workHours: number;
    leaveHoursInShift: number;
  } | null;
  totalHoursForSelectedDate: number;
  submittedHours: number;
  progressPercentage: number;
  remainingHoursForTarget: number;
  overtimeEnabled: boolean;
}

export function EmployeeLogSidebar({
  selectedDate,
  expectedDailyHours,
  hourlyLeaveCap = null,
  totalHoursForSelectedDate,
  submittedHours,
  progressPercentage,
  remainingHoursForTarget,
  overtimeEnabled,
}: EmployeeLogSidebarProps) {
  const { t } = useTranslation("logs");
  const isComplete = remainingHoursForTarget <= 0;

  return (
    <aside className="space-y-4 min-w-0">
      {/* Card 1: Logging Progress */}
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] leading-[1.3]">
              {t("submit.loggingProgressFor", {
                date: formatDate(parseISO(selectedDate), "d MMM"),
              })}
            </h2>
            {hourlyLeaveCap && hourlyLeaveCap.leaveHoursInShift > 0 && (
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("submit.hourlyLeaveTooltipAria")}
                      className="text-[#66666d] hover:text-[#17171a] transition-colors shrink-0"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="left" className="max-w-xs text-xs">
                    {t("submit.hourlyLeaveTooltip", {
                      leaveHours: formatHours(hourlyLeaveCap.leaveHoursInShift),
                      workHours: formatHours(hourlyLeaveCap.workHours),
                      maxRegular: formatHours(hourlyLeaveCap.maxRegularHours),
                    })}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </div>

          <PortalStatusBadge tone={isComplete ? "positive" : "pending"}>
            {isComplete ? "Completed" : "Pending"}
          </PortalStatusBadge>
        </div>

        <div className="space-y-1">
          <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground tabular-nums">
            {t("submit.hoursOfTarget", {
              logged: toArabicDigits(formatDecimal(totalHoursForSelectedDate)),
              target: toArabicDigits(formatDecimal(expectedDailyHours)),
            })}
          </p>
          <p className="text-[12px] text-[#66666d] dark:text-muted-foreground tabular-nums">
            {remainingHoursForTarget > 0
              ? `${formatHours(remainingHoursForTarget)} remaining`
              : t("submit.dayLimitReached")}{" "}
            · {formatHours(submittedHours)} submitted
          </p>
        </div>

        <div className="w-full h-[6px] rounded-full bg-[#ebebeb] dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isComplete ? "bg-[#236a41]" : "bg-primary"
            }`}
            style={{ width: `${Math.min(100, Math.max(0, progressPercentage))}%` }}
          />
        </div>
      </section>

      {/* Card 2: Daily Limit */}
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-2">
        <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] leading-[1.3]">
          Daily limit
        </h2>
        <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground leading-[1.55]">
          {overtimeEnabled ? t("submit.tipOvertime") : t("submit.tipStandard")}
        </p>
      </section>
    </aside>
  );
}
