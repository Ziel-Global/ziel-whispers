import React from 'react';
import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import { ExternalLink, Eye, EyeOff, ListChecks, AlertTriangle, Users, TrendingUp } from "lucide-react";
import { formatDate, formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
// import { Checkbox } from "@/components/ui/checkbox"; // used by commented "Visible to client"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  Area,
  Brush,
  ComposedChart,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
} from "recharts";

import {
  getDisplayWorkflowStatuses,
  workflowStatusDotColor,
} from "@/lib/workflow";
import { AdminProjectOverview } from "@/components/project/AdminProjectOverview";
import { computeBurndownData } from "@/lib/projectBurndown";
import { useQuery } from "@tanstack/react-query";

export interface ProjectOverviewTabProps {
  project: any;
  latestHealth: any;
  workflowTemplate: any;
  workflowStatuses?: any[];
  isAdmin: boolean;
  isClient: boolean;
  STATUS_OPTIONS: string[];
  changeStatus: (s: string) => void;
  statusNote: string;
  setStatusNote: (s: string) => void;
  statusNoteTranslated?: string;
  setStatusNoteTranslated?: (s: string) => void;
  saveStatusNote: () => void;
  portalMessages: any[];
  burndownScope: string;
  setBurndownScope: (s: string) => void;
  phases: any[];
  tasks: any[];
  sprints: any[];
  logs: any[];
  statusUpdatesLoading: boolean;
  statusUpdates: any[];
  getAvatarUrl: (name: string) => string;
  newStatusUpdate: string;
  setNewStatusUpdate: (s: string) => void;
  newStatusUpdateTranslated?: string;
  setNewStatusUpdateTranslated?: (s: string) => void;
  newStatusUpdateVisible: boolean;
  setNewStatusUpdateVisible: (v: boolean) => void;
  addStatusUpdate: () => void;
  blockerCount?: number;
  resourceCount?: number;
  progressPct?: number;
  inDevelopmentCount?: number;
  openBlockers?: { description?: string | null; client_visible?: boolean | null; status?: string }[];
  resourceMembers?: any[];
  actionItems?: any[];
  onNavigateTab?: (tab: string, params?: Record<string, string>) => void;
  schedule?: React.ComponentProps<typeof AdminProjectOverview>["schedule"];
}

