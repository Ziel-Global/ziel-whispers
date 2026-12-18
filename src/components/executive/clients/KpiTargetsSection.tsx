import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  loadKpiTargets,
  saveKpiTargets,
  resetKpiTargets,
  KpiTargetConfig,
} from "@/lib/kpiTargetConfig";
import { RotateCcw, Save, Sliders } from "lucide-react";
import { toast } from "sonner";

export function KpiTargetsSection() {
  const { t } = useTranslation(["executive", "common"]);
  const [config, setConfig] = useState<KpiTargetConfig>(loadKpiTargets);

  const handleSave = () => {
    saveKpiTargets(config);
    toast.success(t("executive:clients.kpiTargets.toastSaved"));
  };

  const handleReset = () => {
    const defaults = resetKpiTargets();
    setConfig(defaults);
    toast.info(t("executive:clients.kpiTargets.toastReset"));
  };

  return (
    <Card className="p-5 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground tracking-tight">
              {t("executive:clients.kpiTargets.title")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("executive:clients.kpiTargets.subtitle")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs h-7 gap-1 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" /> {t("executive:clients.kpiTargets.resetDefaults")}
          </Button>
          <Button size="sm" onClick={handleSave} className="text-xs h-7 gap-1 font-semibold">
            <Save className="h-3 w-3" /> {t("executive:clients.kpiTargets.saveChanges")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-foreground">
            {t("executive:clients.kpiTargets.minUtilization")}
          </label>
          <Input
            type="number"
            value={config.companyUtilizationMin}
            onChange={(e) => setConfig({ ...config, companyUtilizationMin: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-foreground">
            {t("executive:clients.kpiTargets.maxUtilization")}
          </label>
          <Input
            type="number"
            value={config.companyUtilizationMax}
            onChange={(e) => setConfig({ ...config, companyUtilizationMax: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-foreground">
            {t("executive:clients.kpiTargets.billableTarget")}
          </label>
          <Input
            type="number"
            value={config.billableUtilizationTarget}
            onChange={(e) => setConfig({ ...config, billableUtilizationTarget: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-foreground">
            {t("executive:clients.kpiTargets.targetGrossMargin")}
          </label>
          <Input
            type="number"
            value={config.grossMarginTarget}
            onChange={(e) => setConfig({ ...config, grossMarginTarget: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    </Card>
  );
}

