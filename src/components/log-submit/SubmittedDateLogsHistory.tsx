import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { History } from "lucide-react";
import { parseISO } from "date-fns";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { isLogSubmissionLate, useWorkSettings } from "@/hooks/useWorkSettings";
import { formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";

export interface SubmittedDateLogsHistoryProps {
  dateLogs: any[];
  selectedDate: string;
  resolvedShiftEnd: string | null;
}

export function SubmittedDateLogsHistory({
  dateLogs,
  selectedDate,
  resolvedShiftEnd,
}: SubmittedDateLogsHistoryProps) {
  const { t } = useTranslation("logs");
  const { language } = useLanguage();
  const { timezone: policyTz } = useWorkSettings();
  if (dateLogs.length === 0) return null;

  const tCategory = (c: string) => t(`categories.${c}`, { defaultValue: c });

  return (
    <div className="space-y-4 pt-4">
      <div className="flex items-center gap-2 px-1">
        <History className="h-5 w-5 text-muted-foreground" />
        <h2 className="text-lg font-semibold text-muted-foreground">
          {t("submit.history.title", { date: formatDate(parseISO(selectedDate), "MMM d") })}
        </h2>
      </div>

      <div className="grid gap-3 opacity-75">
        {dateLogs.map((log: any) => (
          <Card
            key={log.id}
            className={`p-4 border-none shadow-none ${log.is_overtime ? "bg-purple-50 border-s-4 border-purple-400" : "bg-muted"
              }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap gap-2 items-center">
                  <Badge variant="secondary" className="text-sm tracking-tighter bg-primary">
                    {log.projects ? getLocalizedText(log.projects.name, log.projects.translations, "name", language) : "—"}
                  </Badge>
                  <Badge variant="secondary" className="text-sm tracking-tighter bg-primary">
                    {tCategory(log.category)}
                  </Badge>
                  <span className="text-sm font-medium">{formatHours(log.hours)}</span>
                  {log.is_overtime && (
                    <Badge className="bg-purple-100 text-purple-700 text-[10px]">
                      {t("submit.history.overtime")}
                    </Badge>
                  )}
                  {log.submitted_at &&
                    isLogSubmissionLate(log.submitted_at, resolvedShiftEnd, log.log_date) && (
                      <Badge className="bg-yellow-100 text-yellow-800 text-[10px]">
                        {t("submit.history.late")}
                      </Badge>
                    )}
                </div>
                <RichTextDisplay
                  content={getLocalizedText(log.description, log.translations, "description", language)}
                  className="text-sm text-black"
                />
              </div>

              <div className="flex flex-col items-end gap-1">
                <span className="text-[12px] text-muted-foreground font-mono">
                  {log.submitted_at ? toArabicDigits(formatTimeInZone12h(log.submitted_at, policyTz)) : "—"}
                </span>
                <Badge variant="secondary" className="text-[12px] bg-primary">
                  {t("submit.history.submitted")}
                </Badge>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
