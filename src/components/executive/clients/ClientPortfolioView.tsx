import React from "react";
import { useTranslation } from "react-i18next";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  Cell,
  ReferenceLine,
} from "recharts";
import { Briefcase, AlertTriangle, ExternalLink } from "lucide-react";
import { ClientPortfolioItem } from "@/hooks/useComplianceAndClientData";
import { useNavigate } from "react-router-dom";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";

interface ClientPortfolioViewProps {
  clients: ClientPortfolioItem[];
}

export function ClientPortfolioView({ clients }: ClientPortfolioViewProps) {
  const { t } = useTranslation(["executive", "common"]);
  const navigate = useNavigate();

  // Pareto Concentration Data
  const paretoData = clients.slice(0, 8).map((c) => ({
    name: c.name.length > 12 ? `${c.name.substring(0, 10)}...` : c.name,
    concentration: c.concentrationPercent,
    hours: c.periodHours,
    isFlagged: c.isHighConcentration,
  }));

  const hasHighConcentrationRisk = clients.some((c) => c.isHighConcentration);
  const pct25 = formatPercent(25);

  return (
    <div className="space-y-4">
      {/* Risk Alert Banner (Blueprint Section 2.6: Flags client > 25% of company hours) */}
      {hasHighConcentrationRisk && (
        <div className="p-3 bg-amber-50 border border-amber-200 dark:bg-amber-950/20 dark:border-amber-800 rounded-xl flex items-center justify-between text-xs text-amber-900 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>{t("executive:clients.concentrationRiskLabel")}</strong>{" "}
              {t("executive:clients.concentrationRiskDesc", { pct: pct25 })}
            </span>
          </div>
          <Badge variant="outline" className="border-amber-300 text-amber-800 font-semibold text-[10px]">
            {t("executive:clients.paretoThresholdBreached")}
          </Badge>
        </div>
      )}

      {/* 1. Client Concentration Pareto Chart */}
      <AnalyticsChartCard
        question={t("executive:clients.pareto.question")}
        title={t("executive:clients.pareto.title")}
        subtitle={t("executive:clients.pareto.subtitle", { pct: pct25 })}
        formula={t("executive:clients.pareto.formula")}
        target={t("executive:clients.pareto.target", { pct: pct25 })}
        targetMet={!hasHighConcentrationRisk}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-1.5 font-medium text-start">{t("executive:clients.directory.colClient")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:clients.directory.colHoursLogged")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:clients.pareto.companyShare")}</th>
                <th className="py-1.5 font-medium text-center">{t("executive:clients.directory.colStatus")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {clients.map((c) => (
                <tr key={c.id}>
                  <td className="py-1.5 font-semibold">{c.name}</td>
                  <td className="py-1.5 text-end font-mono">{formatHours(c.periodHours, c.periodHours % 1 === 0 ? 0 : 1)}</td>
                  <td className="py-1.5 text-end font-bold">{formatPercent(c.concentrationPercent)}</td>
                  <td className="py-1.5 text-center">
                    <span className={c.isHighConcentration ? "text-rose-600 font-bold" : "text-emerald-600"}>
                      {c.isHighConcentration
                        ? t("executive:clients.pareto.highConcentration", { pct: pct25 })
                        : t("executive:clients.pareto.balanced")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <div className="h-56 w-full">
          {paretoData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
              {t("executive:clients.pareto.empty")}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={paretoData} margin={{ top: 15, right: 20, bottom: 5, left: -10 }}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(val: number) => formatPercent(val)}
                />
                <RechartsTooltip
                  formatter={(val: any) => [
                    formatPercent(Number(val)),
                    t("executive:clients.pareto.companyShare"),
                  ]}
                />
                <ReferenceLine
                  y={25}
                  stroke="#ef4444"
                  strokeDasharray="3 3"
                  label={{
                    value: t("executive:clients.pareto.maxCap", { pct: pct25 }),
                    fill: "#ef4444",
                    fontSize: 10,
                    position: "top",
                  }}
                />
                <Bar dataKey="concentration" radius={[4, 4, 0, 0]}>
                  {paretoData.map((entry, index) => (
                    <Cell key={`cell-pareto-${index}`} fill={entry.isFlagged ? "#ef4444" : "#3b82f6"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </AnalyticsChartCard>

      {/* 2. Client Portfolio Master Table */}
      <Card className="p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-card">
        <div className="flex items-center justify-between pb-3 border-b">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
              <Briefcase className="h-4 w-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-foreground">{t("executive:clients.directory.title")}</h4>
              <p className="text-[11px] text-muted-foreground">
                {t("executive:clients.directory.subtitle")}
              </p>
            </div>
          </div>
          <Badge variant="secondary" className="text-[10px]">
            {t("executive:clients.directory.clientsCount", { count: formatNumber(clients.length) })}
          </Badge>
        </div>

        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2.5 font-medium text-start">{t("executive:clients.directory.colClientAccount")}</th>
                <th className="py-2.5 font-medium text-center">{t("executive:clients.directory.colStatus")}</th>
                <th className="py-2.5 font-medium text-end">{t("executive:clients.directory.colActiveProjects")}</th>
                <th className="py-2.5 font-medium text-end">{t("executive:clients.directory.colHoursLogged")}</th>
                <th className="py-2.5 font-medium text-end">{t("executive:clients.directory.colPortfolioShare")}</th>
                <th className="py-2.5 font-medium text-end">{t("executive:clients.directory.colPendingActions")}</th>
                <th className="py-2.5 font-medium text-end pe-1">{t("executive:clients.directory.colAction")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    {t("executive:clients.directory.empty")}
                  </td>
                </tr>
              ) : (
                clients.map((c) => (
                  <tr key={c.id} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.015]">
                    <td className="py-2.5 font-semibold text-foreground">{c.name}</td>
                    <td className="py-2.5 text-center">
                      <Badge variant="outline" className="text-[9.5px] uppercase">
                        {t(`common:statuses.${c.status}`, { defaultValue: c.status })}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-end font-medium">{formatNumber(c.activeProjectsCount)}</td>
                    <td className="py-2.5 text-end font-mono font-semibold text-foreground">
                      {formatHours(c.periodHours, c.periodHours % 1 === 0 ? 0 : 1)}
                    </td>
                    <td className="py-2.5 text-end font-bold">
                      <span className={c.isHighConcentration ? "text-rose-600" : "text-primary"}>
                        {formatPercent(c.concentrationPercent)}
                      </span>
                    </td>
                    <td className="py-2.5 text-end font-medium">
                      {c.pendingActionItems > 0 ? (
                        <span className="text-amber-600 font-semibold">
                          {t("executive:clients.directory.openCount", { count: formatNumber(c.pendingActionItems) })}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{formatNumber(0)}</span>
                      )}
                    </td>
                    <td className="py-2.5 text-end pe-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-primary font-medium"
                        onClick={() => navigate("/clients")}
                      >
                        {t("executive:clients.directory.viewAccount")}{" "}
                        <ExternalLink className="h-3 w-3 ms-1 rtl-flip" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

