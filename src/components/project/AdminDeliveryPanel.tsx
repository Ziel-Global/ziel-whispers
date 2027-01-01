import { useTranslation } from "react-i18next";
import {
  Area,
  Bar,
  BarChart,
  Brush,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { computeBurndownData } from "@/lib/projectBurndown";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";

type Props = {
  project: any;
  burndownScope: string;
  setBurndownScope: (s: string) => void;
  sprints: any[];
  tasks: any[];
  logs: any[];
  phases: any[];
  workflowStatuses: any[];
  projectBlockers: any[];
  PRIORITY_COLORS: Record<string, string>;
};

const cardClass = "bg-white border border-black/[0.08] rounded-[14px] p-5";
const titleClass = "text-[15px] font-bold text-[#17171A] mb-4";
const mutedClass = "text-[13px] text-[#8B8B92]";

export function AdminDeliveryPanel({
  project,
  burndownScope,
  setBurndownScope,
  sprints,
  tasks,
  logs,
  phases,
  workflowStatuses,
  projectBlockers,
  PRIORITY_COLORS,
}: Props) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const burndown = computeBurndownData({
    burndownScope,
    phases,
    tasks,
    sprints,
    project,
    workflowStatuses,
  });

  const overdueTasks = (tasks || []).filter((t: any) => {
    if (!t.due_date) return false;
    const ws = workflowStatuses?.find((s: any) => s.id === t.status_id);
    return new Date(t.due_date) < new Date() && ws?.category !== "done" && !t.completed_at;
  });

  const openBlockers = (projectBlockers || []).filter((b: any) => b.status === "open");
  const resolvedBlockers = (projectBlockers || []).filter((b: any) => b.status === "resolved");
  const avgResolutionDays =
    resolvedBlockers.length > 0
      ? resolvedBlockers.reduce((sum: number, b: any) => {
          if (!b.resolved_at || !b.raised_at) return sum;
          return sum + (new Date(b.resolved_at).getTime() - new Date(b.raised_at).getTime()) / 86400000;
        }, 0) / resolvedBlockers.length
      : null;
  const blockersByMonth = Object.entries(
    (projectBlockers || []).reduce((acc: Record<string, number>, b: any) => {
      if (!b.raised_at) return acc;
      const month = formatDate(new Date(b.raised_at), "MMM yyyy");
      acc[month] = (acc[month] || 0) + 1;
      return acc;
    }, {})
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }));

  return (
    <div className="space-y-5">
      <div>
        <div className="text-[18px] font-bold text-[#17171A]">{t("insights.delivery")}</div>
        <div className="text-[12.5px] text-[#8B8B92] mt-1">
          {t("insights.deliverySubtitle")}
        </div>
      </div>

      {/* Burndown */}
      <div className={cardClass + " p-6"}>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2.5">
          <div className="text-[15px] font-bold text-[#17171A] mb-0">{t("overview.burndown")}</div>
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
                    {p.title || p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {"error" in burndown ? (
          <p className={mutedClass}>{burndown.error}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[#8B8B92] mb-3">
              <span>
                {t("insights.total")}{" "}
                <b className="text-[#4B4B52]">
                  {t("common.taskCount", { count: burndown.totalTasks }).replace(String(burndown.totalTasks), formatNumber(burndown.totalTasks))}
                </b>
              </span>
              <span>
                {t("overview.completed")} <b className="text-[#4B4B52]">{formatNumber(burndown.completedTasks)}</b>
              </span>
              <span>
                {t("overview.remaining")} <b className="text-[#4B4B52]">{formatNumber(burndown.remainingTasks)}</b>
              </span>
            </div>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={burndown.burndownData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="deliveryBurndownFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#EB5A1E" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#EB5A1E" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#8B8B92" }} axisLine={false} tickLine={false} minTickGap={20} />
                  <YAxis tick={{ fontSize: 11, fill: "#8B8B92" }} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                  <RechartsTooltip
                    contentStyle={{ fontSize: 12, borderRadius: 9, border: "1px solid rgba(0,0,0,.08)" }}
                  />
                  <Area
                    type="monotone"
                    dataKey="actual"
                    stroke="none"
                    fill="url(#deliveryBurndownFill)"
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
          </>
        )}
      </div>

      {/* Overdue Tasks */}
      <div className={cardClass}>
        <div className={titleClass}>{t("insights.overdueTasks")}</div>
        {overdueTasks.length === 0 ? (
          <p className={mutedClass}>{t("insights.noOverdueTasks")}</p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto overscroll-contain">
            {overdueTasks.map((task: any) => (
              <div
                key={task.id}
                className="flex items-center justify-between bg-[#FDECEC] rounded-[10px] px-3 py-2.5 gap-2"
              >
                <div className="min-w-0">
                  <span className="text-[13px] font-semibold text-[#17171A]">{task.title}</span>
                  <span className="text-[12px] text-[#8B8B92] ms-2">
                    {t("common.due", { date: formatDate(new Date(task.due_date + "T00:00:00"), "MMM d") })}
                    {task.estimated_hours != null &&
                      ` · ${t("common.estHours", {
                        hours: formatHours(Number(task.estimated_hours), Number(task.estimated_hours) % 1 === 0 ? 0 : 1),
                      })}`}
                  </span>
                </div>
                {task.priority && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      PRIORITY_COLORS[task.priority] || "bg-[#F6F5F3] text-[#6B6B72]"
                    }`}
                  >
                    {t(`common:priorities.${task.priority}`, { defaultValue: String(task.priority) })}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Blocker Summary */}
      <div className={cardClass}>
        <div className={titleClass}>{t("insights.blockerSummary")}</div>
        {(projectBlockers || []).length === 0 ? (
          <p className={mutedClass}>{t("insights.noBlockersReported")}</p>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-6 text-[13px]">
              <div>
                <span className="text-[11px] font-semibold text-[#8B8B92] block">{t("insights.open")}</span>
                <span className="font-bold text-[#17171A]">{formatNumber(openBlockers.length)}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[#8B8B92] block">{t("insights.resolved")}</span>
                <span className="font-bold text-[#17171A]">{formatNumber(resolvedBlockers.length)}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[#8B8B92] block">{t("insights.avgResolution")}</span>
                <span className="font-bold text-[#17171A]">
                  {avgResolutionDays !== null
                    ? t("common.daysShort", { count: formatNumber(avgResolutionDays, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
                    : "—"}
                </span>
              </div>
            </div>
            {blockersByMonth.length > 1 && (
              <div className="h-[150px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={blockersByMonth}>
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#8B8B92" }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#8B8B92" }}
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      width={28}
                    />
                    <RechartsTooltip
                      contentStyle={{ fontSize: 12, borderRadius: 9, border: "1px solid rgba(0,0,0,.08)" }}
                    />
                    <Bar dataKey="count" fill="#EB5A1E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
