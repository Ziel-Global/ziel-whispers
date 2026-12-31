import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { afterQuickLog, TASK_TIMERS_QUERY_KEY } from "@/hooks/useTaskTimers";
import { textToHtml } from "@/components/exceptions/exceptionUtils";
import { logsApi } from "@/lib/api/logs";
import { formatExactSecondsClock, formatExactSecondsHuman, getErrorGuidance } from "@/lib/api/sessionContracts";

const MIN_TEXT = 10;
const MAX_TEXT = 2000;

/** The company's active categories. `current` keeps an old log's retired category in the list. */
export function useLogCategories(enabled = true, current?: string | null) {
  const { t } = useTranslation("logs");
  const { data = [] } = useQuery({
    queryKey: ["work-log-categories"],
    queryFn: async () => (await logsApi.getCategories()).categories,
    enabled,
    staleTime: 5 * 60_000,
  });
  const all = !current || data.some((c) => c.code === current)
    ? data
    : [...data, { code: current, label: current.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) }];
  return all.map((c) => ({ code: c.code, label: t(`categories.${c.code}`, { defaultValue: c.label }) }));
}

/** Amber bar shown on every page while a log is owed or a missed log has no explanation yet. */
export function PendingLogBanner() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const { state, closingCountdownSeconds, openQuickLog } = useWorkSession();
  const pending = state?.pending_obligations ?? [];
  const unexplained = (state?.open_exceptions ?? []).filter(
    (e) => e.exception_type.startsWith("MISSED_LOG") && !e.employee_explanation
  );
  const box =
    "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";

  if (pending.length > 0) {
    const first = pending[0];
    return (
      <div className={box} role="status">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="min-w-0">
            <strong>{t("quickLog.bannerTitle", { defaultValue: "Log needed:" })}</strong>{" "}
            {first.task_title} · {formatExactSecondsHuman(first.captured_seconds)}
            {pending.length > 1 &&
              ` · ${t("quickLog.more", { count: pending.length - 1, defaultValue: `+${pending.length - 1} more` })}`}
            {closingCountdownSeconds !== null && (
              <strong className="tabular-nums">
                {" · "}
                {t("quickLog.timeLeft", {
                  time: formatExactSecondsClock(closingCountdownSeconds),
                  defaultValue: `${formatExactSecondsClock(closingCountdownSeconds)} left`,
                })}
              </strong>
            )}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => openQuickLog(first.id)}
          className="h-7 gap-1 bg-[#EB5A1E] text-white hover:bg-[#C64715] text-xs font-semibold shrink-0"
        >
          {t("quickLog.addLog", { defaultValue: "Add log" })}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </Button>
      </div>
    );
  }

  if (unexplained.length > 0) {
    return (
      <div className={box} role="status">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="min-w-0">
            <strong>{t("quickLog.missedTitle", { defaultValue: "Missed log:" })}</strong>{" "}
            {unexplained[0].task_title} · {formatExactSecondsHuman(unexplained[0].captured_seconds)}.{" "}
            {t("quickLog.missedHint", { defaultValue: "Tell your reviewer what you worked on." })}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs shrink-0"
          onClick={() => navigate("/leave/my?tab=corrections")}
        >
          {t("quickLog.explain", { defaultValue: "Explain" })}
        </Button>
      </div>
    );
  }
  return null;
}

