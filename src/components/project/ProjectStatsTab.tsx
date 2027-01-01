import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { ResponsiveContainer, BarChart, XAxis, YAxis, Tooltip, Bar, Cell, PieChart, Pie } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LineChart, Line, Brush } from "recharts";
import { computeBurndownData } from "@/lib/projectBurndown";
import { formatDate, formatHours, formatNumber, formatPercent } from "@/lib/formatters";

export interface ProjectStatsTabProps {
  project: any;
  burndownScope: string;
  setBurndownScope: (s: string) => void;
  sprints: any[];
  tasks: any[];
  logs: any[];
  phases: any[];
  workflowStatuses: any[];
  projectBlockers: any[];
  latestHealth: any;
  hoursByMember: any[];
  categoryBreakdown: any[];
  weeklyLogs: any[];
  healthTrend: any[];
  isAdmin: boolean;
  CHART_COLORS: string[];
  PRIORITY_COLORS: Record<string, string>;
}

export function ProjectStatsTab({
  project,
  burndownScope,
  setBurndownScope,
  sprints,
  tasks,
  logs,
  phases,
  workflowStatuses,
  projectBlockers,
  latestHealth,
  hoursByMember,
  categoryBreakdown,
  weeklyLogs,
  healthTrend,
  isAdmin,
  CHART_COLORS,
  PRIORITY_COLORS,
}: ProjectStatsTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  return (
    <>
      {/* Health Summary */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3">{t("insights.projectHealth")}</h3>
        {latestHealth ? (
          <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-sm">
            <div>
              <span className="text-muted-foreground block text-xs">{t("common:status")}</span>
              <Badge className={
                latestHealth.health_status === "on_track" ? "bg-green-100 text-green-800 mt-1" :
                  latestHealth.health_status === "at_risk" ? "bg-yellow-100 text-yellow-800 mt-1" :
                    "bg-red-100 text-red-800 mt-1"
              }>
                {t(`health.${latestHealth.health_status}`, { defaultValue: String(latestHealth.health_status).replace(/_/g, " ") })}
              </Badge>
            </div>
            <div><span className="text-muted-foreground block text-xs">{t("insights.planned")}</span><span className="font-medium mt-1 block">{formatHours(Number(latestHealth.planned_hours || 0), 1)}</span></div>
            <div><span className="text-muted-foreground block text-xs">{t("insights.logged")}</span><span className="font-medium mt-1 block">{formatHours(Number(latestHealth.logged_hours || 0), 1)}</span></div>
            <div><span className="text-muted-foreground block text-xs">{t("insights.tasks")}</span><span className="font-medium mt-1 block">{formatNumber(latestHealth.tasks_complete)}/{formatNumber(latestHealth.tasks_total)}</span></div>
            <div><span className="text-muted-foreground block text-xs">{t("insights.overdue")}</span><span className="font-medium mt-1 block">{formatNumber(latestHealth.tasks_overdue)}</span></div>
            <div><span className="text-muted-foreground block text-xs">{t("insights.blockers")}</span><span className="font-medium mt-1 block">{formatNumber(latestHealth.open_blockers)}</span></div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("insights.healthComputeHint")}</p>
        )}
      </Card>

      {/* Burndown (stats version) */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">{t("overview.burndown")}</h3>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">{t("overview.scope")}</label>
            <Select value={burndownScope} onValueChange={setBurndownScope}>
              <SelectTrigger className="h-8 w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="project">{t("common.project")}</SelectItem>
                {phases.map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {(() => {
          const burndown = computeBurndownData({
            burndownScope,
            phases,
            tasks,
            sprints,
            project,
            workflowStatuses,
          });

          if ("error" in burndown) {
            return <p className="text-xs text-muted-foreground py-2">{burndown.error}</p>;
          }

          return (
            <div className="space-y-2">
              <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
                <span>{t("overview.totalTasks")} <strong>{formatNumber(burndown.totalTasks)}</strong></span>
                <span>{t("overview.completed")} <strong>{formatNumber(burndown.completedTasks)}</strong></span>
                <span>{t("overview.remaining")} <strong>{formatNumber(burndown.remainingTasks)}</strong></span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={burndown.burndownData}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} minTickGap={20} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="ideal" stroke="#60a5fa" strokeWidth={2} dot={{ r: 3 }} name={t("overview.idealPace")} />
                  <Line type="monotone" dataKey="actual" stroke="#ef4444" strokeWidth={2} dot={{ r: 4 }} connectNulls={false} name={t("overview.remainingTasks")} />
                  {burndown.burndownData.length > 5 && (
                    <Brush
                      dataKey="name"
                      height={24}
                      stroke="#60a5fa"
                      fill="#FCFCFD"
                      travellerWidth={8}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          );
        })()}
      </Card>

      {/* Hours by Team Member */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3">{t("insights.hoursByMember")}</h3>
        {hoursByMember.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("common.noLoggedHours")}</p>
        ) : (
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={hoursByMember}>
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Bar dataKey="hours" fill="#60a5fa" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* Hours by Category */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3">{t("insights.hoursByCategory")}</h3>
        {categoryBreakdown.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("common.noLoggedHours")}</p>
        ) : (
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie data={categoryBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={({ name, percent }) => `${name} ${formatPercent(Math.round(percent * 100))}`}>
                {categoryBreakdown.map((_: any, i: number) => (
                  <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* Weekly Hours Trend */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3">{t("insights.weeklyHoursTrend")}</h3>
        {weeklyLogs.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("common.noLoggedHours")}</p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={weeklyLogs}>
              <XAxis dataKey="week" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="hours" stroke="#14b8a6" strokeWidth={2} dot={{ r: 3 }} name={t("common.hours")} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* Admin-only reporting sections */}
      {isAdmin && (
        <>
          {/* Overdue Tasks */}
          <Card className="p-4">
            <h3 className="text-sm font-semibold mb-3">{t("insights.overdueTasks")}</h3>
            {(() => {
              const overdue = (tasks || []).filter((task: any) => {
                if (!task.due_date) return false;
                const ws = workflowStatuses?.find((s: any) => s.id === task.status_id);
                return new Date(task.due_date) < new Date() && ws?.category !== "done";
              });
              if (overdue.length === 0) return <p className="text-xs text-muted-foreground">{t("insights.noOverdueTasks")}</p>;
              return (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {overdue.map((task: any) => (
                    <div key={task.id} className="flex items-center justify-between bg-red-50 rounded-md p-2.5">
                      <div className="min-w-0">
                        <span className="text-sm font-medium">{task.title}</span>
                        <span className="text-xs text-muted-foreground ms-2">
                          {t("common.due", { date: formatDate(new Date(task.due_date + "T00:00:00"), "MMM d") })}
                          {task.estimated_hours &&
                            ` · ${t("common.estHours", {
                              hours: formatHours(Number(task.estimated_hours), Number(task.estimated_hours) % 1 === 0 ? 0 : 1),
                            })}`}
                        </span>
                      </div>
                      <Badge className={PRIORITY_COLORS[task.priority] || ""}>
                        {task.priority ? t(`common:priorities.${task.priority}`, { defaultValue: String(task.priority) }) : "—"}
                      </Badge>
                    </div>
                  ))}
                </div>
              );
            })()}
          </Card>

          {/* Blocker Stats */}
          <Card className="p-4">
            <h3 className="text-sm font-semibold mb-3">{t("insights.blockerSummary")}</h3>
            {projectBlockers.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("insights.noBlockersReported")}</p>
            ) : (() => {
              const openBlockers = projectBlockers.filter((b: any) => b.status === "open");
              const resolvedBlockers = projectBlockers.filter((b: any) => b.status === "resolved");
              const avgResolutionDays = resolvedBlockers.length > 0
                ? resolvedBlockers.reduce((sum: number, b: any) => {
                  if (!b.resolved_at || !b.raised_at) return sum;
                  return sum + (new Date(b.resolved_at).getTime() - new Date(b.raised_at).getTime()) / 86400000;
                }, 0) / resolvedBlockers.length
                : null;
              const blockersByMonth = Object.entries(
                projectBlockers.reduce((acc: Record<string, number>, b: any) => {
                  const month = formatDate(new Date(b.raised_at), "MMM yyyy");
                  acc[month] = (acc[month] || 0) + 1;
                  return acc;
                }, {})
              ).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
              return (
                <div className="space-y-4">
                  <div className="flex items-center gap-6 text-sm">
                    <div><span className="text-muted-foreground text-xs block">{t("insights.open")}</span><span className="font-medium">{formatNumber(openBlockers.length)}</span></div>
                    <div><span className="text-muted-foreground text-xs block">{t("insights.resolved")}</span><span className="font-medium">{formatNumber(resolvedBlockers.length)}</span></div>
                    <div><span className="text-muted-foreground text-xs block">{t("insights.avgResolution")}</span><span className="font-medium">{avgResolutionDays !== null ? t("common.daysShort", { count: formatNumber(avgResolutionDays, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : "—"}</span></div>
                  </div>
                  {blockersByMonth.length > 1 && (
                    <ResponsiveContainer width="100%" height={150}>
                      <BarChart data={blockersByMonth}>
                        <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip contentStyle={{ fontSize: 12 }} />
                        <Bar dataKey="count" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              );
            })()}
          </Card>

          {/* Health Trend */}
          {healthTrend.length > 1 && (
            <Card className="p-4">
              <h3 className="text-sm font-semibold mb-3">{t("insights.healthTrend")}</h3>
              <div className="flex flex-wrap gap-2 mb-3">
                {healthTrend.map((s: any) => (
                  <Badge key={s.snapshot_date} className={
                    s.health_status === "on_track" ? "bg-green-100 text-green-800" :
                      s.health_status === "at_risk" ? "bg-yellow-100 text-yellow-800" :
                        "bg-red-100 text-red-800"
                  }>
                    {formatDate(new Date(s.snapshot_date + "T00:00:00"), "MMM d")}
                  </Badge>
                ))}
              </div>
              <ResponsiveContainer width="100%" height={150}>
                <LineChart data={healthTrend.map((s: any) => ({
                  date: formatDate(new Date(s.snapshot_date + "T00:00:00"), "MMM d"),
                  score: s.health_status === "on_track" ? 3 : s.health_status === "at_risk" ? 2 : 1,
                }))}>
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} domain={[0, 4]} ticks={[1, 2, 3]} tickFormatter={(v) => v === 3 ? t("health.on_track") : v === 2 ? t("health.at_risk") : t("health.delayed")} />
                  <Tooltip contentStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="score" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 4 }} name={t("insights.health")} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}
        </>
      )}
    </>
  );
}