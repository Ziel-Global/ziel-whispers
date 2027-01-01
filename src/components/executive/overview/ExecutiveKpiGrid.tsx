import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Info,
  TrendingUp,
  TrendingDown,
  Minus,
  Users,
  Briefcase,
  AlertTriangle,
  Clock,
  FileText,
  Target,
  Activity,
  DollarSign,
  Calendar,
} from "lucide-react";

const KPI_ICON_META: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; tone: string; accentValue?: boolean }
> = {
  active_employees: { icon: Users, tone: "blue" },
  company_utilization: { icon: Activity, tone: "orange", accentValue: true },
  billable_utilization: { icon: DollarSign, tone: "orange" },
  active_projects: { icon: Briefcase, tone: "blue" },
  projects_at_risk: { icon: AlertTriangle, tone: "red" },
  today_attendance: { icon: Calendar, tone: "green" },
  log_compliance: { icon: FileText, tone: "purple" },
  on_time_delivery: { icon: Target, tone: "green" },
  open_blockers: { icon: AlertTriangle, tone: "red" },
  bench_hours: { icon: Clock, tone: "orange" },
};
import { ExecutiveKpiItem } from "@/hooks/useExecutiveAnalyticsData";
import { formatHours, formatNumber, formatPercent, isArabicActive, toArabicDigits } from "@/lib/formatters";

interface ExecutiveKpiGridProps {
  items: ExecutiveKpiItem[];
}

