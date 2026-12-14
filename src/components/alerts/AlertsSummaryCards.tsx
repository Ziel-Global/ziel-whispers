import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { ShieldAlert, AlertTriangle, BellOff } from "lucide-react";
import { formatNumber } from "@/lib/formatters";

interface AlertsSummaryCardsProps {
  totalActive: number;
  critical: number;
  warning: number;
  snoozed: number;
}

export function AlertsSummaryCards({
  totalActive,
  critical,
  warning,
  snoozed,
}: AlertsSummaryCardsProps) {
  const { t } = useTranslation("analytics");

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {/* 1. Total Active */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold tracking-tight uppercase text-muted-foreground">
            {t("alertsCenter.summary.activeAlerts")}
          </span>
          <div className="flex items-baseline gap-1 my-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatNumber(totalActive)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-medium">
            {t("alertsCenter.summary.requiringAttention")}
          </p>
        </div>
        <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
          <ShieldAlert className="h-5 w-5" />
        </div>
      </Card>

      {/* 2. Critical Breaches */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold tracking-tight uppercase text-rose-600 dark:text-rose-400">
            {t("alertsCenter.summary.criticalBreaches")}
          </span>
          <div className="flex items-baseline gap-1 my-1">
            <span className="text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">
              {formatNumber(critical)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-medium">
            {t("alertsCenter.summary.slaAndBurnout")}
          </p>
        </div>
        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
          <ShieldAlert className="h-5 w-5" />
        </div>
      </Card>

      {/* 3. Operational Warnings */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold tracking-tight uppercase text-amber-600 dark:text-amber-400">
            {t("alertsCenter.summary.warnings")}
          </span>
          <div className="flex items-baseline gap-1 my-1">
            <span className="text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
              {formatNumber(warning)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-medium">
            {t("alertsCenter.summary.thresholdWarnings")}
          </p>
        </div>
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
      </Card>

      {/* 4. Snoozed */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold tracking-tight uppercase text-muted-foreground">
            {t("alertsCenter.summary.snoozedAlerts")}
          </span>
          <div className="flex items-baseline gap-1 my-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatNumber(snoozed)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-medium">
            {t("alertsCenter.summary.temporarilyMuted")}
          </p>
        </div>
        <div className="p-2.5 rounded-xl bg-muted text-muted-foreground">
          <BellOff className="h-5 w-5" />
        </div>
      </Card>
    </div>
  );
}

