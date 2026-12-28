import { useTranslation } from "react-i18next";
import { Timer, Lock } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  formatTimerDuration,
  roundSecondsToLogHours,
  type TaskTimerSession,
} from "@/lib/taskTimer";
import { formatHours } from "@/lib/formatters";
import { getLocalizedText } from "@/lib/localizedContent";

export interface TimerPrefillBannerProps {
  session: TaskTimerSession | null;
  onClear?: () => void;
}

export function TimerPrefillBanner({ session }: TimerPrefillBannerProps) {
  const { t } = useTranslation("common");
  const { language } = useLanguage();

  if (!session) return null;

  const trackedFormatted = formatTimerDuration(session.accumulated_seconds, language);
  const roundedHours = roundSecondsToLogHours(session.accumulated_seconds);
  const taskTitle = getLocalizedText(
    session.tasks?.title || "",
    session.tasks?.translations,
    "title",
    language
  );
  const statusLabel =
    session.status === "completed"
      ? t("taskTimer.statusCompleted", { defaultValue: "Finished" })
      : t("taskTimer.statusPaused", { defaultValue: "Paused" });

  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-[#EB5A1E]/25 bg-[#FDECE3]/60 dark:bg-primary/10 px-4 py-3 text-sm">
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EB5A1E] text-white">
          <Timer className="h-4 w-4" />
        </span>
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
            <span>
              {t("taskTimer.prefillBannerTitle", {
                status: statusLabel,
                defaultValue: `Pre-filled from Task Based Logs (${statusLabel})`,
              })}
              {taskTitle ? ` — ${taskTitle}` : ""}
            </span>
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
            <Lock className="h-3 w-3 shrink-0 text-[#EB5A1E]" />
            <span>
              {t("taskTimer.prefillBannerDesc", {
                tracked: trackedFormatted,
                hours: formatHours(roundedHours),
                defaultValue: `Tracked: ${trackedFormatted} → Pre-filled as ${formatHours(roundedHours)} (locked).`,
              })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