/** Mounted once per top bar. Gives the whole app one quick-log window and one pending-log bar. */
export function QuickLogHost() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    state,
    isEligible,
    isFetching,
    closingCountdownSeconds,
    refreshState,
    runIdempotentCommand,
    registerQuickLogHandler,
    registerPendingBannerSlot,
  } = useWorkSession();

  const [target, setTarget] = useState<string | null>(null); // obligation id or timer session id
  const [category, setCategory] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const retryKey = useRef<string | undefined>(undefined);
  const categories = useLogCategories(isEligible && target !== null);

  useEffect(() => {
    if (!isEligible) return;
    registerQuickLogHandler((id) => {
      setText("");
      retryKey.current = undefined;
      setTarget(id ?? "");
      void refreshState();
    });
    registerPendingBannerSlot(() => <PendingLogBanner />);
    return () => {
      registerQuickLogHandler(null);
      registerPendingBannerSlot(null);
    };
  }, [isEligible, refreshState, registerQuickLogHandler, registerPendingBannerSlot]);

  const pending = state?.pending_obligations ?? [];
  const item = target ? pending.find((o) => o.id === target || o.timer_session_id === target) : pending[0];
  const length = text.trim().length;
  const valid = Boolean(item && category && length >= MIN_TEXT && length <= MAX_TEXT);

  const close = useCallback(() => {
    afterQuickLog.run = null;
    setTarget(null);
  }, []);

  const save = async () => {
    if (!item || !valid || saving) return;
    setSaving(true);
    try {
      await runIdempotentCommand(
        "quick_log",
        (key) => {
          retryKey.current = key;
          return logsApi.quickLog(item.timer_session_id, { category, description: textToHtml(text) }, key);
        },
        { reuseKey: retryKey.current }
      );
      const next = afterQuickLog.run;
      toast.success(t("quickLog.saved", { defaultValue: "Log added to your drafts" }));
      close();
      await Promise.all([
        refreshState(),
        ...[TASK_TIMERS_QUERY_KEY, "my-draft-logs", "log-submit-timer-session"].map((k) =>
          queryClient.invalidateQueries({ queryKey: [k] })
        ),
      ]);
      next?.();
    } catch (err: any) {
      // After a lost connection the same key is sent again, so the log is never saved twice
      if (err?.code !== "UNKNOWN_OUTCOME") retryKey.current = undefined;
      toast.error(getErrorGuidance(err?.code, err?.message).message);
      void refreshState();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !saving && close()}>
      <DialogContent className="sm:max-w-[460px]" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="text-base">
            {t("quickLog.title", { defaultValue: "What did you work on?" })}
          </DialogTitle>
          <DialogDescription className="text-start">
            {item
              ? `${item.task_title ?? ""}${item.project_name ? ` · ${item.project_name}` : ""}`
              : isFetching
              ? t("quickLog.loading", { defaultValue: "Loading…" })
              : t("quickLog.none", { defaultValue: "No log is waiting. You are up to date." })}
          </DialogDescription>
        </DialogHeader>

        {item && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Clock className="h-4 w-4" />
                {t("quickLog.recorded", { defaultValue: "Recorded time" })}
              </span>
              <strong className="font-mono tabular-nums">{formatExactSecondsClock(item.captured_seconds)}</strong>
            </div>
            {closingCountdownSeconds !== null && (
              <p className="text-xs text-amber-800 dark:text-amber-300">
                {t("quickLog.closing", {
                  time: formatExactSecondsClock(closingCountdownSeconds),
                  defaultValue: `Your session is closing. Save within ${formatExactSecondsClock(closingCountdownSeconds)} or this time goes to a reviewer.`,
                })}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="quick-log-category">{t("quickLog.category", { defaultValue: "Category" })}</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="quick-log-category">
                  <SelectValue placeholder={t("quickLog.categoryPlaceholder", { defaultValue: "Choose a category" })} />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quick-log-text">{t("quickLog.description", { defaultValue: "Description" })}</Label>
              <Textarea
                id="quick-log-text"
                rows={4}
                maxLength={MAX_TEXT}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-describedby="quick-log-hint"
              />
              <p id="quick-log-hint" className="text-xs text-muted-foreground">
                {length < MIN_TEXT
                  ? t("quickLog.minText", { count: MIN_TEXT, defaultValue: `At least ${MIN_TEXT} characters` })
                  : `${length} / ${MAX_TEXT}`}
              </p>
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  close();
                  navigate(`/logs/submit?timerSessionId=${encodeURIComponent(item.timer_session_id)}`);
                }}
              >
                {t("quickLog.fullForm", { defaultValue: "Open full form" })}
              </Button>
              <Button type="submit" disabled={!valid || saving} className="gap-2">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("quickLog.save", { defaultValue: "Save log" })}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
