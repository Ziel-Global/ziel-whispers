import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  evaluateProjectFinancials,
  DEFAULT_COST_RATES,
  DEFAULT_BILL_RATE,
} from "@/lib/financialEngine";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { useKpiTargets } from "@/lib/kpiTargetConfig";

export function ProjectProfitabilityTable() {
  const { t } = useTranslation(["executive", "common"]);
  const { filters, resolvedRange } = useAnalyticsFilters();
  const kpiTargets = useKpiTargets();
  const { startDate, endDate } = resolvedRange;

  // 1. Fetch Projects
  const { data: projects = [] } = useQuery({
    queryKey: ["profitability-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, is_billable, billing_type, budget_hours, client_id, clients (name)")
        .order("name");
      if (error) throw error;
      return data || [];
    },
  });

  // 2. Fetch Logs (scoped to selected date range)
  const { data: logs = [] } = useQuery({
    queryKey: ["profitability-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, hours, log_date, users(department)")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
  });

  // 3. Fetch Users
  const { data: users = [] } = useQuery({
    queryKey: ["profitability-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, role")
        .eq("status", "active");
      if (error) throw error;
      return data || [];
    },
  });

  const costRates = useMemo(() => {
    const map = new Map<string, number>();
    users.forEach((u) => {
      map.set(u.id, DEFAULT_COST_RATES[u.role || "employee"] || 35);
    });
    return map;
  }, [users]);

  const scopedProjects = useMemo(() => {
    return projects.filter((p) => {
      if (filters.clientId && p.client_id !== filters.clientId) return false;
      if (filters.projectId && p.id !== filters.projectId) return false;
      if (filters.billableOnly && p.is_billable === false) return false;
      return true;
    });
  }, [projects, filters.clientId, filters.projectId, filters.billableOnly]);

  const scopedLogs = useMemo(() => {
    return logs.filter((l: any) => {
      if (filters.userId && l.user_id !== filters.userId) return false;
      if (filters.department && l.users?.department !== filters.department) return false;
      return true;
    });
  }, [logs, filters.userId, filters.department]);

  const { projectFinancials, portfolioSummary } = useMemo(() => {
    return evaluateProjectFinancials(scopedProjects as any, scopedLogs as any, costRates);
  }, [scopedProjects, scopedLogs, costRates]);

  const getMarginBand = (pct: number): "healthy" | "watch" | "danger" => {
    if (pct >= kpiTargets.grossMarginTarget) return "healthy";
    if (pct >= Math.max(0, kpiTargets.grossMarginTarget - 15)) return "watch";
    return "danger";
  };

  const portfolioMarginBand = getMarginBand(portfolioSummary.portfolioGrossMarginPct);

  const formatUsd = (amount: number) =>
    amount < 0 ? `-$${formatNumber(Math.abs(amount))}` : `$${formatNumber(amount)}`;

  return (
    <Card className="p-5 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div>
          <h3 className="text-sm font-bold text-foreground tracking-tight">
            {t("executive:portfolio.profitability.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("executive:portfolio.profitability.subtitle", { rate: formatUsd(DEFAULT_BILL_RATE) })}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-mono">
            {t("executive:portfolio.profitability.portfolioMargin", {
              pct: formatPercent(portfolioSummary.portfolioGrossMarginPct),
            })}
          </Badge>
          <Badge
            variant="outline"
            className={`text-xs font-semibold ${
              portfolioMarginBand === "healthy"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : portfolioMarginBand === "watch"
                ? "bg-amber-50 text-amber-700 border-amber-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {portfolioMarginBand === "healthy"
              ? t("executive:portfolio.profitability.healthyTargetMet")
              : portfolioMarginBand === "watch"
              ? t("executive:portfolio.profitability.watchMargin")
              : t("executive:portfolio.profitability.lowMargin")}
          </Badge>
        </div>
      </div>

      {/* Mini 4-KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-2.5 rounded-lg bg-muted/30 border text-xs">
          <span className="text-[10px] text-muted-foreground uppercase font-semibold">
            {t("executive:portfolio.profitability.totalRevenue")}
          </span>
          <p className="text-base font-bold text-foreground mt-0.5">
            {formatUsd(portfolioSummary.totalRevenue)}
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/30 border text-xs">
          <span className="text-[10px] text-muted-foreground uppercase font-semibold">
            {t("executive:portfolio.profitability.laborCost")}
          </span>
          <p className="text-base font-bold text-foreground mt-0.5">
            {formatUsd(portfolioSummary.totalLaborCost)}
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/30 border text-xs">
          <span className="text-[10px] text-muted-foreground uppercase font-semibold">
            {t("executive:portfolio.profitability.grossProfit")}
          </span>
          <p className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
            {formatUsd(portfolioSummary.totalGrossProfit)}
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/30 border text-xs">
          <span className="text-[10px] text-muted-foreground uppercase font-semibold">
            {t("executive:portfolio.profitability.targetMargin")}
          </span>
          <p className="text-base font-bold text-primary mt-0.5">
            {t("executive:portfolio.profitability.targetMarginValue", { pct: formatPercent(kpiTargets.grossMarginTarget) })}
          </p>
        </div>
      </div>

      {/* Profitability Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-start text-muted-foreground">
              <th className="py-2 font-semibold text-start">{t("executive:portfolio.profitability.colProject")}</th>
              <th className="py-2 font-semibold text-start">{t("executive:portfolio.profitability.colClient")}</th>
              <th className="py-2 text-end font-semibold">{t("executive:portfolio.profitability.colLogged")}</th>
              <th className="py-2 text-end font-semibold">{t("executive:portfolio.profitability.colRevenue")}</th>
              <th className="py-2 text-end font-semibold">{t("executive:portfolio.profitability.colLaborCost")}</th>
              <th className="py-2 text-end font-semibold">{t("executive:portfolio.profitability.colProfit")}</th>
              <th className="py-2 text-center font-semibold">{t("executive:portfolio.profitability.colMarginPct")}</th>
              <th className="py-2 text-center font-semibold">{t("executive:portfolio.profitability.colStatus")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
            {projectFinancials.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">
                  No projects matching current filter criteria.
                </td>
              </tr>
            ) : (
              projectFinancials.map((p) => (
              <tr key={p.projectId} className="hover:bg-black/[0.015]">
                <td className="py-2.5 font-semibold text-foreground">{p.projectName}</td>
                <td className="py-2.5 text-muted-foreground">{p.clientName}</td>
                <td className="py-2.5 text-end font-mono text-muted-foreground">
                  {formatHours(p.loggedHours, p.loggedHours % 1 === 0 ? 0 : 1)}
                </td>
                <td className="py-2.5 text-end font-mono font-bold text-foreground">
                  {formatUsd(p.revenue)}
                </td>
                <td className="py-2.5 text-end font-mono text-muted-foreground">
                  {formatUsd(p.laborCost)}
                </td>
                <td className={`py-2.5 text-end font-mono font-bold ${p.grossProfit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  {formatUsd(p.grossProfit)}
                </td>
                <td className="py-2.5 text-center font-mono font-bold">{formatPercent(p.grossMarginPct)}</td>
                <td className="py-2.5 text-center">
                  {(() => {
                    const rowBand = getMarginBand(p.grossMarginPct);
                    return (
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold ${
                          rowBand === "healthy"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : rowBand === "watch"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}
                      >
                        {rowBand === "healthy"
                          ? t("executive:portfolio.profitability.bandHealthy")
                          : rowBand === "watch"
                          ? t("executive:portfolio.profitability.bandWatch")
                          : t("executive:portfolio.profitability.bandLow")}
                      </Badge>
                    );
                  })()}
                </td>
              </tr>
            ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

