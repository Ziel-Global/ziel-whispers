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
  Cell,
  PieChart,
  Pie,
  Legend,
} from "recharts";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";

interface ExecutiveOverviewChartsProps {
  clientHours: { name: string; hours: number }[];
  categoryHours: { name: string; hours: number }[];
  portfolioHealth: { healthy: number; delayed: number };
  attendanceSplit: { onsite: number; remote: number };
  onDrilldown?: (title: string) => void;
}

const HEALTH_COLORS = ["#10b981", "#ef4444"];
const WORK_MODE_COLORS = ["#3b82f6", "#8b5cf6"];

export function ExecutiveOverviewCharts({
  clientHours,
  portfolioHealth,
  attendanceSplit,
  onDrilldown,
}: ExecutiveOverviewChartsProps) {
  const { t } = useTranslation(["executive", "common"]);

  const totalProjects = portfolioHealth.healthy + portfolioHealth.delayed;
  const portfolioData = [
    { name: t("executive:overview.charts.portfolioHealth.onTrack"), value: portfolioHealth.healthy },
    { name: t("executive:overview.charts.portfolioHealth.atRiskDelayed"), value: portfolioHealth.delayed },
  ].filter((d) => d.value > 0);

  const totalAttendance = attendanceSplit.onsite + attendanceSplit.remote;
  const workModeData = [
    { name: t("executive:overview.charts.workMode.onsiteOffice"), value: attendanceSplit.onsite },
    { name: t("executive:overview.charts.workMode.remoteWfh"), value: attendanceSplit.remote },
  ].filter((d) => d.value > 0);

  const localizedClientHours = clientHours.slice(0, 5).map((c) => ({
    ...c,
    name:
      c.name === "Direct / Internal"
        ? t("executive:overview.charts.clientHours.directInternal")
        : c.name,
  }));

  return (
    <>
      {/* 1. Portfolio Health Donut */}
      <AnalyticsChartCard
        question={t("executive:overview.charts.portfolioHealth.question")}
        title={t("executive:overview.charts.portfolioHealth.title")}
        subtitle={t("executive:overview.charts.portfolioHealth.subtitle")}
        formula={t("executive:overview.charts.portfolioHealth.formula")}
        target={t("executive:overview.charts.portfolioHealth.target", { pct: formatPercent(15) })}
        targetMet={totalProjects === 0 || (portfolioHealth.delayed / totalProjects) * 100 < 15}
        onDrilldown={() => onDrilldown?.("portfolio_health")}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2 font-medium text-start">
                  {t("executive:overview.charts.portfolioHealth.colStatus")}
                </th>
                <th className="py-2 font-medium text-end">
                  {t("executive:overview.charts.portfolioHealth.colProjects")}
                </th>
                <th className="py-2 font-medium text-end">
                  {t("executive:overview.charts.portfolioHealth.colShare")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              <tr>
                <td className="py-2 font-semibold text-emerald-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />{" "}
                  {t("executive:overview.charts.portfolioHealth.onTrack")}
                </td>
                <td className="py-2 text-end font-medium">{formatNumber(portfolioHealth.healthy)}</td>
                <td className="py-2 text-end text-muted-foreground">
                  {formatPercent(totalProjects > 0 ? Math.round((portfolioHealth.healthy / totalProjects) * 100) : 0)}
                </td>
              </tr>
              <tr>
                <td className="py-2 font-semibold text-rose-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />{" "}
                  {t("executive:overview.charts.portfolioHealth.atRiskDelayed")}
                </td>
                <td className="py-2 text-end font-medium">{formatNumber(portfolioHealth.delayed)}</td>
                <td className="py-2 text-end text-muted-foreground">
                  {formatPercent(totalProjects > 0 ? Math.round((portfolioHealth.delayed / totalProjects) * 100) : 0)}
                </td>
              </tr>
            </tbody>
          </table>
        }
      >
        <div className="h-52 w-full flex items-center justify-center">
          {portfolioData.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              {t("executive:overview.charts.portfolioHealth.empty")}
            </span>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={portfolioData}
                  cx="50%"
                  cy="45%"
                  innerRadius={50}
                  outerRadius={75}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {portfolioData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={HEALTH_COLORS[index % HEALTH_COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip
                  contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                  itemStyle={{ fontSize: "11px", padding: 0 }}
                  formatter={(val: any, name: any) => [formatNumber(Number(val)), name]}
                />
                <Legend
                  verticalAlign="bottom"
                  height={32}
                  iconSize={9}
                  wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </AnalyticsChartCard>

      {/* 2. Today's Workforce Work Mode Distribution */}
      <AnalyticsChartCard
        question={t("executive:overview.charts.workMode.question")}
        title={t("executive:overview.charts.workMode.title")}
        subtitle={t("executive:overview.charts.workMode.subtitle")}
        formula={t("executive:overview.charts.workMode.formula")}
        target={t("executive:overview.charts.workMode.target")}
        targetMet={true}
        onDrilldown={() => onDrilldown?.("work_mode")}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2 font-medium text-start">
                  {t("executive:overview.charts.workMode.colMode")}
                </th>
                <th className="py-2 font-medium text-end">
                  {t("executive:overview.charts.workMode.colEmployees")}
                </th>
                <th className="py-2 font-medium text-end">
                  {t("executive:overview.charts.workMode.colShare")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              <tr>
                <td className="py-2 font-semibold text-blue-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" />{" "}
                  {t("executive:overview.charts.workMode.onsiteOffice")}
                </td>
                <td className="py-2 text-end font-medium">{formatNumber(attendanceSplit.onsite)}</td>
                <td className="py-2 text-end text-muted-foreground">
                  {formatPercent(totalAttendance > 0 ? Math.round((attendanceSplit.onsite / totalAttendance) * 100) : 0)}
                </td>
              </tr>
              <tr>
                <td className="py-2 font-semibold text-purple-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-purple-500 inline-block" />{" "}
                  {t("executive:overview.charts.workMode.remoteWfh")}
                </td>
                <td className="py-2 text-end font-medium">{formatNumber(attendanceSplit.remote)}</td>
                <td className="py-2 text-end text-muted-foreground">
                  {formatPercent(totalAttendance > 0 ? Math.round((attendanceSplit.remote / totalAttendance) * 100) : 0)}
                </td>
              </tr>
            </tbody>
          </table>
        }
      >
        <div className="h-52 w-full flex items-center justify-center">
          {workModeData.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              {t("executive:overview.charts.workMode.empty")}
            </span>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={workModeData}
                  cx="50%"
                  cy="45%"
                  innerRadius={50}
                  outerRadius={75}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {workModeData.map((_, index) => (
                    <Cell key={`cell-wm-${index}`} fill={WORK_MODE_COLORS[index % WORK_MODE_COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip
                  contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                  itemStyle={{ fontSize: "11px", padding: 0 }}
                  formatter={(val: any, name: any) => [formatNumber(Number(val)), name]}
                />
                <Legend
                  verticalAlign="bottom"
                  height={32}
                  iconSize={9}
                  wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </AnalyticsChartCard>

      {/* 3. Hours by Client / Account */}
      <AnalyticsChartCard
        question={t("executive:overview.charts.clientHours.question")}
        title={t("executive:overview.charts.clientHours.title")}
        subtitle={t("executive:overview.charts.clientHours.subtitle")}
        formula={t("executive:overview.charts.clientHours.formula")}
        target={t("executive:overview.charts.clientHours.target")}
        targetMet={true}
        onDrilldown={() => onDrilldown?.("client_hours")}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2 font-medium text-start">
                  {t("executive:overview.charts.clientHours.colClientStream")}
                </th>
                <th className="py-2 font-medium text-end">
                  {t("executive:overview.charts.clientHours.colHours")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
              {localizedClientHours.map((c, i) => (
                <tr key={i}>
                  <td className="py-2 font-semibold truncate max-w-[200px]">{c.name}</td>
                  <td className="py-2 text-end font-medium">{formatHours(c.hours, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <div className="h-52 w-full">
          {localizedClientHours.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
              {t("executive:overview.charts.clientHours.empty")}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={localizedClientHours}
                layout="vertical"
                margin={{ left: 10, right: 20, top: 15, bottom: 5 }}
              >
                <XAxis type="number" hide />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={140}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(val: string) => (val.length > 18 ? val.substring(0, 18) + "…" : val)}
                />
                <RechartsTooltip
                  contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                  labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                  itemStyle={{ fontSize: "11px", padding: 0 }}
                  formatter={(val: any) => [
                    formatHours(Number(val), 0),
                    t("executive:overview.charts.clientHours.colHours"),
                  ]}
                />
                <Bar dataKey="hours" fill="#3b82f6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </AnalyticsChartCard>
    </>
  );
}
