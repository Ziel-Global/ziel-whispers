import React from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Clock, Globe } from "lucide-react";
import { formatShiftTimeLocal, formatLateness } from "@/hooks/useWorkSettings";
import type { WorkingPolicyDto } from "@/lib/api/settings";
import { toArabicDigits } from "@/lib/formatters";

export interface AttendanceHeaderProps {
  shiftStart: string;
  shiftEnd: string;
  todayLateRecord: any | null;
  resolvedPolicy?: WorkingPolicyDto | null;
  policyTimezone?: string;
}

export function AttendanceHeader({
  shiftStart,
  shiftEnd,
  todayLateRecord,
  resolvedPolicy,
  policyTimezone,
}: AttendanceHeaderProps) {
  const { t } = useTranslation("attendance");

  const refStart = resolvedPolicy?.reference_shift_start || shiftStart;
  const refEnd = resolvedPolicy?.reference_shift_end || shiftEnd;
  const plannedHours = resolvedPolicy
    ? Math.round((resolvedPolicy.planned_duration_seconds / 3600) * 10) / 10
    : null;
  const maxHours = resolvedPolicy
    ? Math.round((resolvedPolicy.max_continuous_seconds / 3600) * 10) / 10
    : null;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("my.title")}
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          {resolvedPolicy && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[12px] font-medium text-[#17171a] dark:text-foreground">
              <Globe className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>{resolvedPolicy.name}</span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">
                {plannedHours}h planned / {maxHours}h cap
              </span>
              {policyTimezone && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-muted-foreground">{policyTimezone}</span>
                </>
              )}
            </span>
          )}

          {refStart && refEnd && (
            <span
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[9px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[12px] font-medium text-[#17171a] dark:text-foreground"
              title="Reference shift is informational only. Your session end is calculated from your actual clock-in time."
            >
              <Clock className="h-[15px] w-[15px] text-primary shrink-0" />
              <span>
                Ref. shift: {toArabicDigits(formatShiftTimeLocal(refStart))} –{" "}
                {toArabicDigits(formatShiftTimeLocal(refEnd))}
              </span>
            </span>
          )}
        </div>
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