// Client copy of the admin "Burndown" card (AdminProjectOverview).
function ClientDeliveryBurndown({
  tasks,
  sprints,
  project,
  phases,
  workflowStatuses = [],
}: {
  tasks: any[];
  sprints: any[];
  project: any;
  phases: any[];
  workflowStatuses?: any[];
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const [burndownScope, setBurndownScope] = React.useState("project");

  const burndown = computeBurndownData({
    burndownScope,
    phases,
    tasks,
    sprints,
    project,
    workflowStatuses,
  });

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-6 min-w-0">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2.5">
        <div className="text-[15px] font-bold text-[#17171A]">{t("overview.burndown")}</div>
        <div className="flex items-center gap-2 text-[13px] text-[#4B4B52]">
          {t("overview.scope")}
          <Select value={burndownScope} onValueChange={setBurndownScope}>
            <SelectTrigger className="h-auto w-auto min-w-[120px] border border-black/10 rounded-[9px] px-3 py-[7px] font-semibold text-[13px] gap-1.5 shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="project">{t("common.project")}</SelectItem>
              {(phases || []).map((p: any) => (
                <SelectItem key={p.id} value={p.id}>
                  {getLocalizedText(p.title || p.name, (p as any).translations, p.title ? "title" : "name", language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {"error" in burndown ? (
        <p className="text-[13px] text-[#8B8B92] py-8 text-center">{burndown.error}</p>
      ) : (
        <>
          <div className="flex items-center gap-[26px] text-[12.5px] text-[#4B4B52] mb-[18px] flex-wrap">
            <span>
              {t("overview.totalTasks")} <b>{formatNumber(burndown.totalTasks)}</b>
            </span>
            <span>
              {t("overview.remaining")} <b>{formatNumber(burndown.remainingTasks)}</b>
            </span>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={burndown.burndownData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="clientBurndownFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#EB5A1E" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#EB5A1E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: "#8B8B92" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={20}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#8B8B92" }}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                  allowDecimals={false}
                />
                <RechartsTooltip
                  contentStyle={{ fontSize: 12, borderRadius: 9, border: "1px solid rgba(0,0,0,.08)" }}
                />
                <Area
                  type="monotone"
                  dataKey="actual"
                  stroke="none"
                  fill="url(#clientBurndownFill)"
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="ideal"
                  stroke="#C6C6CC"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  name={t("overview.idealPace")}
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  stroke="#EB5A1E"
                  strokeWidth={3}
                  strokeLinecap="round"
                  connectNulls={false}
                  dot={{ r: 4, fill: "#EB5A1E", stroke: "#fff", strokeWidth: 2 }}
                  name={t("overview.remainingTasks")}
                />
                {burndown.burndownData.length > 5 && (
                  <Brush
                    dataKey="name"
                    height={24}
                    stroke="#EB5A1E"
                    fill="#FCFCFD"
                    travellerWidth={8}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center gap-[18px] mt-2.5 text-xs text-[#8B8B92]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-[2.5px] rounded-sm bg-[#EB5A1E] inline-block" />
              {t("overview.remainingTasks")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-[2.5px] rounded-sm bg-[#C6C6CC] inline-block" />
              {t("overview.idealPace")}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function ClientTaskStateDistribution({
  tasks,
  workflowStatuses,
}: {
  tasks: any[];
  workflowStatuses: any[];
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const statuses = getDisplayWorkflowStatuses(workflowStatuses || []);
  const countsById = new Map<string, number>();
  (tasks || []).forEach((task: any) => {
    if (!task.status_id) return;
    countsById.set(task.status_id, (countsById.get(task.status_id) || 0) + 1);
  });
  const segments = statuses.map((s, idx) => ({
    status: s,
    count: countsById.get(s.id) || 0,
    color: workflowStatusDotColor(s, idx),
    label: getLocalizedText(s.name, (s as any).translations, "name", language).replace(/_/g, " "),
  }));
  countsById.forEach((count, id) => {
    if (count <= 0 || statuses.some((s) => s.id === id)) return;
    const st = (workflowStatuses || []).find((s: any) => s.id === id);
    segments.push({
      status: st || { id, name: t("common.unknown"), color: "" },
      count,
      color: workflowStatusDotColor(st || {}, segments.length),
      label: st
        ? getLocalizedText(st.name, (st as any).translations, "name", language).replace(/_/g, " ")
        : t("common.unknown"),
    });
  });

  const total = (tasks || []).length;
  const denom = total || 1;
  let cursor = 0;
  const gradientStops = segments
    .filter((seg) => seg.count > 0)
    .map((seg) => {
      const start = cursor;
      cursor += (seg.count / denom) * 100;
      return `${seg.color} ${start}% ${cursor}%`;
    })
    .join(", ");

  return (
    <div className="border border-[#E7E7EA] rounded-[14px] bg-white p-[18px] min-w-0">
      <div className="flex items-start justify-between gap-3 mb-3.5">
        <div>
          <div className="text-[12px] font-bold tracking-[-0.15px] text-[#17171A]">{t("overview.taskStateDistribution")}</div>
          <div className="text-[8.7px] text-[#96969D] mt-0.5">{t("overview.taskStateDistSub")}</div>
        </div>
        <span className="text-[8px] font-semibold px-[7px] py-1 rounded-full bg-[#FFF1EA] text-[#C95627] whitespace-nowrap">
          {t("common.taskCount", { count: total }).replace(String(total), formatNumber(total))}
        </span>
      </div>
      <div className="flex items-center justify-center gap-[26px] min-h-[240px] flex-wrap">
        <div
          className="relative w-[150px] h-[150px] rounded-full flex-none"
          style={{
            background: total === 0 || !gradientStops ? "#EFEFF2" : `conic-gradient(${gradientStops})`,
          }}
        >
          <div className="absolute inset-[23px] rounded-full bg-white shadow-[inset_0_0_0_1px_#F0F0F2]" />
          <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center">
            <b className="text-[23px] tracking-[-0.7px] text-[#17171A] font-bold leading-none">{formatNumber(total)}</b>
            <span className="text-[8px] text-[#8B8B92] mt-0.5">{t("overview.totalTasksLower")}</span>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 min-w-[130px] max-h-[220px] overflow-y-auto">
          {segments.map((seg) => (
            <div key={seg.status.id} className="flex items-center gap-2 text-[9px] text-[#77777E]">
              <i
                className="w-[7px] h-[7px] rounded-full flex-none not-italic"
                style={{ background: seg.color }}
              />
              <span className="truncate max-w-[100px]">{seg.label}</span>
              <b className="ms-auto text-[9px] text-[#333338] font-semibold">{formatNumber(seg.count)}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function VizCardShell({
  title,
  sub,
  badge,
  children,
}: {
  title: string;
  sub: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border border-[#E7E7EA] rounded-[14px] bg-white p-[18px] min-w-0">
      <div className="flex items-start justify-between gap-3 mb-3.5">
        <div>
          <div className="text-[12px] font-bold tracking-[-0.15px] text-[#17171A]">{title}</div>
          <div className="text-[8.7px] text-[#96969D] mt-0.5">{sub}</div>
        </div>
        {badge != null && (
          <span className="text-[8px] font-semibold px-[7px] py-1 rounded-full bg-[#FFF1EA] text-[#C95627] whitespace-nowrap">
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function BarRows({ rows }: { rows: [string, number][] }) {
  const { t } = useTranslation(["projectDetail", "common"]);
  if (rows.length === 0) {
    return <p className="text-xs text-[#8B8B92] py-6 text-center">{t("overview.noData")}</p>;
  }
  const max = Math.max(...rows.map(([, n]) => n), 1);
  return (
    <div className="flex flex-col gap-4 py-1">
      {rows.map(([label, n]) => (
        <div key={label} className="grid grid-cols-[125px_1fr_34px] gap-2.5 items-center">
          <div className="text-[9px] text-[#696970] whitespace-nowrap overflow-hidden text-ellipsis" title={label}>
            {label}
          </div>
          <div className="h-2 bg-[#F0F0F2] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(6, (n / max) * 100)}%`,
                background: "linear-gradient(90deg,#FFA06F,#EB5A1E)",
              }}
            />
          </div>
          <div className="text-end text-[8.5px] font-semibold text-[#58585F]">{formatNumber(n)}</div>
        </div>
      ))}
    </div>
  );
}

function ClientSprintComposition({ tasks, sprints }: { tasks: any[]; sprints: any[] }) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const unassignedLabel = t("common.unassigned");
  const sprintName = (id: string | null) => {
    if (!id) return unassignedLabel;
    const s = (sprints || []).find((item: any) => item.id === id);
    return s ? getLocalizedText(s.name, (s as any).translations, "name", language) || unassignedLabel : unassignedLabel;
  };
  const counts = new Map<string, number>();
  (tasks || []).forEach((task: any) => {
    const label = sprintName(task.sprint_id);
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  // Prefer named sprints in their list order, then Unassigned last
  const rows: [string, number][] = [];
  (sprints || []).forEach((s: any) => {
    const locName = getLocalizedText(s.name, (s as any).translations, "name", language);
    const n = counts.get(locName);
    if (n != null) {
      rows.push([locName, n]);
      counts.delete(locName);
    }
  });
  const unassigned = counts.get(unassignedLabel) || 0;
  counts.delete(unassignedLabel);
  counts.forEach((n, label) => rows.push([label, n]));
  if (unassigned > 0 || rows.length === 0) {
    rows.push([unassignedLabel, unassigned]);
  }

  return (
    <VizCardShell
      title={t("overview.sprintComposition")}
      sub={t("overview.sprintCompositionSub")}
      badge={t("overview.allocation")}
    >
      <BarRows rows={rows} />
    </VizCardShell>
  );
}

function ClientUpcomingDueDates({ tasks }: { tasks: any[] }) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const byDay = new Map<string, { label: string; count: number; sortKey: number }>();
  (tasks || []).forEach((task: any) => {
    if (!task.due_date) return;
    const d = new Date(task.due_date);
    if (Number.isNaN(d.getTime())) return;
    const key = format(d, "yyyy-MM-dd");
    const existing = byDay.get(key);
    if (existing) existing.count += 1;
    else byDay.set(key, { label: formatDate(d, "MMM d"), count: 1, sortKey: d.getTime() });
  });
  const rows: [string, number][] = Array.from(byDay.values())
    .sort((a, b) => a.sortKey - b.sortKey)
    .slice(0, 6)
    .map((x) => [x.label, x.count]);

  return (
    <VizCardShell title={t("overview.upcomingDueDates")} sub={t("overview.upcomingDueDatesSub")} badge={t("overview.milestones")}>
      {rows.length === 0 ? (
        <p className="text-xs text-[#8B8B92] py-6 text-center">{t("overview.noUpcomingDueDates")}</p>
      ) : (
        <BarRows rows={rows} />
      )}
    </VizCardShell>
  );
}

function ClientEstimateCoverage({ tasks }: { tasks: any[] }) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const list = tasks || [];
  const estimated = list.filter((task: any) => task.estimated_hours != null);
  const unestimated = list.length - estimated.length;
  const totalEst = estimated.reduce((s: number, task: any) => s + Number(task.estimated_hours), 0);
  const flagged = list.filter((task: any) => task.is_flagged).length;
  const cells = [
    { value: formatHours(totalEst, totalEst % 1 === 0 ? 0 : 1), label: t("overview.totalEstimatedEffort") },
    { value: formatNumber(estimated.length), label: t("overview.estimatedTasks") },
    { value: formatNumber(unestimated), label: t("overview.unestimatedTasks") },
    { value: formatNumber(flagged), label: t("overview.flaggedTask", { count: flagged }) },
  ];

  return (
    <VizCardShell title={t("overview.estimateCoverage")} sub={t("overview.estimateCoverageSub")}>
      <div className="grid grid-cols-2 gap-2.5">
        {cells.map((c) => (
          <div key={c.label} className="border border-[#EEEEF0] rounded-xl p-[13px] bg-[#FCFCFD]">
            <b className="text-[18px] tracking-[-0.4px] text-[#17171A] block font-bold">{c.value}</b>
            <span className="text-[8px] text-[#929299]">{c.label}</span>
          </div>
        ))}
      </div>
    </VizCardShell>
  );
}

function ClientDeliverySignals({
  tasks,
  workflowStatuses,
  openBlockers,
}: {
  tasks: any[];
  workflowStatuses: any[];
  openBlockers: { description?: string | null; client_visible?: boolean | null }[];
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const list = tasks || [];
  const total = list.length;
  const estimatedCount = list.filter((task: any) => task.estimated_hours != null).length;
  const returnedCount = list.filter((task: any) => {
    const st = (workflowStatuses || []).find((s: any) => s.id === task.status_id);
    return /return/i.test(st?.name || "");
  }).length;

  const clientFacing = openBlockers.filter(
    (b) => b.client_visible === true || b.client_visible == null
  );
  const blockerCount = clientFacing.length;
  const blockerSubtitle =
    blockerCount > 0
      ? getLocalizedText(
          clientFacing[0]?.description,
          (clientFacing[0] as any)?.translations,
          "description",
          language
        ) || t("overview.requiresAttention")
      : t("overview.noActiveBlockers");
  const coveragePct = total > 0 ? Math.round((estimatedCount / total) * 100) : 0;

  const signals = [
    {
      icon: AlertTriangle,
      title: t("overview.activeBlocker"),
      subtitle: blockerSubtitle,
      value: formatNumber(blockerCount),
    },
    {
      icon: ListChecks,
      title: t("overview.returnedWork"),
      subtitle: t("overview.returnedWorkSub"),
      value: formatNumber(returnedCount),
    },
    {
      icon: TrendingUp,
      title: t("overview.estimateCoverage"),
      subtitle: t("overview.estimatesCarrySub", {
        estimated: formatNumber(estimatedCount),
        total: formatNumber(total),
      }),
      value: formatPercent(coveragePct),
    },
  ];

  return (
    <VizCardShell title={t("overview.deliverySignals")} sub={t("overview.deliverySignalsSub")}>
      <div className="flex flex-col gap-2.5">
        {signals.map((s) => (
          <div
            key={s.title}
            className="flex items-center gap-2.5 border border-[#EEEEF0] rounded-[11px] px-[11px] py-2.5 bg-[#FCFCFD]"
          >
            <div className="w-7 h-7 rounded-[9px] bg-[#FFF1EA] text-[#EB5A1E] flex items-center justify-center flex-none">
              <s.icon className="h-3.5 w-3.5 text-[#EB5A1E]" />
            </div>
            <div className="min-w-0 flex-1">
              <b className="text-[9.5px] text-[#17171A] block font-semibold">{s.title}</b>
              <span className="text-[8px] text-[#96969D] block mt-px truncate">{s.subtitle}</span>
            </div>
            <div className="text-[9px] font-bold text-[#17171A]">{s.value}</div>
          </div>
        ))}
      </div>
    </VizCardShell>
  );
}

function BurndownSection({
  burndownScope,
  setBurndownScope,
  phases,
  tasks,
  sprints,
  logs,
  project,
  workflowStatuses,
}: {
  burndownScope: string;
  setBurndownScope: (s: string) => void;
  phases: any[];
  tasks: any[];
  sprints: any[];
  logs?: any[];
  project: any;
  workflowStatuses?: any[];
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const result = computeBurndownData({ burndownScope, phases, tasks, sprints, project, workflowStatuses });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("overview.burndown")}</h3>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground">{t("overview.scope")}</label>
          <Select value={burndownScope} onValueChange={setBurndownScope}>
            <SelectTrigger className="h-8 w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="project">{t("common.project")}</SelectItem>
              {phases.map((p: any) => (
                <SelectItem key={p.id} value={p.id}>
                  {getLocalizedText(p.title, (p as any).translations, "title", language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {"error" in result ? (
        <p className="text-xs text-muted-foreground py-4">{result.error}</p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-4 text-xs text-muted-foreground mb-2 flex-wrap">
            <span>
              {t("overview.totalTasks")} <strong>{formatNumber(result.totalTasks)}</strong>
            </span>
            <span>
              {t("overview.completed")} <strong>{formatNumber(result.completedTasks)}</strong>
            </span>
            <span>
              {t("overview.remaining")} <strong>{formatNumber(result.remainingTasks)}</strong>
            </span>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={result.burndownData}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} minTickGap={20} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <RechartsTooltip contentStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="ideal" stroke="#60a5fa" strokeWidth={2} dot={{ r: 3 }} name={t("overview.idealPace")} />
              <Line
                type="monotone"
                dataKey="actual"
                stroke="#ef4444"
                strokeWidth={2}
                dot={{ r: 4 }}
                connectNulls={false}
                name={t("overview.remainingTasks")}
              />
              {result.burndownData.length > 5 && (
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
      )}
    </div>
  );
}

export function ProjectOverviewTab({
  project,
  latestHealth,
  workflowTemplate,
  workflowStatuses = [],
  isAdmin,
  isClient,
  STATUS_OPTIONS,
  changeStatus,
  statusNote,
  setStatusNote,
  statusNoteTranslated = "",
  setStatusNoteTranslated,
  saveStatusNote,
  portalMessages,
  burndownScope,
  setBurndownScope,
  phases,
  tasks,
  sprints,
  logs,
  statusUpdatesLoading,
  statusUpdates,
  getAvatarUrl,
  newStatusUpdate,
  setNewStatusUpdate,
  newStatusUpdateTranslated = "",
  setNewStatusUpdateTranslated,
  newStatusUpdateVisible,
  setNewStatusUpdateVisible,
  addStatusUpdate,
  blockerCount = 0,
  resourceCount = 0,
  progressPct: progressPctProp,
  inDevelopmentCount = 0,
  openBlockers = [],
  resourceMembers = [],
  actionItems = [],
  onNavigateTab,
  schedule,
}: ProjectOverviewTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const taskCount = (tasks || []).length;
  const doneCount = (tasks || []).filter((t: any) => t.completed_at).length;
  const progressPct = progressPctProp ?? (taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0);
  const assignedCount = (tasks || []).filter((t: any) => !!t.assigned_to).length;

  if (!isClient && onNavigateTab) {
    return (
      <AdminProjectOverview
        project={project}
        latestHealth={latestHealth}
        workflowTemplate={workflowTemplate}
        workflowStatuses={workflowStatuses}
        tasks={tasks}
        sprints={sprints}
        phases={phases}
        logs={logs}
        resourceMembers={resourceMembers}
        openBlockers={openBlockers}
        actionItems={actionItems}
        statusUpdates={statusUpdates}
        statusUpdatesLoading={statusUpdatesLoading}
        progressPct={progressPct}
        onNavigateTab={onNavigateTab}
        schedule={schedule}
        burndownScope={burndownScope}
        setBurndownScope={setBurndownScope}
        newStatusUpdate={newStatusUpdate}
        setNewStatusUpdate={setNewStatusUpdate}
        newStatusUpdateTranslated={newStatusUpdateTranslated}
        setNewStatusUpdateTranslated={setNewStatusUpdateTranslated}
        newStatusUpdateVisible={newStatusUpdateVisible}
        setNewStatusUpdateVisible={setNewStatusUpdateVisible}
        addStatusUpdate={addStatusUpdate}
        isAdmin={isAdmin}
      />
    );
  }

  if (isClient) {
    return (
      <div className="space-y-5">
        {project.description && (
          <RichTextDisplay
            content={getLocalizedText(project.description, (project as any).translations, "description", language)}
            className="text-[13px] text-[#5D5D64] leading-relaxed max-w-3xl"
          />
        )}

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border border-[#E7E7EA] rounded-[15px] overflow-hidden bg-white">
          {[
            {
              label: t("overview.client"),
              value:
                getLocalizedText(
                  (project.clients as any)?.name,
                  (project.clients as any)?.translations,
                  "name",
                  language
                ) || "—",
            },
            { label: t("overview.startDate"), value: formatDate(new Date(project.start_date), "MMM d, yyyy") },
            { label: t("overview.endDate"), value: project.end_date ? formatDate(new Date(project.end_date), "MMM d, yyyy") : "—" },
            {
              label: t("overview.status"),
              value: t(`common:statuses.${project.status}`, { defaultValue: project.status.replace(/_/g, " ").replace(/\b\w/g, (l: string) => l.toUpperCase()) }),
            },
            {
              label: t("overview.workflow"),
              value: workflowTemplate
                ? getLocalizedText(workflowTemplate.name, (workflowTemplate as any).translations, "name", language)
                : "—",
            },
            { label: t("overview.visibility"), value: t("overview.clientPortal") },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-white px-3.5 py-[13px] border-[#E7E7EA] border-s border-t max-md:[&:nth-child(2n+1)]:border-s-0 max-md:[&:nth-child(-n+2)]:border-t-0 md:max-lg:[&:nth-child(3n+1)]:border-s-0 md:max-lg:[&:nth-child(-n+3)]:border-t-0 lg:border-s lg:border-t lg:[&:nth-child(6n+1)]:border-s-0 lg:[&:nth-child(-n+6)]:border-t-0"
            >
              <span className="block text-[10px] text-[#8B8B92] mb-1">{item.label}</span>
              <span className="block text-[10.5px] font-semibold text-[#17171A]">{item.value}</span>
            </div>
          ))}
        </div>

        {(project as any).document_link && (
          <Button variant="outline" size="sm" className="rounded-button" asChild>
            <a href={(project as any).document_link} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 me-1" />
              {t("overview.openDocument")}
            </a>
          </Button>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {(
            [
              {
                label: t("overview.deliveryProgress"),
                value: formatPercent(progressPct),
                caption: t("overview.deliveryProgressCaption"),
                icon: TrendingUp,
                trend: t("overview.live"),
              },
              {
                label: t("overview.openTaskInventory"),
                value: formatNumber(taskCount),
                caption: t("overview.inDevelopmentCaption", { count: formatNumber(inDevelopmentCount) }),
                icon: ListChecks,
              },
              {
                label: t("overview.clientVisibleBlockers"),
                value: formatNumber(blockerCount),
                caption: blockerCount ? t("overview.requiresAttention") : t("overview.noActiveBlockers"),
                icon: AlertTriangle,
              },
              {
                label: t("overview.projectResources"),
                value: formatNumber(resourceCount),
                caption: t("overview.tasksAssignedCaption", { count: formatNumber(assignedCount) }),
                icon: Users,
              },
            ] as const
          ).map((m) => (
            <div
              key={m.label}
              className="relative min-h-[118px] border border-[#E6E6E9] rounded-2xl p-[17px] overflow-hidden shadow-[0_9px_28px_rgba(20,20,24,0.035)] bg-[radial-gradient(circle_at_90%_10%,rgba(235,90,30,0.06),transparent_38%),linear-gradient(180deg,#fff,#FCFCFD)]"
            >
              <div className="w-8 h-8 rounded-[10px] bg-[#FFF0E9] text-[#EB5A1E] flex items-center justify-center mb-3">
                <m.icon className="h-[15px] w-[15px] text-[#EB5A1E]" />
              </div>
              <div className="text-[9px] text-[#8B8B92] font-semibold">{m.label}</div>
              <div className="flex items-end gap-1.5 mt-0.5">
                <div className="text-[23px] font-bold tracking-[-0.8px] text-[#17171A] leading-none">{m.value}</div>
                {"trend" in m && m.trend && (
                  <span className="mb-0.5 text-[8px] font-semibold rounded-full px-1.5 py-0.5 bg-[#E8F7EC] text-[#1A8B49]">
                    {m.trend}
                  </span>
                )}
              </div>
              <div className="text-[8.5px] text-[#97979D] mt-1">{m.caption}</div>
            </div>
          ))}
        </div>

        {portalMessages.length > 0 && (
          <div className="space-y-3">
            <h3 className="client-section-title">{t("overview.messages")}</h3>
            {portalMessages.map((m: any) => (
              <div key={m.id} className="p-4 bg-[#FFF4EE] border border-[#F5D5C4] rounded-[11px]">
                <h4 className="text-sm font-semibold text-[#17171A]">
                  {getLocalizedText(m.title, (m as any).translations, "title", language)}
                </h4>
                {m.body && (
                  <p className="text-sm text-[#5D5D64] mt-1 whitespace-pre-wrap">
                    {getLocalizedText(m.body, (m as any).translations, "body", language)}
                  </p>
                )}
                {m.cta_label && m.cta_url && (
                  <a href={m.cta_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-[#EB5A1E] hover:underline mt-2">
                    {getLocalizedText(m.cta_label, (m as any).translations, "cta_label", language)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}

        {project.status === "on_hold" && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-[11px] p-3 text-sm text-yellow-800">{t("overview.onHoldBanner")}</div>
        )}

        <div className="grid gap-4 grid-cols-1 min-[1150px]:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.85fr)]">
          <ClientDeliveryBurndown
            tasks={tasks}
            sprints={sprints}
            project={project}
            phases={phases}
            workflowStatuses={workflowStatuses}
          />
          <ClientTaskStateDistribution tasks={tasks} workflowStatuses={workflowStatuses} />
        </div>

        <div className="grid gap-4 grid-cols-1 min-[1150px]:grid-cols-2">
          <ClientSprintComposition tasks={tasks} sprints={sprints} />
          <ClientUpcomingDueDates tasks={tasks} />
        </div>

        <div className="grid gap-4 grid-cols-1 min-[1150px]:grid-cols-2">
          <ClientEstimateCoverage tasks={tasks} />
          <ClientDeliverySignals
            tasks={tasks}
            workflowStatuses={workflowStatuses}
            openBlockers={openBlockers}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      <Card className="p-6 space-y-4">
        {project.description && (
          <RichTextDisplay
            content={getLocalizedText(project.description, (project as any).translations, "description", language)}
            className="text-muted-foreground"
          />
        )}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-sm">
          <div>
            <span className="text-muted-foreground block">{t("overview.client")}</span>
            <span className="font-medium">
              {getLocalizedText(
                (project.clients as any)?.name,
                (project.clients as any)?.translations,
                "name",
                language
              )}
            </span>
          </div>
          <div><span className="text-muted-foreground block">{t("overview.startDateTitle")}</span><span className="font-medium">{formatDate(new Date(project.start_date), "MMM d, yyyy")}</span></div>
          <div><span className="text-muted-foreground block">{t("overview.endDateTitle")}</span><span className="font-medium">{project.end_date ? formatDate(new Date(project.end_date), "MMM d, yyyy") : "—"}</span></div>
          <div><span className="text-muted-foreground block">{t("overview.status")}</span><span className="font-medium">{t(`common:statuses.${project.status}`, { defaultValue: project.status.replace(/_/g, " ").replace(/\b\w/g, (l: string) => l.toUpperCase()) })}</span></div>
          <div>
            <span className="text-muted-foreground block">{t("overview.health")}</span>
            {latestHealth ? (
              <Badge className={
                latestHealth.health_status === "on_track" ? "bg-green-100 text-green-800" :
                  latestHealth.health_status === "at_risk" ? "bg-yellow-100 text-yellow-800" :
                    "bg-red-100 text-red-800"
              }>
                {t(`health.${latestHealth.health_status}`, { defaultValue: String(latestHealth.health_status).replace(/_/g, " ") })}
              </Badge>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
          <div>
            <span className="text-muted-foreground block">{t("overview.workflow")}</span>
            <span className="font-medium">
              {workflowTemplate
                ? getLocalizedText(workflowTemplate.name, (workflowTemplate as any).translations, "name", language)
                : "—"}
            </span>
          </div>
        </div>
        {(project as any).document_link && (
          <div className="pt-2">
            <span className="text-sm text-muted-foreground block mb-1">{t("overview.documentLink")}</span>
            <Button variant="outline" size="sm" className="rounded-button" asChild>
              <a
                href={(project as any).document_link}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-4 w-4 me-1" />
                {t("overview.openDocument")}
              </a>
            </Button>
          </div>
        )}
        {isAdmin && (
          <div className="space-y-3 pt-4 border-t">
            <div className="flex gap-3 items-end">
              <div className="flex-1">
                <span className="text-sm font-medium block mb-1">{t("overview.changeStatus")}</span>
                <Select value={project.status} onValueChange={changeStatus}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_OPTIONS.map((s) => <SelectItem key={s} value={s}>{t(`common:statuses.${s}`, s.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase()))}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <span className="text-sm font-medium block mb-1">{t("overview.statusNote")}</span>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <LocalizedTextarea
                    value={statusNote}
                    onChange={setStatusNote}
                    translatedValue={statusNoteTranslated}
                    onTranslatedChange={setStatusNoteTranslated ?? (() => {})}
                    rows={2}
                  />
                </div>
                <Button variant="outline" size="sm" onClick={saveStatusNote}>{t("common:save")}</Button>
              </div>
            </div>
          </div>
        )}
        {!isAdmin && project.status === "on_hold" && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-md p-3 text-sm text-yellow-800">{t("overview.onHoldBanner")}</div>
        )}

        {portalMessages.length > 0 && (
          <div className="pt-4 border-t space-y-3">
            <h3 className="text-sm font-semibold">{t("overview.messages")}</h3>
            {portalMessages.map((m: any) => (
              <div key={m.id} className="p-4 bg-primary/5 border border-primary/20 rounded-lg">
                <h4 className="text-sm font-semibold">
                  {getLocalizedText(m.title, (m as any).translations, "title", language)}
                </h4>
                {m.body && (
                  <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">
                    {getLocalizedText(m.body, (m as any).translations, "body", language)}
                  </p>
                )}
                {m.cta_label && m.cta_url && (
                  <a href={m.cta_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline mt-2">
                    {getLocalizedText(m.cta_label, (m as any).translations, "cta_label", language)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}

        <>
          <Separator className="my-6" />
          <BurndownSection
            burndownScope={burndownScope}
            setBurndownScope={setBurndownScope}
            phases={phases}
            tasks={tasks}
            sprints={sprints}
            logs={logs}
            project={project}
            workflowStatuses={workflowStatuses}
          />
        </>

        {!isClient && (
          <>
            <Separator className="my-6" />

            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t("overview.statusUpdates")}</h3>
              {statusUpdatesLoading ? (
                <p className="text-xs text-muted-foreground">{t("common:loading")}</p>
              ) : statusUpdates.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("overview.noStatusUpdates")}</p>
              ) : (
                <div className="space-y-3 max-h-64 overflow-y-auto">
                  {statusUpdates.map((u: any) => (
                    <div key={u.id} className="flex gap-2 bg-muted/30 rounded-md p-3">
                      <Avatar className="h-7 w-7 shrink-0 mt-0.5">
                        <AvatarImage src={getAvatarUrl(u.author?.full_name)} />
                        <AvatarFallback className="text-[10px]">{u.author?.full_name?.charAt(0) || "?"}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold">{u.author?.full_name || (u.author_type === "ai" ? t("common.ai") : t("common.unknown"))}</span>
                          <span className="text-[10px] text-muted-foreground">{formatDate(new Date(u.created_at), "MMM d, h:mm a")}</span>
                          {u.visible_to_client ? (
                            <span title={t("overview.visibleToClient")} className="inline-flex">
                              <Eye className="h-3 w-3 text-muted-foreground" />
                            </span>
                          ) : (
                            <span title={t("overview.internalOnly")} className="inline-flex">
                              <EyeOff className="h-3 w-3 text-muted-foreground" />
                            </span>
                          )}
                        </div>
                        <RichTextDisplay
                          content={getLocalizedText(u.summary, (u as any).translations, "summary", language)}
                          className="text-sm mt-0.5"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                <LocalizedTextarea
                  value={newStatusUpdate}
                  onChange={setNewStatusUpdate}
                  translatedValue={newStatusUpdateTranslated}
                  onTranslatedChange={setNewStatusUpdateTranslated ?? (() => {})}
                  placeholder={t("overview.postStatusPlaceholder")}
                  rows={2}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={addStatusUpdate}
                    disabled={
                      !newStatusUpdate.trim() ||
                      (language !== "en" && !newStatusUpdateTranslated.trim())
                    }
                    className="shrink-0"
                  >
                    {t("overview.post")}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
