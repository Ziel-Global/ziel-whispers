import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coffee,
  FileText,
  Loader2,
  LogOut,
  Pause,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import { useWorkSession, type ClockOutFlowOptions } from "@/contexts/WorkSessionContext";
import { attendanceApi, type ClockOutPreviewDto } from "@/lib/api/attendance";
import { ApiError } from "@/lib/api/client";
import { formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatTimeInZone12h,
} from "./attendanceFormatting";

/**
 * Global right-side drawer for the two-stage Clock-Out & Wrap-Up Grace Window flow.
 * Handles running timers (Pause vs Stop), active breaks, pending log recovery,
 * draft submission summary, and the secondary destructive "Close with missed log" path.
 */
export function ClockOutFlowDrawer() {
  const queryClient = useQueryClient();
  const {
    state,
    isOffline,
    closingCountdownSeconds,
    inFlightCommands,
    runIdempotentCommand,
    refreshState,
    openQuickLog,
    registerClockOutHandler,
  } = useWorkSession();

  const [open, setOpen] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<ClockOutPreviewDto | null>(null);
  const [timerAction, setTimerAction] = useState<"PAUSE" | "STOP">("PAUSE");
  const [submitDrafts, setSubmitDrafts] = useState(false);
  const [missedConfirmStep, setMissedConfirmStep] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const loadPreview = useCallback(async (attendanceId?: string) => {
    setLoadingPreview(true);
    setInlineError(null);
    try {
      const res = await attendanceApi.previewClockOut(attendanceId);
      setPreview(res.preview);
      setSubmitDrafts((prev) => prev || Boolean(res.preview.auto_submit_valid_drafts));
    } catch (err: any) {
      setInlineError(err?.message || "Unable to load clock-out summary.");
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    registerClockOutHandler((options?: ClockOutFlowOptions) => {
      setTimerAction("PAUSE");
      setSubmitDrafts(Boolean(options?.submitFirst));
      setMissedConfirmStep(false);
      setInlineError(null);
      setOpen(true);
      void loadPreview(state?.attendance?.id);
    });
    return () => registerClockOutHandler(null);
  }, [registerClockOutHandler, loadPreview, state?.attendance?.id]);

  const isConfirming = inFlightCommands.has("confirm_clock_out");
  const isClosingMissed = inFlightCommands.has("close_with_missed_log");
  const busy = isConfirming || isClosingMissed || loadingPreview;

  const attId = preview?.attendance_id || state?.attendance?.id || null;
  const attVersion = preview?.version ?? state?.attendance?.version;
  const status = preview?.status || state?.attendance?.status || null;
  const tz = preview?.iana_timezone || state?.attendance?.iana_timezone || "Asia/Karachi";
  const isClosing = status === "CLOSING";

  const invalidateAttendance = () => {
    queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
    queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
    queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
    queryClient.invalidateQueries({ queryKey: ["employee-dashboard-hub"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-team-home"] });
    queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    void refreshState();
  };

  const handleConfirmClockOut = async () => {
    if (!attId) return;
    setInlineError(null);
    try {
      const { data } = await runIdempotentCommand("confirm_clock_out", (key) =>
        attendanceApi.confirmClockOut(
          attId,
          {
            expected_version: attVersion,
            timer_action: timerAction,
            confirm: true,
            submit_drafts: submitDrafts,
          },
          key
        )
      );

      invalidateAttendance();

      if (data.status === "CLOSED") {
        toast.success(
          data.missed_count && data.missed_count > 0
            ? `Clocked out. ${data.missed_count} unresolved log(s) marked as Missed Logs.`
            : "Clocked out successfully."
        );
        setOpen(false);
      } else {
        // Entered CLOSING grace window — refresh preview so user can complete pending logs immediately
        toast.info(
          "Attendance end time frozen. Complete your pending work log(s) before the wrap-up window closes."
        );
        await loadPreview(attId);
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.code === "STALE_STATE") {
        setInlineError("Your session updated in another tab. Refreshed summary — please review and confirm.");
        await loadPreview(attId);
        void refreshState();
        return;
      }
      setInlineError(err?.message || "Unable to complete clock-out.");
    }
  };

  const handleCloseWithMissedLog = async () => {
    if (!attId) return;
    setInlineError(null);
    try {
      const { data } = await runIdempotentCommand("close_with_missed_log", (key) =>
        attendanceApi.closeWithMissedLog(
          attId,
          { expected_version: attVersion, confirm: true },
          key
        )
      );
      invalidateAttendance();
      toast.warning(
        `Session closed. ${data.missed_count} pending work log${data.missed_count === 1 ? "" : "s"} marked as Missed Log for manager review.`
      );
      setOpen(false);
    } catch (err: any) {
      if (err instanceof ApiError && err.code === "STALE_STATE") {
        setInlineError("Your session changed in another tab. Refreshed summary — please review.");
        await loadPreview(attId);
        void refreshState();
        return;
      }
      setInlineError(err?.message || "Unable to close session with missed log.");
    }
  };

  const pendingList = preview?.pending_obligations ?? [];
  const hasRunningTimer = Boolean(preview?.has_running_timer && preview?.running_timer);
  const hasActiveBreak = Boolean(preview?.has_active_break);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        className="w-[min(520px,95vw)] sm:max-w-[520px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
      >
        <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
          <SheetTitle className="flex items-center gap-2 text-base font-semibold">
            <LogOut className="h-4 w-4 text-[#EB5A1E]" />
            {isClosing ? "Wrap-Up Logging Window" : "Clock Out of Session"}
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            {isClosing
              ? "Your attendance end time is frozen. Finish any pending work logs before the grace window expires."
              : "Review your current session, active timer, and pending work logs before clocking out."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {loadingPreview ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking current session state…
            </div>
          ) : !preview ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{inlineError || "No active working session found."}</span>
            </div>
          ) : (
            <>
              {/* Session Timing Summary */}
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">Clocked In</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(preview.clock_in, tz)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">
                    {preview.effective_end_at ? "Frozen End Time" : "Expected End"}
                  </div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(
                      preview.effective_end_at || preview.confirmed_end_at,
                      tz
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Wrap-Up Grace Window</div>
                  <div className="font-semibold mt-0.5">
                    {preview.log_grace_minutes > 0
                      ? `${preview.log_grace_minutes} min`
                      : "0 min (immediate)"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Time Zone</div>
                  <div className="font-medium mt-0.5 truncate">{tz}</div>
                </div>
              </div>

              {/* CLOSING Countdown Banner */}
              {isClosing && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
                  <Clock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      Wrap-up window closes{" "}
                      {typeof closingCountdownSeconds === "number"
                        ? `in ${formatExactSecondsClock(closingCountdownSeconds)}`
                        : preview.logging_deadline_at
                        ? `at ${formatTimeInZone12h(preview.logging_deadline_at, tz)}`
                        : "soon"}
                    </div>
                    <p className="text-amber-900/90 leading-relaxed">
                      Attendance time stopped counting at{" "}
                      <strong>{formatTimeInZone12h(preview.effective_end_at, tz)}</strong>.
                      Complete the pending work log(s) below to close cleanly without missed-log exceptions.
                    </p>
                  </div>
                </div>
              )}

              {/* Active Break Notice */}
              {hasActiveBreak && preview.active_break && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-900 flex items-start gap-2.5">
                  <Coffee className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
                  <div>
                    <div className="font-semibold">You are currently on a break</div>
                    <p className="mt-0.5 text-blue-800/90">
                      Started at {formatTimeInZone12h(preview.active_break.start_at, tz)} (
                      {formatCompactDuration(preview.active_break.elapsed_seconds)} elapsed).
                      Confirming clock-out will automatically end your break at your exact clock-out time.
                    </p>
                  </div>
                </div>
              )}

              {/* Running Task Timer Selection */}
              {hasRunningTimer && preview.running_timer && !isClosing && (
                <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3.5 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-orange-950">Running task timer detected</div>
                      <div className="text-orange-900/90 mt-0.5">
                        <strong>{preview.running_timer.task_title || "Active Task"}</strong>
                        {preview.running_timer.project_name
                          ? ` · ${preview.running_timer.project_name}`
                          : ""}
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-orange-900 bg-white/80 px-2 py-0.5 rounded border border-orange-200 tabular-nums shrink-0">
                      {formatExactSecondsClock(preview.running_timer.live_seconds)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTimerAction("PAUSE")}
                      className={`rounded-lg border p-2.5 text-left transition-all ${
                        timerAction === "PAUSE"
                          ? "border-[#EB5A1E] bg-white ring-1 ring-[#EB5A1E]"
                          : "border-orange-200/80 bg-white/60 hover:bg-white"
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1.5 text-foreground">
                        <Pause className="h-3.5 w-3.5 text-[#EB5A1E]" />
                        Pause &amp; Add Log
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Saves captured time and keeps this task resumable next session.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTimerAction("STOP")}
                      className={`rounded-lg border p-2.5 text-left transition-all ${
                        timerAction === "STOP"
                          ? "border-[#EB5A1E] bg-white ring-1 ring-[#EB5A1E]"
                          : "border-orange-200/80 bg-white/60 hover:bg-white"
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1.5 text-foreground">
                        <Square className="h-3.5 w-3.5 text-[#EB5A1E]" />
                        Stop &amp; Add Log
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Ends this task timer session and prompts you to save the log.
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* Pending Work Logs List */}
              {pendingList.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-card p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      Pending work logs ({pendingList.length})
                    </span>
                    <span className="text-[11px] text-amber-700 font-medium">
                      Log required before final close
                    </span>
                  </div>
                  <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
                    {pendingList.map((ob) => (
                      <div
                        key={ob.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-background"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {ob.task_title || "Captured Task Segment"}
                          </div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {ob.project_name ? `${ob.project_name} · ` : ""}
                            {formatExactSecondsClock(ob.captured_seconds)}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setOpen(false);
                            openQuickLog(ob.id);
                          }}
                          className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
                        >
                          Log Now
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Drafts Summary */}
              {preview.draft_count > 0 && (
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <FileText className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">
                          {preview.valid_draft_count} of {preview.draft_count} saved draft
                          {preview.draft_count === 1 ? "" : "s"} ready to submit
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Submit complete drafts automatically when your session closes.
                        </div>
                      </div>
                    </div>
                    <Switch checked={submitDrafts} onCheckedChange={setSubmitDrafts} />
                  </div>
                </div>
              )}

              {/* Clean Clock-Out Confirmation when nothing is pending */}
              {!hasRunningTimer && pendingList.length === 0 && !isClosing && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <div>
                    <div className="font-semibold">Ready to clock out cleanly</div>
                    <p className="mt-0.5 text-emerald-800/90">
                      You have no running task timers or pending work logs. You can still start another split session later today if needed.
                    </p>
                  </div>
                </div>
              )}

              {/* Secondary Destructive Escape Hatch: Close with Missed Log */}
              {(pendingList.length > 0 || (isClosing && pendingList.length > 0)) && (
                <div className="pt-2 border-t border-border space-y-2.5">
                  {!missedConfirmStep ? (
                    <button
                      type="button"
                      onClick={() => setMissedConfirmStep(true)}
                      className="text-xs text-destructive hover:underline font-medium"
                    >
                      Need to leave immediately? Close session with missed log…
                    </button>
                  ) : (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-2.5 text-xs text-red-900">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="font-semibold">Confirm closure with missed log</div>
                          <p className="leading-relaxed text-red-800/90">
                            Closing now marks {pendingList.length} pending capture
                            {pendingList.length === 1 ? "" : "s"} as{" "}
                            <strong>Missed Log</strong> and opens a reconciliation case for manager
                            review. Captured time remains read-only until reviewed.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setMissedConfirmStep(false)}
                          className="h-7 text-xs"
                        >
                          Back
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busy || isOffline}
                          onClick={handleCloseWithMissedLog}
                          className="h-7 text-xs gap-1"
                        >
                          {isClosingMissed && <Loader2 className="h-3 w-3 animate-spin" />}
                          Confirm Close with Missed Log
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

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
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          {preview && isClosing && pendingList.length > 0 ? (
            <Button
              type="button"
              onClick={() => {
                setOpen(false);
                openQuickLog(pendingList[0]?.id);
              }}
              className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
            >
              Complete Pending Log
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : preview ? (
            <Button
              type="button"
              disabled={busy || isOffline}
              onClick={handleConfirmClockOut}
              variant={hasRunningTimer || pendingList.length > 0 ? "default" : "destructive"}
              className={
                hasRunningTimer || pendingList.length > 0
                  ? "gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
                  : "gap-1.5"
              }
            >
              {isConfirming ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              {isConfirming
                ? "Processing…"
                : hasRunningTimer
                ? timerAction === "STOP"
                  ? "Stop Timer & Clock Out"
                  : "Pause Timer & Clock Out"
                : pendingList.length > 0
                ? "Freeze & Start Wrap-Up"
                : "Confirm Clock Out"}
            </Button>
          ) : null}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
