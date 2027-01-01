import {
  AlertTriangle,
  Briefcase,
  Calendar,
  ChevronRight,
  Clock,
  Layers,
  List,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import type { ActivityView, ExceptionKey, TeamActivityComputed } from "./types";
import { EXCEPTION_META, formatMinutesHM } from "./utils";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";

const VIEW_TABS: {
  id: ActivityView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "Team view", label: "Team view", icon: Users },
  { id: "Project view", label: "Project view", icon: Briefcase },
  { id: "Task view", label: "Task view", icon: List },
  { id: "Timeline", label: "Timeline", icon: Calendar },
  { id: "Exceptions", label: "Exceptions", icon: AlertTriangle },
];

interface ActivityKpiStripProps {
  computed: TeamActivityComputed;
  activeView: ActivityView;
  activeFlag: ExceptionKey | "";
  onSelectView: (view: ActivityView) => void;
  onClearFlag: () => void;
}

export function ActivityKpiStrip({
  computed,
  activeView,
  activeFlag,
  onSelectView,
  onClearFlag,
}: ActivityKpiStripProps) {
  const staffWithLogs = computed.groups.filter((g) => g.periodRecords.length > 0).length;
  const projectsWorkedOn = computed.projects.filter((p) => p.periodMinutes > 0).length;
  const activeTasksCount = computed.tasks.filter(
    (t) => t.statusCategory === "in_progress"
  ).length;
  const runningCountInScope = computed.records.filter((r) => r.running).length;
  const coveragePct =
    computed.capacityMinutes > 0
      ? `${Math.round((computed.totalMinutes / computed.capacityMinutes) * 100)}%`
      : "—";

  const activeFlagMeta = activeFlag
    ? EXCEPTION_META.find((e) => e.key === activeFlag)
    : null;

  const live = computed.liveStats;

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mb-3">
        <div className="ac-stat" style={{ padding: "10px 14px" }}>
          <div className="ac-stat-top">
            <span className="ac-stat-label">Active sessions</span>
          </div>
          <div className="ac-stat-value" style={{ fontSize: 20 }}>
            {live.activeCount}
          </div>
          <div className="ac-stat-bottom">
            <span>{live.runningTimersCount} running {live.runningTimersCount === 1 ? "timer" : "timers"}</span>
          </div>
        </div>
        <div className="ac-stat" style={{ padding: "10px 14px" }}>
          <div className="ac-stat-top">
            <span className="ac-stat-label">On break</span>
          </div>
          <div className="ac-stat-value" style={{ fontSize: 20 }}>
            {live.onBreakCount}
          </div>
          <div className="ac-stat-bottom">
            <span>Paused attendance</span>
          </div>
        </div>
        <div className="ac-stat" style={{ padding: "10px 14px" }}>
          <div className="ac-stat-top">
            <span className="ac-stat-label">Wrap-up</span>
          </div>
          <div className="ac-stat-value" style={{ fontSize: 20 }}>
            {live.closingCount}
          </div>
          <div className="ac-stat-bottom">
            <span>Closing grace window</span>
          </div>
        </div>
        <div className="ac-stat" style={{ padding: "10px 14px" }}>
          <div className="ac-stat-top">
            <span className="ac-stat-label">Pending logs</span>
          </div>
          <div className="ac-stat-value" style={{ fontSize: 20 }}>
            {live.pendingObligationsCount}
          </div>
          <div className="ac-stat-bottom">
            <span>Awaiting quick log</span>
          </div>
        </div>
        <div className="ac-stat" style={{ padding: "10px 14px" }}>
          <div className="ac-stat-top">
            <span className="ac-stat-label">Missed logs</span>
          </div>
          <div className="ac-stat-value" style={{ fontSize: 20 }}>
            {live.missedObligationsCount}
          </div>
          <div className="ac-stat-bottom">
            <span>In review backlog</span>
          </div>
        </div>
      </div>

      <div className="ac-stats">
        <button
          type="button"
          className="ac-stat orange clickable"
          onClick={() => onSelectView("Team view")}
        >
          <div className="ac-stat-top">
            <span className="ac-stat-label">Staff with task logs</span>
            <span className="ac-stat-icon orange">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">
            {staffWithLogs} / {computed.groups.length}
          </div>
          <div className="ac-stat-bottom">
            <span>Selected period</span>
            <ChevronRight className="h-3.5 w-3.5 ac-stat-link-icon" />
          </div>
        </button>

        <button
          type="button"
          className="ac-stat orange clickable"
          onClick={() => onSelectView("Project view")}
        >
          <div className="ac-stat-top">
            <span className="ac-stat-label">Projects worked on</span>
            <span className="ac-stat-icon orange">
              <Briefcase className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">{projectsWorkedOn}</div>
          <div className="ac-stat-bottom">
            <span>With recorded time</span>
            <ChevronRight className="h-3.5 w-3.5 ac-stat-link-icon" />
          </div>
        </button>

        <button
          type="button"
          className="ac-stat clickable"
          onClick={() => onSelectView("Task view")}
        >
          <div className="ac-stat-top">
            <span className="ac-stat-label">Active tasks</span>
            <span className="ac-stat-icon">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">{activeTasksCount}</div>
          <div className="ac-stat-bottom">
            <span>
              {runningCountInScope > 0
                ? `${runningCountInScope} running ${
                    runningCountInScope === 1 ? "session" : "sessions"
                  }`
                : "In progress or review"}
            </span>
            <ChevronRight className="h-3.5 w-3.5 ac-stat-link-icon" />
          </div>
        </button>

        <button
          type="button"
          className="ac-stat orange clickable"
          onClick={() => onSelectView("Timeline")}
        >
          <div className="ac-stat-top">
            <span className="ac-stat-label">Confirmed task time</span>
            <span className="ac-stat-icon orange">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">
            {computed.confirmedSeconds != null
              ? formatCompactDuration(computed.confirmedSeconds)
              : formatMinutesHM(computed.totalMinutes)}
          </div>
          <div className="ac-stat-bottom">
            <span>
              {computed.unverifiedSeconds && computed.unverifiedSeconds > 0
                ? `+ ${formatCompactDuration(computed.unverifiedSeconds)} live/unverified`
                : "Confirmed logs only"}
            </span>
            <ChevronRight className="h-3.5 w-3.5 ac-stat-link-icon" />
          </div>
        </button>

        <button
          type="button"
          className="ac-stat orange clickable"
          onClick={() => onSelectView("Exceptions")}
        >
          <div className="ac-stat-top">
            <span className="ac-stat-label">Tasks to review</span>
            <span className="ac-stat-icon orange">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">{computed.exceptionsCount}</div>
          <div className="ac-stat-bottom">
            <span>With task exceptions</span>
            <ChevronRight className="h-3.5 w-3.5 ac-stat-link-icon" />
          </div>
        </button>

        <div className="ac-stat">
          <div className="ac-stat-top">
            <span className="ac-stat-label">Task-hour coverage</span>
            <span className="ac-stat-icon green">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="ac-stat-value">{coveragePct}</div>
          <div className="ac-stat-bottom">
            <span>Of nominal 8h weekdays</span>
          </div>
        </div>
      </div>

      <div className="ac-tabs" role="tablist" aria-label="Team activity views">
        {VIEW_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            className={`ac-tab ${activeView === id ? "active" : ""}`}
            onClick={() => onSelectView(id)}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {activeFlagMeta && (
        <div className="ac-chip">
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>{activeFlagMeta.label}</span>
          <button
            type="button"
            aria-label="Clear exception filter"
            onClick={onClearFlag}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
