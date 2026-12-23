import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Timer, Play, Pause, Square, PenLine } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTaskTimers } from "@/hooks/useTaskTimers";
import { formatTimerDuration, roundSecondsToLogHours } from "@/lib/taskTimer";
import { getLocalizedText } from "@/lib/localizedContent";
import { formatHours, formatNumber } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function ActiveTimersPopover() {
  const { t } = useTranslation("common");
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const {
    isEligible,
    isClockedIn,
    sessions,
    runningCount,
    isMutating,
    getElapsedSeconds,
    pauseTimer,
    resumeTimer,
    completeTimer,
    navigateToSubmitLog,
  } = useTaskTimers();

  if (!isEligible || sessions.length === 0) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none",
            runningCount > 0
              ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          )}
          aria-label={t("taskTimer.activeTimersTitle", { defaultValue: "Active Task Timers" })}
        >
          <Timer className={cn("h-3.5 w-3.5", runningCount > 0 && "animate-pulse")} />
          <span className="hidden sm:inline">
            {runningCount > 0
              ? t("taskTimer.runningBadge", {
                  count: runningCount,
                  defaultValue: `${formatNumber(runningCount)} Running`,
                })
              : t("taskTimer.unloggedBadge", {
                  count: sessions.length,
                  defaultValue: `${formatNumber(sessions.length)} Pending Log`,
                })}
          </span>
          <span className="sm:hidden">{formatNumber(sessions.length)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] p-0 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-border bg-muted/40 flex items-center justify-between">
          <div className="text-xs font-semibold text-foreground">
            {t("taskTimer.activeTimersTitle", { defaultValue: "Task Timers" })}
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
            const elapsedSec = getElapsedSeconds(session);
            const elapsedLabel = formatTimerDuration(elapsedSec, language);
            const roundedHours = roundSecondsToLogHours(elapsedSec);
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
                    {projectName && (
                      <div className="text-[11px] text-muted-foreground truncate">
                        {projectName}
                      </div>
                    )}
                  </div>
                  <div className="text-end shrink-0">
                    <div
                      className={cn(
                        "font-mono text-xs font-bold",
                        session.status === "running"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-foreground"
                      )}
                    >
                      {elapsedLabel}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      ~ {formatHours(roundedHours)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-medium capitalize text-muted-foreground">
                    {session.status === "running"
                      ? t("taskTimer.statusRunning", { defaultValue: "Running" })
                      : session.status === "paused"
                      ? t("taskTimer.statusPaused", { defaultValue: "Paused" })
                      : t("taskTimer.statusCompleted", { defaultValue: "Completed" })}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {session.status === "running" && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => pauseTimer(session.id)}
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
                          onClick={() => completeTimer(session.id)}
                          className="h-6 px-2 text-[11px] gap-1 border-emerald-300 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900"
                        >
                          <Square className="h-3 w-3" />
                          <span>{t("taskTimer.complete", { defaultValue: "Complete" })}</span>
                        </Button>
                      </>
                    )}

                    {session.status === "paused" && (
                      <>
                        {!isDoneTask && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isMutating}
                            onClick={() => {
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
                          size="sm"
                          disabled={isMutating}
                          onClick={() => {
                            setOpen(false);
                            navigateToSubmitLog(session);
                          }}
                          className="h-6 px-2 text-[11px] gap-1"
                        >
                          <PenLine className="h-3 w-3" />
                          <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
                        </Button>
                      </>
                    )}

                    {session.status === "completed" && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => {
                          setOpen(false);
                          navigateToSubmitLog(session);
                        }}
                        className="h-6 px-2 text-[11px] gap-1"
                      >
                        <PenLine className="h-3 w-3" />
                        <span>{t("taskTimer.submitLog", { defaultValue: "Submit Log" })}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
