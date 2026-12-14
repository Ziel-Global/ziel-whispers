import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Timer, Clock, RefreshCcw, Target } from "lucide-react";
import { formatHours as formatHrs, formatNumber, formatPercent } from "@/lib/formatters";

interface LeadCycleAndQualityCardsProps {
  metrics: {
    medianCycleHours: number;
    medianLeadHours: number;
    onTimeDeliveryRate: number;
    reworkRate: number;
    goalsProgressPct: number;
    totalGoals: number;
    completedGoals: number;
  };
}

export function LeadCycleAndQualityCards({ metrics }: LeadCycleAndQualityCardsProps) {
  const { t } = useTranslation(["executive", "common"]);

  const formatDuration = (hrs: number) => {
    if (hrs < 24) return formatHrs(hrs, hrs % 1 === 0 ? 0 : 1);
    const days = Math.round((hrs / 24) * 10) / 10;
    return t("executive:delivery.cards.daysShort", {
      value: formatNumber(days, { minimumFractionDigits: days % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 }),
    });
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* 1. Cycle Time */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("executive:delivery.cards.medianCycleTime")}
          </span>
          <div className="p-1 rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/40">
            <Timer className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatDuration(metrics.medianCycleHours)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.medianCycleDesc")}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.cycleTarget", { count: formatNumber(3) })}</span>
          <Badge variant="outline" className="text-[9.5px] bg-emerald-50 text-emerald-700 border-emerald-200">
            {t("executive:delivery.cards.healthy")}
          </Badge>
        </div>
      </Card>

      {/* 2. Lead Time */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("executive:delivery.cards.medianLeadTime")}
          </span>
          <div className="p-1 rounded-md bg-purple-50 text-purple-600 dark:bg-purple-950/40">
            <Clock className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatDuration(metrics.medianLeadHours)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.medianLeadDesc")}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.leadTarget", { count: formatNumber(7) })}</span>
          <Badge variant="outline" className="text-[9.5px] bg-emerald-50 text-emerald-700 border-emerald-200">
            {t("executive:delivery.cards.onTrack")}
          </Badge>
        </div>
      </Card>

      {/* 3. Rework & Reopen Rate */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("executive:delivery.cards.reworkRate")}
          </span>
          <div className="p-1 rounded-md bg-amber-50 text-amber-600 dark:bg-amber-950/40">
            <RefreshCcw className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatPercent(metrics.reworkRate)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.reworkDesc")}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.reworkTarget", { pct: formatPercent(10) })}</span>
          <Badge
            variant="outline"
            className={`text-[9.5px] ${
              metrics.reworkRate <= 10
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {metrics.reworkRate <= 10
              ? t("executive:delivery.cards.passing")
              : t("executive:delivery.cards.attention")}
          </Badge>
        </div>
      </Card>

      {/* 4. Strategic Goals / OKRs */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("executive:delivery.cards.goalsProgress")}
          </span>
          <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
            <Target className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatPercent(metrics.goalsProgressPct)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.goalsDesc", {
              completed: formatNumber(metrics.completedGoals),
              total: formatNumber(metrics.totalGoals),
            })}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.goalsTarget", { pct: formatPercent(80) })}</span>
          <Badge variant="outline" className="text-[9.5px] bg-emerald-50 text-emerald-700 border-emerald-200">
            {t("executive:delivery.cards.aligned")}
          </Badge>
        </div>
      </Card>
    </div>
  );
}

