import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { roundSecondsToLogHours, type TaskTimerSession } from "@/lib/taskTimer";
import { formatHours } from "@/lib/formatters";

export interface PendingLogRequiredDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingSession: TaskTimerSession | null;
  onGoToPendingLog: (session: TaskTimerSession) => void;
}

export function PendingLogRequiredDialog({
  open,
  onOpenChange,
  pendingSession,
  onGoToPendingLog,
}: PendingLogRequiredDialogProps) {
  const { t } = useTranslation("common");
  const { language } = useLanguage();

  if (!pendingSession) return null;

  const taskTitle = getLocalizedText(
    pendingSession.tasks?.title || "your paused task",
    pendingSession.tasks?.translations,
    "title",
    language
  );
  const recordedHours = formatHours(
    roundSecondsToLogHours(pendingSession.accumulated_seconds)
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[420px]"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <span className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 inline-flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <span>
              {t("taskTimer.pendingLogModalTitle", {
                defaultValue: "Pending Log Required",
              })}
            </span>
          </DialogTitle>
          <DialogDescription className="pt-2 text-start text-sm leading-relaxed">
            {t("taskTimer.pendingLogModalDesc", {
              task: taskTitle,
              hours: recordedHours,
              defaultValue: `First add the pending log for "${taskTitle}" (${recordedHours}) to your log entries before starting or resuming another task.`,
            })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 sm:gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("close", { defaultValue: "Close" })}
          </Button>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onGoToPendingLog(pendingSession);
            }}
            className="gap-1.5 bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white font-semibold"
          >
            <span>
              {t("taskTimer.goToPendingLog", {
                defaultValue: "Add Pending Log",
              })}
            </span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
