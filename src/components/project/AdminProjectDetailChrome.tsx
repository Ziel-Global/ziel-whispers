import { useTranslation } from "react-i18next";
import { formatDate, formatNumber } from "@/lib/formatters";
import {
  Activity,
  ArrowLeft,
  BarChart2,
  BarChart3,
  Bolt,
  Building2,
  Calendar,
  ChartGantt,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Flag,
  History,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  TrendingUp,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ADMIN_SECONDARY,
  defaultTabForPrimary,
  getProjectPrimaryTabs,
  getProjectSecondaryTabs,
  healthPill,
  primaryFromTab,
  type AdminNavIcon,
  type AdminPrimaryKey,
} from "@/lib/adminProjectNav";
import { ProjectTop } from "@/components/admin/ProjectViews";
import { useAdminUi } from "@/components/admin/kit";

const STATUS_PILL: Record<string, { bg: string; color: string }> = {
  active: { bg: "#DFF6E4", color: "#1B8A46" },
  on_hold: { bg: "#FFF1B8", color: "#A9720B" },
  completed: { bg: "#EAF3FF", color: "#1C6FC9" },
  archived: { bg: "#F5F5F6", color: "#8B8B92" },
};

const NAV_ICONS: Record<AdminNavIcon, LucideIcon> = {
  check: Check,
  grid: LayoutGrid,
  flag: Flag,
  calendar: Calendar,
  bolt: Bolt,
  users: Users,
  building: Building2,
  activity: Activity,
  clock: Clock,
  trendUp: TrendingUp,
  chart: BarChart3,
  bars: BarChart2,
  truck: Truck,
  copy: Copy,
  history: History,
  timeline: ChartGantt,
};