export function ExecutiveKpiGrid({ items }: ExecutiveKpiGridProps) {
  const { t } = useTranslation(["executive", "common"]);

  const localizeUnit = (unit?: string) => {
    if (!unit) return undefined;
    if (unit === "%") return isArabicActive() ? "٪" : "%";
    return t(`executive:overview.kpi.units.${unit}`, { defaultValue: unit });
  };

  const localizeSubValue = (kpi: ExecutiveKpiItem) => {
    if (!kpi.subValue) return undefined;
    const sub = kpi.subValue;

    let m = sub.match(/^(\d+)\s+total users$/);
    if (m) return t("executive:overview.kpi.cards.active_employees.subValue", { total: formatNumber(Number(m[1])) });

    m = sub.match(/^(\d+)h logged \/ (\d+)h net cap$/);
    if (m) {
      return t("executive:overview.kpi.cards.company_utilization.subValue", {
        logged: formatHours(Number(m[1]), 0),
        capacity: formatHours(Number(m[2]), 0),
      });
    }

    m = sub.match(/^(\d+)h billable hours$/);
    if (m) return t("executive:overview.kpi.cards.billable_utilization.subValue", { hours: formatHours(Number(m[1]), 0) });

    m = sub.match(/^(\d+)\s+on track$/);
    if (m) return t("executive:overview.kpi.cards.active_projects.subValue", { count: formatNumber(Number(m[1])) });

    m = sub.match(/^(\d+)%\s+of portfolio$/);
    if (m) return t("executive:overview.kpi.cards.projects_at_risk.subValue", { pct: formatPercent(Number(m[1])) });

    m = sub.match(/^(\d+)\s+present \((\d+) onsite, (\d+) WFH\)$/);
    if (m) {
      return t("executive:overview.kpi.cards.today_attendance.subValue", {
        present: formatNumber(Number(m[1])),
        onsite: formatNumber(Number(m[2])),
        remote: formatNumber(Number(m[3])),
      });
    }

    m = sub.match(/^(\d+)h submitted$/);
    if (m) return t("executive:overview.kpi.cards.log_compliance.subValue", { hours: formatHours(Number(m[1]), 0) });

    m = sub.match(/^(\d+)\s+completed tasks$/);
    if (m) return t("executive:overview.kpi.cards.on_time_delivery.subValue", { count: formatNumber(Number(m[1])) });

    m = sub.match(/^(\d+)\s+stale \(> 3 days\)$/);
    if (m) return t("executive:overview.kpi.cards.open_blockers.subValue", { count: formatNumber(Number(m[1])) });

    m = sub.match(/^(\d+)%\s+unutilized capacity$/);
    if (m) return t("executive:overview.kpi.cards.bench_hours.subValue", { pct: formatPercent(Number(m[1])) });

    return toArabicDigits(sub);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
      {items.map((kpi) => {
        const isPositiveDelta = (kpi.deltaPercent ?? 0) > 0;
        const isNegativeDelta = (kpi.deltaPercent ?? 0) < 0;
        const localizedTitle = t(`executive:overview.kpi.cards.${kpi.id}.title`, { defaultValue: kpi.title });
        const localizedFormula = t(`executive:overview.kpi.cards.${kpi.id}.formula`, { defaultValue: kpi.formula });
        const localizedTarget = kpi.target
          ? t(`executive:overview.kpi.cards.${kpi.id}.target`, { defaultValue: toArabicDigits(kpi.target) })
          : undefined;
        const formattedValue =
          typeof kpi.value === "number" ? formatNumber(kpi.value) : toArabicDigits(kpi.value);
        const localizedUnit = localizeUnit(kpi.unit);
        const localizedSub = localizeSubValue(kpi);
        const meta: {
          icon: React.ComponentType<{ className?: string }>;
          tone: string;
          accentValue?: boolean;
        } = KPI_ICON_META[kpi.id] ?? { icon: Activity, tone: "orange" };
        const IconComp = meta.icon;

        return (
          <Card
            key={kpi.id}
            className={`zr-stat ${meta.accentValue ? "orange" : ""}`}
          >
            {/* Header: Title + Formula Tooltip + Tinted Icon */}
            <div className="zr-stat-top">
              <div className="flex items-center gap-1 min-w-0">
                <span className="zr-stat-label line-clamp-1">{localizedTitle}</span>
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="p-0.5 text-muted-foreground/60 hover:text-foreground transition-colors shrink-0"
                        aria-label={t("executive:overview.kpi.formulaInfoAria")}
                      >
                        <Info className="h-3 w-3" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs text-xs font-mono p-2">
                      <p className="font-bold text-[11px] text-primary mb-1">
                        {t("executive:overview.kpi.standardFormula")}
                      </p>
                      <p className="text-muted-foreground">{localizedFormula}</p>
                      {localizedTarget && (
                        <p className="mt-1.5 pt-1.5 border-t border-border/40 text-[10px] text-foreground font-sans font-medium">
                          {t("executive:overview.kpi.targetBenchmark")}{" "}
                          <span className="font-bold">{localizedTarget}</span>
                        </p>
                      )}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <span className={`zr-stat-icon ${meta.tone}`}>
                <IconComp className="h-3.5 w-3.5" />
              </span>
            </div>

            {/* Metric Value & Unit */}
            <div className="my-1.5">
              <div className="flex items-baseline gap-1">
                <span className="zr-stat-value">{formattedValue}</span>
                {localizedUnit && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {localizedUnit}
                  </span>
                )}
              </div>

              {localizedSub && (
                <p className="text-[10.8px] text-[#77777b] mt-1 line-clamp-1">
                  {localizedSub}
                </p>
              )}
            </div>

            {/* Bottom Row: Comparison Delta + Target Met Pill */}
            <div className="zr-stat-bottom pt-2 border-t border-[#efeeec]">
              {kpi.deltaPercent !== undefined ? (
                <div
                  className={`flex items-center gap-0.5 font-semibold ${
                    isPositiveDelta
                      ? "text-[#15803d]"
                      : isNegativeDelta
                      ? "text-[#b0443e]"
                      : "text-muted-foreground"
                  }`}
                >
                  {isPositiveDelta ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : isNegativeDelta ? (
                    <TrendingDown className="h-3 w-3" />
                  ) : (
                    <Minus className="h-3 w-3" />
                  )}
                  <span>
                    {isPositiveDelta
                      ? `+${formatPercent(kpi.deltaPercent, kpi.deltaPercent % 1 === 0 ? 0 : 1)}`
                      : formatPercent(kpi.deltaPercent, kpi.deltaPercent % 1 === 0 ? 0 : 1)}
                  </span>
                </div>
              ) : (
                <span className="text-[10px] text-[#8a8c92]">
                  {t("executive:overview.kpi.baseline")}
                </span>
              )}

              {localizedTarget && (
                <span className={`zr-pill ${kpi.targetMet ? "green" : "amber"}`}>
                  {kpi.targetMet
                    ? t("executive:overview.kpi.targetMet")
                    : t("executive:overview.kpi.offTarget")}
                </span>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

