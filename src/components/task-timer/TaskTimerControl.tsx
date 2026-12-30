import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Pause, Square, Timer, Clock, AlertTriangle, ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTaskTimers } from "@/hooks/useTaskTimers";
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
import { formatHours } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface TaskTimerControlProps {
  taskId: string;
  taskTitle?: string;
  projectName?: string;
  estimatedHours?: number | null;
  assignedTo?: string | null;
  isAssignedOrCollaborator?: boolean;
  isDoneStatus: boolean;
  /** "modal-trigger" (default) renders a compact timer icon/pill that opens a clean modal; "inline" renders controls inline (e.g. inside Task Detail dialog). */
  mode?: "modal-trigger" | "inline";
  /** Visual style for the idle trigger when mode="modal-trigger". */
  triggerVariant?: "table" | "card";
  className?: string;
}

export function TaskTimerControl({
  taskId,
  taskTitle,
  projectName,
  estimatedHours,
  assignedTo,
  isAssignedOrCollaborator,
  isDoneStatus,
  mode = "modal-trigger",
  triggerVariant = "card",
  className,
}: TaskTimerControlProps) {
  const { t } = useTranslation("common");
  const { language } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const [pendingDialogOpen, setPendingDialogOpen] = useState(false);
  const [confirm, setConfirm] = useState<"switch" | "complete" | null>(null);

  const {
    userId,
    isEligible,
    isClockedIn,
    isCollaboratorOnTask,
    isMutating,
    runningSession,
    pendingLogSession,
    nowMs,
    getSessionForTask,
    getPriorLoggedSeconds,
    getTaskLoggedHours,
    refetchTimers,
    startTimer,
    pauseTimer,
    resumeTimer,
    finishRunningTimer,
    finishPausedTimer,
    completeTask,
    pauseLogAndSwitch,
    navigateToSubmitLog,
  } = useTaskTimers();

  const canTrackThisTask =
    typeof isAssignedOrCollaborator === "boolean"
      ? isAssignedOrCollaborator
      : Boolean(userId && (assignedTo === userId || isCollaboratorOnTask(taskId)));

  if (!isEligible || !canTrackThisTask) return null;

  const session = getSessionForTask(taskId);
  const isPendingLog = isPendingLogSession(session);
  const isResumable = isResumablePausedSession(session);
  const isRunning = session?.status === "running";

  // If task is already done and there's no unlogged pending timer session, hide timer controls
  if (isDoneStatus && !isPendingLog) return null;

  const stop = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  const getOtherRunningTitle = () =>
    runningSession
      ? getLocalizedText(
          runningSession.tasks?.title || "active task",
          runningSession.tasks?.translations,
          "title",
          language
        )
      : "active task";

  const handleStart = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pendingLogSession) {
      setModalOpen(false);
      setPendingDialogOpen(true);
      return;
    }
    if (runningSession && runningSession.task_id !== taskId) {
      setModalOpen(false);
      setConfirm("switch");
      return;
    }
    if (!isClockedIn) {
      toast.error(
        t("taskTimer.clockInRequired", {
          defaultValue: "Please clock in before starting a task timer.",
        })
      );
      return;
    }
    await startTimer(taskId);
  };

  const handlePause = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session || !isRunning) return;
    setModalOpen(false);
    await pauseTimer(session.id);
  };

  const handleResume = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session || !isResumable) return;
    if (pendingLogSession) {
      setModalOpen(false);
      setPendingDialogOpen(true);
      return;
    }
    if (runningSession && runningSession.task_id !== taskId) {
      setModalOpen(false);
      setConfirm("switch");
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
    await resumeTimer(session.id);
  };

  const handleFinish = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session) return;
    if (isRunning) {
      setModalOpen(false);
      await finishRunningTimer(session.id);
      return;
    }
    if (isResumable) {
      setModalOpen(false);
      await finishPausedTimer(taskId);
    }
  };

  const confirmDialog = (
    <TimerConfirmDialog
      kind={confirm}
      taskTitle={confirm === "switch" ? getOtherRunningTitle() : taskTitle || t("taskTimer.thisTask", { defaultValue: "This task" })}
      onClose={() => setConfirm(null)}
      onConfirm={() => {
        if (confirm === "complete") completeTask(taskId);
        else void pauseLogAndSwitch(() => (session && isResumable ? resumeTimer(session.id) : startTimer(taskId)));
      }}
    />
  );
  // Finish only ends the timer. Complete Task also moves the task to done.
  const showComplete = !isDoneStatus && !isPendingLog;
  const askComplete = (e: React.MouseEvent) => {
    e.stopPropagation();
    setModalOpen(false);
    setConfirm("complete");
  };

  const { priorSeconds, segmentSeconds, totalSeconds } = computeCumulativeTimerDisplay({
    session,
    priorLoggedSeconds: getPriorLoggedSeconds(taskId),
    serverNowMs: nowMs,
  });
  const totalFormatted = formatTimerDuration(totalSeconds, language);
  const segmentFormatted = formatTimerDuration(segmentSeconds, language);
  const priorFormatted = formatTimerDuration(priorSeconds, language);
  const roundedHours = roundSecondsToLogHours(segmentSeconds);

  // Prefer live estimated_hours from the polled timer query, falling back to prop when Idle
  const rawEstimatedHours =
    session?.tasks && "estimated_hours" in session.tasks
      ? session.tasks.estimated_hours
      : estimatedHours;
  const effectiveEstimatedHours =
    rawEstimatedHours != null && Number.isFinite(Number(rawEstimatedHours)) && Number(rawEstimatedHours) > 0
      ? Number(rawEstimatedHours)
      : null;
  const dbTaskLoggedHours = getTaskLoggedHours(taskId);
  const liveTaskHours = Math.max(
    dbTaskLoggedHours + segmentSeconds / 3600,
    totalSeconds / 3600
  );
  const remainingEstimateHours =
    effectiveEstimatedHours != null ? Math.max(0, effectiveEstimatedHours - liveTaskHours) : null;
  const overEstimateHours =
    effectiveEstimatedHours != null && liveTaskHours > effectiveEstimatedHours
      ? liveTaskHours - effectiveEstimatedHours
      : 0;
  const estimateProgressPct =
    effectiveEstimatedHours != null
      ? Math.min(100, Math.round((liveTaskHours / effectiveEstimatedHours) * 100))
      : 0;

  // Consistent, high-contrast button styles (explicit hover text colors so outline hover never turns white)
  const startBtnClass =
    "border-[#EB5A1E]/40 bg-white text-[#EB5A1E] hover:bg-[#FDECE3] hover:text-[#C64715] hover:border-[#EB5A1E]/60 font-semibold";
  const pauseBtnClass =
    "border-amber-300 bg-white text-amber-800 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-400 font-semibold";
  const finishBtnClass =
    "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900 hover:border-emerald-400 font-semibold";
  const primaryBtnClass =
    "bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white font-semibold";

  // ── Inline mode (used inside Task Detail dialog) ──────────────────────────
  if (mode === "inline") {
    const btnSize = "h-7 px-2.5 text-[11.5px] gap-1.5 rounded-md";
    if (!session) {
      return (
        <div className={cn("inline-flex items-center gap-1.5", className)} onClick={stop}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isMutating}
            onClick={handleStart}
            className={cn(btnSize, startBtnClass)}
          >
            <Play className="h-3.5 w-3.5" />
            <span>{t("taskTimer.startTimer", { defaultValue: "Start Timer" })}</span>
          </Button>
          {showComplete && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={askComplete}
              className={cn(btnSize, finishBtnClass)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{t("taskTimer.completeTask", { defaultValue: "Complete Task" })}</span>
            </Button>
          )}
          {confirmDialog}
          <PendingLogRequiredDialog
            open={pendingDialogOpen}
            onOpenChange={setPendingDialogOpen}
            pendingSession={pendingLogSession}
            onGoToPendingLog={navigateToSubmitLog}
          />
        </div>
      );
    }

    return (
      <div className={cn("inline-flex flex-wrap items-center gap-2", className)} onClick={stop}>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-mono font-semibold rounded-md px-2.5 py-1 text-xs border",
            isRunning
              ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              : isPendingLog
              ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
              : "bg-muted text-foreground border-border"
          )}
        >
          <Timer className={cn("h-3.5 w-3.5", isRunning && "animate-pulse")} />
          <span>
            {isResumable
              ? priorSeconds > 0
                ? `${t("taskTimer.statusPaused", { defaultValue: "Paused" })} · ${totalFormatted}`
                : t("taskTimer.statusPaused", { defaultValue: "Paused" })
              : totalFormatted}
          </span>
        </span>

        {!isResumable && priorSeconds > 0 && (
          <span className="text-[11px] font-mono text-muted-foreground">
            {t("taskTimer.currentSessionShort", {
              session: segmentFormatted,
              defaultValue: `Session: ${segmentFormatted}`,
            })}
          </span>
        )}

        {isRunning && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={handlePause}
              className={cn(btnSize, pauseBtnClass)}
            >
              <Pause className="h-3.5 w-3.5" />
              <span>{t("taskTimer.pause", { defaultValue: "Pause" })}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={handleFinish}
              className={cn(btnSize, finishBtnClass)}
            >
              <Square className="h-3.5 w-3.5" />
              <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
            </Button>
          </>
        )}

        {isResumable && (
          <>
            {!isDoneStatus && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isMutating}
                onClick={handleResume}
                className={cn(btnSize, startBtnClass)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t("taskTimer.resume", { defaultValue: "Resume" })}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={handleFinish}
              className={cn(btnSize, finishBtnClass)}
            >
              <Square className="h-3.5 w-3.5" />
              <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
            </Button>
          </>
        )}

        {isPendingLog && (
          <>
            <Button
              type="button"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                navigateToSubmitLog(session);
              }}
              className={cn(btnSize, primaryBtnClass)}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>
                {t("taskTimer.completePendingLog", {
                  defaultValue: "Complete Pending Log",
                })}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className={cn(btnSize, startBtnClass)}
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t("taskTimer.resume", { defaultValue: "Resume" })}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className={cn(btnSize, finishBtnClass)}
            >
              <Square className="h-3.5 w-3.5" />
              <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
            </Button>
          </>
        )}
        {showComplete && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={askComplete}
              className={cn(btnSize, finishBtnClass)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{t("taskTimer.completeTask", { defaultValue: "Complete Task" })}</span>
            </Button>
        )}
        {confirmDialog}
        <PendingLogRequiredDialog
          open={pendingDialogOpen}
          onOpenChange={setPendingDialogOpen}
          pendingSession={pendingLogSession}
          onGoToPendingLog={navigateToSubmitLog}
        />
      </div>
    );
  }

  // ── Modal-trigger mode (clean compact icon/pill → opens Task Timer Modal) ─
  const statusLabel = !session
    ? t("taskTimer.statusIdle", { defaultValue: "Ready to track" })
    : isRunning
    ? t("taskTimer.statusRunning", { defaultValue: "Running" })
    : isResumable
    ? t("taskTimer.statusPausedLogged", { defaultValue: "Paused (Log Added)" })
    : session.status === "paused"
    ? t("taskTimer.statusPaused", { defaultValue: "Paused — Log Pending" })
    : t("taskTimer.statusCompleted", { defaultValue: "Finished — Log Pending" });

  const handleOpenTrigger = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session && pendingLogSession) {
      setPendingDialogOpen(true);
      return;
    }
    void refetchTimers();
    setModalOpen(true);
  };

  const renderTrigger = () => {
    if (!session) {
      if (triggerVariant === "table") {
        return (
          <button
            type="button"
            onClick={handleOpenTrigger}
            className="w-[26px] h-[26px] rounded-[7px] bg-[#FDECE3] hover:bg-[#FAD9C8] text-[#EB5A1E] flex items-center justify-center transition-colors shrink-0"
            title={t("taskTimer.openTimer", { defaultValue: "Task Based Logs" })}
            aria-label={t("taskTimer.openTimer", { defaultValue: "Task Based Logs" })}
          >
            <Timer className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        );
      }

      return (
        <button
          type="button"
          onClick={handleOpenTrigger}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-black/[0.08] bg-[#F9F9F8] hover:bg-[#FDECE3] hover:border-[#EB5A1E]/30 text-[#4B4B52] hover:text-[#EB5A1E] text-[11px] font-medium transition-colors"
          title={t("taskTimer.openTimer", { defaultValue: "Task Based Logs" })}
        >
          <Timer className="h-3.5 w-3.5" />
          <span>{t("taskTimer.timerLabel", { defaultValue: "Timer" })}</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void refetchTimers();
          setModalOpen(true);
        }}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-[7px] px-2 h-[26px] font-mono text-[11px] font-semibold border transition-colors shrink-0",
          isRunning
            ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 hover:text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
            : isPendingLog
            ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 hover:text-amber-900 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
            : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/80 dark:bg-muted dark:text-foreground dark:border-border"
        )}
        title={t("taskTimer.openTimer", { defaultValue: "Task Based Logs" })}
      >
        <Timer className={cn("h-3 w-3 shrink-0", isRunning && "animate-pulse")} />
        <span>
          {isResumable && priorSeconds === 0
            ? t("taskTimer.statusPaused", { defaultValue: "Paused" })
            : totalFormatted}
        </span>
      </button>
    );
  };

  return (
    <div className={cn("inline-flex items-center", className)} onClick={stop}>
      {renderTrigger()}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          className="sm:max-w-[400px]"
          onClick={(e) => e.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <span className="w-7 h-7 rounded-lg bg-[#FDECE3] text-[#EB5A1E] inline-flex items-center justify-center shrink-0">
                <Timer className="h-4 w-4" />
              </span>
              <span className="truncate">
                {t("taskTimer.modalTitle", { defaultValue: "Task Based Logs" })}
              </span>
            </DialogTitle>
            {(taskTitle || projectName) && (
              <DialogDescription className="pt-1 space-y-0.5 text-start">
                {taskTitle && (
                  <span className="block text-sm font-semibold text-foreground line-clamp-2">
                    {taskTitle}
                  </span>
                )}
                {projectName && (
                  <span className="block text-xs text-muted-foreground">
                    {projectName}
                  </span>
                )}
              </DialogDescription>
            )}
          </DialogHeader>

          <div className="my-2 rounded-xl border border-border bg-muted/30 p-5 text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border bg-background">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  !session
                    ? "bg-muted-foreground/50"
                    : isRunning
                    ? "bg-emerald-500 animate-pulse"
                    : isPendingLog
                    ? "bg-amber-500"
                    : "bg-slate-400"
                )}
              />
              <span>{statusLabel}</span>
            </div>

            <div className="font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
              {totalFormatted}
            </div>

            {session && !isResumable && priorSeconds > 0 && (
              <div className="space-y-1 pt-0.5 text-xs text-muted-foreground">
                <div className="inline-flex items-center gap-1.5 font-medium text-foreground/90">
                  <Clock className="h-3.5 w-3.5 text-[#EB5A1E]" />
                  <span>
                    {t("taskTimer.currentSessionPreview", {
                      session: segmentFormatted,
                      hours: formatHours(roundedHours),
                      defaultValue: `This session: ${segmentFormatted} (will log ${formatHours(roundedHours)})`,
                    })}
                  </span>
                </div>
                <div className="text-[11.5px] text-muted-foreground">
                  {t("taskTimer.previouslyLoggedLabel", {
                    prior: priorFormatted,
                    defaultValue: `Previously logged: ${priorFormatted}`,
                  })}
                </div>
              </div>
            )}

            {session && !isResumable && priorSeconds === 0 && (
              <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {t("taskTimer.roundedPreview", {
                    hours: formatHours(roundedHours),
                    defaultValue: `Recorded duration: ${formatHours(roundedHours)} (locked)`,
                  })}
                </span>
              </div>
            )}

            {isResumable && (
              <p className="text-xs text-muted-foreground">
                {priorSeconds > 0
                  ? t("taskTimer.pausedLoggedWithTotalHint", {
                      prior: priorFormatted,
                      defaultValue: `Previously logged: ${priorFormatted}. Resume to continue counting or Finish to close.`,
                    })
                  : t("taskTimer.pausedLoggedHint", {
                      defaultValue:
                        "Previous segment logged. Resume to track a new session or Finish to close.",
                    })}
              </p>
            )}

            {!session && priorSeconds > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("taskTimer.previouslyLoggedLabel", {
                  prior: priorFormatted,
                  defaultValue: `Previously logged: ${priorFormatted}`,
                })}
              </p>
            )}

            {effectiveEstimatedHours != null && (
              <div className="mt-3 pt-3 border-t border-border/70 text-start space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="text-muted-foreground">
                    {t("taskTimer.estimatedLabel", {
                      hours: formatHours(effectiveEstimatedHours),
                      defaultValue: `Estimated: ${formatHours(effectiveEstimatedHours)}`,
                    })}
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      overEstimateHours > 0
                        ? "text-destructive"
                        : "text-foreground"
                    )}
                  >
                    {overEstimateHours > 0
                      ? t("taskTimer.overEstimateBy", {
                          hours: formatHours(overEstimateHours),
                          defaultValue: `Over by ${formatHours(overEstimateHours)}`,
                        })
                      : t("taskTimer.remainingEstimateLabel", {
                          hours: formatHours(remainingEstimateHours ?? 0),
                          defaultValue: `Remaining: ${formatHours(remainingEstimateHours ?? 0)}`,
                        })}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-border/80 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      overEstimateHours > 0 ? "bg-destructive" : "bg-[#EB5A1E]"
                    )}
                    style={{ width: `${estimateProgressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {!session && (
              <Button
                type="button"
                disabled={isMutating}
                onClick={handleStart}
                className={cn("w-full gap-2", primaryBtnClass)}
              >
                <Play className="h-4 w-4" />
                <span>{t("taskTimer.startTimer", { defaultValue: "Start Timer" })}</span>
              </Button>
            )}

            {isRunning && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isMutating}
                  onClick={handlePause}
                  className={cn("flex-1 gap-1.5", pauseBtnClass)}
                >
                  <Pause className="h-4 w-4" />
                  <span>{t("taskTimer.pause", { defaultValue: "Pause" })}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isMutating}
                  onClick={handleFinish}
                  className={cn("flex-1 gap-1.5", finishBtnClass)}
                >
                  <Square className="h-4 w-4" />
                  <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
                </Button>
              </>
            )}

            {isResumable && (
              <>
                {!isDoneStatus && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isMutating}
                    onClick={handleResume}
                    className={cn("flex-1 gap-1.5", startBtnClass)}
                  >
                    <Play className="h-4 w-4" />
                    <span>{t("taskTimer.resume", { defaultValue: "Resume" })}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={isMutating}
                  onClick={handleFinish}
                  className={cn("flex-1 gap-1.5", finishBtnClass)}
                >
                  <Square className="h-4 w-4" />
                  <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
                </Button>
              </>
            )}

            {isPendingLog && (
              <div className="w-full space-y-2.5">
                <div className="rounded-lg border border-amber-200 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/30 px-3 py-2 text-start text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    {t("taskTimer.pendingLogNotice", {
                      defaultValue:
                        "Pending log required. Add this recorded time to your log entries to unlock Resume, Finish, and other tasks.",
                    })}
                  </span>
                </div>
                <Button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setModalOpen(false);
                    navigateToSubmitLog(session);
                  }}
                  className={cn("w-full gap-1.5", primaryBtnClass)}
                >
                  <span>
                    {t("taskTimer.completePendingLog", {
                      defaultValue: "Complete Pending Log",
                    })}
                  </span>
                  <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled
                    className={cn("flex-1 gap-1.5", startBtnClass)}
                  >
                    <Play className="h-4 w-4" />
                    <span>{t("taskTimer.resume", { defaultValue: "Resume" })}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled
                    className={cn("flex-1 gap-1.5", finishBtnClass)}
                  >
                    <Square className="h-4 w-4" />
                    <span>{t("taskTimer.finishTimer", { defaultValue: "Finish Timer" })}</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
          {showComplete && (
            <Button
              type="button"
              variant="ghost"
              disabled={isMutating}
              onClick={askComplete}
              className="w-full gap-1.5 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{t("taskTimer.completeTask", { defaultValue: "Complete Task" })}</span>
            </Button>
          )}
        </DialogContent>
      </Dialog>
      {confirmDialog}

      <PendingLogRequiredDialog
        open={pendingDialogOpen}
        onOpenChange={setPendingDialogOpen}
        pendingSession={pendingLogSession}
        onGoToPendingLog={navigateToSubmitLog}
      />
    </div>
  );
}
