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
  Legend,
} from "recharts";
import { formatNumber, toArabicDigits } from "@/lib/formatters";

interface ThroughputAndWipChartsProps {
  weeklyThroughput: { week: string; features: number; bugs: number; chores: number; other: number }[];
  wipByStatus: { status: string; count: number; limit: number }[];
}

export function ThroughputAndWipCharts({ weeklyThroughput, wipByStatus }: ThroughputAndWipChartsProps) {
  const { t } = useTranslation(["executive", "common"]);

  const translateStage = (status: string): string => {
    const key = status.toLowerCase();
    if (key.includes("backlog")) return t("executive:delivery.wip.stages.backlog");
    if (key.includes("progress")) return t("executive:delivery.wip.stages.inProgress");
    if (key.includes("review") || key.includes("qa")) return t("executive:delivery.wip.stages.inReview");
    if (key.includes("complete")) return t("executive:delivery.wip.stages.completed");
    return status;
  };

  const localizedThroughput = weeklyThroughput.map((w) => ({
    ...w,
    week: toArabicDigits(w.week),
  }));

  const localizedWip = wipByStatus.map((w) => ({
    ...w,
    localizedStatus: translateStage(w.status),
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Throughput Trend (Features, Bugs, Chores) */}
      <AnalyticsChartCard
        question={t("executive:delivery.throughput.question")}
        title={t("executive:delivery.throughput.title")}
        subtitle={t("executive:delivery.throughput.subtitle")}
        formula={t("executive:delivery.throughput.formula")}
        target={t("executive:delivery.throughput.target")}
        targetMet={true}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-1.5 font-medium text-start">{t("executive:delivery.throughput.colWeek")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:delivery.throughput.colFeatures")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:delivery.throughput.colBugs")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:delivery.throughput.colChores")}</th>
                <th className="py-1.5 font-medium text-end">Other</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {localizedThroughput.map((w, i) => (
                <tr key={i}>
                  <td className="py-1.5 font-semibold">{w.week}</td>
                  <td className="py-1.5 text-end text-emerald-600">{formatNumber(w.features)}</td>
                  <td className="py-1.5 text-end text-rose-600">{formatNumber(w.bugs)}</td>
                  <td className="py-1.5 text-end text-blue-600">{formatNumber(w.chores)}</td>
                  <td className="py-1.5 text-end text-slate-600">{formatNumber(w.other)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <div className="h-56 w-full">
          {localizedThroughput.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
              {t("executive:delivery.throughput.empty")}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={localizedThroughput} margin={{ top: 15, right: 15, bottom: 5, left: -15 }}>
                <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  allowDecimals={false}
                  tickFormatter={(v: number) => formatNumber(v)}
                />
                <RechartsTooltip
                  contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                  labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                  itemStyle={{ fontSize: "11px", padding: 0 }}
                  formatter={(val: any, name: any) => [formatNumber(Number(val)), name]}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                <Bar
                  dataKey="features"
                  name={t("executive:delivery.throughput.legendFeatures")}
                  stackId="a"
                  fill="#10b981"
                />
                <Bar
                  dataKey="bugs"
                  name={t("executive:delivery.throughput.legendBugs")}
                  stackId="a"
                  fill="#ef4444"
                />
                <Bar
                  dataKey="chores"
                  name={t("executive:delivery.throughput.legendChores")}
                  stackId="a"
                  fill="#3b82f6"
                />
                <Bar
                  dataKey="other"
                  name="Other"
                  stackId="a"
                  fill="#94a3b8"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </AnalyticsChartCard>

      {/* 2. Work In Progress (WIP) vs Limits */}
      <AnalyticsChartCard
        question={t("executive:delivery.wip.question")}
        title={t("executive:delivery.wip.title")}
        subtitle={t("executive:delivery.wip.subtitle")}
        formula={t("executive:delivery.wip.formula")}
        target={t("executive:delivery.wip.target")}
        targetMet={wipByStatus.every((w) => w.count <= w.limit)}
        tableContent={
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-1.5 font-medium text-start">{t("executive:delivery.wip.colStage")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:delivery.wip.colActiveTasks")}</th>
                <th className="py-1.5 font-medium text-end">{t("executive:delivery.wip.colWipLimit")}</th>
                <th className="py-1.5 font-medium text-center">{t("executive:delivery.wip.colStatus")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {localizedWip.map((w, i) => (
                <tr key={i}>
                  <td className="py-1.5 font-semibold">{w.localizedStatus}</td>
                  <td className="py-1.5 text-end font-bold">{formatNumber(w.count)}</td>
                  <td className="py-1.5 text-end text-muted-foreground">{formatNumber(w.limit)}</td>
                  <td className="py-1.5 text-center">
                    <span className={w.count > w.limit ? "text-rose-600 font-bold" : "text-emerald-600"}>
                      {w.count > w.limit
                        ? t("executive:delivery.wip.overLimit")
                        : t("executive:delivery.wip.healthy")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={localizedWip} margin={{ top: 15, right: 15, bottom: 5, left: -15 }}>
              <XAxis dataKey="localizedStatus" tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                allowDecimals={false}
                tickFormatter={(v: number) => formatNumber(v)}
              />
              <RechartsTooltip
                contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                itemStyle={{ fontSize: "11px", padding: 0 }}
                formatter={(val: any, name: any) => [formatNumber(Number(val)), name]}
              />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
              <Bar
                dataKey="count"
                name={t("executive:delivery.wip.colActiveTasks")}
                fill="#8b5cf6"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsChartCard>
    </div>
  );
}

