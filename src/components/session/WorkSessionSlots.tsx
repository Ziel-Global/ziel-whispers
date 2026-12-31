import React from "react";
import { useNavigate } from "react-router-dom";
import { Clock, Coffee, AlertTriangle, WifiOff, ArrowRight } from "lucide-react";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { formatExactSecondsClock } from "@/lib/api/sessionContracts";
import { Button } from "@/components/ui/button";
import { ContinueWorkingDrawer } from "@/components/employee/attendance/ContinueWorkingDrawer";
import { ClockOutFlowDrawer } from "@/components/employee/attendance/ClockOutFlowDrawer";
import { SignOutGuardDrawer } from "@/components/employee/attendance/SignOutGuardDrawer";
import { cn } from "@/lib/utils";

/**
 * Compact header indicator showing authoritative attendance/break/closing state
 * across desktop and mobile navigation without clipping (Spec Sec. 10.1 E22).
 */
export function WorkSessionHeaderPill() {
  const navigate = useNavigate();
  const {
    state,
    isEligible,
    isOffline,
    attendanceElapsedSeconds,
    closingCountdownSeconds,
    openQuickLog,
  } = useWorkSession();

  if (!isEligible) return null;

  if (isOffline) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300 shrink-0"
        title="Connection lost — showing last confirmed state"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">Offline</span>
      </span>
    );
  }

  const att = state?.attendance;
  if (!att) return null;

  const isClosing = att.status === "CLOSING";
  const isOnBreak = Boolean(state?.active_break);

  return (
    <button
      type="button"
      onClick={() => {
        if (isClosing && (state?.pending_count ?? 0) > 0) {
          openQuickLog();
        } else {
          navigate("/attendance/my");
        }
      }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold transition-colors shrink-0",
        isClosing
          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
          : isOnBreak
          ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
          : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
      )}
      title={
        isClosing
          ? "Session closing — complete pending logs before deadline"
          : isOnBreak
          ? "Currently on break"
          : "Active attendance session"
      }
    >
      {isClosing ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      ) : isOnBreak ? (
        <Coffee className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Clock className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="font-mono tabular-nums">
        {isClosing && closingCountdownSeconds !== null
          ? formatExactSecondsClock(closingCountdownSeconds)
          : formatExactSecondsClock(attendanceElapsedSeconds)}
      </span>
      <span className="hidden md:inline text-[10.5px] font-medium opacity-80">
        {isClosing ? "Closing" : isOnBreak ? "Break" : "In"}
      </span>
    </button>
  );
}

/**
 * Global banner slot mounted in AppLayout.
 * Renders Dev B's registered PendingLogBanner when present, or provides a safe
 * built-in recovery bar for offline / CLOSING / pending obligations so recovery
 * is never hidden on any route (Spec Sec. 10.1 E16, E22).
 */
export function WorkSessionBannerSlot() {
  const {
    state,
    isEligible,
    isOffline,
    closingCountdownSeconds,
    pendingBannerRenderer,
    openQuickLog,
    refreshState,
  } = useWorkSession();

  if (!isEligible) return null;

  return (
    <div className="space-y-2 empty:hidden">
      {isOffline && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              <strong>Connection lost.</strong> Showing last confirmed server state. Actions cannot be confirmed until reconnected.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void refreshState()}
            className="h-7 text-xs"
          >
            Retry Sync
          </Button>
        </div>
      )}

      {pendingBannerRenderer ? (
        pendingBannerRenderer()
      ) : (state?.pending_count ?? 0) > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="truncate">
              <strong>
                {state?.attendance?.status === "CLOSING"
                  ? "Session closing — pending log required:"
                  : "Pending work log required:"}
              </strong>{" "}
              {state?.pending_count === 1
                ? state.pending_obligations[0]?.task_title || "1 captured segment"
                : `${state?.pending_count} captured segments awaiting log`}
              {closingCountdownSeconds !== null
                ? ` · Window closes in ${formatExactSecondsClock(closingCountdownSeconds)}`
                : ""}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => openQuickLog(state?.pending_obligations[0]?.id)}
            className="h-7 gap-1 bg-[#EB5A1E] text-white hover:bg-[#C64715] text-xs font-semibold shrink-0"
          >
            <span>Complete Pending Log</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Mounts all cross-module global modals registered by Dev A (Attendance/Clock-Out/Sign-Out)
 * and Dev B (QuickLogModal) without editing AppLayout.tsx again.
 */
export function WorkSessionGlobalModals() {
  const { globalModalRenderers, isEligible } = useWorkSession();
  const entries = Object.entries(globalModalRenderers);

  return (
    <>
      {isEligible && (
        <>
          <ContinueWorkingDrawer />
          <ClockOutFlowDrawer />
          <SignOutGuardDrawer />
        </>
      )}
      {entries.map(([id, render]) => (
        <React.Fragment key={id}>{render()}</React.Fragment>
      ))}
    </>
  );
}
