import React from "react";
import { useTranslation } from "react-i18next";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { ShieldCheck, LogOut, CheckSquare, AlertTriangle } from "lucide-react";
import { formatNumber, formatPercent } from "@/lib/formatters";

interface DisciplineOverviewCardsProps {
  autoClockOuts: number;
  standupAdherence: number;
  lateLogs: number;
  missedLogs: number;
  onTimeLogs: number;
  wfhCount: number;
  officeCount: number;
  failedLoginsCount?: number;
}

const WFH_COLORS = ["#3b82f6", "#8b5cf6"];

export function DisciplineOverviewCards({
  autoClockOuts,
  standupAdherence,
  lateLogs,
  missedLogs,
  onTimeLogs,
  wfhCount,
  officeCount,
  failedLoginsCount = 0,
}: DisciplineOverviewCardsProps) {
  const { t } = useTranslation(["executive", "common"]);
  const totalLogsCount = onTimeLogs + lateLogs + missedLogs;
  const onTimeLogPct = totalLogsCount > 0 ? (onTimeLogs / totalLogsCount) * 100 : 100;

  const logData = [
    { name: t("executive:compliance.logPunctuality.onTime"), count: onTimeLogs },
    { name: t("executive:compliance.logPunctuality.lateSubmission"), count: lateLogs },
    { name: t("executive:compliance.logPunctuality.missed"), count: missedLogs },
  ];

  const workModeData = [
    { name: t("executive:compliance.workLocation.inOffice"), value: officeCount },
    { name: t("executive:compliance.workLocation.remoteWfh"), value: wfhCount },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-4">
      {/* 4 Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {t("executive:compliance.cards.autoClockOuts")}
            </span>
            <div className="p-1 rounded-md bg-amber-50 text-amber-600 dark:bg-amber-950/40">
              <LogOut className="h-4 w-4" />
            </div>
          </div>
          <div className="my-2">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatNumber(autoClockOuts)}
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t("executive:compliance.cards.autoClockOutsDesc")}
            </p>
          </div>
          <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
            <span>{t("executive:compliance.cards.autoClockOutsTarget", { count: formatNumber(0) })}</span>
            <Badge variant="outline" className="text-[9.5px]">
              {t("executive:compliance.cards.policyMonitored")}
            </Badge>
          </div>
        </Card>

        <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {t("executive:compliance.cards.standupAdherence")}
            </span>
            <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
              <CheckSquare className="h-4 w-4" />
            </div>
          </div>
          <div className="my-2">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatPercent(standupAdherence)}
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t("executive:compliance.cards.standupAdherenceDesc")}
            </p>
          </div>
          <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
            <span>{t("executive:compliance.cards.standupTarget", { pct: formatPercent(90) })}</span>
            <Badge
              variant="outline"
              className={`text-[9.5px] ${
                standupAdherence >= 90
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {standupAdherence >= 90
                ? t("executive:compliance.cards.targetMet")
                : t("executive:compliance.cards.warning")}
            </Badge>
          </div>
        </Card>

        <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {t("executive:compliance.cards.lateLogs")}
            </span>
            <div className="p-1 rounded-md bg-rose-50 text-rose-600 dark:bg-rose-950/40">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <div className="my-2">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatNumber(lateLogs)}
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t("executive:compliance.cards.lateLogsDesc")}
            </p>
          </div>
          <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
            <span>{t("executive:compliance.cards.lateLogsTarget", { pct: formatPercent(5) })}</span>
            <Badge variant="outline" className="text-[9.5px]">
              {t("executive:compliance.cards.audited")}
            </Badge>
          </div>
        </Card>

        <Card className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {t("executive:compliance.cards.securityAudit")}
            </span>
            <div className="p-1 rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/40">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="my-2">
            <span
              className={`text-2xl font-bold tracking-tight ${
                failedLoginsCount === 0
                  ? "text-emerald-600"
                  : failedLoginsCount < 5
                  ? "text-amber-600"
                  : "text-rose-600"
              }`}
            >
              {failedLoginsCount === 0
                ? t("executive:compliance.cards.secure")
                : `${formatNumber(failedLoginsCount)} Failed`}
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {failedLoginsCount === 0
                ? t("executive:compliance.cards.securityDesc")
                : `${formatNumber(failedLoginsCount)} failed login ${failedLoginsCount === 1 ? "attempt" : "attempts"} in recent audit log`}
            </p>
          </div>
          <div className="pt-2 border-t text-[11px] flex justify-between items-center text-muted-foreground">
            <span>{t("executive:compliance.cards.lockoutActive")}</span>
            <Badge
              variant="outline"
              className={`text-[9.5px] ${
                failedLoginsCount === 0
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : failedLoginsCount < 5
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-rose-50 text-rose-700 border-rose-200"
              }`}
            >
              {failedLoginsCount === 0
                ? t("executive:compliance.cards.protected")
                : failedLoginsCount < 5
                ? "Monitored"
                : "Alert"}
            </Badge>
          </div>
        </Card>
      </div>

      {/* 2 Charts: Log Submission Timing & WFH vs Office Policy Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Log Breakdown */}
        <AnalyticsChartCard
          question={t("executive:compliance.logPunctuality.question")}
          title={t("executive:compliance.logPunctuality.title")}
          subtitle={t("executive:compliance.logPunctuality.subtitle")}
          formula={t("executive:compliance.logPunctuality.formula")}
          target={t("executive:compliance.logPunctuality.target", { pct: formatPercent(95) })}
          targetMet={onTimeLogPct >= 95}
          tableContent={
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-start text-muted-foreground">
                  <th className="py-1.5 font-medium text-start">
                    {t("executive:compliance.logPunctuality.colStatus")}
                  </th>
                  <th className="py-1.5 font-medium text-end">
                    {t("executive:compliance.logPunctuality.colLogs")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.04]">
                {logData.map((d, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-semibold">{d.name}</td>
                    <td className="py-1.5 text-end font-mono">{formatNumber(d.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={logData} margin={{ top: 15, right: 15, bottom: 5, left: -15 }}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  allowDecimals={false}
                  tickFormatter={(v: number) => formatNumber(v)}
                />
                <RechartsTooltip
                  contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                  labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
                  itemStyle={{ fontSize: "11px", padding: 0 }}
                  formatter={(val: any) => [
                    formatNumber(Number(val)),
                    t("executive:compliance.logPunctuality.colLogs"),
                  ]}
                />
                <Bar dataKey="count" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </AnalyticsChartCard>

        {/* WFH Usage vs Office Mix */}
        <AnalyticsChartCard
          question={t("executive:compliance.workLocation.question")}
          title={t("executive:compliance.workLocation.title")}
          subtitle={t("executive:compliance.workLocation.subtitle")}
          formula={t("executive:compliance.workLocation.formula")}
          target={t("executive:compliance.workLocation.target")}
          targetMet={true}
          tableContent={
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-start text-muted-foreground">
                  <th className="py-1.5 font-medium text-start">
                    {t("executive:compliance.workLocation.colMode")}
                  </th>
                  <th className="py-1.5 font-medium text-end">
                    {t("executive:compliance.workLocation.colSessions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.04]">
                <tr>
                  <td className="py-1.5 font-semibold text-blue-600">
                    {t("executive:compliance.workLocation.inOffice")}
                  </td>
                  <td className="py-1.5 text-end font-mono">{formatNumber(officeCount)}</td>
                </tr>
                <tr>
                  <td className="py-1.5 font-semibold text-purple-600">
                    {t("executive:compliance.workLocation.remoteWfh")}
                  </td>
                  <td className="py-1.5 text-end font-mono">{formatNumber(wfhCount)}</td>
                </tr>
              </tbody>
            </table>
          }
        >
          <div className="h-52 w-full flex items-center justify-center">
            {workModeData.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                {t("executive:compliance.workLocation.empty")}
              </span>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={workModeData}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={65}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {workModeData.map((_, index) => (
                      <Cell key={`cell-wm-${index}`} fill={WFH_COLORS[index % WFH_COLORS.length]} />
                    ))}
                  </Pie>
                  <RechartsTooltip
                    contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
                    itemStyle={{ fontSize: "11px", padding: 0 }}
                    formatter={(val: any, name: any) => [formatNumber(Number(val)), name]}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </AnalyticsChartCard>
      </div>
    </div>
  );
}

