import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Pause, Square, PenLine, Timer, Clock } from "lucide-react";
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
import { formatTimerDuration, roundSecondsToLogHours } from "@/lib/taskTimer";
import { formatHours } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface TaskTimerControlProps {
  taskId: string;
  taskTitle?: string;
  projectName?: string;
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

  const {
    userId,
    isEligible,
    isClockedIn,
    isCollaboratorOnTask,
    isMutating,
    getSessionForTask,
    getElapsedSeconds,
    startTimer,
    pauseTimer,
    resumeTimer,
    completeTimer,
    navigateToSubmitLog,
  } = useTaskTimers();

  const canTrackThisTask =
    typeof isAssignedOrCollaborator === "boolean"
      ? isAssignedOrCollaborator
      : Boolean(userId && (assignedTo === userId || isCollaboratorOnTask(taskId)));

  if (!isEligible || !canTrackThisTask) return null;

  const session = getSessionForTask(taskId);

  // If task is already done and there's no unlogged timer session, hide timer controls
  if (isDoneStatus && !session) return null;

  const stop = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  const handleStart = async (e: React.MouseEvent) => {
    e.stopPropagation();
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
    if (!session) return;
    await pauseTimer(session.id);
  };

  const handleResume = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session) return;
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

  const handleComplete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session) return;
    await completeTimer(session.id);
  };

  const handleSubmitLog = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session) return;
    setModalOpen(false);
    navigateToSubmitLog(session);
  };

  const elapsedSeconds = session ? getElapsedSeconds(session) : 0;
  const elapsedFormatted = formatTimerDuration(elapsedSeconds, language);
  const roundedHours = roundSecondsToLogHours(elapsedSeconds);

  // Consistent, high-contrast button styles (explicit hover text colors so outline hover never turns white)
  const startBtnClass =
    "border-[#EB5A1E]/40 bg-white text-[#EB5A1E] hover:bg-[#FDECE3] hover:text-[#C64715] hover:border-[#EB5A1E]/60 font-semibold";
  const pauseBtnClass =
    "border-amber-300 bg-white text-amber-800 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-400 font-semibold";
  const completeBtnClass =
    "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900 hover:border-emerald-400 font-semibold";
  const submitBtnClass =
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
            <span>{t("taskTimer.start", { defaultValue: "Start Timer" })}</span>
          </Button>
        </div>
      );
    }

    return (
      <div className={cn("inline-flex flex-wrap items-center gap-2", className)} onClick={stop}>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-mono font-semibold rounded-md px-2.5 py-1 text-xs border",
            session.status === "running"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              : session.status === "paused"
              ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
              : "bg-muted text-foreground border-border"
          )}
        >
          <Timer className={cn("h-3.5 w-3.5", session.status === "running" && "animate-pulse")} />
          <span>{elapsedFormatted}</span>
        </span>

        {session.status === "running" && (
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
              onClick={handleComplete}
              className={cn(btnSize, completeBtnClass)}
            >
              <Square className="h-3.5 w-3.5" />
              <span>{t("taskTimer.complete", { defaultValue: "Complete" })}</span>
            </Button>
          </>
        )}

        {session.status === "paused" && (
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
              size="sm"
              disabled={isMutating}
              onClick={handleSubmitLog}
              className={cn(btnSize, submitBtnClass)}
            >
              <PenLine className="h-3.5 w-3.5" />
              <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
            </Button>
          </>
        )}

        {session.status === "completed" && (
          <Button
            type="button"
            size="sm"
            disabled={isMutating}
            onClick={handleSubmitLog}
            className={cn(btnSize, submitBtnClass)}
          >
            <PenLine className="h-3.5 w-3.5" />
            <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
          </Button>
        )}
      </div>
    );
  }

  // ── Modal-trigger mode (clean compact icon/pill → opens Task Timer Modal) ─
  const statusLabel = !session
    ? t("taskTimer.statusIdle", { defaultValue: "Ready to track" })
    : session.status === "running"
    ? t("taskTimer.statusRunning", { defaultValue: "Running" })
    : session.status === "paused"
    ? t("taskTimer.statusPaused", { defaultValue: "Paused" })
    : t("taskTimer.statusCompleted", { defaultValue: "Completed" });

  const renderTrigger = () => {
    if (!session) {
      if (triggerVariant === "table") {
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setModalOpen(true);
            }}
            className="w-[26px] h-[26px] rounded-[7px] bg-[#FDECE3] hover:bg-[#FAD9C8] text-[#EB5A1E] flex items-center justify-center transition-colors shrink-0"
            title={t("taskTimer.openTimer", { defaultValue: "Task Timer" })}
            aria-label={t("taskTimer.openTimer", { defaultValue: "Task Timer" })}
          >
            <Timer className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        );
      }

      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-black/[0.08] bg-[#F9F9F8] hover:bg-[#FDECE3] hover:border-[#EB5A1E]/30 text-[#4B4B52] hover:text-[#EB5A1E] text-[11px] font-medium transition-colors"
          title={t("taskTimer.openTimer", { defaultValue: "Task Timer" })}
        >
          <Timer className="h-3.5 w-3.5" />
          <span>{t("taskTimer.timerLabel", { defaultValue: "Timer" })}</span>
        </button>
      );
    }

    // Active / paused / completed compact pill trigger
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setModalOpen(true);
        }}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-[7px] px-2 h-[26px] font-mono text-[11px] font-semibold border transition-colors shrink-0",
          session.status === "running"
            ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 hover:text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
            : session.status === "paused"
            ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 hover:text-amber-900 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
            : "bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100 hover:text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-800"
        )}
        title={t("taskTimer.openTimer", { defaultValue: "Open Task Timer" })}
      >
        <Timer className={cn("h-3 w-3 shrink-0", session.status === "running" && "animate-pulse")} />
        <span>{elapsedFormatted}</span>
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
                {t("taskTimer.modalTitle", { defaultValue: "Task Timer" })}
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
                    : session.status === "running"
                    ? "bg-emerald-500 animate-pulse"
                    : session.status === "paused"
                    ? "bg-amber-500"
                    : "bg-primary"
                )}
              />
              <span>{statusLabel}</span>
            </div>

            <div className="font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
              {elapsedFormatted}
            </div>

            {session && (
              <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {t("taskTimer.roundedPreview", {
                    hours: formatHours(roundedHours),
                    defaultValue: `Will pre-fill as ${formatHours(roundedHours)} on Submit Log`,
                  })}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {!session && (
              <Button
                type="button"
                disabled={isMutating}
                onClick={handleStart}
                className={cn("w-full gap-2", submitBtnClass)}
              >
                <Play className="h-4 w-4" />
                <span>{t("taskTimer.startTimer", { defaultValue: "Start Timer" })}</span>
              </Button>
            )}

            {session?.status === "running" && (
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
                  onClick={handleComplete}
                  className={cn("flex-1 gap-1.5", completeBtnClass)}
                >
                  <Square className="h-4 w-4" />
                  <span>{t("taskTimer.complete", { defaultValue: "Complete" })}</span>
                </Button>
              </>
            )}

            {session?.status === "paused" && (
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
                  disabled={isMutating}
                  onClick={handleSubmitLog}
                  className={cn("flex-1 gap-1.5", submitBtnClass)}
                >
                  <PenLine className="h-4 w-4" />
                  <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
                </Button>
              </>
            )}

            {session?.status === "completed" && (
              <Button
                type="button"
                disabled={isMutating}
                onClick={handleSubmitLog}
                className={cn("w-full gap-1.5", submitBtnClass)}
              >
                <PenLine className="h-4 w-4" />
                <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
