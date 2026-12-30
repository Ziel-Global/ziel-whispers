import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Timer, Play, Pause, Square, AlertTriangle, ArrowRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTaskTimers } from "@/hooks/useTaskTimers";
import { QuickLogHost } from "@/components/log-submit/QuickLogHost";
import { TimerConfirmDialog } from "@/components/task-timer/TimerConfirmDialog";
import { PendingLogRequiredDialog } from "@/components/task-timer/PendingLogRequiredDialog";
import {
  computeCumulativeTimerDisplay,
  formatTimerDuration,
  isPendingLogSession,
  isResumablePausedSession,
  roundSecondsToLogHours,
} from "@/lib/taskTimer";
import { getLocalizedText } from "@/lib/localizedContent";
import { formatHours, formatNumber } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/** In every top bar, so it also mounts the quick-log window and the pending-log bar. */
export function ActiveTimersPopover() {
  return (
    <>
      <QuickLogHost />
      <TimersPopover />
    </>
  );
}

function TimersPopover() {
  const { t } = useTranslation("common");
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [pendingDialogOpen, setPendingDialogOpen] = useState(false);
  const [switchToId, setSwitchToId] = useState<string | null>(null);
  const {
    isEligible,
    isClockedIn,
    sessions,
    runningSession,
    pendingLogSession,
    runningCount,
    nowMs,
    isMutating,
    getPriorLoggedSeconds,
    refetchTimers,
    pauseTimer,
    resumeTimer,
    finishRunningTimer,
    finishPausedTimer,
    pauseLogAndSwitch,
    navigateToSubmitLog,
  } = useTaskTimers();

  if (!isEligible || sessions.length === 0) return null;

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) void refetchTimers();
        }}
      >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none",
            runningCount > 0
              ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              : pendingLogSession
              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              : "border-border bg-muted/60 text-foreground hover:bg-muted"
          )}
          aria-label={t("taskTimer.activeTimersTitle", { defaultValue: "Task Based Logs" })}
        >
          <Timer className={cn("h-3.5 w-3.5", runningCount > 0 && "animate-pulse")} />
          <span className="hidden sm:inline">
            {runningCount > 0
              ? t("taskTimer.runningBadge", {
                  count: runningCount,
                  defaultValue: `${formatNumber(runningCount)} Running`,
                })
              : pendingLogSession
              ? t("taskTimer.unloggedBadge", {
                  count: 1,
                  defaultValue: "Pending Log",
                })
              : t("taskTimer.pausedBadge", {
                  count: sessions.length,
                  defaultValue: `${formatNumber(sessions.length)} Paused`,
                })}
          </span>
          <span className="sm:hidden">{formatNumber(sessions.length)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] p-0 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-border bg-muted/40 flex items-center justify-between">
          <div className="text-xs font-semibold text-foreground">
            {t("taskTimer.activeTimersTitle", { defaultValue: "Task Based Logs" })}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {t("taskTimer.sessionsCount", {
              count: sessions.length,
              defaultValue: `${formatNumber(sessions.length)} active`,
            })}
          </span>
        </div>

        <div className="max-h-[320px] overflow-y-auto divide-y divide-border">
          {sessions.map((session) => {
            const isRunning = session.status === "running";
            const isPendingLog = isPendingLogSession(session);
            const isResumable = isResumablePausedSession(session);
            const { priorSeconds, segmentSeconds, totalSeconds } = computeCumulativeTimerDisplay({
              session,
              priorLoggedSeconds: getPriorLoggedSeconds(session.task_id),
              serverNowMs: nowMs,
            });
            const totalLabel = formatTimerDuration(totalSeconds, language);
            const segmentLabel = formatTimerDuration(segmentSeconds, language);
            const roundedHours = roundSecondsToLogHours(segmentSeconds);
            const estimatedHours =
              session.tasks?.estimated_hours != null && Number(session.tasks.estimated_hours) > 0
                ? Number(session.tasks.estimated_hours)
                : null;
            const taskTitle = getLocalizedText(
              session.tasks?.title || "Task",
              session.tasks?.translations,
              "title",
              language
            );
            const projectName = getLocalizedText(
              session.projects?.name || "",
              session.projects?.translations,
              "name",
              language
            );
            const isDoneTask = session.tasks?.workflow_statuses?.category === "done";

            return (
              <div key={session.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {taskTitle}
                    </div>
                    {(projectName || estimatedHours != null) && (
                      <div className="text-[11px] text-muted-foreground truncate">
                        {projectName}
                        {projectName && estimatedHours != null ? " · " : ""}
                        {estimatedHours != null
                          ? t("taskTimer.estimatedShort", {
                              hours: formatHours(estimatedHours),
                              defaultValue: `Est. ${formatHours(estimatedHours)}`,
                            })
                          : ""}
                      </div>
                    )}
                  </div>
                  {(!isResumable || priorSeconds > 0) && (
                    <div className="text-end shrink-0">
                      <div
                        className={cn(
                          "font-mono text-xs font-bold",
                          isRunning
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-foreground"
                        )}
                      >
                        {totalLabel}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {!isResumable && priorSeconds > 0
                          ? t("taskTimer.currentSessionShort", {
                              session: segmentLabel,
                              defaultValue: `Session: ${segmentLabel}`,
                            })
                          : !isResumable
                          ? formatHours(roundedHours)
                          : t("taskTimer.loggedShort", { defaultValue: "Logged" })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-medium text-muted-foreground">
                    {isRunning
                      ? t("taskTimer.statusRunning", { defaultValue: "Running" })
                      : isResumable
                      ? t("taskTimer.statusPausedLogged", { defaultValue: "Paused (Log Added)" })
                      : session.status === "paused"
                      ? t("taskTimer.statusPaused", { defaultValue: "Paused — Log Pending" })
                      : t("taskTimer.statusCompleted", { defaultValue: "Finished — Log Pending" })}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {isRunning && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => {
                            setOpen(false);
                            pauseTimer(session.id);
                          }}
                          className="h-6 px-2 text-[11px] gap-1 border-amber-300 text-amber-800 hover:bg-amber-50 hover:text-amber-900"
                        >
                          <Pause className="h-3 w-3" />
                          <span>{t("taskTimer.pause", { defaultValue: "Pause" })}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => {
                            setOpen(false);
                            finishRunningTimer(session.id);
                          }}
                          className="h-6 px-2 text-[11px] gap-1 border-emerald-300 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900"
                        >
                          <Square className="h-3 w-3" />
                          <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
                        </Button>
                      </>
                    )}

                    {isResumable && (
                      <>
                        {!isDoneTask && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isMutating}
                            onClick={() => {
                              if (pendingLogSession) {
                                setOpen(false);
                                setPendingDialogOpen(true);
                                return;
                              }
                              if (runningSession && runningSession.task_id !== session.task_id) {
                                setOpen(false);
                                setSwitchToId(session.id);
                                return;
                              }
                              if (!isClockedIn) {
                                toast.error(
                                  t("taskTimer.clockInRequired", {
                                    defaultValue: "Please clock in before resuming a task timer.",
                                  })
                                );
                                return;
                              }
                              resumeTimer(session.id);
                            }}
                            className="h-6 px-2 text-[11px] gap-1 border-primary/35 text-primary hover:bg-primary/10 hover:text-primary"
                          >
                            <Play className="h-3 w-3" />
                            <span>{t("taskTimer.resume", { defaultValue: "Resume" })}</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => finishPausedTimer(session.task_id)}
                          className="h-6 px-2 text-[11px] gap-1 border-emerald-300 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900"
                        >
                          <Square className="h-3 w-3" />
                          <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
                        </Button>
                      </>
                    )}

                    {isPendingLog && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setOpen(false);
                            navigateToSubmitLog(session);
                          }}
                          className="h-6 px-2 text-[11px] gap-1 bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white font-semibold"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>
                            {t("taskTimer.goToPendingLog", {
                              defaultValue: "Add Pending Log",
                            })}
                          </span>
                          <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled
                          className="h-6 px-2 text-[11px] gap-1 border-primary/35 text-primary"
                        >
                          <Play className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled
                          className="h-6 px-2 text-[11px] gap-1 border-emerald-300 text-emerald-800"
                        >
                          <Square className="h-3 w-3" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>

    <TimerConfirmDialog
      kind={switchToId ? "switch" : null}
      taskTitle={getLocalizedText(runningSession?.tasks?.title || "", runningSession?.tasks?.translations, "title", language)}
      onClose={() => setSwitchToId(null)}
      onConfirm={() => {
        if (switchToId) void pauseLogAndSwitch(() => resumeTimer(switchToId));
      }}
    />
    <PendingLogRequiredDialog
      open={pendingDialogOpen}
      onOpenChange={setPendingDialogOpen}
      pendingSession={pendingLogSession}
      onGoToPendingLog={navigateToSubmitLog}
    />
    </>
  );
}
