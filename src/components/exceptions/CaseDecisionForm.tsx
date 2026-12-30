import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DurationInput } from "@/components/ui/duration-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useLogCategories } from "@/components/log-submit/QuickLogHost";
import { fromPktInput, textToHtml, toPktInput } from "@/components/exceptions/exceptionUtils";
import { reconciliationApi, type CaseDecision, type CaseDetail } from "@/lib/api/reconciliation";
import { createOperationKey, formatExactSecondsHuman, getErrorGuidance } from "@/lib/api/sessionContracts";

/** The reviewer's part of the drawer: approve, approve less, reject, or pass to an admin. */
export function CaseDecisionForm({
  detail,
  isAdmin,
  onDone,
  onStale,
}: {
  detail: CaseDetail;
  isAdmin: boolean;
  onDone: () => void;
  onStale: () => void;
}) {
  const { t } = useTranslation("common");
  const c = detail.case;
  const isAttendance = c.exception_type === "ATTENDANCE_DISCREPANCY";
  const makesNewLog = !isAttendance && c.exception_type !== "SUBMITTED_LOG_CORRECTION";
  const categories = useLogCategories(makesNewLog);

  const [decision, setDecision] = useState<CaseDecision>("CONFIRM");
  const [reason, setReason] = useState("");
  const [category, setCategory] = useState("");
  const [summary, setSummary] = useState(c.employee_explanation ?? "");
  const [hours, setHours] = useState(c.captured_seconds / 3600);
  const [saving, setSaving] = useState(false);
  const retryKey = useRef<string | null>(null);
  const [clockIn, setClockIn] = useState(toPktInput(detail.attendance?.clock_in));
  const [clockOut, setClockOut] = useState(toPktInput(detail.attendance?.clock_out));

  const accepts = decision === "CONFIRM" || decision === "REDUCE";
  const seconds = Math.round(hours * 3600);
  const problem =
    decision !== "CONFIRM" && !reason.trim()
      ? t("exceptions.needReason", { defaultValue: "Give a reason." })
      : decision === "REDUCE" && (seconds < 60 || seconds >= c.captured_seconds)
      ? t("exceptions.needLess", { defaultValue: "Enter less time than was recorded." })
      : accepts && makesNewLog && !category
      ? t("exceptions.needCategory", { defaultValue: "Choose a category." })
      : accepts && makesNewLog && summary.trim().length < 10
      ? t("exceptions.needSummary", { defaultValue: "Describe the work in at least 10 characters." })
      : null;

  const run = async (action: () => Promise<unknown>, done: string, after: () => void) => {
    setSaving(true);
    try {
      await action();
      retryKey.current = null;
      toast.success(done);
      after();
    } catch (err: any) {
      if (err?.code) retryKey.current = null; // the server answered, so the next try is a new one
      toast.error(getErrorGuidance(err?.code, err?.message).message);
      if (err?.code === "STALE_STATE") onStale();
    } finally {
      setSaving(false);
    }
  };

  const decide = () =>
    run(
      () => {
        retryKey.current ??= createOperationKey("decide_case");
        return reconciliationApi.decide(
          c.id,
          {
            decision,
            version: c.version,
            reason: reason.trim() || undefined,
            accepted_seconds: decision === "REDUCE" ? seconds : undefined,
            category: accepts && makesNewLog ? category : undefined,
            summary: accepts && makesNewLog ? textToHtml(summary) : undefined,
          },
          retryKey.current
        );
      },
      t("exceptions.decisionSaved", { defaultValue: "Decision saved" }),
      onDone
    );

  const options: Array<{ k: CaseDecision; l: string }> = [
    { k: "CONFIRM", l: t("exceptions.approve", { defaultValue: "Approve" }) },
    ...(isAttendance ? [] : [{ k: "REDUCE" as const, l: t("exceptions.approveLess", { defaultValue: "Approve less" }) }]),
    { k: "REJECT", l: t("exceptions.reject", { defaultValue: "Reject" }) },
    { k: "ESCALATE", l: t("exceptions.escalate", { defaultValue: "Pass to admin" }) },
  ];

  return (
    <div className="space-y-4 border-t pt-4">
      {isAttendance && isAdmin && detail.attendance && (
        <div className="space-y-3 rounded-lg border p-3">
          <h3 className="text-sm font-semibold">{t("exceptions.fixAttendance", { defaultValue: "1. Correct the times" })}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="case-in">{t("exceptions.clockIn", { defaultValue: "Clock in" })}</Label>
              <Input id="case-in" type="datetime-local" value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="case-out">{t("exceptions.clockOut", { defaultValue: "Clock out" })}</Label>
              <Input id="case-out" type="datetime-local" value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving || !clockIn || !clockOut || clockOut <= clockIn}
            onClick={() =>
              void run(
                () =>
                  reconciliationApi.correctAttendance(detail.attendance!.id, {
                    clock_in: fromPktInput(clockIn),
                    clock_out: fromPktInput(clockOut),
                    reason: c.employee_explanation || CASE_REASON,
                    version: detail.attendance!.version,
                  }),
                t("exceptions.attendanceSaved", { defaultValue: "Attendance corrected. Now approve the request." }),
                onStale
              )
            }
          >
            {t("exceptions.saveTimes", { defaultValue: "Save times" })}
          </Button>
        </div>
      )}
      {isAttendance && !isAdmin && (
        <p className="text-xs text-muted-foreground">
          {t("exceptions.attendanceAdminOnly", {
            defaultValue: "Only an admin can change attendance times. Pass this to an admin if the times are wrong.",
          })}
        </p>
      )}

      <div role="radiogroup" aria-label={t("exceptions.decision", { defaultValue: "Decision" })} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map((o) => (
          <button
            key={o.k}
            type="button"
            role="radio"
            aria-checked={decision === o.k}
            onClick={() => setDecision(o.k)}
            className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
              decision === o.k ? "border-primary text-primary ring-1 ring-primary" : "hover:bg-muted"
            }`}
          >
            {o.l}
          </button>
        ))}
      </div>

      {decision === "REDUCE" && (
        <div className="space-y-1.5">
          <Label>
            {t("exceptions.acceptedTime", {
              time: formatExactSecondsHuman(c.captured_seconds),
              defaultValue: `Accepted time (recorded: ${formatExactSecondsHuman(c.captured_seconds)})`,
            })}
          </Label>
          <DurationInput value={hours} onChange={setHours} />
        </div>
      )}
      {accepts && makesNewLog && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="case-category">{t("quickLog.category", { defaultValue: "Category" })}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="case-category">
                <SelectValue placeholder={t("quickLog.categoryPlaceholder", { defaultValue: "Choose a category" })} />
              </SelectTrigger>
              <SelectContent>
                {categories.map((x) => (
                  <SelectItem key={x.code} value={x.code}>
                    {x.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="case-summary">{t("exceptions.summary", { defaultValue: "Log description" })}</Label>
            <Textarea id="case-summary" rows={3} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </div>
        </>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="case-reason">
          {decision === "CONFIRM"
            ? t("exceptions.noteOptional", { defaultValue: "Note (optional)" })
            : t("exceptions.reason", { defaultValue: "Reason (the employee sees this)" })}
        </Label>
        <Textarea id="case-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && <span className="text-xs text-muted-foreground">{problem}</span>}
        <Button type="button" disabled={saving || Boolean(problem)} onClick={() => void decide()} className="gap-2">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("exceptions.saveDecision", { defaultValue: "Save decision" })}
        </Button>
      </div>
    </div>
  );
}

const CASE_REASON = "Corrected after an attendance request";
