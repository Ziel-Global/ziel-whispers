import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Info, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { attendanceApi } from "@/lib/api/attendance";
import { createOperationKey } from "@/lib/api/sessionContracts";
import { translateError } from "@/lib/errorTranslator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDateTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";

export interface AttendanceCorrectionDrawerProps {
  record: any | null;
  onClose: () => void;
}

function FieldTip({ label, tip, required }: { label: string; tip: string; required?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-xs font-medium text-foreground">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground rounded-full"
            aria-label={`Info: ${label}`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="z-[100] max-w-[260px] text-xs leading-relaxed">
          {tip}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Convert an ISO UTC timestamp to YYYY-MM-DDTHH:mm formatted in the given IANA timezone. */
function isoToLocalDateTimeInput(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  } catch {
    return "";
  }
}

/** Convert a YYYY-MM-DDTHH:mm wall-clock string in the given IANA timezone into a UTC ISO string. */
function localDateTimeInputToUtcIso(localStr: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localStr.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  // Start with UTC guess of the same wall-clock fields, then iteratively adjust using Intl offset
  let guessMs = Date.UTC(y, mo - 1, d, h, mi, 0);
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guessMs));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const renderedUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), 0);
    const targetWall = Date.UTC(y, mo - 1, d, h, mi, 0);
    const diff = targetWall - renderedUtc;
    if (diff === 0) break;
    guessMs += diff;
  }
  return new Date(guessMs).toISOString();
}

export function AttendanceCorrectionDrawer({ record, onClose }: AttendanceCorrectionDrawerProps) {
  const queryClient = useQueryClient();
  const tz = record?.iana_timezone || "Asia/Karachi";

  const [clockInLocal, setClockInLocal] = useState("");
  const [clockOutLocal, setClockOutLocal] = useState("");
  const [workMode, setWorkMode] = useState("onsite");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    if (!record) return;
    setClockInLocal(isoToLocalDateTimeInput(record.clock_in, record.iana_timezone || "Asia/Karachi"));
    setClockOutLocal(
      isoToLocalDateTimeInput(
        record.effective_end_at || record.clock_out,
        record.iana_timezone || "Asia/Karachi"
      )
    );
    setWorkMode(record.work_mode || "onsite");
    setReason("");
    setEvidence(record.correction_evidence || "");
    setNotes(record.notes || "");
    setInlineError(null);
  }, [record]);

  const handleSave = async () => {
    if (!record) return;
    if (reason.trim().length < 5) {
      setInlineError("A correction reason (at least 5 characters) is required.");
      return;
    }

    const newClockInIso = localDateTimeInputToUtcIso(clockInLocal, tz);
    if (!newClockInIso) {
      setInlineError("Please enter a valid clock-in date and time.");
      return;
    }

    const newClockOutIso = clockOutLocal.trim()
      ? localDateTimeInputToUtcIso(clockOutLocal, tz)
      : null;

    if (clockOutLocal.trim() && !newClockOutIso) {
      setInlineError("Please enter a valid clock-out date and time.");
      return;
    }

    if (newClockOutIso && Date.parse(newClockOutIso) <= Date.parse(newClockInIso)) {
      setInlineError("Corrected clock-out must be strictly after clock-in (for overnight shifts, select the next day).");
      return;
    }

    setSaving(true);
    setInlineError(null);
    try {
      await attendanceApi.updateAdminRecord(
        record.id,
        {
          clock_in: newClockInIso,
          clock_out: newClockOutIso,
          work_mode: workMode,
          notes: notes.trim() || null,
          reason: reason.trim(),
          evidence: evidence.trim() || null,
          expected_version: record.version ?? undefined,
          employee_label: record.users?.full_name || record.user_id,
          date: record.date,
        },
        createOperationKey("admin_correct_attendance")
      );
      toast.success("Attendance record corrected and logged to the audit trail.");
      queryClient.invalidateQueries({ queryKey: ["admin-attendance"] });
      queryClient.invalidateQueries({ queryKey: ["admin-attendance-detail", record.id] });
      onClose();
    } catch (err: any) {
      setInlineError(translateError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={Boolean(record)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[min(540px,95vw)] sm:max-w-[540px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
      >
        <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
          <SheetTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-[#EB5A1E]" />
            Audited Attendance Correction
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            Adjust clock-in/out times for <strong>{record?.users?.full_name || "Employee"}</strong>.
            Original recorded timestamps are permanently preserved and overlap rules are revalidated.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-xs">
          {record && (
            <>
              {/* Preserved Originals Read-Only Summary */}
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 grid grid-cols-2 gap-3">
                <div>
                  <div className="text-muted-foreground">Original Recorded Clock-In</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(record.original_clock_in || record.clock_in, tz)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Original Recorded Clock-Out</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {record.original_clock_out || record.effective_end_at || record.clock_out
                      ? formatDateTimeInZone12h(
                          record.original_clock_out || record.effective_end_at || record.clock_out,
                          tz
                        )
                      : "Still open"}
                  </div>
                </div>
                <div className="col-span-2 text-[11px] text-muted-foreground">
                  Session time zone: <strong>{tz}</strong> (times below are interpreted in this time zone).
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <FieldTip
                    label="Clock-In"
                    required
                    tip="Exact corrected start date and time in the session's reporting time zone."
                  />
                  <Input
                    type="datetime-local"
                    value={clockInLocal}
                    onChange={(e) => setClockInLocal(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <FieldTip
                    label="Clock-Out (optional)"
                    tip="Leave blank to keep an active session open, or choose a date/time after clock-in (supports overnight next-day clock-outs)."
                  />
                  <Input
                    type="datetime-local"
                    value={clockOutLocal}
                    onChange={(e) => setClockOutLocal(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <FieldTip
                  label="Work Mode"
                  tip="Specify whether this attendance block was worked on-site or remotely."
                />
                <Select value={workMode} onValueChange={setWorkMode}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="onsite">On-site</SelectItem>
                    <SelectItem value="remote">Remote</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <FieldTip
                  label="Correction Reason"
                  required
                  tip="Mandatory explanation recorded in the immutable audit log and shown to the employee (minimum 5 characters)."
                />
                <Textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Verified office badge entry at 9:05 AM; employee forgot to click Clock In."
                  rows={2}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <FieldTip
                  label="Supporting Evidence / Reference (optional)"
                  tip="Optional ticket number, HR approval reference, or building access log ID."
                />
                <Input
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                  placeholder="e.g. Badge log #2026-1230 / HR-Email"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <FieldTip
                  label="Session Notes (optional)"
                  tip="Optional note displayed alongside this attendance block."
                />
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional session note"
                  rows={2}
                  className="text-xs"
                />
              </div>

              {inlineError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{inlineError}</span>
                </div>
              )}
            </>
          )}
        </div>

        <SheetFooter className="px-6 py-3.5 border-t border-border bg-background shrink-0 flex flex-row justify-end gap-2">
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {saving ? "Saving…" : "Save Correction"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
