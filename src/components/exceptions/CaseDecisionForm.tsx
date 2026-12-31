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
import { fromZonedInput, textToHtml, toZonedInput } from "@/components/exceptions/exceptionUtils";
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
  const [evidence, setEvidence] = useState("");
  const [hours, setHours] = useState(c.captured_seconds / 3600);
  const [saving, setSaving] = useState(false);
  const retryKey = useRef<string | null>(null);
  const timeZone = detail.attendance?.iana_timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [clockIn, setClockIn] = useState(toZonedInput(detail.attendance?.clock_in, timeZone));
  const [clockOut, setClockOut] = useState(toZonedInput(detail.attendance?.clock_out, timeZone));
  // A recorded timer is shortened by choosing which part of it to accept
  const timer = makesNewLog ? detail.timer : null;
  const [from, setFrom] = useState(toZonedInput(timer?.started_at, timeZone));
  const [to, setTo] = useState(toZonedInput(timer?.effective_end_at || timer?.ended_at, timeZone));

  const accepts = decision === "CONFIRM" || decision === "REDUCE";
  const lessSeconds = !timer
    ? Math.round(hours * 3600)
    : from && to
    ? (Date.parse(fromZonedInput(to, timeZone)) - Date.parse(fromZonedInput(from, timeZone))) / 1000
    : 0;
  const acceptedSeconds = decision === "REDUCE" ? lessSeconds : c.captured_seconds;
  const day = isAttendance ? null : detail.day;
  const before = day ? day.credited_seconds + day.current_seconds : 0;
  const after = day && accepts ? day.credited_seconds + Math.max(0, acceptedSeconds) : before;
  const problem =
    !reason.trim()
      ? t("exceptions.needReason", { defaultValue: "Give a reason." })
      : !evidence.trim()
      ? t("exceptions.needEvidence", { defaultValue: "Add a link or proof." })
      : decision === "REDUCE" && (lessSeconds < 60 || lessSeconds >= c.captured_seconds)
      ? t("exceptions.needLess", { defaultValue: "Enter less time than was recorded." })
      : day && accepts && after > day.attendance_seconds
      ? t("exceptions.overAttendance", { defaultValue: "This is more than the attendance for that day." })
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
            reason: reason.trim(),
            evidence: evidence.trim(),
            accepted_seconds: decision === "REDUCE" && !timer ? lessSeconds : undefined,
            accepted_start: decision === "REDUCE" && timer ? fromZonedInput(from, timeZone) : undefined,
            accepted_end: decision === "REDUCE" && timer ? fromZonedInput(to, timeZone) : undefined,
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
              <Label htmlFor="case-in">{t("exceptions.clockIn", { defaultValue: "Clock in" })} ({timeZone})</Label>
              <Input id="case-in" type="datetime-local" step={1} value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="case-out">{t("exceptions.clockOut", { defaultValue: "Clock out" })} ({timeZone})</Label>
              <Input id="case-out" type="datetime-local" step={1} value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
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
                    clock_in: fromZonedInput(clockIn, timeZone),
                    clock_out: fromZonedInput(clockOut, timeZone),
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
          {timer ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="case-from">{t("exceptions.from", { defaultValue: "From" })} ({timeZone})</Label>
                <Input id="case-from" type="datetime-local" step={1} value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="case-to">{t("exceptions.to", { defaultValue: "To" })} ({timeZone})</Label>
                <Input id="case-to" type="datetime-local" step={1} value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          ) : (
            <DurationInput value={hours} onChange={setHours} />
          )}
        </div>
      )}
      {day && (
        <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-3 text-sm">
          {[
            [t("exceptions.dayBefore", { defaultValue: "Logged now" }), before],
            [t("exceptions.dayAfter", { defaultValue: "After this decision" }), after],
            [t("exceptions.dayAttendance", { defaultValue: "Attendance" }), day.attendance_seconds],
          ].map(([label, secs]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-medium">{formatExactSecondsHuman(Number(secs))}</dd>
            </div>
          ))}
        </dl>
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
          {t("exceptions.reason", { defaultValue: "Reason (the employee sees this)" })}
        </Label>
        <Textarea id="case-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="case-proof">{t("exceptions.decisionEvidence", { defaultValue: "Link or proof (required)" })}</Label>
        <Input id="case-proof" maxLength={2000} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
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
