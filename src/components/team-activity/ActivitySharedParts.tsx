import {
  AlertTriangle,
  Briefcase,
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  List,
  Users,
} from "lucide-react";
import { getInitials } from "@/lib/utils";
import { formatTimerDuration } from "@/lib/taskTimer";
import type {
  ActivityProject,
  ActivitySession,
  ActivitySort,
  ActivityTask,
  ActivityUser,
} from "./types";
import {
  formatMinutesHM,
  formatSessionRangeHM,
  formatShortDate,
  formatTimeInZone12hMs,
  getLatestSession,
} from "./utils";

export function PersonAvatar({
  user,
  size = "sm",
}: {
  user: Pick<ActivityUser, "full_name" | "avatar_url">;
  size?: "sm" | "lg";
}) {
  return (
    <span className={`ac-avatar ${size === "lg" ? "lg" : ""}`}>
      {user.avatar_url ? (
        <img src={user.avatar_url} alt={user.full_name} />
      ) : (
        getInitials(user.full_name)
      )}
    </span>
  );
}

export function ProjectIcon({ project }: { project: Pick<ActivityProject, "name"> }) {
  const letters = getInitials(project.name).slice(0, 2);
  return <span className="ac-project-icon">{letters}</span>;
}

export function StatusPill({
  label,
  tone = "neutral",
  showDot = true,
}: {
  label: string;
  tone?: "green" | "amber" | "neutral";
  showDot?: boolean;
}) {
  return (
    <span className={`ac-pill ${tone !== "neutral" ? tone : ""}`}>
      {showDot && <span className="ac-pill-dot" />}
      {label}
    </span>
  );
}

export function EffortBar({
  loggedMinutes,
  estimateHours,
  liveTotalSeconds,
  liveSessionSeconds,
}: {
  loggedMinutes: number;
  estimateHours: number | null;
  liveTotalSeconds?: number;
  liveSessionSeconds?: number;
}) {
  const estMinutes = estimateHours != null && estimateHours > 0 ? Math.round(estimateHours * 60) : 0;
  const effectiveMinutes =
    liveTotalSeconds != null ? liveTotalSeconds / 60 : loggedMinutes;
  const pct = estMinutes > 0 ? (effectiveMinutes / estMinutes) * 100 : 0;
  const clamped = Math.min(100, Math.max(0, pct));
  const barTone = pct > 100 ? "amber" : pct >= 100 ? "green" : "";

  return (
    <div className="ac-effort">
      <span className={pct > 100 ? "ac-over" : ""}>
        {liveTotalSeconds != null ? (
          <strong className="ac-live-number font-mono text-[#15803d]">
            {formatTimerDuration(liveTotalSeconds)}
          </strong>
        ) : (
          formatMinutesHM(loggedMinutes)
        )}{" "}
        <small>/ {estMinutes > 0 ? formatMinutesHM(estMinutes) : "No estimate"}</small>
      </span>
      <div className={`ac-progress ${barTone}`}>
        <span style={{ width: `${clamped}%` }} />
      </div>
      {liveSessionSeconds != null && (
        <small className="ac-live-label ac-live-number font-mono" style={{ display: "block", marginTop: 2 }}>
          <span className="ac-running-dot" style={{ marginRight: 5 }} />
          Session: {formatTimerDuration(liveSessionSeconds)}
        </small>
      )}
    </div>
  );
}

export function LatestSessionCell({
  sessions,
  timeZone,
}: {
  sessions: ActivitySession[];
  timeZone?: string | null;
}) {
  const recent = getLatestSession(sessions);
  if (!recent) {
    return <span className="ac-muted">No session recorded</span>;
  }

  return (
    <div>
      <div className="ac-session-time">
        {formatShortDate(recent.date)}{" "}
        <span className="ac-session-range">{formatSessionRangeHM(recent, timeZone)}</span>
      </div>
      <small className="ac-muted">
        {recent.running ? (
          <span className="ac-live-label ac-live-number font-mono">
            <span className="ac-running-dot" style={{ marginRight: 5 }} />
            {formatTimerDuration(recent.durationSeconds ?? recent.durationMinutes * 60)} running
          </span>
        ) : recent.isDraft || recent.statusLabel === "Draft logged" ? (
          `${formatMinutesHM(recent.durationMinutes)} · Draft logged`
        ) : (
          `${formatMinutesHM(recent.durationMinutes)} session`
        )}
      </small>
    </div>
  );
}

export function SortSelect({
  value,
  onChange,
}: {
  value: ActivitySort;
  onChange: (val: ActivitySort) => void;
}) {
  return (
    <select
      aria-label="Sort activity"
      className="ac-select"
      value={value}
      onChange={(e) => onChange(e.target.value as ActivitySort)}
    >
      <option value="Recent activity">Recent activity</option>
      <option value="Most hours">Most hours</option>
      <option value="Name">Name</option>
    </select>
  );
}

