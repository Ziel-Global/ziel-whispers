import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { leavesApi } from "@/lib/api/leaves";
import { translateError } from "@/lib/errorTranslator";
import { CAPACITY_SETTING_KEYS, type CapacityKind } from "@/lib/leaveCapacity";

type Rule = { enabled: boolean; max: string };
const KINDS: CapacityKind[] = ["leave", "remote"];

export function LeaveCapacitySettingsCard() {
  const { t } = useTranslation(["leave", "common"]);
  const queryClient = useQueryClient();
  const [rules, setRules] = useState<Record<CapacityKind, Rule>>({
    leave: { enabled: false, max: "1" },
    remote: { enabled: false, max: "1" },
  });
  const [saving, setSaving] = useState(false);

  const { data: stored } = useQuery({
    queryKey: ["capacity-settings"],
    queryFn: async () => {
      const res = await leavesApi.getCapacitySettings();
      return res.settings;
    },
  });

  useEffect(() => {
    if (!stored) return;
    setRules(
      Object.fromEntries(
        KINDS.map((k) => [
          k,
          {
            enabled: stored[CAPACITY_SETTING_KEYS[k].enabled] === "true",
            max: stored[CAPACITY_SETTING_KEYS[k].max] || "1",
          },
        ])
      ) as Record<CapacityKind, Rule>
    );
  }, [stored]);

  const handleSave = async () => {
    if (KINDS.some((k) => rules[k].enabled && !(Number.isInteger(Number(rules[k].max)) && Number(rules[k].max) >= 1))) {
      toast.error(t("leave:capacity.invalidMax"));
      return;
    }
    setSaving(true);
    try {
      await leavesApi.updateCapacitySettings(rules);
      queryClient.invalidateQueries({ queryKey: ["capacity-settings"] });
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      queryClient.invalidateQueries({ queryKey: ["capacity-full-dates"] });
      toast.success(t("leave:capacity.saved"));
    } catch (e: any) {
      toast.error(translateError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-6 shadow-sm space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-bold text-[#17171A]">{t("leave:capacity.title")}</h3>
          <p className="text-[12px] text-[#8B8B92] mt-0.5 max-w-[560px] leading-relaxed">{t("leave:capacity.desc")}</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 py-2 text-[13px] transition-colors shadow-sm disabled:opacity-50 shrink-0"
        >
          <Save className="h-3.5 w-3.5 text-white" />
          {saving ? t("common:saving") : t("common:save")}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {KINDS.map((k) => (
          <div key={k} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={`capacity-${k}`} className="block text-[12.5px] font-semibold text-[#4B4B52]">
                {t(`leave:capacity.${k}Label`)}
              </label>
              <Switch
                checked={rules[k].enabled}
                onCheckedChange={(v) => setRules((r) => ({ ...r, [k]: { ...r[k], enabled: v } }))}
                aria-label={t(`leave:capacity.${k}Label`)}
              />
            </div>
            <input
              id={`capacity-${k}`}
              type="number"
              min="1"
              value={rules[k].max}
              disabled={!rules[k].enabled}
              onChange={(e) => setRules((r) => ({ ...r, [k]: { ...r[k], max: e.target.value } }))}
              className="w-full bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none font-sans shadow-sm disabled:opacity-50"
            />
            {k === "leave" && (
              <p className="text-[12px] text-[#8B8B92] leading-relaxed pt-0.5">{t("leave:capacity.leaveHelp")}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
