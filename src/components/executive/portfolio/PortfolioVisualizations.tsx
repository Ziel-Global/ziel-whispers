import React from "react";
import { useTranslation } from "react-i18next";
import { ProjectPortfolioItem } from "@/hooks/useProjectAndDeliveryData";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ReferenceLine,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import { formatNumber, formatPercent } from "@/lib/formatters";

interface PortfolioVisualizationsProps {
  projects: ProjectPortfolioItem[];
}

export function PortfolioVisualizations({ projects }: PortfolioVisualizationsProps) {
  const { t } = useTranslation(["executive", "common"]);

  // 1. Burn vs. Progress Scatter points (Blueprint Sec 2.3 & 6.2: X = Progress %, Y = Burn %)
  const scatterData = projects.map((p) => ({
    name: p.name,
    progress: p.progressPercentage,
    burn: p.burnPercentage,
    health: p.scheduleHealth,
    z: 100,
  }));
  const maxBurn = Math.max(120, ...scatterData.map((d) => d.burn));

  // 2. Staffing: Allocated FTE vs. Logged FTE
  const staffingData = projects.slice(0, 6).map((p) => {
    const cleanName = p.name.replace(/^\[SEED\]\s*/i, "");
    return {
      name: cleanName.length > 14 ? `${cleanName.slice(0, 13)}…` : cleanName,
      allocated: p.allocatedFTE,
      logged: p.loggedFTE,
    };
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Progress vs. Burn (Ideal diagonal reference line) */}
      <AnalyticsChartCard
        question={t("executive:portfolio.visuals.burnVsProgress.question")}
        title={t("executive:portfolio.visuals.burnVsProgress.title")}
        subtitle={t("executive:portfolio.visuals.burnVsProgress.subtitle")}
        formula={t("executive:portfolio.visuals.burnVsProgress.formula")}
        target={t("executive:portfolio.visuals.burnVsProgress.target")}
        targetMet={true}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-1.5 font-medium text-start">
                  {t("executive:portfolio.visuals.burnVsProgress.colProject")}
                </th>
                <th className="py-1.5 font-medium text-end">
                  {t("executive:portfolio.visuals.burnVsProgress.colBurn")}
                </th>
                <th className="py-1.5 font-medium text-end">
                  {t("executive:portfolio.visuals.burnVsProgress.colProgress")}
                </th>
                <th className="py-1.5 font-medium text-end">
                  {t("executive:portfolio.visuals.burnVsProgress.colRatio")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {projects.map((p, i) => {
                const ratio = p.burnPercentage > 0 ? p.progressPercentage / p.burnPercentage : 1;
                return (
                  <tr key={i}>
                    <td className="py-1.5 font-semibold">{p.name}</td>
                    <td className="py-1.5 text-end">{formatPercent(p.burnPercentage)}</td>
                    <td className="py-1.5 text-end">{formatPercent(p.progressPercentage)}</td>
                    <td className="py-1.5 text-end font-bold text-primary">
                      {formatNumber(ratio, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        }
      >
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 15, right: 25, bottom: 10, left: 0 }}>
              <XAxis
                type="number"
                dataKey="progress"
                name={t("executive:portfolio.visuals.burnVsProgress.nameProgress")}
                domain={[0, 100]}
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => formatPercent(v)}
                label={{
                  value: t("executive:portfolio.visuals.burnVsProgress.yAxisLabel"),
                  position: "insideBottom",
                  offset: -5,
                  fontSize: 11,
                }}
              />
              <YAxis
                type="number"
                dataKey="burn"
                name={t("executive:portfolio.visuals.burnVsProgress.nameBurn")}
                domain={[0, Math.ceil(maxBurn / 20) * 20]}
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => formatPercent(v)}
                label={{
                  value: t("executive:portfolio.visuals.burnVsProgress.xAxisLabel"),
                  angle: -90,
                  position: "insideLeft",
                  fontSize: 11,
                }}
              />
              <ReferenceLine stroke="#94a3b8" strokeDasharray="3 3" segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} />
              <RechartsTooltip
                contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                itemStyle={{ fontSize: "11px", padding: 0 }}
                cursor={{ strokeDasharray: "3 3" }}
                labelFormatter={(_, payload) => (payload?.[0]?.payload?.name ? String(payload[0].payload.name) : "")}
                formatter={(val: any, name: any) => [formatPercent(Number(val)), name]}
              />
              <Scatter
                name={t("executive:portfolio.visuals.burnVsProgress.scatterName")}
                data={scatterData}
                fill="#3b82f6"
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsChartCard>

      {/* 2. Staffing: Allocated FTE vs. Logged FTE */}
      <AnalyticsChartCard
        question={t("executive:portfolio.visuals.staffing.question")}
        title={t("executive:portfolio.visuals.staffing.title")}
        subtitle={t("executive:portfolio.visuals.staffing.subtitle")}
        formula={t("executive:portfolio.visuals.staffing.formula")}
        target={t("executive:portfolio.visuals.staffing.target")}
        targetMet={true}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-1.5 font-medium text-start">
                  {t("executive:portfolio.visuals.staffing.colProject")}
                </th>
                <th className="py-1.5 font-medium text-end">
                  {t("executive:portfolio.visuals.staffing.colAllocated")}
                </th>
                <th className="py-1.5 font-medium text-end">
                  {t("executive:portfolio.visuals.staffing.colLogged")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {staffingData.map((s, i) => (
                <tr key={i}>
                  <td className="py-1.5 font-semibold">{s.name}</td>
                  <td className="py-1.5 text-end">
                    {formatNumber(s.allocated, { minimumFractionDigits: s.allocated % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 })}
                  </td>
                  <td className="py-1.5 text-end text-primary font-bold">
                    {formatNumber(s.logged, { minimumFractionDigits: s.logged % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={staffingData} margin={{ top: 15, right: 20, bottom: 5, left: -10 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${formatNumber(v)}${t("executive:portfolio.visuals.staffing.unitFte")}`}
              />
              <RechartsTooltip
                contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                itemStyle={{ fontSize: "11px", padding: 0 }}
                formatter={(val: any, name: any) => [
                  formatNumber(Number(val), { maximumFractionDigits: 1 }),
                  name,
                ]}
              />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
              <Bar
                dataKey="allocated"
                name={t("executive:portfolio.visuals.staffing.colAllocated")}
                fill="#94a3b8"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="logged"
                name={t("executive:portfolio.visuals.staffing.colLogged")}
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsChartCard>
    </div>
  );
}

