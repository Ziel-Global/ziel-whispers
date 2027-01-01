import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  Coffee,
  FileText,
  History,
  Info,
  Loader2,
  Pencil,
  PlusCircle,
  ShieldAlert,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import { attendanceApi } from "@/lib/api/attendance";
import { createOperationKey, formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { translateError } from "@/lib/errorTranslator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatSessionEndReason,
  formatTimeInZone12h,
} from "@/components/employee/attendance/attendanceFormatting";

export interface AttendanceSessionDetailDrawerProps {
  attendanceId: string | null;
  onClose: () => void;
  canManage: boolean;
  onOpenCorrection: (record: any) => void;
}

function TipLabel({ label, tip, required }: { label: string; tip: string; required?: boolean }) {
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

export function AttendanceSessionDetailDrawer({
  attendanceId,
  onClose,
  canManage,
  onOpenCorrection,
}: AttendanceSessionDetailDrawerProps) {
  const { t } = useTranslation("attendance");
  const queryClient = useQueryClient();
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [terminateReason, setTerminateReason] = useState("");
  const [terminateEvidence, setTerminateEvidence] = useState("");
  const [terminating, setTerminating] = useState(false);
  const [terminateError, setTerminateError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-attendance-detail", attendanceId],
    queryFn: () => attendanceApi.getAdminSessionDetail(attendanceId!),
    enabled: Boolean(attendanceId),
  });

  const detail = data?.detail ?? null;
  const att = detail?.attendance ?? null;
  const tz = att?.iana_timezone || "Asia/Karachi";
  const statusInfo = att ? formatSessionEndReason(att.closure_reason, att.status) : null;
  const isOpenSession = Boolean(att && (att.status === "ACTIVE" || att.status === "CLOSING"));

  const grossSeconds = (() => {
    if (!att?.clock_in) return 0;
    const endIso = att.effective_end_at || att.clock_out;
    const endMs = endIso ? Date.parse(endIso) : Date.now();
    return Math.max(0, Math.floor((endMs - Date.parse(att.clock_in)) / 1000));
  })();

  const totalBreakSeconds = (detail?.breaks ?? []).reduce((sum, b) => {
    if (!b.start_at) return sum;
    const bEnd = b.end_at ? Date.parse(b.end_at) : Date.now();
    return sum + Math.max(0, Math.floor((bEnd - Date.parse(b.start_at)) / 1000));
  }, 0);

  const netSeconds = Math.max(0, grossSeconds - totalBreakSeconds);

  const handleTerminate = async () => {
    if (!att) return;
    if (terminateReason.trim().length < 5) {
      setTerminateError("Please provide a reason (at least 5 characters).");
      return;
    }
    setTerminating(true);
    setTerminateError(null);
    try {
      const res = await attendanceApi.terminateAdminSession(
        att.id,
        {
          reason: terminateReason.trim(),
          evidence: terminateEvidence.trim() || null,
        },
        createOperationKey("admin_terminate_attendance")
      );
      toast.success(
        res.missed_count > 0
          ? `Session ended early. ${res.missed_count} pending capture(s) moved to exception review.`
          : "Attendance session ended early."
      );
      setTerminateOpen(false);
      setTerminateReason("");
      setTerminateEvidence("");
      queryClient.invalidateQueries({ queryKey: ["admin-attendance"] });
      queryClient.invalidateQueries({ queryKey: ["admin-attendance-detail", att.id] });
    } catch (err: any) {
      setTerminateError(translateError(err));
    } finally {
      setTerminating(false);
    }
  };

  return (
    <Sheet
      open={Boolean(attendanceId)}
      onOpenChange={(open) => {
        if (!open) {
          setTerminateOpen(false);
          setTerminateError(null);
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[min(640px,95vw)] sm:max-w-[640px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
      >
        <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
          <SheetTitle className="flex items-center gap-2 text-base font-semibold">
            <Clock className="h-4 w-4 text-[#EB5A1E]" />
            Attendance Session Detail
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            Inspect recorded timestamps, self-extensions, breaks, linked task segments, and audit history.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading session details…
            </div>
          ) : error || !att ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-red-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>Failed to load attendance session details.</span>
            </div>
          ) : (
            <>
              {/* Employee & Status Header */}
              <div className="rounded-xl border border-border bg-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-foreground">
                    {att.users?.full_name || "Employee"}
                  </div>
                  <div className="text-muted-foreground">
                    {[att.users?.department, att.work_mode ? (att.work_mode === "remote" ? "Remote" : "On-site") : null, tz]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {statusInfo && (
                    <PortalStatusBadge tone={statusInfo.tone}>{statusInfo.label}</PortalStatusBadge>
                  )}
                  {att.policy_snapshot?.name && (
                    <Badge variant="outline" className="text-[10.5px]">
                      {att.policy_snapshot.name} (v{att.policy_version ?? 1})
                    </Badge>
                  )}
                </div>
              </div>

              {/* Timing & Duration Summary */}
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="text-muted-foreground">Clock-In</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(att.clock_in, tz)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Effective End</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {att.effective_end_at || att.clock_out
                      ? formatDateTimeInZone12h(att.effective_end_at || att.clock_out, tz)
                      : "In progress"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">
                    {t("detail.grossBreaks", { defaultValue: "Gross / Breaks" })}
                  </div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatCompactDuration(grossSeconds)}
                    {totalBreakSeconds > 0 ? ` / ${formatCompactDuration(totalBreakSeconds)}` : " / 0m"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">
                    {t("breakdown.netAttendance", { defaultValue: "Net Attendance" })}
                  </div>
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                    {formatCompactDuration(netSeconds)}
                  </div>
                </div>
                {att.initial_expected_end_at && (
                  <div>
                    <div className="text-muted-foreground">Initial Planned End</div>
                    <div className="font-medium mt-0.5 tabular-nums">
                      {formatTimeInZone12h(att.initial_expected_end_at, tz)}
                    </div>
                  </div>
                )}
                {att.confirmed_end_at && (
                  <div>
                    <div className="text-muted-foreground">Confirmed End</div>
                    <div className="font-medium mt-0.5 tabular-nums">
                      {formatTimeInZone12h(att.confirmed_end_at, tz)}
                    </div>
                  </div>
                )}
                {att.max_end_at && (
                  <div>
                    <div className="text-muted-foreground">Max Safety Cap</div>
                    <div className="font-medium mt-0.5 tabular-nums">
                      {formatTimeInZone12h(att.max_end_at, tz)}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-muted-foreground">Revision</div>
                  <div className="font-medium mt-0.5 tabular-nums">v{att.version ?? 1}</div>
                </div>
              </div>

              {/* Preserved Original Values & Audited Correction Banner */}
              {(att.original_clock_in || att.original_clock_out || att.correction_reason) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-1.5 text-amber-950">
                  <div className="font-semibold flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    Audited Administrative Adjustment (Originals Preserved)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
                    {att.original_clock_in && (
                      <div>
                        Original Clock-In:{" "}
                        <strong className="tabular-nums">
                          {formatDateTimeInZone12h(att.original_clock_in, tz)}
                        </strong>
                      </div>
                    )}
                    {att.original_clock_out && (
                      <div>
                        Original Clock-Out:{" "}
                        <strong className="tabular-nums">
                          {formatDateTimeInZone12h(att.original_clock_out, tz)}
                        </strong>
                      </div>
                    )}
                  </div>
                  {att.correction_reason && (
                    <div className="text-[11.5px]">
                      <strong>Reason:</strong> {att.correction_reason}
                    </div>
                  )}
                  {att.correction_evidence && (
                    <div className="text-[11.5px]">
                      <strong>Reference / Evidence:</strong> {att.correction_evidence}
                    </div>
                  )}
                </div>
              )}

              {/* Inline Early Termination Panel for Open Sessions */}
              {canManage && isOpenSession && (
                <div className="rounded-xl border border-red-200 bg-red-50/50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-red-900">Active session administrative action</div>
                      <div className="text-[11px] text-red-800/85">
                        End this open session early if the employee cannot clock out themselves. Freezes active timers and breaks cleanly.
                      </div>
                    </div>
                    {!terminateOpen && (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => setTerminateOpen(true)}
                        className="h-8 text-xs shrink-0"
                      >
                        End Session Early
                      </Button>
                    )}
                  </div>

                  {terminateOpen && (
                    <div className="space-y-3 pt-2 border-t border-red-200">
                      <div className="space-y-1.5">
                        <TipLabel
                          label="Termination Reason"
                          required
                          tip="Recorded permanently in the audit trail and sent in the notification to the employee (minimum 5 characters)."
                        />
                        <Textarea
                          value={terminateReason}
                          onChange={(e) => setTerminateReason(e.target.value)}
                          placeholder="e.g. Employee reported laptop power failure and requested HR to close shift."
                          rows={2}
                          className="text-xs bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <TipLabel
                          label="Supporting Reference / Evidence (optional)"
                          tip="Optional ticket number, Slack message reference, or email approval ID for audit verification."
                        />
                        <Input
                          value={terminateEvidence}
                          onChange={(e) => setTerminateEvidence(e.target.value)}
                          placeholder="e.g. HR-Ticket #4821"
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                      {terminateError && (
                        <p className="text-xs text-destructive font-medium">{terminateError}</p>
                      )}
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={terminating}
                          onClick={() => setTerminateOpen(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={terminating}
                          onClick={handleTerminate}
                          className="h-8 text-xs gap-1.5"
                        >
                          {terminating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Confirm End Session
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Extension History */}
              <div className="space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-foreground">
                  <PlusCircle className="h-3.5 w-3.5 text-blue-600" />
                  Self-Extensions ({detail?.extensions.length ?? 0})
                </div>
                {!detail?.extensions.length ? (
                  <p className="text-muted-foreground">No extensions recorded for this session.</p>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                    {detail.extensions.map((ext) => (
                      <div key={ext.id} className="px-3 py-2 bg-card flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium tabular-nums">
                            {formatTimeInZone12h(ext.old_confirmed_end_at, tz)} →{" "}
                            <span className="text-blue-700 dark:text-blue-400">
                              {formatTimeInZone12h(ext.new_confirmed_end_at, tz)}
                            </span>
                          </div>
                          {ext.reason && (
                            <div className="text-[11px] text-muted-foreground mt-0.5">{ext.reason}</div>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                          {formatDateTimeInZone12h(ext.created_at, tz)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recorded Breaks */}
              <div className="space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-foreground">
                  <Coffee className="h-3.5 w-3.5 text-sky-600" />
                  {t("detail.recordedBreaksCount", {
                    count: detail?.breaks.length ?? 0,
                    defaultValue: `Recorded Breaks (${detail?.breaks.length ?? 0})`,
                  })}
                </div>
                {!detail?.breaks.length ? (
                  <p className="text-muted-foreground">
                    {t("detail.noBreaks", { defaultValue: "No breaks recorded during this session." })}
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                    {detail.breaks.map((brk) => {
                      const bSecs = Math.max(
                        0,
                        Math.floor(
                          ((brk.end_at ? Date.parse(brk.end_at) : Date.now()) -
                            Date.parse(brk.start_at)) /
                            1000
                        )
                      );
                      return (
                        <div key={brk.id} className="px-3 py-2 bg-card flex items-center justify-between gap-2">
                          <div className="tabular-nums">
                            <strong>{formatTimeInZone12h(brk.start_at, tz)}</strong> –{" "}
                            <strong>{brk.end_at ? formatTimeInZone12h(brk.end_at, tz) : "Active"}</strong>
                            {brk.closure_reason && (
                              <span className="text-muted-foreground"> · {brk.closure_reason.toLowerCase().replace(/_/g, " ")}</span>
                            )}
                          </div>
                          <span className="font-semibold tabular-nums">{formatCompactDuration(bSecs)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Linked Task Segments & Obligations */}
              <div className="space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-foreground">
                  <Timer className="h-3.5 w-3.5 text-primary" />
                  Linked Task Segments ({detail?.timerSegments.length ?? 0})
                </div>
                {!detail?.timerSegments.length ? (
                  <p className="text-muted-foreground">No task timer segments linked to this session.</p>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                    {detail.timerSegments.map((seg) => (
                      <div key={seg.id} className="px-3 py-2 bg-card flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {seg.tasks?.title || "Task Segment"}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {seg.projects?.name ? `${seg.projects.name} · ` : ""}
                            {formatTimeInZone12h(seg.started_at, tz)}
                            {seg.effective_end_at || seg.ended_at
                              ? ` – ${formatTimeInZone12h(seg.effective_end_at || seg.ended_at, tz)}`
                              : " (running)"}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {seg.status}
                          </Badge>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatExactSecondsClock(seg.accumulated_seconds)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Linked Work Logs */}
              {Boolean(detail?.linkedLogs.length) && (
                <div className="space-y-2">
                  <div className="font-semibold flex items-center gap-1.5 text-foreground">
                    <FileText className="h-3.5 w-3.5 text-emerald-600" />
                    Linked Work Logs ({detail!.linkedLogs.length})
                  </div>
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                    {detail!.linkedLogs.map((l) => (
                      <div key={l.id} className="px-3 py-2 bg-card flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {l.projects?.name || "Project"}
                            {l.tasks?.title ? ` · ${l.tasks.title}` : ""} · {l.category}
                          </div>
                          {l.description && (
                            <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {l.description}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="secondary" className="text-[10px] capitalize">
                            {l.status}
                          </Badge>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatExactSecondsClock(
                              l.exact_seconds ?? Math.round((l.hours || 0) * 3600)
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Audit Timeline */}
              <div className="space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-foreground">
                  <History className="h-3.5 w-3.5 text-muted-foreground" />
                  Audit Timeline ({detail?.auditTrail.length ?? 0})
                </div>
                {!detail?.auditTrail.length ? (
                  <p className="text-muted-foreground">No audit entries recorded yet.</p>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                    {detail.auditTrail.map((ev) => (
                      <div key={ev.id} className="px-3 py-2 bg-card space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">{ev.action}</span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formatDateTimeInZone12h(ev.created_at, tz)}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {ev.actor?.full_name ? `By ${ev.actor.full_name}` : "System"}
                          {ev.reason ? ` · ${ev.reason}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <SheetFooter className="px-6 py-3.5 border-t border-border bg-background shrink-0 flex flex-row justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {canManage && att && (
            <Button
              type="button"
              onClick={() => {
                onClose();
                onOpenCorrection(att);
              }}
              className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
            >
              <Pencil className="h-3.5 w-3.5" />
              Correct Attendance
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
