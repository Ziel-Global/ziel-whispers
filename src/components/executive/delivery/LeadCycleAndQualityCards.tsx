import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Timer, Clock, RefreshCcw, Target, Info } from "lucide-react";
import { formatHours as formatHrs, formatNumber, formatPercent } from "@/lib/formatters";

interface LeadCycleAndQualityCardsProps {
  metrics: {
    medianCycleHours: number;
    medianLeadHours: number;
    cycleSampleCount?: number;
    leadSampleCount?: number;
    onTimeDeliveryRate: number;
    reworkRate: number;
    reworkTransitions?: number;
    totalTransitions?: number;
    goalsProgressPct: number | null;
    totalGoals: number;
    completedGoals: number;
  };
}

function CardFormulaTooltip({ formula, basis }: { formula: string; basis: string }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="p-0.5 text-muted-foreground/60 hover:text-foreground transition-colors shrink-0"
            aria-label="Metric formula and data basis"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs p-2.5 space-y-1.5">
          <p className="font-bold text-[11px] text-primary">Formula & Data Basis</p>
          <p className="font-mono text-[11px] text-foreground">{formula}</p>
          <p className="text-[11px] text-muted-foreground border-t border-border/40 pt-1">{basis}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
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

  const hasCycleData = (metrics.cycleSampleCount ?? 0) > 0;
  const cycleHealthy = hasCycleData && metrics.medianCycleHours <= 72; // Target: < 3 days (72h)

  const hasLeadData = (metrics.leadSampleCount ?? 0) > 0;
  const leadHealthy = hasLeadData && metrics.medianLeadHours <= 168; // Target: < 7 days (168h)

  const hasTransitionData = (metrics.totalTransitions ?? 0) > 0;
  const reworkHealthy = metrics.reworkRate <= 10;

  const hasGoals = metrics.totalGoals > 0 && metrics.goalsProgressPct !== null;
  const goalsHealthy = hasGoals && (metrics.goalsProgressPct ?? 0) >= 80;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* 1. Cycle Time */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-xs font-semibold text-muted-foreground truncate">
              {t("executive:delivery.cards.medianCycleTime")}
            </span>
            <CardFormulaTooltip
              formula="Median(completed_at − started_at)"
              basis={`Calculated across ${formatNumber(metrics.cycleSampleCount ?? 0)} completed tasks with a recorded start time. Target: < 3 days (72h).`}
            />
          </div>
          <div className="p-1 rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/40 shrink-0">
            <Timer className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {hasCycleData ? formatDuration(metrics.medianCycleHours) : "—"}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.medianCycleDesc")}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.cycleTarget", { count: formatNumber(3) })}</span>
          <Badge
            variant="outline"
            className={`text-[9.5px] ${
              !hasCycleData
                ? "bg-muted text-muted-foreground border-border"
                : cycleHealthy
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {!hasCycleData
              ? "No Data"
              : cycleHealthy
              ? t("executive:delivery.cards.healthy")
              : t("executive:delivery.cards.attention")}
          </Badge>
        </div>
      </Card>

      {/* 2. Lead Time */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-xs font-semibold text-muted-foreground truncate">
              {t("executive:delivery.cards.medianLeadTime")}
            </span>
            <CardFormulaTooltip
              formula="Median(completed_at − created_at)"
              basis={`Calculated across ${formatNumber(metrics.leadSampleCount ?? 0)} completed tasks from creation to completion. Target: < 7 days (168h).`}
            />
          </div>
          <div className="p-1 rounded-md bg-purple-50 text-purple-600 dark:bg-purple-950/40 shrink-0">
            <Clock className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {hasLeadData ? formatDuration(metrics.medianLeadHours) : "—"}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t("executive:delivery.cards.medianLeadDesc")}
          </p>
        </div>
        <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
          <span>{t("executive:delivery.cards.leadTarget", { count: formatNumber(7) })}</span>
          <Badge
            variant="outline"
            className={`text-[9.5px] ${
              !hasLeadData
                ? "bg-muted text-muted-foreground border-border"
                : leadHealthy
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {!hasLeadData
              ? "No Data"
              : leadHealthy
              ? t("executive:delivery.cards.onTrack")
              : t("executive:delivery.cards.attention")}
          </Badge>
        </div>
      </Card>

      {/* 3. Rework & Reopen Rate */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-xs font-semibold text-muted-foreground truncate">
              {t("executive:delivery.cards.reworkRate")}
            </span>
            <CardFormulaTooltip
              formula="(Backward QA/Done → In Progress transitions / Total transitions) × 100"
              basis={`${formatNumber(metrics.reworkTransitions ?? 0)} rework transitions out of ${formatNumber(metrics.totalTransitions ?? 0)} recorded status changes in task_status_history. Target: ≤ 10%.`}
            />
          </div>
          <div className="p-1 rounded-md bg-amber-50 text-amber-600 dark:bg-amber-950/40 shrink-0">
            <RefreshCcw className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {hasTransitionData ? formatPercent(metrics.reworkRate) : "—"}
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
              !hasTransitionData
                ? "bg-muted text-muted-foreground border-border"
                : reworkHealthy
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {!hasTransitionData
              ? "No Data"
              : reworkHealthy
              ? t("executive:delivery.cards.passing")
              : t("executive:delivery.cards.attention")}
          </Badge>
        </div>
      </Card>

      {/* 4. Strategic Goals / OKRs */}
      <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-xs font-semibold text-muted-foreground truncate">
              {t("executive:delivery.cards.goalsProgress")}
            </span>
            <CardFormulaTooltip
              formula="(Completed goals / Total project goals) × 100"
              basis={`Reads from the project goals table (${formatNumber(metrics.completedGoals)} of ${formatNumber(metrics.totalGoals)} goals completed). Target: ≥ 80%.`}
            />
          </div>
          <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 shrink-0">
            <Target className="h-4 w-4" />
          </div>
        </div>
        <div className="my-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {hasGoals ? formatPercent(metrics.goalsProgressPct!) : "N/A"}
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
          <Badge
            variant="outline"
            className={`text-[9.5px] ${
              !hasGoals
                ? "bg-muted text-muted-foreground border-border"
                : goalsHealthy
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-700 border-amber-200"
            }`}
          >
            {!hasGoals
              ? "No Goals"
              : goalsHealthy
              ? t("executive:delivery.cards.aligned")
              : t("executive:delivery.cards.attention")}
          </Badge>
        </div>
      </Card>
    </div>
  );
}

