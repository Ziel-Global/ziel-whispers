import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { getLateDeductionSettings, setLateDeductionEnabled, fmtMinutes } from "@/lib/lateDeductions";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";

export function LateDeductionSettingsCard() {
  const { t } = useTranslation(["leave", "common"]);
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<null | boolean>(null);
  const [saving, setSaving] = useState(false);

  const { data: settings, isLoading, error } = useQuery({
    queryKey: ["late-deduction-settings"],
    queryFn: getLateDeductionSettings,
  });

  const apply = async (enabled: boolean) => {
    setSaving(true);
    try {
      await setLateDeductionEnabled(enabled);
      toast.success(
        enabled ? t("leave:admin.settings.turnedOnToast") : t("leave:admin.settings.turnedOffToast")
      );
      queryClient.invalidateQueries({ queryKey: ["late-deduction-settings"] });
      queryClient.invalidateQueries({ queryKey: ["late-deduction-summary"] });
      queryClient.invalidateQueries({ queryKey: ["admin-late-deduction-periods"] });
    } catch (e: any) {
      toast.error(translateError(e));
    } finally {
      setSaving(false);
      setConfirm(null);
    }
  };

  if (error) return null; // feature not installed on this database yet

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-6 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-bold text-[#17171A]">{t("leave:admin.settings.lateTitle")}</h3>
          <p className="text-[12px] text-[#8B8B92] mt-0.5 max-w-[560px] leading-relaxed">
            {t("leave:admin.settings.lateDesc")}
          </p>
        </div>
        <Switch
          checked={!!settings?.enabled}
          disabled={!isAdmin || isLoading || saving}
          onCheckedChange={(v) => setConfirm(v)}
          aria-label={t("leave:admin.settings.lateTitle")}
        />
      </div>

      <div className="flex flex-wrap gap-6 text-[12.5px] text-[#4B4B52]">
        <span>
          {t("leave:admin.settings.statusLabel")}{" "}
          <strong className={settings?.enabled ? "text-[#1B8A46]" : "text-[#8B8B92]"}>
            {settings?.enabled ? t("leave:admin.settings.on") : t("leave:admin.settings.off")}
          </strong>
        </span>
        {settings?.enabled && settings.enabled_on && (
          <span>
            {t("leave:admin.settings.countingSince")}{" "}
            <strong>{formatDate(new Date(settings.enabled_on + "T00:00:00"), "d MMM yyyy")}</strong>
          </span>
        )}
        {settings && (
          <span>
            {t("leave:admin.settings.oneWorkingDay")}{" "}
            <strong>{t("leave:lateCard.minUnit", { count: formatNumber(settings.day_length_minutes) })}</strong>{" "}
            {t("leave:admin.settings.defaultShiftNote", {
              formatted: toArabicDigits(fmtMinutes(settings.day_length_minutes)),
            })}
          </span>
        )}
      </div>
      {!isAdmin && <p className="text-[12px] text-[#8B8B92]">{t("leave:admin.settings.onlyAdmin")}</p>}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm ? t("leave:admin.settings.turnOnTitle") : t("leave:admin.settings.turnOffTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm ? t("leave:admin.settings.turnOnDesc") : t("leave:admin.settings.turnOffDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(e) => { e.preventDefault(); apply(!!confirm); }}>
              {saving
                ? t("common:saving")
                : confirm
                  ? t("leave:admin.settings.turnOnBtn")
                  : t("leave:admin.settings.turnOffBtn")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
