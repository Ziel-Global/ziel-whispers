import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLateDeductionSummary, fmtMinutes, waiveReasonLabel } from "@/lib/lateDeductions";

/** My Leave: lateness progress toward the next deducted day + history. Hidden until the feature is used. */
export function LateDeductionCard({ leaveYear }: { leaveYear: number }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: s } = useQuery({
    queryKey: ["late-deduction-summary", leaveYear],
    queryFn: () => getLateDeductionSummary(undefined, leaveYear),
    retry: false,
  });

  if (!s || (!s.settings.enabled && s.deductions.length === 0)) return null;

  const day = s.day_length_minutes || 1;
  const pct = Math.min(100, Math.round((s.carry_minutes / day) * 100));
  const warn = s.settings.enabled && pct >= 80;
  const counted = s.history.filter((h) => h.counted);

  return (
    <Card className="p-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Late Arrivals</p>
          {counted.length > 0 && (
            <button type="button" onClick={() => setHistoryOpen(true)} className="text-xs text-primary hover:underline">
              View history
            </button>
          )}
        </div>
        <div className="flex items-baseline gap-2 mt-1">
          <span className={`text-2xl font-bold ${warn ? "text-destructive" : "text-foreground"}`}>{s.carry_minutes}</span>
          <span className="text-sm text-muted-foreground">/ {day} min toward next leave day</span>
        </div>
        <Progress value={pct} className="h-2 mt-2" />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mt-2">
          <span>Waived: {fmtMinutes(s.waived_minutes)}</span>
          <span>Days deducted: {s.days_deducted}</span>
          {s.days_restored > 0 && <span>Restored: {s.days_restored}</span>}
        </div>
        {warn && (
          <p className="text-xs text-destructive mt-2 font-medium">
            You are at {pct}% of a working day in late minutes. One more late arrival may deduct a leave day.
          </p>
        )}
        {!s.settings.enabled && (
          <p className="text-xs text-muted-foreground mt-2">Late deductions are currently turned off.</p>
        )}
      </div>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Late Arrival History</DialogTitle></DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto divide-y">
            {counted.map((h) => (
              <div key={h.attendance_id} className="py-2 flex items-start justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">{format(new Date(h.date + "T00:00:00"), "EEE, d MMM yyyy")}</p>
                  {h.waived && (
                    <p className="text-xs text-muted-foreground">
                      Waived by {h.waived_by || "—"}: {waiveReasonLabel(h.waiver_reason)}
                      {h.waiver_note ? ` — ${h.waiver_note}` : ""}
                    </p>
                  )}
                </div>
                <span className={h.waived ? "line-through text-muted-foreground" : ""}>{h.minutes_late} min</span>
              </div>
            ))}
            {s.deductions.map((d) => (
              <div key={d.id} className="py-2 flex items-start justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">
                    {d.is_uncovered ? "Day not covered (no leave left)" : "1 leave day deducted"}
                    {d.status === "reversed" && " — restored"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(d.deducted_at), "d MMM yyyy")}
                    {d.reversal_reason ? ` · ${d.reversal_reason}` : ""}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">{d.day_length_minutes} min</span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
