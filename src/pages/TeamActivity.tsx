import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, Info } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { useTeamActivityData } from "@/hooks/useTeamActivityData";
import { formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import type {
  ActivityPeriod,
  ActivitySort,
  ActivityView,
  ExceptionKey,
  TeamActivityFilters,
} from "@/components/team-activity/types";
import {
  exportTeamActivityCSV,
  formatFullDate,
  getPeriodRange,
} from "@/components/team-activity/utils";
import { ActivityFiltersBar } from "@/components/team-activity/ActivityFiltersBar";
import { ActivityKpiStrip } from "@/components/team-activity/ActivityKpiStrip";
import {
  ActivityLowerSection,
  ManagementAttentionCard,
} from "@/components/team-activity/ActivityLowerSection";
import { TeamViewTab } from "@/components/team-activity/tabs/TeamViewTab";
import { ProjectViewTab } from "@/components/team-activity/tabs/ProjectViewTab";
import { TaskViewTab } from "@/components/team-activity/tabs/TaskViewTab";
import { TimelineViewTab } from "@/components/team-activity/tabs/TimelineViewTab";
import { EmployeeActivityDrawer } from "@/components/team-activity/drawers/EmployeeActivityDrawer";
import { TaskActivityDrawer } from "@/components/team-activity/drawers/TaskActivityDrawer";
import "@/components/team-activity/teamActivity.css";

function createInitialFilters(todayPKT: string): TeamActivityFilters {
  return {
    period: "Today",
    from: todayPKT,
    to: todayPKT,
    view: "Team view",
    dept: "All departments",
    employee: "All employees",
    project: "All projects",
    client: "All clients",
    status: "All statuses",
    manager: "All managers",
    q: "",
    flag: "",
    sort: "Recent activity",
    showAll: false,
  };
}

export default function TeamActivityPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { timezone: policyTz } = useWorkSettings();
  const todayPKT = getPKTDateString();

  const [filters, setFilters] = useState<TeamActivityFilters>(() =>
    createInitialFilters(todayPKT)
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [drawerEmployee, setDrawerEmployee] = useState<{
    id: string;
    from?: string;
    to?: string;
  } | null>(null);
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);

  const {
    computed,
    users,
    projects,
    tasks,
    filterOptions,
    isLoading,
    lastSyncedAt,
    getUserSessions,
    getUserById,
    getTaskById,
  } = useTeamActivityData(filters);

  const handlePeriodChange = (period: ActivityPeriod) => {
    setFilters((prev) => {
      if (period === "Custom") {
        return { ...prev, period };
      }
      const [from, to] = getPeriodRange(period, todayPKT, prev.from, prev.to);
      return { ...prev, period, from, to };
    });
  };

  const handleDateChange = (key: "from" | "to", value: string) => {
    if (!value) return;
    setFilters((prev) => {
      const next = { ...prev, period: "Custom" as const, [key]: value };
      if (next.from > next.to) {
        if (key === "from") next.to = value;
        else next.from = value;
      }
      return next;
    });
  };

  const handleFilterChange = <K extends keyof TeamActivityFilters>(
    key: K,
    value: TeamActivityFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value, showAll: false }));
    setExpandedIds(new Set());
  };

  const handleReset = () => {
    setFilters((prev) => ({
      ...createInitialFilters(todayPKT),
      period: prev.period,
      from: prev.from,
      to: prev.to,
      view: prev.view,
    }));
    setExpandedIds(new Set());
  };

  const handleSelectView = (view: ActivityView) => {
    setFilters((prev) => ({ ...prev, view, showAll: false }));
    setExpandedIds(new Set());
  };

  const handleSelectException = (key: ExceptionKey) => {
    setFilters((prev) => {
      const nextFlag = prev.flag === key ? "" : key;
      const nextView: ActivityView =
        nextFlag === "noLog" ? "Team view" : nextFlag ? "Task view" : prev.view;
      return { ...prev, flag: nextFlag, view: nextView, showAll: false };
    });
    setExpandedIds(new Set());
  };

  const handleToggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExport = () => {
    const ok = exportTeamActivityCSV(computed.records, computed.range[0], policyTz);
    if (ok) {
      toast.success("Team activity exported to CSV.");
    } else {
      toast.info("No activity records to export for the selected filters.");
    }
  };

  const selectedEmployee = drawerEmployee ? getUserById(drawerEmployee.id) : null;
  const selectedTask = drawerTaskId ? getTaskById(drawerTaskId) : null;

  return (
    <div className="ac-page pb-8">
      <div className="ac-page-head">
        <div>
          <h1>Team Activity</h1>
          <p>See who is working on what and how much time is being spent.</p>
        </div>
        <button type="button" className="ac-btn primary" onClick={handleExport}>
          <Download className="h-3.5 w-3.5" />
          Export activity
        </button>
      </div>

      <div className="ac-note">
        <span
          className={`ac-pulse ${computed.runningSessions.length > 0 ? "live" : ""}`}
        />
        <span>
          Task records · {formatFullDate(todayPKT)}
          {isLoading ? " · Refreshing…" : ""}
        </span>
        <span className="ac-spacer" />
        <Info className="h-3.5 w-3.5" />
        <span>
          Live timers &amp; confirmed logs · {policyTz || "Asia/Karachi"}
          {lastSyncedAt
            ? ` · Last sync ${formatTimeInZone12h(new Date(lastSyncedAt).toISOString(), policyTz || "Asia/Karachi")}`
            : ""}
        </span>
      </div>

      <ActivityFiltersBar
        filters={filters}
        range={computed.range}
        users={users}
        projects={projects}
        clients={filterOptions.clients}
        statuses={filterOptions.statuses}
        managers={filterOptions.managers}
        runningSessions={computed.runningSessions}
        onPeriodChange={handlePeriodChange}
        onDateChange={handleDateChange}
        onFilterChange={handleFilterChange}
        onReset={handleReset}
        onOpenTask={(taskId) => setDrawerTaskId(taskId)}
      />

      <ActivityKpiStrip
        computed={computed}
        activeView={filters.view}
        activeFlag={filters.flag}
        onSelectView={handleSelectView}
        onClearFlag={() => handleFilterChange("flag", "")}
      />

      {filters.view === "Team view" && (
        <TeamViewTab
          computed={computed}
          sort={filters.sort}
          showAll={filters.showAll}
          expandedIds={expandedIds}
          onSortChange={(sort: ActivitySort) => handleFilterChange("sort", sort)}
          onToggleExpand={handleToggleExpand}
          onToggleShowAll={() =>
            setFilters((prev) => ({ ...prev, showAll: !prev.showAll }))
          }
          onOpenEmployee={(id) => setDrawerEmployee({ id })}
          onOpenTask={(id) => setDrawerTaskId(id)}
        />
      )}

      {filters.view === "Project view" && (
        <ProjectViewTab
          computed={computed}
          expandedIds={expandedIds}
          onToggleExpand={handleToggleExpand}
          onOpenProject={(slug) => navigate(`/projects/${slug}`)}
          onOpenTask={(id) => setDrawerTaskId(id)}
        />
      )}

      {filters.view === "Task view" && (
        <TaskViewTab
          computed={computed}
          users={users}
          sort={filters.sort}
          showAll={filters.showAll}
          onSortChange={(sort: ActivitySort) => handleFilterChange("sort", sort)}
          onToggleShowAll={() =>
            setFilters((prev) => ({ ...prev, showAll: !prev.showAll }))
          }
          onOpenEmployee={(id) => setDrawerEmployee({ id })}
          onOpenTask={(id) => setDrawerTaskId(id)}
        />
      )}

      {filters.view === "Timeline" && (
        <TimelineViewTab
          computed={computed}
          showAll={filters.showAll}
          onToggleShowAll={() =>
            setFilters((prev) => ({ ...prev, showAll: !prev.showAll }))
          }
          onOpenEmployee={(id, from, to) => setDrawerEmployee({ id, from, to })}
          onOpenTask={(id) => setDrawerTaskId(id)}
        />
      )}

      {filters.view === "Exceptions" && (
        <ManagementAttentionCard
          counts={computed.counts}
          activeFlag={filters.flag}
          onSelectException={handleSelectException}
        />
      )}

      {filters.view !== "Exceptions" && (
        <ActivityLowerSection
          computed={computed}
          activeFlag={filters.flag}
          onSelectProject={(projectId) => {
            setFilters((prev) => ({
              ...prev,
              project: projectId,
              view: "Project view",
              showAll: false,
            }));
            setExpandedIds(new Set());
          }}
          onSelectException={handleSelectException}
        />
      )}

      <EmployeeActivityDrawer
        user={selectedEmployee}
        allUserSessions={selectedEmployee ? getUserSessions(selectedEmployee.id) : []}
        allTasks={tasks}
        rangeFrom={drawerEmployee?.from ?? computed.range[0]}
        rangeTo={drawerEmployee?.to ?? computed.range[1]}
        todayPKT={computed.todayPKT}
        canViewProfile={profile?.role === "admin"}
        onClose={() => setDrawerEmployee(null)}
        onOpenTask={(taskId) => {
          setDrawerEmployee(null);
          setDrawerTaskId(taskId);
        }}
        onOpenEmployeeProfile={(userId) => {
          setDrawerEmployee(null);
          navigate(`/employees/${userId}`);
        }}
      />

      <TaskActivityDrawer
        task={selectedTask}
        allTaskSessions={
          selectedTask ? computed.taskRecordsMap.get(selectedTask.id) ?? [] : []
        }
        rangeFrom={computed.range[0]}
        rangeTo={computed.range[1]}
        todayPKT={computed.todayPKT}
        ageWorkingDays={
          selectedTask ? computed.taskAgeDaysMap.get(selectedTask.id) ?? 0 : 0
        }
        onClose={() => setDrawerTaskId(null)}
        onOpenTaskInProject={(slug, taskId) => {
          setDrawerTaskId(null);
          navigate(`/projects/${slug}?tab=tasks&task=${taskId}`);
        }}
      />
    </div>
  );
}
