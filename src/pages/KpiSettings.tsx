import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnalyticsBreadcrumbs, BreadcrumbSegment } from "@/components/analytics/AnalyticsBreadcrumbs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  loadKpiTargets,
  saveKpiTargets,
  resetKpiTargets,
  KpiTargetConfig,
} from "@/lib/kpiTargetConfig";
import { Sliders, RotateCcw, Save, CheckCircle2, Target } from "lucide-react";
import { toast } from "sonner";

export default function KpiSettingsPage() {
  const { t } = useTranslation("analytics");
  const [config, setConfig] = useState<KpiTargetConfig>(loadKpiTargets);

  const breadcrumbs: BreadcrumbSegment[] = [
    { label: t("executive.title"), href: "/analytics" },
    { label: t("kpiSettings.breadcrumb"), level: "company" },
  ];

  const handleSave = () => {
    saveKpiTargets(config);
    toast.success(t("kpiSettings.savedToast"));
  };

  const handleReset = () => {
    const defaults = resetKpiTargets();
    setConfig(defaults);
    toast.info(t("kpiSettings.resetToast"));
  };

  return (
    <div className="flex flex-col gap-5 max-w-4xl mx-auto w-full pb-16">
      {/* 1. Header Toolbar & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="space-y-1">
          <AnalyticsBreadcrumbs segments={breadcrumbs} />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("kpiSettings.title")}
          </h1>
          <p className="text-xs text-muted-foreground">
            {t("kpiSettings.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs h-8 gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" />
            {t("kpiSettings.resetDefaults")}
          </Button>

          <Button size="sm" onClick={handleSave} className="text-xs h-8 gap-1.5 font-semibold">
            <Save className="h-3.5 w-3.5" />
            {t("kpiSettings.saveTargets")}
          </Button>
        </div>
      </div>

      {/* 2. Target Configuration Cards */}
      <div className="space-y-4">
        {/* Workforce Utilization & Burnout */}
        <Card className="p-5 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
            <Target className="h-4 w-4 text-primary" />
            <div>
              <h3 className="text-sm font-bold text-foreground">{t("kpiSettings.workforceTitle")}</h3>
              <p className="text-xs text-muted-foreground">{t("kpiSettings.workforceSubtitle")}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.minUtilization")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.minUtilizationHelp")}</p>
              <Input
                type="number"
                value={config.companyUtilizationMin}
                onChange={(e) => setConfig({ ...config, companyUtilizationMin: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.maxUtilization")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.maxUtilizationHelp")}</p>
              <Input
                type="number"
                value={config.companyUtilizationMax}
                onChange={(e) => setConfig({ ...config, companyUtilizationMax: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.burnoutThreshold")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.burnoutThresholdHelp")}</p>
              <Input
                type="number"
                value={config.burnoutUtilizationPct}
                onChange={(e) => setConfig({ ...config, burnoutUtilizationPct: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
        </Card>

        {/* Delivery SLAs & Compliance */}
        <Card className="p-5 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-foreground">{t("kpiSettings.deliveryTitle")}</h3>
              <p className="text-xs text-muted-foreground">{t("kpiSettings.deliverySubtitle")}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.billableTarget")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.billableTargetHelp")}</p>
              <Input
                type="number"
                value={config.billableUtilizationTarget}
                onChange={(e) => setConfig({ ...config, billableUtilizationTarget: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.logCompliance")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.logComplianceHelp")}</p>
              <Input
                type="number"
                value={config.logComplianceTarget}
                onChange={(e) => setConfig({ ...config, logComplianceTarget: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.onTimeDelivery")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.onTimeDeliveryHelp")}</p>
              <Input
                type="number"
                value={config.onTimeDeliveryTarget}
                onChange={(e) => setConfig({ ...config, onTimeDeliveryTarget: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
        </Card>

        {/* Project Health & Financial Margin */}
        <Card className="p-5 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
            <Sliders className="h-4 w-4 text-purple-600" />
            <div>
              <h3 className="text-sm font-bold text-foreground">{t("kpiSettings.financialTitle")}</h3>
              <p className="text-xs text-muted-foreground">{t("kpiSettings.financialSubtitle")}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.grossMarginTarget")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.grossMarginTargetHelp")}</p>
              <Input
                type="number"
                value={config.grossMarginTarget}
                onChange={(e) => setConfig({ ...config, grossMarginTarget: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.budgetBurnWarning")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.budgetBurnWarningHelp")}</p>
              <Input
                type="number"
                value={config.budgetBurnWarningPct}
                onChange={(e) => setConfig({ ...config, budgetBurnWarningPct: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground">{t("kpiSettings.maxBlockerAge")}</label>
              <p className="text-[10px] text-muted-foreground mb-1">{t("kpiSettings.maxBlockerAgeHelp")}</p>
              <Input
                type="number"
                value={config.maxBlockerAgeDays}
                onChange={(e) => setConfig({ ...config, maxBlockerAgeDays: Number(e.target.value) })}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

