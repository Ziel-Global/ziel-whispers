import { addDays, isBefore, isSameDay, startOfDay } from "date-fns";
import { useTranslation } from "react-i18next";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import {
  Check,
  ChevronRight,
  ListChecks,
} from "lucide-react";
import { buildProjectActivityFeed } from "@/lib/projectActivityFeed";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import {
  Area,
  Brush,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
// import { Checkbox } from "@/components/ui/checkbox"; // used by commented "Visible to client"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { healthPill } from "@/lib/adminProjectNav";
import { computeBurndownData } from "@/lib/projectBurndown";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { ProjectOverviewView } from "@/components/admin/ProjectViews";
import { useAdminUi } from "@/components/admin/kit";

type Props = {
  project: any;
  latestHealth: any;
  workflowTemplate: any;
  workflowStatuses?: any[];
  tasks: any[];
  sprints: any[];
  phases: any[];
  logs: any[];
  resourceMembers: any[];
  openBlockers: { description?: string | null; status?: string }[];
  actionItems: any[];
  statusUpdates: any[];
  statusUpdatesLoading?: boolean;
  progressPct: number;
  onNavigateTab: (tab: string, params?: Record<string, string>) => void;
  /** Shared schedule numbers (same as header + Timeline) — spec 1.3, 2.6, 2.7. */
  schedule?: { overdue: number; conflicts: number; health: { status: string | null; reason: string }; lastDue: string | null };
  burndownScope: string;
  setBurndownScope: (s: string) => void;
  newStatusUpdate: string;
  setNewStatusUpdate: (s: string) => void;
  newStatusUpdateTranslated?: string;
  setNewStatusUpdateTranslated?: (s: string) => void;
  newStatusUpdateVisible: boolean;
  setNewStatusUpdateVisible: (v: boolean) => void;
  addStatusUpdate: () => void;
  isAdmin?: boolean;
};

function initials(name?: string | null) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

const AVATAR_PALETTE = [
  { bg: "#FDECE3", color: "#EB5A1E" },
  { bg: "#E6E9FF", color: "#4C57D9" },
  { bg: "#DFF6E4", color: "#1B8A46" },
  { bg: "#FDF3E3", color: "#A9720B" },
  { bg: "#F5E8FF", color: "#7B4DB8" },
  { bg: "#EAF3FF", color: "#1C6FC9" },
];

const PRIORITY_DOT: Record<string, string> = {
  high: "#E5484D",
  medium: "#E8B93B",
  low: "#1FAA59",
};

export function AdminProjectOverview({
  project,
  latestHealth,
  workflowTemplate,
  workflowStatuses = [],
  tasks,
  sprints,
  phases,
  logs,
  resourceMembers,
  openBlockers,
  actionItems,
  statusUpdates,
  statusUpdatesLoading = false,
  progressPct,
  onNavigateTab,
  schedule,
  burndownScope,
  setBurndownScope,
  newStatusUpdate,
  setNewStatusUpdate,
  newStatusUpdateTranslated = "",
  setNewStatusUpdateTranslated,
  newStatusUpdateVisible: _newStatusUpdateVisible,
  setNewStatusUpdateVisible: _setNewStatusUpdateVisible,
  addStatusUpdate,
  isAdmin = true,
}: Props) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const adminUi = useAdminUi();
  const list = tasks || [];
  const today = startOfDay(new Date());
  const doneIds = new Set(
    (workflowStatuses || []).filter((s: any) => s.category === "done").map((s: any) => s.id)
  );
  const isDone = (t: any) => !!t.completed_at || (t.status_id && doneIds.has(t.status_id));
  const openTasks = list.filter((t) => !isDone(t));
  const todoIds = new Set(
    (workflowStatuses || []).filter((s: any) => s.category === "todo").map((s: any) => s.id)
  );
  const initialStatus =
    (workflowStatuses || []).find((s: any) => s.is_initial && !s.retired) ||
    (workflowStatuses || [])[0];
  const isTodo = (t: any) => {
    if (isDone(t)) return false;
    if (t.status_id) return todoIds.has(t.status_id);
    return initialStatus ? initialStatus.category === "todo" : true;
  };
  const backlogTasks = list.filter(isTodo);
  const overdueTasks = openTasks.filter(
    (t) => t.due_date && isBefore(startOfDay(new Date(t.due_date)), today)
  );
  const blockedCount = openBlockers.length;
  const unassignedActions = (actionItems || []).filter(
    (a: any) => !a.assigned_to && a.status !== "completed" && a.status !== "resolved"
  ).length;

  const healthStatusKey = schedule ? schedule.health.status : latestHealth?.health_status;
  const health = healthPill(healthStatusKey);
  const healthLabel = healthStatusKey
    ? t(`health.${healthStatusKey}`, health.label)
    : t("health.not_assessed");
  // Spec 2.7: project's own end date, otherwise the latest task date; note says overdue / conflicts / on schedule.
  const endDate: string | null = project.end_date || schedule?.lastDue || null;
  const conflictCount = schedule?.conflicts ?? 0;
  const dueLabel = endDate ? formatDate(new Date(endDate + "T00:00:00"), "MMM d") : "—";
  const dueNote = overdueTasks.length
    ? t("overview.tasksOverdue", { count: overdueTasks.length }).replace(String(overdueTasks.length), formatNumber(overdueTasks.length))
    : conflictCount
      ? t("overview.depConflict", { count: conflictCount }).replace(String(conflictCount), formatNumber(conflictCount))
      : t("common.onScheduleLower");
  const dueSub = endDate
    ? `${formatDate(new Date(endDate + "T00:00:00"), "yyyy")} · ${dueNote}`
    : t("overview.noScheduledTasks");

  const attentionItems: { label: string; sub: string; warn: boolean; tab: string; params?: Record<string, string> }[] = [
    {
      label: t("overview.overdueTaskCount", { count: overdueTasks.length }).replace(String(overdueTasks.length), formatNumber(overdueTasks.length)),
      sub: t("overview.pastDueDate"),
      warn: overdueTasks.length > 0,
      tab: "timeline",
      params: { filter: "overdue" },
    },
    {
      label: t("overview.depConflict", { count: conflictCount }).replace(String(conflictCount), formatNumber(conflictCount)),
      sub: t("overview.scheduledBeforePrereq"),
      warn: conflictCount > 0,
      tab: "timeline",
      params: { filter: "conflicts" },
    },
    {
      label: t("overview.openBlockerCount", { count: blockedCount }).replace(String(blockedCount), formatNumber(blockedCount)),
      sub:
        blockedCount > 0
          ? getLocalizedText(
              openBlockers[0]?.description,
              (openBlockers[0] as any)?.translations,
              "description",
              language
            ) || t("overview.needsResolution")
          : t("overview.noneActive"),
      warn: blockedCount > 0,
      tab: "kanban",
    },
    {
      label: t("overview.unassignedActionCount", { count: unassignedActions }).replace(String(unassignedActions), formatNumber(unassignedActions)),
      sub: t("overview.needOwner"),
      warn: unassignedActions > 0,
      tab: "action-items",
    },
    {
      label: t("overview.openTaskCount", { count: backlogTasks.length }).replace(String(backlogTasks.length), formatNumber(backlogTasks.length)),
      sub: t("overview.ofTotal", { total: formatNumber(list.length) }),
      warn: false,
      tab: "tasks",
    },
  ].filter((a) => a.warn || a.tab === "tasks" || a.params?.filter === "overdue");

  const workloadRows = (resourceMembers || []).slice(0, 6).map((m: any, i: number) => {
    const name = m.users?.full_name || t("common.unknown");
    const hrs = Math.round(Number(m._hoursSpent || 0) * 10) / 10;
    const palette = AVATAR_PALETTE[i % AVATAR_PALETTE.length];
    return { name, hrs, initials: initials(name), ...palette };
  });
  const maxHrs = Math.max(1, ...workloadRows.map((w) => w.hrs), 1);

  const activeSprint =
    (sprints || []).find((s: any) => s.status === "active") ||
    (sprints || []).find((s: any) => s.status === "planned") ||
    (sprints || [])[0];
  const sprintTasks = activeSprint
    ? list.filter((t: any) => t.sprint_id === activeSprint.id)
    : [];
  const sprintDone = sprintTasks.filter(isDone).length;
  const sprintPct =
    sprintTasks.length > 0 ? Math.round((sprintDone / sprintTasks.length) * 100) : 0;
  const sprintStatusStyle =
    activeSprint?.status === "active"
      ? { bg: "#FDECE3", color: "#EB5A1E" }
      : activeSprint?.status === "completed"
        ? { bg: "#DFF6E4", color: "#1B8A46" }
        : { bg: "#F6F5F3", color: "#6B6B72" };

  const upcoming = openTasks
    .filter((t: any) => t.due_date)
    .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    .slice(0, 5);

  const recentlyCompleted = list
    .filter(isDone)
    .sort((a: any, b: any) => {
      const da = a.completed_at ? new Date(a.completed_at).getTime() : 0;
      const db = b.completed_at ? new Date(b.completed_at).getTime() : 0;
      return db - da;
    })
    .slice(0, 5);

  const burndown = computeBurndownData({
    burndownScope,
    phases,
    tasks,
    sprints,
    project,
    workflowStatuses,
  });

  // 8-day window: today - 3 … today + 4
  const calendarDays = Array.from({ length: 8 }, (_, i) => addDays(today, i - 3));
  const todayCol = 3;
  const calendarTasks = list
    .filter((t: any) => t.due_date)
    .map((t: any) => {
      const due = startOfDay(new Date(t.due_date));
      const col = calendarDays.findIndex((d) => isSameDay(d, due));
      return col >= 0 ? { task: t, col, isToday: isSameDay(due, today) } : null;
    })
    .filter(Boolean) as { task: any; col: number; isToday: boolean }[];

  const colStacks: Record<number, typeof calendarTasks> = {};
  calendarTasks.forEach((ct) => {
    if (!colStacks[ct.col]) colStacks[ct.col] = [];
    colStacks[ct.col].push(ct);
  });
  const maxStack = Math.max(1, ...Object.values(colStacks).map((s) => s.length), 1);

  const activityFeed = buildProjectActivityFeed({
    tasks: list,
    workflowStatuses,
    openBlockers,
    statusUpdates,
    sprints,
    resourceMembers,
    limit: 5,
  });

  const healthBody = schedule
    ? `${healthLabel}. ${schedule.health.reason}.` +
      (latestHealth
        ? ` ${t("overview.healthSummaryPlanned", {
            blockers: formatNumber(latestHealth.open_blockers ?? 0),
            planned: formatHours(Number(latestHealth.planned_hours || 0), 1),
            logged: formatHours(Number(latestHealth.logged_hours || 0), 1),
          })}`
        : "")
    : latestHealth
      ? t("overview.healthSummaryFull", {
          label: healthLabel,
          complete: formatNumber(latestHealth.tasks_complete ?? 0),
          total: formatNumber(latestHealth.tasks_total ?? 0),
          overdue: formatNumber(latestHealth.tasks_overdue ?? 0),
          blockers: formatNumber(latestHealth.open_blockers ?? 0),
          planned: formatHours(Number(latestHealth.planned_hours || 0), 1),
          logged: formatHours(Number(latestHealth.logged_hours || 0), 1),
        })
      : null;

  return (
    <div className="space-y-5">
      {adminUi ? (
        <ProjectOverviewView project={project} tasks={list} statuses={workflowStatuses} sprints={sprints || []} logs={logs || []} team={resourceMembers || []} onTab={onNavigateTab} phasePct={progressPct} />
      ) : (<>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
          <div className="text-[12px] text-[#8B8B92] font-semibold whitespace-nowrap">{t("overview.progress")}</div>
          <div className="text-2xl font-bold mt-2 text-[#17171A]">{formatPercent(progressPct)}</div>
          <div className="h-[5px] rounded-[3px] bg-[#F3E9E3] mt-2.5 overflow-hidden">
            <div
              className="h-full rounded-[3px] bg-[#EB5A1E]"
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
          <div className="text-[12px] text-[#8B8B92] font-semibold whitespace-nowrap">{t("overview.dueDate")}</div>
          <div className="text-[22px] font-bold mt-2 text-[#17171A] whitespace-nowrap">{dueLabel}</div>
          <div className="text-[11.5px] text-[#8B8B92] mt-2.5 whitespace-nowrap">{dueSub}</div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab("tasks")}
          className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0 text-start hover:border-[#EB5A1E]/40 transition-colors"
        >
          <div className="text-[12px] text-[#8B8B92] font-semibold whitespace-nowrap">{t("overview.openTasks")}</div>
          <div className="text-2xl font-bold mt-2 text-[#17171A]">{formatNumber(backlogTasks.length)}</div>
          <div className="text-[11.5px] text-[#8B8B92] mt-2.5 whitespace-nowrap">
            {t("overview.ofShown", { total: formatNumber(list.length) })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("timeline", { filter: "overdue" })}
          className="bg-white border border-[#FDCBB0] rounded-[14px] p-[18px] min-w-0 text-start hover:border-[#EB5A1E] transition-colors"
        >
          <div className="text-[12px] text-[#EB5A1E] font-bold whitespace-nowrap">{t("overview.overdueTasks")}</div>
          <div className="text-2xl font-bold mt-2 text-[#EB5A1E]">{formatNumber(overdueTasks.length)}</div>
          <div className="text-[11.5px] text-[#C7860F] mt-2.5 whitespace-nowrap">{t("overview.needsAttention")}</div>
        </button>
      </div>
      </>)}

      <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px]">
        <div className="text-[15px] font-bold text-[#17171A] mb-1">{t("overview.attentionRequired")}</div>
        <div className="text-[12.5px] text-[#8B8B92] mb-4">
          {t("overview.attentionSubtitle")}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {attentionItems.length === 0 ? (
            <div className="text-[13px] text-[#8B8B92] col-span-full py-2">{t("overview.allClear")}</div>
          ) : (
            attentionItems.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={() => onNavigateTab(a.tab, a.params)}
                className="flex items-center gap-3 px-3.5 py-3 rounded-[11px] bg-[#F9F9F8] text-start min-w-0 hover:bg-[#F3F3F2] transition-colors"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: a.warn ? "#E5484D" : "#1FAA59" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-[#17171A] truncate">{a.label}</div>
                  <div className="text-[11.5px] text-[#8B8B92] truncate">{a.sub}</div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-[#B0B0B6] shrink-0 rtl-flip" />
              </button>
            ))
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-[18px]">
        <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] min-w-0">
          <div className="text-[15px] font-bold text-[#17171A] mb-4">{t("overview.workDistribution")}</div>
          {workloadRows.length === 0 ? (
            <div className="text-[13px] text-[#8B8B92]">{t("overview.noTeamHours")}</div>
          ) : (
            <div className="flex flex-col">
              {workloadRows.map((w) => (
                <div
                  key={w.name}
                  className="flex items-center gap-2.5 min-w-0 pb-[11px] mb-[11px] border-b border-black/[0.06] last:border-0 last:mb-0 last:pb-0"
                >
                  <div
                    className="w-[26px] h-[26px] rounded-full flex items-center justify-center font-bold text-[10.5px] shrink-0"
                    style={{ background: w.bg, color: w.color }}
                  >
                    {w.initials}
                  </div>
                  <div className="text-[12.5px] text-[#4B4B52] w-[120px] truncate shrink-0">
                    {w.name}
                  </div>
                  <div className="flex-1 h-2 rounded bg-[#F3E9E3] overflow-hidden min-w-0">
                    <div
                      className="h-full rounded bg-[#EB5A1E]"
                      style={{ width: `${Math.round((w.hrs / maxHrs) * 100)}%` }}
                    />
                  </div>
                  <div className="text-xs text-[#4B4B52] font-bold shrink-0 w-[44px] text-end">
                    {formatHours(w.hrs, w.hrs % 1 === 0 ? 0 : 1)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {!adminUi && (<div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] min-w-0">
          <div className="flex items-center justify-between mb-3.5">
            <div className="text-[15px] font-bold text-[#17171A]">{t("overview.currentSprint")}</div>
            {activeSprint && (
              <span
                className="text-[11px] font-bold px-[9px] py-[3px] rounded-full capitalize"
                style={{ background: sprintStatusStyle.bg, color: sprintStatusStyle.color }}
              >
                {t(`sprints.statuses.${activeSprint.status || "planned"}`, activeSprint.status || "planned")}
              </span>
            )}
          </div>
          {activeSprint ? (
            <>
              <div className="text-base font-bold text-[#17171A] mb-1.5">
                {getLocalizedText(activeSprint.name, (activeSprint as any).translations, "name", language)}
              </div>
              <div className="text-[12.5px] text-[#8B8B92] mb-3.5">
                {activeSprint.start_date && activeSprint.end_date
                  ? `${formatDate(new Date(activeSprint.start_date), "MMM d")} – ${formatDate(new Date(activeSprint.end_date), "MMM d")}`
                  : t("common.datesTbd")}{" "}
                · {t("common.taskCount", { count: sprintTasks.length }).replace(String(sprintTasks.length), formatNumber(sprintTasks.length))}
              </div>
              <div className="h-2 rounded bg-[#F3E9E3] overflow-hidden mb-2.5">
                <div className="h-full rounded bg-[#EB5A1E]" style={{ width: `${sprintPct}%` }} />
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("sprints")}
                className="text-xs text-[#4B4B52] font-semibold hover:text-[#EB5A1E] transition-colors"
              >
                {t("overview.viewAllSprints")}
              </button>
            </>
          ) : (
            <div className="text-[13px] text-[#8B8B92]">
              {t("overview.noSprintsYet")}{" "}
              <button
                type="button"
                onClick={() => onNavigateTab("sprints")}
                className="font-semibold text-[#EB5A1E]"
              >
                {t("overview.createOne")}
              </button>
            </div>
          )}
        </div>)}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-[18px]">
        {!adminUi && (<div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] min-w-0">
          <div className="text-[15px] font-bold text-[#17171A] mb-3.5">{t("overview.upcomingDeadlines")}</div>
          {upcoming.length === 0 ? (
            <div className="text-[13px] text-[#8B8B92]">{t("overview.noUpcomingDeadlines")}</div>
          ) : (
            <div className="flex flex-col">
              {upcoming.map((tItem: any) => (
                <div
                  key={tItem.id}
                  className="flex items-center gap-2.5 min-w-0 pb-2.5 mb-2.5 border-b border-black/[0.06] last:border-0 last:mb-0 last:pb-0"
                >
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ background: PRIORITY_DOT[tItem.priority] || "#B0B0B6" }}
                  />
                  <TruncatedTitle
                    as="div"
                    text={getLocalizedText(tItem.title, (tItem as any).translations, "title", language)}
                    className="text-[13px] text-[#17171A] flex-1 min-w-0 truncate"
                  />
                  <div className="text-xs text-[#8B8B92] shrink-0">
                    {formatDate(new Date(tItem.due_date), "MMM d")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>)}

        <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] min-w-0">
          <div className="text-[15px] font-bold text-[#17171A] mb-3.5">{t("overview.recentlyCompleted")}</div>
          {recentlyCompleted.length === 0 ? (
            <div className="text-[13px] text-[#8B8B92]">{t("overview.noCompletedTasks")}</div>
          ) : (
            <div className="flex flex-col">
              {recentlyCompleted.map((tItem: any) => (
                <div
                  key={tItem.id}
                  className="flex items-center gap-2.5 min-w-0 pb-2.5 mb-2.5 border-b border-black/[0.06] last:border-0 last:mb-0 last:pb-0"
                >
                  <Check className="h-[15px] w-[15px] text-[#1FAA59] shrink-0" strokeWidth={2.2} />
                  <TruncatedTitle
                    as="div"
                    text={getLocalizedText(tItem.title, (tItem as any).translations, "title", language)}
                    className="text-[13px] text-[#17171A] flex-1 min-w-0 truncate"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Workflow card */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
        {project.description && (
          <p className="text-sm text-[#4B4B52] leading-relaxed mb-[22px] m-0">
            {getLocalizedText(project.description, (project as any).translations, "description", language)}
          </p>
        )}
        <div className="flex flex-wrap gap-x-7 gap-y-5">
          <div className="flex items-center gap-2.5">
            <div className="w-[34px] h-[34px] rounded-[9px] bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center shrink-0">
              <ListChecks className="h-4 w-4" strokeWidth={1.8} />
            </div>
            <div>
              <div className="text-[11px] text-[#8B8B92]">{t("overview.workflow")}</div>
              <div className="text-[13.5px] font-bold text-[#17171A] whitespace-nowrap">
                {workflowTemplate
                  ? getLocalizedText(workflowTemplate.name, (workflowTemplate as any).translations, "name", language)
                  : "—"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Burndown */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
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
                    <linearGradient id="adminBurndownFill" x1="0" y1="0" x2="0" y2="1">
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
                    fill="url(#adminBurndownFill)"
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

      {/* Task Calendar */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
        <div className="text-[15px] font-bold text-[#17171A] mb-4">{t("overview.taskCalendar")}</div>
        {calendarTasks.length === 0 ? (
          <p className="text-[13px] text-[#8B8B92] py-6 text-center">
            {t("overview.noCalendarTasks")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <div
              className="relative min-w-[1120px] min-h-[260px]"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(8, 140px)",
                gridAutoRows: "min-content",
                rowGap: 14,
              }}
            >
              {calendarDays.map((d, i) => (
                <div
                  key={d.toISOString()}
                  className="min-w-0 border-s border-black/[0.06] ps-2.5"
                  style={{ gridColumn: i + 1, gridRow: 1 }}
                >
                  <div className="text-[12.5px] font-bold text-[#4B4B52] whitespace-nowrap">
                    {formatDate(d, "d MMM")}
                  </div>
                </div>
              ))}
              {/* Today marker */}
              <div
                className="absolute top-[26px] bottom-0 w-0.5 bg-[#17171A] pointer-events-none"
                style={{ insetInlineStart: `calc(${todayCol}/8*100% + 4px)` }}
              />
              {Object.entries(colStacks).flatMap(([colStr, stack]) =>
                stack.slice(0, 4).map((ct, rowIdx) => (
                  <div
                    key={ct.task.id}
                    className="inline-flex items-center gap-1.5 max-w-[128px] box-border px-2.5 py-[7px] rounded-[14px] text-xs whitespace-nowrap overflow-hidden text-ellipsis mt-1.5 self-start justify-self-start"
                    style={{
                      gridColumn: Number(colStr) + 1,
                      gridRow: rowIdx + 2,
                      background: ct.isToday ? "#17171A" : "#F6F5F3",
                      color: ct.isToday ? "#fff" : "#17171A",
                    }}
                    title={getLocalizedText(ct.task.title, (ct.task as any).translations, "title", language)}
                  >
                    <span className="font-bold shrink-0">
                      {formatDate(new Date(ct.task.due_date), "d MMM")}
                    </span>
                    <TruncatedTitle
                      text={getLocalizedText(ct.task.title, (ct.task as any).translations, "title", language)}
                      className="truncate"
                    />
                  </div>
                ))
              )}
            </div>
            {maxStack > 4 && (
              <p className="text-[11.5px] text-[#8B8B92] mt-2">
                {t("overview.calendarLimitNote")}
              </p>
            )}
          </div>
        )}
      </div>

      {/* HEALTH DETAIL */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
        <div className="text-[12.5px] text-[#8B8B92] font-semibold mb-2">{t("overview.healthDetail")}</div>
        {healthBody ? (
          <>
            <div className="text-[13.5px] text-[#4B4B52] leading-relaxed mb-1.5">{healthBody}</div>
            <div className="text-xs text-[#B0B0B6]">
              {schedule
                ? t("overview.calculatedFromSchedule")
                : t("overview.lastUpdated", {
                    date: latestHealth?.snapshot_date
                      ? formatDate(new Date(latestHealth.snapshot_date), "MMM d, yyyy")
                      : "—",
                  })}
            </div>
          </>
        ) : (
          <div className="text-[13.5px] text-[#4B4B52]">{t("overview.healthUnavailable")}</div>
        )}
      </div>

      {/* Recent Activity */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
        <div className="flex items-center justify-between mb-4 gap-2">
          <div className="text-[15px] font-bold text-[#17171A]">{t("overview.recentActivity")}</div>
          <button
            type="button"
            onClick={() => onNavigateTab("status-updates")}
            className="text-[12.5px] font-semibold text-[#EB5A1E] hover:underline"
          >
            {t("common.viewAllArrow")}
          </button>
        </div>
        {activityFeed.length === 0 ? (
          <div className="text-[13px] text-[#8B8B92]">{t("overview.noRecentActivity")}</div>
        ) : (
          <div className="flex flex-col">
            {activityFeed.map((m) => (
              <div
                key={m.key}
                className="flex items-center gap-3 pb-3 mb-3 border-b border-black/[0.06] last:border-0 last:mb-0 last:pb-0"
              >
                <div
                  className="w-[30px] h-[30px] rounded-[9px] flex items-center justify-center shrink-0"
                  style={{ background: m.iconBg, color: m.iconColor }}
                >
                  <m.Icon className="h-3.5 w-3.5" strokeWidth={2} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-[#17171A] truncate">{m.text}</div>
                  {m.time && (
                    <div className="text-[11.5px] text-[#B0B0B6] mt-0.5">{toArabicDigits(m.time)}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Status Updates */}
      <div className="bg-white border border-black/[0.08] rounded-[14px] p-6">
        <div className="text-[15px] font-bold text-[#17171A] mb-4">{t("overview.statusUpdates")}</div>
        <div className="flex flex-col gap-4 max-h-[280px] overflow-y-auto mb-4">
          {statusUpdatesLoading ? (
            <p className="text-[13px] text-[#8B8B92]">{t("common:loading")}</p>
          ) : (statusUpdates || []).length === 0 ? (
            <p className="text-[13px] text-[#8B8B92]">{t("overview.noStatusUpdates")}</p>
          ) : (
            (statusUpdates || []).map((u: any) => (
              <div
                key={u.id}
                className="flex gap-2.5 pb-3.5 border-b border-black/[0.05] last:border-0"
              >
                <div className="w-[26px] h-[26px] rounded-full bg-[#DFF6E4] text-[#1FAA59] flex items-center justify-center font-bold text-[11px] shrink-0">
                  {initials(u.author?.full_name)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="font-bold text-[#17171A]">
                      {u.author?.full_name || (u.author_type === "ai" ? t("common.ai") : t("common.unknown"))}
                    </span>
                    <span className="text-[#B0B0B6] text-xs">
                      {u.created_at ? formatDate(new Date(u.created_at), "MMM d, h:mm a") : ""}
                    </span>
                  </div>
                  <RichTextDisplay
                    content={getLocalizedText(u.summary, (u as any).translations, "summary", language)}
                    className="text-[13.5px] text-[#4B4B52] mt-[3px]"
                  />
                </div>
              </div>
            ))
          )}
        </div>
        {isAdmin && (
          <div>
            <LocalizedTextarea
              value={newStatusUpdate}
              onChange={setNewStatusUpdate}
              translatedValue={newStatusUpdateTranslated}
              onTranslatedChange={setNewStatusUpdateTranslated ?? (() => {})}
              placeholder={t("overview.postStatusPlaceholder")}
              rows={2}
            />
            <div className="flex items-center justify-end mt-2.5 gap-3 flex-wrap">
              <button
                type="button"
                onClick={addStatusUpdate}
                disabled={
                  !newStatusUpdate.trim() ||
                  (language !== "en" && !newStatusUpdateTranslated.trim())
                }
                className="bg-[#EB5A1E] text-white font-semibold text-[13px] px-[22px] py-2.5 rounded-[10px] disabled:opacity-50 hover:bg-[#d64f18] transition-colors"
              >
                {t("overview.post")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
