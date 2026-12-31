import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Confirms "Pause, log & switch" and "Complete task". */
export function TimerConfirmDialog({
  kind,
  taskTitle,
  onClose,
  onConfirm,
}: {
  kind: "switch" | "complete" | null;
  taskTitle: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("common");
  const isSwitch = kind === "switch";
  return (
    <AlertDialog open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent onClick={(e) => e.stopPropagation()}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isSwitch
              ? t("taskTimer.switchTitle", { defaultValue: "Switch task?" })
              : t("taskTimer.completeTaskTitle", { defaultValue: "Complete this task?" })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isSwitch
              ? t("taskTimer.switchDesc", {
                  task: taskTitle,
                  defaultValue: `"${taskTitle}" is running. It will be paused, you add its log, then the new task starts.`,
                })
              : t("taskTimer.completeTaskDesc", {
                  task: taskTitle,
                  defaultValue: `"${taskTitle}" moves to done and its timer stops. You still add a log for any recorded time.`,
                })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel", { defaultValue: "Cancel" })}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {isSwitch
              ? t("taskTimer.switchAction", { defaultValue: "Pause, Log & Switch" })
              : t("taskTimer.completeTask", { defaultValue: "Complete Task" })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
