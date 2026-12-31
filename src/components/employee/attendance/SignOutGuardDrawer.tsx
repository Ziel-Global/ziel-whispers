import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock, Loader2, LogOut, ShieldAlert } from "lucide-react";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { attendanceApi } from "@/lib/api/attendance";
import { formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatTimeInZone12h } from "./attendanceFormatting";

/**
 * Global right-side Sign-Out Guard drawer.
 * Intercepts sign-out when the user has an active session, running timer, or pending log.
 * Offers: Clock Out & Log, Cancel, or Sign Out Now (safely pauses running timer without
 * silently clocking out attendance).
 */
export function SignOutGuardDrawer() {
  const {
    state,
    runningTimerElapsedSeconds,
    openClockOutFlow,
    registerSignOutGuardHandler,
    runIdempotentCommand,
  } = useWorkSession();

  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const proceedCallbackRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    registerSignOutGuardHandler((onProceedSignOut) => {
      proceedCallbackRef.current = onProceedSignOut;
      setSigningOut(false);
      setOpen(true);
    });
    return () => registerSignOutGuardHandler(null);
  }, [registerSignOutGuardHandler]);

  const att = state?.attendance ?? null;
  const runningTimer = state?.running_timer ?? null;
  const pendingCount = state?.pending_count ?? 0;
  const tz = att?.iana_timezone || state?.policy?.iana_timezone || "Asia/Karachi";

  const handleClockOutInstead = () => {
    setOpen(false);
    proceedCallbackRef.current = null;
    openClockOutFlow();
  };

  const handleSignOutNow = async () => {
    setSigningOut(true);
    try {
      // Safely pause any running timer on the server; attendance stays open until normal end/cap
      if (runningTimer) {
        await runIdempotentCommand("safe_pause_signout", (key) =>
          attendanceApi.safePauseOnSignOut(key)
        ).catch(() => {
          // Best-effort safe pause if offline — still let user sign out cleanly
        });
      }
      setOpen(false);
      const cb = proceedCallbackRef.current;
      proceedCallbackRef.current = null;
      if (cb) await cb();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !signingOut && setOpen(next)}>
      <SheetContent
        side="right"
        className="w-[min(460px,95vw)] sm:max-w-[460px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
      >
        <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
          <SheetTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            Active Session Before Sign Out
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            You still have active work in progress. Choose how you want to handle your session before signing out.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3.5 text-xs">
          {att && (
            <div className="rounded-xl border border-border bg-muted/40 p-3.5 flex items-start gap-2.5">
              <Clock className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-foreground">
                  Attendance session is still {att.status === "CLOSING" ? "in its wrap-up window" : "active"}
                </div>
                <div className="text-muted-foreground">
                  Clocked in at {formatTimeInZone12h(att.clock_in, tz)}
                  {att.confirmed_end_at
                    ? ` · Expected end ${formatTimeInZone12h(att.confirmed_end_at, tz)}`
                    : ""}
                </div>
              </div>
            </div>
          )}

          {runningTimer && (
            <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3.5 flex items-start gap-2.5 text-orange-950">
              <AlertTriangle className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  Task timer running: {runningTimer.task_title || "Active Task"} (
                  <span className="font-mono tabular-nums">
                    {formatExactSecondsClock(runningTimerElapsedSeconds)}
                  </span>
                  )
                </div>
                <p className="text-orange-900/90 leading-relaxed">
                  Signing out now will safely pause your task timer so captured time is not lost,
                  while keeping your attendance session open until you clock out or reach its expected end.
                </p>
              </div>
            </div>
          )}

          {pendingCount > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  {pendingCount} pending work log{pendingCount === 1 ? "" : "s"} waiting
                </div>
                <p className="text-amber-900/90 mt-0.5">
                  We recommend clocking out and completing your work logs first so nothing expires into a missed log.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border bg-card p-3.5 text-[11.5px] text-muted-foreground leading-relaxed">
            <strong>Note:</strong> Signing out does <em>not</em> clock you out automatically. Use{" "}
            <strong>Clock Out &amp; Log</strong> if you are done working for now.
          </div>
        </div>

        <SheetFooter className="px-6 py-3.5 border-t border-border bg-background shrink-0 flex flex-col sm:flex-row sm:justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={signingOut}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={signingOut}
            onClick={handleSignOutNow}
            className="text-destructive hover:text-destructive hover:bg-red-50 gap-1.5"
          >
            {signingOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            {signingOut ? "Signing Out…" : "Sign Out Now"}
          </Button>
          <Button
            type="button"
            disabled={signingOut}
            onClick={handleClockOutInstead}
            className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
          >
            <Clock className="h-3.5 w-3.5" />
            Clock Out &amp; Log
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
