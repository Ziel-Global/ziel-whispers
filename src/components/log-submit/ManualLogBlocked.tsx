import { useTranslation } from "react-i18next";
import { ArrowRight, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown in place of the log form when there is no recorded time to log. */
export function ManualLogBlocked({
  usesTimer,
  onTasks,
  onCorrection,
}: {
  usesTimer: boolean;
  onTasks: () => void;
  onCorrection: () => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="flex flex-col items-center text-center py-6 px-4 space-y-3">
      <div className="w-11 h-11 rounded-xl bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center">
        <Timer className="h-5 w-5" />
      </div>
      <div className="space-y-1 max-w-md">
        <h2 className="text-base font-semibold text-foreground">{t("taskTimer.manualBlockedTitle")}</h2>
        {usesTimer && <p className="text-sm text-muted-foreground leading-relaxed">{t("taskTimer.manualBlockedDesc")}</p>}
        <p className="text-sm text-muted-foreground leading-relaxed">{t("taskTimer.manualBlockedNoTimer")}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {usesTimer && (
          <Button type="button" onClick={onTasks} className="gap-1.5 bg-[#EB5A1E] text-white hover:bg-[#C64715] hover:text-white">
            {t("taskTimer.goToTasks")}
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCorrection}>
          {t("taskTimer.askCorrection")}
        </Button>
      </div>
    </div>
  );
}
