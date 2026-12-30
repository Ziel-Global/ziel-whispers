import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DurationInput } from "@/components/ui/duration-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { logsApi } from "@/lib/api/logs";
import { reconciliationApi } from "@/lib/api/reconciliation";
import { createOperationKey, getErrorGuidance } from "@/lib/api/sessionContracts";
import { formatHours } from "@/lib/formatters";
import { stripHtml } from "@/lib/utils";

const TYPES = [
  { k: "FORGOTTEN_START", l: "I forgot to start the timer" },
  { k: "SUBMITTED_LOG_CORRECTION", l: "A submitted log has the wrong time" },
  { k: "ATTENDANCE_DISCREPANCY", l: "My clock-in or clock-out is wrong" },
] as const;

/** Mount it only while open, so every request starts empty. */
export function RequestCorrectionDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { t } = useTranslation("common");
  const today = getPKTDateString();
  const [type, setType] = useState<(typeof TYPES)[number]["k"]>("FORGOTTEN_START");
  const [date, setDate] = useState(today);
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [logId, setLogId] = useState("");
  const [hours, setHours] = useState(0);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const retryKey = useRef<string | null>(null);

  const needsTask = type === "FORGOTTEN_START";
  const needsLog = type === "SUBMITTED_LOG_CORRECTION";
  const { data: context } = useQuery({
    queryKey: ["correction-projects", today],
    queryFn: () => logsApi.getSubmitContext(today, today),
    enabled: needsTask,
  });
  const { data: projectContext } = useQuery({
    queryKey: ["correction-tasks", projectId],
    queryFn: () => logsApi.getSubmitProjectContext(projectId),
    enabled: needsTask && Boolean(projectId),
  });
  const { data: dayLogs, isLoading: logsLoading } = useQuery({
    queryKey: ["correction-logs", date],
    queryFn: () => logsApi.getSubmittedDateLogs(date),
    enabled: needsLog && Boolean(date),
  });

  const valid =
    Boolean(date) &&
    date <= today &&
    text.trim().length >= 10 &&
    (!needsTask || (Boolean(taskId) && hours > 0)) &&
    (!needsLog || (Boolean(logId) && hours > 0));

  const send = async () => {
    setSaving(true);
    try {
      retryKey.current ??= createOperationKey("request_correction");
      await reconciliationApi.requestCorrection(
        {
          type,
          work_date: date,
          explanation: text.trim(),
          task_id: needsTask ? taskId : undefined,
          log_id: needsLog ? logId : undefined,
          seconds: needsTask || needsLog ? Math.round(hours * 3600) : 0,
        },
        retryKey.current
      );
      toast.success(t("exceptions.explanationSent", { defaultValue: "Sent to your reviewer" }));
      onSent();
      onClose();
    } catch (err: any) {
      if (err?.code) retryKey.current = null;
      toast.error(getErrorGuidance(err?.code, err?.message).message);
    } finally {
      setSaving(false);
    }
  };

  const pick = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    options: Array<{ id: string; label: string }>,
    placeholder: string
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={options.length === 0}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("exceptions.askTitle", { defaultValue: "Ask for a correction" })}</DialogTitle>
          <DialogDescription className="text-start">
            {t("exceptions.askDesc", { defaultValue: "Your reviewer checks it before anything changes." })}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !saving) void send();
          }}
        >
          {pick(
            "correction-type",
            t("exceptions.whatIsWrong", { defaultValue: "What is wrong?" }),
            type,
            (v) => setType(v as typeof type),
            TYPES.map((x) => ({ id: x.k, label: t(`exceptions.ask.${x.k}`, { defaultValue: x.l }) })),
            ""
          )}
          <div className="space-y-1.5">
            <Label htmlFor="correction-date">{t("exceptions.date", { defaultValue: "Work date" })}</Label>
            <Input
              id="correction-date"
              type="date"
              max={today}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setLogId("");
              }}
            />
          </div>
          {needsTask && (
            <>
              {pick(
                "correction-project",
                t("exceptions.project", { defaultValue: "Project" }),
                projectId,
                (v) => {
                  setProjectId(v);
                  setTaskId("");
                },
                (context?.projects ?? []).map((p: any) => ({ id: p.id, label: p.name })),
                t("exceptions.chooseProject", { defaultValue: "Choose a project" })
              )}
              {pick(
                "correction-task",
                t("exceptions.task", { defaultValue: "Task" }),
                taskId,
                setTaskId,
                (projectContext?.availableTasks ?? []).map((x: any) => ({ id: x.id, label: x.title })),
                t("exceptions.chooseTask", { defaultValue: "Choose a task" })
              )}
            </>
          )}
          {needsLog && (
            <>
              {pick(
                "correction-log",
                t("exceptions.log", { defaultValue: "Log" }),
                logId,
                setLogId,
                (dayLogs?.logs ?? []).map((l: any) => ({
                  id: l.id,
                  label: `${formatHours(l.hours)} · ${stripHtml(l.description).slice(0, 60)}`,
                })),
                t("exceptions.chooseLog", { defaultValue: "Choose a log" })
              )}
              {!logsLoading && dayLogs?.logs.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("exceptions.noLogs", { defaultValue: "No submitted logs on this date." })}
                </p>
              )}
            </>
          )}
          {(needsTask || needsLog) && (
            <div className="space-y-1.5">
              <Label>{t("exceptions.correctTime", { defaultValue: "Correct time" })}</Label>
              <DurationInput value={hours} onChange={setHours} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="correction-text">{t("exceptions.explain", { defaultValue: "Explain what happened" })}</Label>
            <Textarea id="correction-text" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {t("quickLog.minText", { count: 10, defaultValue: "At least 10 characters" })}
            </p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valid || saving} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("exceptions.send", { defaultValue: "Send to reviewer" })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
