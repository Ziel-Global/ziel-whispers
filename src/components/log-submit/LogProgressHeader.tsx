import React from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { CalendarClock, CheckCircle2, Info } from "lucide-react";
import { parseISO } from "date-fns";
import { formatDecimal } from "@/lib/utils";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { useWorkSettings } from "@/hooks/useWorkSettings";

export interface LogProgressHeaderProps {
  selectedDate: string;
  expectedDailyHours: number;
  hourlyLeaveCap?: { maxRegularHours: number; shiftHours: number; workHours: number; leaveHoursInShift: number } | null;
  totalHoursForSelectedDate: number;
  submittedHours: number;
  progressPercentage: number;
  remainingHoursForTarget: number;
}

export function LogProgressHeader({
  selectedDate,
  expectedDailyHours,
  hourlyLeaveCap = null,
  totalHoursForSelectedDate,
  submittedHours,
  progressPercentage,
  remainingHoursForTarget,
}: LogProgressHeaderProps) {
  const { t } = useTranslation("logs");
  const { isArabic, isFrench } = useLanguage();
  const { timezone: policyTz } = useWorkSettings();
  const activeTz = policyTz || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const todayFormatted = toArabicDigits(
    new Intl.DateTimeFormat(isArabic ? "ar-EG" : isFrench ? "fr-FR" : "en-US", {
      timeZone: activeTz,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date())
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("submit.title")}</h1>
          <p className="text-muted-foreground mt-1">{todayFormatted}</p>
        </div>
        <div className="text-end">
          <Badge variant="outline" className="text-xs font-mono">
            {activeTz}
          </Badge>
        </div>
      </div>

      {/* Daily Progress Bar */}
      <div className="p-4 bg-muted rounded-xl border border-primary/10">
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-black" />
            <span className="text-md font-semibold">
              {t("submit.loggingProgressFor", { date: formatDate(parseISO(selectedDate), "MMM d") })}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium px-2 py-0.5 bg-primary rounded-full">
              {t("submit.targetHours", { hours: toArabicDigits(formatDecimal(expectedDailyHours)) })}
            </span>
            {hourlyLeaveCap && hourlyLeaveCap.leaveHoursInShift > 0 && (
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("submit.hourlyLeaveTooltipAria")}
                      className="text-muted-foreground hover:text-foreground transition-colors"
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
        </div>
        <Progress value={progressPercentage} className="h-2 bg-gray-200" />
        <div className="flex justify-between items-center mt-2 text-xs">
          <div>
            <p className="font-medium text-black">
              {t("submit.hoursOfTarget", {
                logged: toArabicDigits(formatDecimal(totalHoursForSelectedDate)),
                target: toArabicDigits(formatDecimal(expectedDailyHours)),
              })}
            </p>
            {submittedHours > 0 && (
              <p className="text-[10px] text-muted-foreground">
                {t("submit.alreadySubmitted", { hours: formatHours(submittedHours) })}
              </p>
            )}
          </div>
          {remainingHoursForTarget > 0 ? (
            <p className="text-muted-foreground">
              {t("submit.remaining", { hours: formatHours(remainingHoursForTarget) })}
            </p>
          ) : (
            <p className="text-green-600 font-bold flex items-center gap-1">
              <CheckCircle2 className="h-3 w-3" /> {t("submit.dayLimitReached")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
