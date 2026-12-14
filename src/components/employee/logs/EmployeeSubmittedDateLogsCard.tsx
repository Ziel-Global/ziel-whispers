import React from "react";
import { useTranslation } from "react-i18next";
import { parseISO } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";
import { formatPKTTime, isLogSubmissionLate } from "@/hooks/useWorkSettings";

export interface EmployeeSubmittedDateLogsCardProps {
  dateLogs: any[];
  selectedDate: string;
  resolvedShiftEnd: string | null;
}

export function EmployeeSubmittedDateLogsCard({
  dateLogs,
  selectedDate,
  resolvedShiftEnd,
}: EmployeeSubmittedDateLogsCardProps) {
  const { t } = useTranslation("logs");
  if (dateLogs.length === 0) return null;

  const tCategory = (c: string) => t(`categories.${c}`, { defaultValue: c.replace(/_/g, " ") });
  const totalHours = dateLogs.reduce((sum, l) => sum + Number(l.hours || 0), 0);

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.018em]">
            {t("submit.history.title", {
              date: formatDate(parseISO(selectedDate), "d MMM"),
            })}
          </h2>
          <p className="text-[12px] text-[#66666d] dark:text-muted-foreground mt-0.5 tabular-nums">
            {dateLogs.length} {dateLogs.length === 1 ? "entry" : "entries"} · {formatHours(totalHours)} total
          </p>
        </div>

        <PortalStatusBadge tone="positive">{t("submit.history.submitted")}</PortalStatusBadge>
      </div>

      <div className="space-y-2.5">
        {dateLogs.map((log: any) => {
          const isLate =
            log.submitted_at &&
            isLogSubmissionLate(log.submitted_at, resolvedShiftEnd, log.log_date);

          return (
            <div
              key={log.id}
              className={`rounded-[11px] border p-4 space-y-2 ${
                log.is_overtime
                  ? "border-purple-200 bg-purple-50/40 dark:border-purple-500/30 dark:bg-purple-950/20"
                  : "border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                    {log.projects?.name || "—"}
                  </span>
                  <span className="text-[12px] text-[#66666d] dark:text-muted-foreground">
                    · {tCategory(log.category)}
                  </span>
                  <Badge
                    variant="outline"
                    className="bg-white dark:bg-card border-[#ebebeb] dark:border-border text-[11.5px] font-semibold tabular-nums"
                  >
                    {formatHours(log.hours)}
                  </Badge>
                  {log.is_overtime && (
                    <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-100 border-none text-[10.5px]">
                      {t("submit.history.overtime")}
                    </Badge>
                  )}
                  {isLate && (
                    <PortalStatusBadge tone="pending">{t("submit.history.late")}</PortalStatusBadge>
                  )}
                </div>

                {log.submitted_at && (
                  <span className="text-[11.5px] text-[#66666d] dark:text-muted-foreground tabular-nums">
                    {toArabicDigits(formatPKTTime(log.submitted_at))}
                  </span>
                )}
              </div>

              {log.description && (
                <RichTextDisplay
                  content={log.description}
                  className="text-[13px] text-[#17171a] dark:text-foreground leading-[1.55]"
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