function labelStatus(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export type AdminNavCounts = {
  tasks?: number;
  actionItems?: number;
  sprints?: number;
  resources?: number;
  clients?: number;
  automation?: number;
};

export type AdminProjectDetailChromeProps = {
  project: any;
  latestHealth: any;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onBack: () => void;
  statusOptions: string[];
  changeStatus: (s: string) => void;
  onOpenSettings: () => void;
  onAddTask: () => void;
  onAddPhase: () => void;
  onAddSprint: () => void;
  onAddTeamMember: () => void;
  onAddClientMember: () => void;
  onAddActionItem: () => void;
  onArchive?: () => void;
  onExport?: () => void;
  counts?: AdminNavCounts;
  isAdmin?: boolean;
  /** Live schedule health (spec 2.6). Falls back to the latest snapshot when absent. */
  liveHealth?: { status: string | null; reason: string };
  /** Earliest / latest task dates (spec 2.7), used when the project has no dates of its own. */
  scheduleRange?: { first: string; last: string } | null;
};

export function AdminProjectDetailChrome({
  project,
  latestHealth,
  activeTab,
  onTabChange,
  onBack,
  statusOptions,
  changeStatus,
  onOpenSettings,
  onAddTask,
  onAddPhase,
  onAddSprint,
  onAddTeamMember,
  onAddClientMember,
  onAddActionItem,
  onArchive,
  onExport,
  counts = {},
  isAdmin = true,
  liveHealth,
  scheduleRange,
}: AdminProjectDetailChromeProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const adminUi = useAdminUi();
  const primary = primaryFromTab(activeTab);
  const primaryTabs = getProjectPrimaryTabs(isAdmin);
  const secondaries = getProjectSecondaryTabs(primary, isAdmin);
  const healthStatusKey = liveHealth ? liveHealth.status : latestHealth?.health_status;
  const health = healthPill(healthStatusKey);
  const healthLabel = healthStatusKey
    ? t(`health.${healthStatusKey}`, health.label)
    : t("health.not_assessed");
  const statusStyle = STATUS_PILL[project.status] || STATUS_PILL.archived;
  const clientName = (project.clients as any)?.name;

  const secondaryLabel = (s: (typeof ADMIN_SECONDARY)[string][number]) => {
    const baseLabel = t(`nav.secondary.${s.tab}`, s.label);
    if (!s.countKey) return baseLabel;
    const n = counts[s.countKey];
    if (n == null) return baseLabel;
    return `${baseLabel} (${formatNumber(n)})`;
  };

  // Spec 2.7: project's own dates first, otherwise earliest–latest task date.
  const rangeStart = project.start_date || scheduleRange?.first;
  const rangeEnd = project.end_date || scheduleRange?.last;
  const dateRange =
    rangeStart && rangeEnd
      ? `${formatDate(new Date(rangeStart + "T00:00:00"), "MMM d")} – ${formatDate(new Date(rangeEnd + "T00:00:00"), "MMM d, yyyy")}`
      : rangeStart
        ? t("chrome.fromDate", { date: formatDate(new Date(rangeStart + "T00:00:00"), "MMM d, yyyy") })
        : null;

  const selectPrimary = (key: AdminPrimaryKey) => {
    if (key === primary) {
      if (key === "Overview") onTabChange("overview");
      return;
    }
    onTabChange(defaultTabForPrimary(key));
  };

  if (adminUi) {
    return (
      <ProjectTop
        p={project}
        health={healthStatusKey}
        tab={activeTab}
        onTab={onTabChange}
        onBack={onBack}
        counts={counts}
        statuses={statusOptions}
        on={{ settings: onOpenSettings, task: onAddTask, action: onAddActionItem, member: onAddTeamMember, client: onAddClientMember, phase: onAddPhase, sprint: onAddSprint, status: changeStatus, export: onExport, archive: onArchive }}
      />
    );
  }

  return (
    <>
      <div className={`flex items-start gap-3.5 flex-wrap ${!isAdmin ? "pb-4 border-b border-[#ebebeb] dark:border-border" : ""}`}>
        <button
          type="button"
          onClick={onBack}
          className="h-9 w-9 rounded-[10px] border border-black/[0.08] bg-white flex items-center justify-center shrink-0 hover:bg-[#F6F5F3] transition-colors"
          aria-label={t("chrome.backToProjects")}
        >
          <ArrowLeft className="h-4 w-4 text-[#4B4B52] rtl-flip" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[22px] font-bold tracking-[-0.5px] text-[#17171A] leading-tight m-0 whitespace-nowrap">
              {project.name}
            </h1>
            {clientName && (
              <span className="text-[13px] text-[#8B8B92] whitespace-nowrap">· {clientName}</span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-[7px] flex-wrap">
            <span
              className="text-[11.5px] font-bold px-2.5 py-[3px] rounded-full whitespace-nowrap"
              style={{ background: statusStyle.bg, color: statusStyle.color }}
            >
              {t(`common:statuses.${project.status}`, labelStatus(project.status))}
            </span>
            <span
              className="inline-flex items-center gap-1.5 text-[11.5px] font-bold px-2.5 py-[3px] rounded-full whitespace-nowrap"
              style={{ background: health.bg, color: health.color }}
              title={liveHealth?.reason}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: health.color }} />
              {healthLabel}
            </span>
            {dateRange && (
              <span className="text-[12.5px] text-[#8B8B92] whitespace-nowrap">{dateRange}</span>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2.5 shrink-0 ms-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-2.5 rounded-[10px] hover:bg-[#d64f18] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                {t("chrome.add")}
                <ChevronDown className="h-[11px] w-[11px]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[190px] rounded-[10px] p-1.5">
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={() => {
                  onTabChange("tasks");
                  onAddTask();
                }}
              >
                {t("chrome.addTask")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={() => {
                  onTabChange("action-items");
                  onAddActionItem();
                }}
              >
                {t("chrome.addActionItem")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={onAddTeamMember}
              >
                {t("chrome.addTeamMember")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={() => {
                  onTabChange("clients");
                  onAddClientMember();
                }}
              >
                {t("chrome.addClientMember")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={() => {
                  onTabChange("phases");
                  onAddPhase();
                }}
              >
                {t("chrome.addPhase")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={() => {
                  onTabChange("sprints");
                  onAddSprint();
                }}
              >
                {t("chrome.addSprint")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 bg-white border border-black/[0.08] rounded-[10px] px-3.5 py-[9px] text-[13px] font-semibold text-[#17171A] hover:bg-[#F6F5F3] transition-colors"
              >
                {t(`common:statuses.${project.status}`, labelStatus(project.status))}
                <ChevronDown className="h-3 w-3 text-[#8B8B92]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[150px] rounded-[10px] p-1.5">
              {statusOptions.map((opt) => (
                <DropdownMenuItem
                  key={opt}
                  className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                  onClick={() => changeStatus(opt)}
                >
                  {t(`common:statuses.${opt}`, labelStatus(opt))}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-[38px] w-[38px] rounded-[10px] border border-black/[0.08] bg-white flex items-center justify-center hover:bg-[#F6F5F3] transition-colors"
                aria-label={t("chrome.moreActions")}
              >
                <MoreHorizontal className="h-[17px] w-[17px] text-[#4B4B52]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[180px] rounded-[10px] p-1.5">
              <DropdownMenuItem
                className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                onClick={onOpenSettings}
              >
                {t("chrome.projectSettings")}
              </DropdownMenuItem>
              {onExport && (
                <DropdownMenuItem
                  className="rounded-[7px] text-[13px] font-medium text-[#4B4B52] cursor-pointer"
                  onClick={onExport}
                >
                  {t("chrome.exportReport")}
                </DropdownMenuItem>
              )}
              {/* Destructive action last, set apart */}
              {onArchive && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="rounded-[7px] text-[13px] font-medium text-[#E5484D] cursor-pointer"
                    onClick={onArchive}
                  >
                    {t("chrome.archiveProject")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        )}
      </div>

      <div className="pt-3.5 pb-3.5">
          <div className="inline-flex items-center gap-1 overflow-x-auto max-w-full bg-[#F6F5F3] rounded-[11px] p-[5px] [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {primaryTabs.map((tab) => {
              const active = primary === tab.key;
              const Icon = NAV_ICONS[tab.icon];
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => selectPrimary(tab.key)}
                  className={`flex items-center gap-[7px] px-4 py-2 rounded-lg text-[13px] whitespace-nowrap flex-none transition-colors ${
                    active
                      ? "font-bold text-white bg-[#17171A]"
                      : "font-medium text-[#4B4B52] bg-transparent hover:bg-black/[0.04]"
                  }`}
                >
                  <Icon className="h-[14px] w-[14px] shrink-0" strokeWidth={active ? 2.4 : 2} />
                  {t(`nav.primary.${tab.key}`, tab.label)}
                </button>
              );
            })}
          </div>
        </div>

        {secondaries && (
          <div className="flex items-center gap-[22px] border-b border-black/[0.08] overflow-x-visible">
            {secondaries.map((s) => {
              const active = activeTab === s.tab;
              const Icon = NAV_ICONS[s.icon];
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onTabChange(s.tab)}
                  className={`flex items-center gap-[7px] py-3 text-[13.5px] whitespace-nowrap border-b-2 -mb-px transition-colors ${
                    active
                      ? "font-bold text-[#17171A] border-[#EB5A1E]"
                      : "font-medium text-[#8B8B92] border-transparent hover:text-[#4B4B52]"
                  }`}
                >
                  <Icon className="h-[14px] w-[14px] shrink-0" strokeWidth={active ? 2.4 : 2} />
                  {secondaryLabel(s)}
                </button>
              );
            })}
          </div>
        )}
    </>
  );
}
