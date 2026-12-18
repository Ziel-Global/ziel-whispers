import React from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Clock } from "lucide-react";
import { formatShiftTimeLocal, formatLateness } from "@/hooks/useWorkSettings";
import { toArabicDigits } from "@/lib/formatters";

export interface AttendanceHeaderProps {
  shiftStart: string;
  shiftEnd: string;
  todayLateRecord: any | null;
}

export function AttendanceHeader({
  shiftStart,
  shiftEnd,
  todayLateRecord,
}: AttendanceHeaderProps) {
  const { t } = useTranslation("attendance");

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("my.title")}
        </h1>

        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[9px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[12px] font-medium text-[#17171a] dark:text-foreground">
          <Clock className="h-[15px] w-[15px] text-primary shrink-0" />
          <span>
            {t("my.yourShift", {
              start: toArabicDigits(formatShiftTimeLocal(shiftStart)),
              end: toArabicDigits(formatShiftTimeLocal(shiftEnd)),
            })}
          </span>
        </span>
      </div>

      {todayLateRecord && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-[#d9d9dd] dark:border-amber-500/30 bg-[#f9f9f8] dark:bg-amber-950/30 px-3.5 py-2.5 text-[12px] text-[#17171a] dark:text-amber-200 leading-[1.5]">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p>
            {t("my.lateAlert", {
              lateness: toArabicDigits(formatLateness(todayLateRecord.minutes_late ?? 0)),
              start: toArabicDigits(formatShiftTimeLocal(shiftStart)),
            })}
          </p>
        </div>
      )}
    </div>
  );
}
