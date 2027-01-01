import { Calendar, RefreshCw, Search } from "lucide-react";
import { formatTimerDuration } from "@/lib/taskTimer";
import { useFilterDepartments } from "@/hooks/useDepartments";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import type {
  ActivityPeriod,
  ActivityProject,
  ActivitySession,
  ActivityUser,
  TeamActivityFilters,
} from "./types";
import { formatMinutesHM, formatShortDate, formatTimeInZone12hMs } from "./utils";

const PERIODS: ActivityPeriod[] = [
  "Today",
  "Yesterday",
  "This week",
  "This month",
  "Custom",
];

interface ActivityFiltersBarProps {
  filters: TeamActivityFilters;
  range: [string, string];
  users: ActivityUser[];
  projects: ActivityProject[];
  clients: string[];
  statuses: string[];
  managers: string[];
  runningSessions: ActivitySession[];
  onPeriodChange: (period: ActivityPeriod) => void;
  onDateChange: (key: "from" | "to", value: string) => void;
  onFilterChange: <K extends keyof TeamActivityFilters>(
    key: K,
    value: TeamActivityFilters[K]
  ) => void;
  onReset: () => void;
  onOpenTask: (taskId: string) => void;
}

export function ActivityFiltersBar({
  filters,
  range,
  users,
  projects,
  clients,
  statuses,
  managers,
  runningSessions,
  onPeriodChange,
  onDateChange,
  onFilterChange,
  onReset,
  onOpenTask,
}: ActivityFiltersBarProps) {
  const { filterDepartments = [], getDepartmentLabel } = useFilterDepartments();
  const { timezone: policyTz } = useWorkSettings();

  return (
    <>
      {runningSessions.length > 0 && (
        <div className="space-y-2 mb-3">
          {runningSessions.slice(0, 3).map((session) => (
            <div key={session.id} className="ac-live-strip">
              <span className="ac-live-indicator">
                <i />
              </span>
              <div className="ac-live-strip-info">
                <strong>
                  {session.userName} · {session.task?.title || "Active task"}
                </strong>
                <small>
                  {session.projectName} · Started{" "}
                  {formatTimeInZone12hMs(session.startAt, session.ianaTimezone || policyTz)}
                </small>
              </div>
              <span className="ac-live-label">Running</span>
              <strong className="ac-live-elapsed ac-live-number font-mono">
                {formatTimerDuration(session.durationSeconds ?? session.durationMinutes * 60)}
              </strong>
              {session.taskId && (
                <button
                  type="button"
                  className="ac-btn sm"
                  onClick={() => onOpenTask(session.taskId!)}
                >
                  Inspect
                </button>
              )}
            </div>
          ))}
          {runningSessions.length > 3 && (
            <div className="ac-note" style={{ marginBottom: 8 }}>
              <span className="ac-pulse live" />
              <span>
                +{runningSessions.length - 3} more live running{" "}
                {runningSessions.length - 3 === 1 ? "session" : "sessions"} active across the
                workspace
              </span>
            </div>
          )}
        </div>
      )}

      <section className="ac-card ac-filter">
        <div className="ac-filter-top">
          <div className="ac-period" role="group" aria-label="Time period">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={filters.period === p ? "active" : ""}
                aria-pressed={filters.period === p}
                onClick={() => onPeriodChange(p)}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="ac-range">
            <Calendar className="h-3.5 w-3.5" />
            <span>
              {formatShortDate(range[0])}
              {range[0] !== range[1] ? ` – ${formatShortDate(range[1])}` : ""}
            </span>
          </div>

          {filters.period === "Custom" && (
            <div className="ac-dates">
              <input
                type="date"
                aria-label="From date"
                value={filters.from}
                onChange={(e) => onDateChange("from", e.target.value)}
              />
              <span>to</span>
              <input
                type="date"
                aria-label="To date"
                value={filters.to}
                onChange={(e) => onDateChange("to", e.target.value)}
              />
            </div>
          )}

          <span className="ac-spacer" />

          <button type="button" className="ac-btn sm ghost" onClick={onReset}>
            <RefreshCw className="h-3.5 w-3.5" />
            Reset filters
          </button>
        </div>

        <div className="ac-filter-fields">
          <div className="ac-searchbox">
            <Search className="h-3.5 w-3.5" />
            <input
              type="search"
              aria-label="Search activity"
              placeholder="Search people, projects or tasks"
              value={filters.q}
              onChange={(e) => onFilterChange("q", e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by department"
            className="ac-select"
            value={filters.dept}
            onChange={(e) => onFilterChange("dept", e.target.value)}
          >
            <option value="All departments">All departments</option>
            {filterDepartments.map((name) => (
              <option key={name} value={name}>
                {getDepartmentLabel(name)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by employee"
            className="ac-select"
            value={filters.employee}
            onChange={(e) => onFilterChange("employee", e.target.value)}
          >
            <option value="All employees">All employees</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            className="ac-select"
            value={filters.client}
            onChange={(e) => onFilterChange("client", e.target.value)}
          >
            <option value="All clients">All clients</option>
            {clients.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project"
            className="ac-select"
            value={filters.project}
            onChange={(e) => onFilterChange("project", e.target.value)}
          >
            <option value="All projects">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            className="ac-select"
            value={filters.status}
            onChange={(e) => onFilterChange("status", e.target.value)}
          >
            <option value="All statuses">All statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by manager"
            className="ac-select"
            value={filters.manager}
            onChange={(e) => onFilterChange("manager", e.target.value)}
          >
            <option value="All managers">All managers</option>
            {managers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </section>
    </>
  );
}
