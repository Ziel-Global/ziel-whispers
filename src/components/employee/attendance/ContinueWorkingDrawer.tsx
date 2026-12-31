import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Clock, Info, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { attendanceApi } from "@/lib/api/attendance";
import { ApiError } from "@/lib/api/client";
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
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatTimeInZone12h,
  resolveDeclaredLocalTimeToUtcIso,
} from "./attendanceFormatting";

function TipLabel({ label, tip }: { label: string; tip: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-xs font-medium text-foreground">{label}</Label>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground focus:outline-none rounded-full"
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

/**
 * Global right-side drawer for self-service session extensions within the
 * continuous safety cap (no approval or overtime framing).
 */
export function ContinueWorkingDrawer() {
  const queryClient = useQueryClient();
  const {
    state,
    serverNowMs,
    isOffline,
    inFlightCommands,
    runIdempotentCommand,
    refreshState,
    registerExtendSessionHandler,
  } = useWorkSession();

  const [open, setOpen] = useState(false);
  const [selectedMinutes, setSelectedMinutes] = useState<number | null>(null);
  const [customTime, setCustomTime] = useState("");
  const [reason, setReason] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    registerExtendSessionHandler(() => {
      setInlineError(null);
      setSelectedMinutes(null);
      setCustomTime("");
      setReason("");
      setOpen(true);
    });
    return () => registerExtendSessionHandler(null);
  }, [registerExtendSessionHandler]);

  const att = state?.attendance ?? null;
  const policy = state?.policy ?? null;
  const timeZone = att?.iana_timezone || policy?.iana_timezone || "Asia/Karachi";
  const isSubmitting = inFlightCommands.has("extend_session");

  const currentEndMs = useMemo(() => {
    const iso = att?.confirmed_end_at || att?.initial_expected_end_at;
    return iso ? Date.parse(iso) : null;
  }, [att?.confirmed_end_at, att?.initial_expected_end_at]);

  const maxEndMs = useMemo(() => {
    return att?.max_end_at ? Date.parse(att.max_end_at) : null;
  }, [att?.max_end_at]);

  const baseAnchorMs = useMemo(() => {
    if (!currentEndMs) return serverNowMs;
    return Math.max(currentEndMs, serverNowMs);
  }, [currentEndMs, serverNowMs]);

  const remainingCapSeconds = useMemo(() => {
    if (!maxEndMs) return 0;
    return Math.max(0, Math.floor((maxEndMs - baseAnchorMs) / 1000));
  }, [maxEndMs, baseAnchorMs]);

  const increments = useMemo(() => {
    const list = policy?.extension_increments_minutes;
    return Array.isArray(list) && list.length > 0 ? list : [30, 60];
  }, [policy?.extension_increments_minutes]);

  const previewTargetIso = useMemo(() => {
    if (customTime) {
      return resolveDeclaredLocalTimeToUtcIso(customTime, baseAnchorMs, timeZone);
    }
    if (selectedMinutes && selectedMinutes > 0) {
      return new Date(baseAnchorMs + selectedMinutes * 60_000).toISOString();
    }
    return null;
  }, [customTime, selectedMinutes, baseAnchorMs, timeZone]);

  const previewExceedsCap = useMemo(() => {
    if (!previewTargetIso || !maxEndMs) return false;
    return Date.parse(previewTargetIso) > maxEndMs;
  }, [previewTargetIso, maxEndMs]);

  const canSubmit =
    Boolean(att && att.status === "ACTIVE") &&
    !isOffline &&
    !isSubmitting &&
    remainingCapSeconds > 0 &&
    Boolean(previewTargetIso) &&
    !previewExceedsCap;

  const handleConfirm = async () => {
    if (!att || !previewTargetIso) return;
    setInlineError(null);

    try {
      const payload = customTime
        ? {
            expected_version: att.version,
            new_end_at: previewTargetIso,
            reason: reason.trim() || null,
          }
        : {
            expected_version: att.version,
            add_minutes: selectedMinutes,
            reason: reason.trim() || null,
          };

      await runIdempotentCommand("extend_session", (key) =>
        attendanceApi.extendSession(att.id, payload, key)
      );

      toast.success(
        `Session extended to ${formatTimeInZone12h(previewTargetIso, timeZone)}.`
      );
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["employee-dashboard-hub"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-team-home"] });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    } catch (err: any) {
      if (err instanceof ApiError) {
        if (err.code === "STALE_STATE") {
          setInlineError("Your session changed in another tab. State has been refreshed — please review and try again.");
          void refreshState();
          return;
        }
        if (err.code === "SESSION_CLOSING" || err.code === "SESSION_CLOSED") {
          setInlineError(err.message);
          void refreshState();
          return;
        }
        setInlineError(err.message);
      } else {
        setInlineError(err?.message || "Unable to extend working session.");
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[min(480px,95vw)] sm:max-w-[480px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
      >
        <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
          <SheetTitle className="flex items-center gap-2 text-base font-semibold">
            <Clock className="h-4 w-4 text-[#EB5A1E]" />
            Continue Working
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            Extend your current session&apos;s expected end time within your policy&apos;s continuous safety cap. No manager approval is needed.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {!att || att.status !== "ACTIVE" ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Session cannot be extended.</strong>{" "}
                {att?.status === "CLOSING"
                  ? "Your session is already in its wrap-up logging window."
                  : "You do not have an active working session right now."}
              </div>
            </div>
          ) : (
            <>
              {/* Current Boundaries Summary */}
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">Clocked In</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(att.clock_in, timeZone)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Current Expected End</div>
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(att.confirmed_end_at, timeZone)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Max Safety Cap</div>
                  <div className="font-semibold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                    {formatDateTimeInZone12h(att.max_end_at, timeZone)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Remaining Extendable</div>
                  <div className="font-semibold mt-0.5 tabular-nums">
                    {remainingCapSeconds > 0
                      ? formatCompactDuration(remainingCapSeconds)
                      : "Cap reached"}
                  </div>
                </div>
              </div>

              {remainingCapSeconds <= 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    Your session has reached its maximum continuous limit (
                    <strong>{formatTimeInZone12h(att.max_end_at, timeZone)}</strong>). Wrap up your
                    tasks and save your logs before automatic closure.
                  </div>
                </div>
              ) : (
                <>
                  {/* Quick Extension Increments */}
                  <div className="space-y-2">
                    <TipLabel
                      label="Quick extend"
                      tip="Add time directly to your current expected end time. Your pre-end reminders will automatically shift to match the new end time."
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {increments.map((mins) => {
                        const targetMs = baseAnchorMs + mins * 60_000;
                        const disabled = Boolean(maxEndMs && targetMs > maxEndMs);
                        const active = !customTime && selectedMinutes === mins;
                        return (
                          <button
                            key={mins}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              setCustomTime("");
                              setSelectedMinutes(mins);
                              setInlineError(null);
                            }}
                            className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                              active
                                ? "border-[#EB5A1E] bg-[#FDECE3]/60 ring-1 ring-[#EB5A1E]"
                                : "border-border bg-card hover:bg-muted/50"
                            } ${disabled ? "opacity-45 cursor-not-allowed" : ""}`}
                          >
                            <div className="text-xs font-semibold flex items-center gap-1">
                              <Plus className="h-3 w-3 text-[#EB5A1E]" />
                              {mins} min
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                              {disabled
                                ? "Exceeds cap"
                                : `Until ${formatTimeInZone12h(new Date(targetMs).toISOString(), timeZone)}`}
                            </div>
                          </button>
                        );
                      })}

                      {/* Fill remaining cap option if remaining is less than largest increment */}
                      {remainingCapSeconds > 60 &&
                        maxEndMs &&
                        increments.some((m) => baseAnchorMs + m * 60_000 > maxEndMs) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomTime("");
                              setSelectedMinutes(Math.floor(remainingCapSeconds / 60));
                              setInlineError(null);
                            }}
                            className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                              !customTime &&
                              selectedMinutes === Math.floor(remainingCapSeconds / 60)
                                ? "border-[#EB5A1E] bg-[#FDECE3]/60 ring-1 ring-[#EB5A1E]"
                                : "border-border bg-card hover:bg-muted/50"
                            }`}
                          >
                            <div className="text-xs font-semibold">Up to cap</div>
                            <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                              Until {formatTimeInZone12h(att.max_end_at, timeZone)}
                            </div>
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Custom End Time */}
                  <div className="space-y-1.5">
                    <TipLabel
                      label={`Or choose a specific end time (${timeZone})`}
                      tip="Pick an exact local time after your current expected end and on or before your maximum safety cap."
                    />
                    <Input
                      type="time"
                      value={customTime}
                      onChange={(e) => {
                        setCustomTime(e.target.value);
                        setSelectedMinutes(null);
                        setInlineError(null);
                      }}
                      className="h-9 text-xs"
                    />
                    {previewTargetIso && (
                      <p
                        className={`text-[11.5px] ${
                          previewExceedsCap
                            ? "text-destructive font-medium"
                            : "text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {previewExceedsCap
                          ? `Selected time (${formatDateTimeInZone12h(previewTargetIso, timeZone)}) exceeds your safety cap (${formatDateTimeInZone12h(att.max_end_at, timeZone)}).`
                          : `New expected end: ${formatDateTimeInZone12h(previewTargetIso, timeZone)}`}
                      </p>
                    )}
                  </div>

                  {/* Optional Note */}
                  <div className="space-y-1.5">
                    <TipLabel
                      label="Note (optional)"
                      tip="Optional short context recorded in your session history (for example, 'Finishing release checks')."
                    />
                    <Textarea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g. Finishing deployment verification"
                      rows={2}
                      maxLength={300}
                      className="text-xs"
                    />
                  </div>
                </>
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
          <Button
            type="button"
            disabled={!canSubmit}
            onClick={handleConfirm}
            className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {isSubmitting ? "Extending…" : "Confirm Extension"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
