import React from "react";
import { useTranslation } from "react-i18next";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ReferenceLine,
} from "recharts";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { useKpiTargets } from "@/lib/kpiTargetConfig";

interface DepartmentUtilizationChartProps {
  departments: {
    department: string;
    loggedHours: number;
    capacityHours: number;
    utilizationRate: number;
    staffCount: number;
  }[];
}

export function DepartmentUtilizationChart({ departments }: DepartmentUtilizationChartProps) {
  const { t } = useTranslation(["executive", "common"]);
  const kpiTargets = useKpiTargets();
  const midpointTarget = Math.round((kpiTargets.companyUtilizationMin + kpiTargets.companyUtilizationMax) / 2);

  return (
    <AnalyticsChartCard
      question={t("executive:workforce.departmentChart.question")}
      title={t("executive:workforce.departmentChart.title")}
      subtitle={t("executive:workforce.departmentChart.subtitle", { pct: formatPercent(midpointTarget) })}
      formula={t("executive:workforce.departmentChart.formula")}
      target={t("executive:workforce.departmentChart.target", {
        min: formatPercent(kpiTargets.companyUtilizationMin),
        max: formatPercent(kpiTargets.companyUtilizationMax),
      })}
      targetMet={
        departments.length > 0 &&
        departments.every(
          (d) =>
            d.utilizationRate >= kpiTargets.companyUtilizationMin &&
            d.utilizationRate <= kpiTargets.companyUtilizationMax
        )
      }
      tableContent={
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-start text-muted-foreground">
              <th className="py-1.5 font-medium text-start">
                {t("executive:workforce.departmentChart.colDepartment")}
              </th>
              <th className="py-1.5 font-medium text-end">
                {t("executive:workforce.departmentChart.colHeadcount")}
              </th>
              <th className="py-1.5 font-medium text-end">
                {t("executive:workforce.departmentChart.colLogged")}
              </th>
              <th className="py-1.5 font-medium text-end">
                {t("executive:workforce.departmentChart.colCapacity")}
              </th>
              <th className="py-1.5 font-medium text-end">
                {t("executive:workforce.departmentChart.colRate")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04]">
            {departments.map((d, i) => (
              <tr key={i}>
                <td className="py-1.5 font-semibold">{d.department}</td>
                <td className="py-1.5 text-end">{formatNumber(d.staffCount)}</td>
                <td className="py-1.5 text-end">{formatHours(d.loggedHours, 0)}</td>
                <td className="py-1.5 text-end">{formatHours(d.capacityHours, 0)}</td>
                <td className="py-1.5 text-end font-bold text-primary">
                  {formatPercent(d.utilizationRate)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className="h-56 w-full">
        {departments.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
            {t("executive:workforce.departmentChart.empty")}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={departments}
              layout="vertical"
              margin={{ top: 10, right: 30, left: 20, bottom: 5 }}
            >
              <XAxis
                type="number"
                domain={[0, 120]}
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => formatPercent(v)}
              />
              <YAxis dataKey="department" type="category" width={110} tick={{ fontSize: 11 }} />
              <RechartsTooltip
                contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                itemStyle={{ fontSize: "11px", padding: 0 }}
                formatter={(val: any) => [
                  formatPercent(Number(val)),
                  t("executive:workforce.departmentChart.utilizationLabel"),
                ]}
              />
              <ReferenceLine
                x={midpointTarget}
                stroke="#10b981"
                strokeDasharray="3 3"
                label={{
                  value: t("executive:workforce.departmentChart.targetRef", { pct: formatPercent(midpointTarget) }),
                  fill: "#10b981",
                  fontSize: 10,
                  position: "top",
                }}
              />
              <Bar dataKey="utilizationRate" fill="#3b82f6" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </AnalyticsChartCard>
  );
}

