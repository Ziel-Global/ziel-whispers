import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLateDeductionSummary, fmtMinutes, waiveReasonLabel } from "@/lib/lateDeductions";
import { formatDate, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";

/** My Leave: lateness progress toward the next deducted day + history. Hidden until the feature is used. */
export function LateDeductionCard({ leaveYear }: { leaveYear: number }) {
  const { t } = useTranslation("leave");
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: s } = useQuery({
    queryKey: ["late-deduction-summary", leaveYear],
    queryFn: () => getLateDeductionSummary(undefined, leaveYear),
    retry: false,
  });
  console.log("==== Testing ======", s);
  if (!s || (!s.settings.enabled && s.deductions.length === 0)) return null;

  const day = s.day_length_minutes || 1;
  const pct = Math.min(100, Math.round((s.carry_minutes / day) * 100));
  const warn = s.settings.enabled && pct >= 80 && pct < 100;
  const counted = s.history.filter((h) => h.counted);

  return (
    <Card className="p-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">{t("lateCard.title")}</p>
          {counted.length > 0 && (
            <button type="button" onClick={() => setHistoryOpen(true)} className="text-xs text-primary hover:underline">
              {t("lateCard.viewHistory")}
            </button>
          )}
        </div>
        <div className="flex items-baseline gap-2 mt-1">
          <span className={`text-2xl font-bold ${warn ? "text-destructive" : "text-foreground"}`}>
            {formatNumber(s.carry_minutes)}
          </span>
          <span className="text-sm text-muted-foreground">
            {t("lateCard.towardNextDay", { day: formatNumber(day) })}
          </span>
        </div>
        <Progress value={pct} className="h-2 mt-2" />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mt-2">
          <span>{t("lateCard.waived", { value: toArabicDigits(fmtMinutes(s.waived_minutes)) })}</span>
          <span>{t("lateCard.daysDeducted", { count: formatNumber(s.days_deducted) })}</span>
          {s.days_restored > 0 && (
            <span>{t("lateCard.restored", { count: formatNumber(s.days_restored) })}</span>
          )}
        </div>
        {warn && (
          <p className="text-xs text-destructive mt-2 font-medium">
            {t("lateCard.warning", { pct: formatPercent(pct) })}
          </p>
        )}
        {!s.settings.enabled && (
          <p className="text-xs text-muted-foreground mt-2">{t("lateCard.turnedOff")}</p>
        )}
      </div>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t("lateCard.historyTitle")}</DialogTitle></DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto divide-y">
            {counted.map((h) => (
              <div key={h.attendance_id} className="py-2 flex items-start justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">{formatDate(new Date(h.date + "T00:00:00"), "EEE, d MMM yyyy")}</p>
                  {h.waived && (
                    <p className="text-xs text-muted-foreground">
                      {t("lateCard.waivedBy", {
                        name: h.waived_by || "—",
                        reason: waiveReasonLabel(h.waiver_reason),
                      })}
                      {h.waiver_note ? ` — ${h.waiver_note}` : ""}
                    </p>
                  )}
                </div>
                <span className={h.waived ? "line-through text-muted-foreground" : ""}>
                  {t("lateCard.minUnit", { count: formatNumber(h.minutes_late) })}
                </span>
              </div>
            ))}
            {s.deductions.map((d) => (
              <div key={d.id} className="py-2 flex items-start justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">
                    {d.is_uncovered ? t("lateCard.dayNotCovered") : t("lateCard.oneDayDeducted")}
                    {d.status === "reversed" && t("lateCard.restoredSuffix")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(new Date(d.deducted_at), "d MMM yyyy")}
                    {d.reversal_reason ? ` · ${d.reversal_reason}` : ""}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {t("lateCard.minUnit", { count: formatNumber(d.day_length_minutes) })}
                </span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