export function CardFooter({
  total,
  shown,
  label,
  showAll,
  onToggleShowAll,
}: {
  total: number;
  shown: number;
  label: string;
  showAll: boolean;
  onToggleShowAll: () => void;
}) {
  return (
    <div className="ac-foot">
      <span>
        Showing {shown} of {total} {label}
      </span>
      {total > 12 && (
        <button type="button" className="ac-btn sm" onClick={onToggleShowAll}>
          <List className="h-3.5 w-3.5" />
          {showAll ? "Show fewer" : `Show all ${total}`}
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon = "clock",
}: {
  title: string;
  description: string;
  icon?: "users" | "briefcase" | "file" | "clock" | "calendar";
}) {
  const IconComp =
    icon === "users"
      ? Users
      : icon === "briefcase"
      ? Briefcase
      : icon === "file"
      ? FileText
      : icon === "calendar"
      ? Calendar
      : Clock;

  return (
    <div className="ac-empty">
      <div className="ac-empty-icon">
        <IconComp className="h-4 w-4" />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

export function ExceptionIcon({
  icon,
}: {
  icon: "clock" | "alert" | "calendar" | "file" | "users";
}) {
  const cls = "h-3.5 w-3.5";
  if (icon === "alert") return <AlertTriangle className={cls} />;
  if (icon === "calendar") return <Calendar className={cls} />;
  if (icon === "file") return <FileText className={cls} />;
  if (icon === "users") return <Users className={cls} />;
  return <Clock className={cls} />;
}

export function ExpandChevron({
  expanded,
  onClick,
}: {
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`ac-expand ${expanded ? "open" : ""}`}
      aria-expanded={expanded}
      aria-label={expanded ? "Collapse details" : "Expand details"}
      onClick={onClick}
    >
      <ChevronRight className="h-3.5 w-3.5" />
    </button>
  );
}

export function TaskLinkCell({
  task,
  onOpenTask,
}: {
  task: ActivityTask;
  onOpenTask: (taskId: string) => void;
}) {
  return (
    <button
      type="button"
      className="ac-task-link"
      onClick={() => onOpenTask(task.id)}
    >
      <span>{task.title}</span>
      <small>
        {task.shortCode} · {task.projectName}
      </small>
    </button>
  );
}

export function SessionTable({
  sessions,
  timeZone,
}: {
  sessions: ActivitySession[];
  timeZone?: string | null;
}) {
  const sorted = sessions.slice().sort((a, b) => {
    const runDiff = Number(b.running) - Number(a.running);
    if (runDiff !== 0) return runDiff;
    const startDiff = (b.startAt ?? 0) - (a.startAt ?? 0);
    if (startDiff !== 0) return startDiff;
    return b.date.localeCompare(a.date);
  });

  if (!sorted.length) {
    return (
      <EmptyState
        title="No work sessions"
        description="No task time in the selected period."
        icon="clock"
      />
    );
  }

  return (
    <div className="ac-scroll">
      <table className="ac-session-table">
        <thead>
          <tr>
            <th>Task / work session</th>
            <th>Start</th>
            <th>End</th>
            <th>Time spent</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const isDraft = Boolean(r.isDraft || r.statusLabel === "Draft logged");
            return (
              <tr key={r.id}>
                <td>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong>{r.task?.title || r.description || "Work session"}</strong>
                    {isDraft && <StatusPill label="Draft logged" tone="amber" />}
                  </div>
                  <small>
                    {r.userName} · {r.projectName}
                  </small>
                  {r.description && r.description !== r.task?.title && (
                    <small className="ac-session-description">{r.description}</small>
                  )}
                </td>
                <td>
                  {formatShortDate(r.date)}
                  <small>
                    {r.startAt != null
                      ? formatTimeInZone12hMs(r.startAt, r.ianaTimezone || timeZone)
                      : "Manual log"}
                  </small>
                </td>
                <td>
                  {r.running ? (
                    <span className="ac-live-label">
                      <span className="ac-running-dot" style={{ marginRight: 5 }} />
                      Running
                    </span>
                  ) : (
                    <>
                      {formatShortDate(r.date)}
                      <small>
                        {r.endAt != null
                          ? formatTimeInZone12hMs(r.endAt, r.ianaTimezone || timeZone)
                          : "—"}
                      </small>
                    </>
                  )}
                </td>
                <td className="ac-exact">
                  {r.running ? (
                    <span className="ac-live-label ac-live-number font-mono">
                      {formatTimerDuration(r.durationSeconds ?? r.durationMinutes * 60)}
                    </span>
                  ) : (
                    formatMinutesHM(r.durationMinutes)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
