import React from "react";
import { useTranslation } from "react-i18next";
import { isSameDay } from "date-fns";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PortalStatusBadge, type PortalStatusTone } from "@/components/portal/PortalStatusBadge";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { formatLateness, formatPKTTime } from "@/hooks/useWorkSettings";

export interface AttendanceCalendarCardProps {
  calMonth: Date;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  calendarWeekdays: string[];
  days: Date[];
  selectedDay: Date | null;
  onSelectDay: (d: Date) => void;
  getDayColor: (d: Date) => string;
  getRecordsForDay: (d: Date) => any[];
  getLeaveForDay: (d: Date) => any | undefined;
  getWfhForDay: (d: Date) => any | undefined;
  getLogIndicator: (d: Date) => { label: string; color: string } | null;
  workingDays: number;
  featuresLogs: boolean;
  featuresLeave: boolean;
  formatDuration: (secs: number) => string;
  localizeMode: (mode?: string | null) => string;
}

export function AttendanceCalendarCard({
  calMonth,
  onPrevMonth,
  onNextMonth,
  calendarWeekdays,
  days,
  selectedDay,
  onSelectDay,
  getDayColor,
  getRecordsForDay,
  getLeaveForDay,
  getWfhForDay,
  getLogIndicator,
  workingDays,
  featuresLogs,
  featuresLeave,
  formatDuration,
  localizeMode,
}: AttendanceCalendarCardProps) {
  const { t } = useTranslation("attendance");
  const todayDate = new Date();
  const activeDay = selectedDay ?? todayDate;
  const selectedRecords = getRecordsForDay(activeDay);

  const getLogBadgeTone = (colorClass?: string): PortalStatusTone => {
    if (!colorClass) return "neutral";
    if (colorClass.includes("green") || colorClass.includes("emerald")) return "positive";
    if (colorClass.includes("amber") || colorClass.includes("yellow")) return "pending";
    if (colorClass.includes("red")) return "negative";
    return "neutral";
  };

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-[18px] min-w-0">
      {/* Calendar Header */}
      <header className="grid grid-cols-[auto_1fr_auto] gap-2.5 items-center mb-3.5">
        <button
          type="button"
          onClick={onPrevMonth}
          aria-label="Previous month"
          className="w-8 h-8 rounded-[8px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] dark:hover:bg-muted grid place-items-center text-[#17171a] dark:text-foreground transition-colors"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" />
        </button>

        <h2
          aria-live="polite"
          className="text-center text-[14px] font-semibold tracking-[-0.015em]"
        >
          {formatDate(calMonth, "MMMM yyyy")}
        </h2>

        <button
          type="button"
          onClick={onNextMonth}
          aria-label="Next month"
          className="w-8 h-8 rounded-[8px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] dark:hover:bg-muted grid place-items-center text-[#17171a] dark:text-foreground transition-colors"
        >
          <ChevronRight className="h-4 w-4 rtl-flip" />
        </button>
      </header>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-[#66666d] dark:text-muted-foreground mb-1.5">
        {calendarWeekdays.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      {/* Minimalist Color-Coded Calendar Grid (no verbose log labels inside cells) */}
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: days[0].getDay() }).map((_, i) => (
          <div key={`pad-${i}`} className="h-[42px]" />
        ))}

        {days.map((d) => {
          const isToday = isSameDay(d, todayDate);
          const isSelected = isSameDay(d, activeDay);
          const recs = getRecordsForDay(d);
          const hasAttendance = recs.some((r) => !!r.clock_in);
          const statusColor = getDayColor(d);

          return (
            <button
              key={d.toISOString()}
              type="button"
              onClick={() => onSelectDay(d)}
              className={`h-[42px] rounded-[8px] text-[12px] font-medium tabular-nums transition-all inline-flex items-center justify-center gap-1 ${
                statusColor || "bg-white dark:bg-card text-[#17171a] dark:text-foreground hover:bg-[#f9f9f8] dark:hover:bg-muted/60"
              } ${
                isToday && !isSelected
                  ? "shadow-[inset_0_0_0_1.5px_#17171a] dark:shadow-[inset_0_0_0_1.5px_#ffffff] font-semibold"
                  : ""
              } ${
                isSelected
                  ? "ring-2 ring-primary ring-offset-1"
                  : "hover:ring-1 hover:ring-[#d9d9dd]"
              }`}
            >
              <span>{formatNumber(d.getDate())}</span>
              {hasAttendance && (
                <span
                  aria-hidden="true"
                  className="w-[5px] h-[5px] rounded-full bg-current opacity-70 shrink-0"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Calendar Key / Legend */}
      <div className="flex items-center flex-wrap gap-x-3.5 gap-y-1.5 pt-3 mt-3 border-t border-[#ebebeb] dark:border-border text-[11px] text-[#66666d] dark:text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[9px] h-[9px] rounded-[3px] bg-[#f9f9f8] border border-[#17171a] dark:border-white inline-block" aria-hidden="true" />
          Today
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[5px] h-[5px] rounded-full bg-[#17171a] dark:bg-white inline-block" aria-hidden="true" />
          Recorded
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[9px] h-[9px] rounded-[3px] bg-green-100 border border-green-300 inline-block" aria-hidden="true" />
          Present
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[9px] h-[9px] rounded-[3px] bg-yellow-100 border border-yellow-300 inline-block" aria-hidden="true" />
          Late
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[9px] h-[9px] rounded-[3px] bg-red-100 border border-red-300 inline-block" aria-hidden="true" />
          Absent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-[9px] h-[9px] rounded-[3px] bg-purple-100 border border-purple-300 inline-block" aria-hidden="true" />
          Leave
        </span>
      </div>

      {/* Always-Visible Selected Day Details Card (defaults to Today) */}
      {(() => {
        const leave = getLeaveForDay(activeDay);
        const wfh = getWfhForDay(activeDay);
        const hasSessions = selectedRecords.length > 0;
        const indicator = featuresLogs ? getLogIndicator(activeDay) : null;
        const dayFormatted = formatDate(activeDay, "d MMM yyyy");

        const dayOfWeek = activeDay.getDay();
        const isWeekendDay = dayOfWeek === 0 || (dayOfWeek === 6 && workingDays === 5);

        return (
          <div className="mt-3.5 rounded-[12px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-4 space-y-3">
            <h3 className="text-[14px] font-semibold tracking-[-0.015em]">
              {dayFormatted}
            </h3>

            {leave && (
              <div className="p-3 border border-purple-200/80 bg-purple-50/40 dark:bg-purple-950/20 dark:border-purple-500/30 rounded-[10px] space-y-1 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-purple-700 dark:text-purple-300">
                    {t("my.calendar.statusOnLeave")}
                  </span>
                  <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-100 border-none rounded-full text-[11px]">
                    {leave.leave_types?.name || t("my.calendar.leaveFallback")}
                  </Badge>
                </div>
                {leave.hours ? (
                  <p className="text-[12px] text-purple-600 dark:text-purple-300">
                    <strong>{t("my.calendar.hoursTaken")}</strong>{" "}
                    {t("my.calendar.hourlyLeaveUnits", { hours: toArabicDigits(leave.hours) })}
                  </p>
                ) : (
                  <p className="text-[12px] text-purple-600 dark:text-purple-300">
                    {t("my.calendar.fullDayLeave")}
                  </p>
                )}
                {leave.reason && (
                  <p className="text-[12px] text-purple-700 dark:text-purple-300 italic">
                    " {leave.reason} "
                  </p>
                )}
              </div>
            )}

            {wfh && !hasSessions && (
              <div className="p-3 border border-indigo-200/80 bg-indigo-50/40 dark:bg-indigo-950/20 dark:border-indigo-500/30 rounded-[10px] space-y-1 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                    {t("my.calendar.statusApprovedWfh")}
                  </span>
                  <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100 border-none rounded-full text-[11px]">
                    {t("my.calendar.remoteWork")}
                  </Badge>
                </div>
                {wfh.reason && (
                  <p className="text-[12px] text-indigo-600 dark:text-indigo-300 italic mt-1">
                    " {wfh.reason} "
                  </p>
                )}
              </div>
            )}

            {hasSessions ? (
              <div className="space-y-2.5">
                {selectedRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 p-3 space-y-2"
                  >
                    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-start">
                      <div>
                        <dt className="text-[11px] text-[#66666d] dark:text-muted-foreground">
                          {t("my.calendar.clockInLabel").replace(/:$/, "")}
                        </dt>
                        <dd className="text-[12.5px] font-semibold text-[#17171a] dark:text-foreground tabular-nums mt-0.5">
                          {toArabicDigits(formatPKTTime(rec.clock_in!))}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#66666d] dark:text-muted-foreground">
                          {t("my.calendar.clockOutLabel").replace(/:$/, "")}
                        </dt>
                        <dd className="text-[12.5px] font-semibold text-[#17171a] dark:text-foreground tabular-nums mt-0.5">
                          {rec.clock_out ? toArabicDigits(formatPKTTime(rec.clock_out)) : t("my.calendar.active")}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#66666d] dark:text-muted-foreground">
                          {t("my.duration").replace(/:$/, "")}
                        </dt>
                        <dd className="text-[12.5px] font-semibold text-[#17171a] dark:text-foreground tabular-nums mt-0.5" dir="ltr">
                          {rec.clock_in
                            ? formatDuration(
                                Math.floor(
                                  ((rec.clock_out ? new Date(rec.clock_out) : new Date()).getTime() -
                                    new Date(rec.clock_in).getTime()) /
                                    1000
                                )
                              )
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#66666d] dark:text-muted-foreground">
                          {t("my.workModeLabel")}
                        </dt>
                        <dd className="text-[12.5px] font-semibold text-[#17171a] dark:text-foreground capitalize mt-0.5">
                          {localizeMode(rec.work_mode)}
                        </dd>
                      </div>
                    </dl>

                    {rec.is_late && (
                      <p className="text-[12px] text-amber-600 font-medium flex items-center gap-1 pt-0.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {t("my.calendar.lateBy", {
                          lateness: toArabicDigits(formatLateness(rec.minutes_late ?? 0)),
                        })}
                      </p>
                    )}

                    {rec.notes && (
                      <p className="text-[12px] text-[#66666d] dark:text-muted-foreground">
                        <strong className="font-medium text-[#17171a] dark:text-foreground">
                          {t("my.calendar.notesLabel")}
                        </strong>{" "}
                        {rec.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : !leave && !wfh ? (
              <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground">
                {featuresLeave
                  ? t("my.calendar.noSessionsWithLeave", { date: dayFormatted })
                  : t("my.calendar.noSessions", { date: dayFormatted })}
              </p>
            ) : null}

            {featuresLogs && (
              <div className="pt-2.5 border-t border-[#ebebeb] dark:border-border flex items-center justify-between gap-2 text-[12.5px]">
                <span className="font-medium text-[#17171a] dark:text-foreground">
                  {t("my.calendar.dailyLogStatus")}
                </span>
                {isWeekendDay ? (
                  <PortalStatusBadge tone="neutral">
                    {t("my.calendar.weekendNoLog")}
                  </PortalStatusBadge>
                ) : indicator ? (
                  <PortalStatusBadge tone={getLogBadgeTone(indicator.color)}>
                    {indicator.label.split(" — ")[0]}
                  </PortalStatusBadge>
                ) : (
                  <PortalStatusBadge tone="neutral">No logs</PortalStatusBadge>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </section>
  );
}
