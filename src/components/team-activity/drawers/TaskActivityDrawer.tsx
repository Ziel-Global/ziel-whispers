import { ExternalLink, Users } from "lucide-react";
import { formatTimerDuration } from "@/lib/taskTimer";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { ActivitySession, ActivityTask } from "../types";
import {
  formatMinutesHM,
  formatShortDate,
  formatStampInZone12hMs,
  getLatestSession,
  getPeriodRange,
  toDateStringInZone,
} from "../utils";
import {
  EffortBar,
  ProjectIcon,
  SessionTable,
  StatusPill,
} from "../ActivitySharedParts";

interface TaskActivityDrawerProps {
  task: ActivityTask | null;
  allTaskSessions: ActivitySession[];
  rangeFrom: string;
  rangeTo: string;
  todayPKT: string;
  ageWorkingDays: number;
  onClose: () => void;
  onOpenTaskInProject: (projectSlug: string, taskId: string) => void;
}

export function TaskActivityDrawer({
  task,
  allTaskSessions,
  rangeFrom,
  rangeTo,
  todayPKT,
  ageWorkingDays,
  onClose,
  onOpenTaskInProject,
}: TaskActivityDrawerProps) {
  const { timezone: policyTz } = useWorkSettings();
  if (!task) return null;

  const selectedSessions = allTaskSessions.filter(
    (s) => s.date >= rangeFrom && s.date <= rangeTo
  );
  const selectedTotalMins = selectedSessions.reduce((s, r) => s + r.durationMinutes, 0);
  const lifetimeMins = allTaskSessions.reduce((s, r) => s + r.durationMinutes, 0);
  const lifetimeSeconds = allTaskSessions.reduce(
    (s, r) => s + (r.durationSeconds ?? r.durationMinutes * 60),
    0
  );
  const latest = getLatestSession(allTaskSessions);
  const runningSession = allTaskSessions.find((s) => s.running);
  const isRunning = Boolean(runningSession);

  // Individual vs. Team Effort breakdown across all contributors on this task
  const contributorBreakdown = Array.from(
    allTaskSessions.reduce((map, s) => {
      const key = s.userId || s.userName;
      const cur = map.get(key) ?? {
        userId: s.userId,
        userName: s.userName,
        totalSeconds: 0,
        confirmedSeconds: 0,
        unverifiedSeconds: 0,
        sessionCount: 0,
        isRunning: false,
      };
      const secs = s.durationSeconds ?? s.durationMinutes * 60;
      cur.totalSeconds += secs;
      if ((s.source === "log" || s.source === "timer_log") && !s.isDraft && !s.running) {
        cur.confirmedSeconds += secs;
      } else {
        cur.unverifiedSeconds += secs;
      }
      cur.sessionCount += 1;
      if (s.running) cur.isRunning = true;
      map.set(key, cur);
      return map;
    }, new Map<string, { userId: string; userName: string; totalSeconds: number; confirmedSeconds: number; unverifiedSeconds: number; sessionCount: number; isRunning: boolean }>())
  )
    .map(([, v]) => v)
    .sort((a, b) => b.totalSeconds - a.totalSeconds);

  const periodSummaries = (["Today", "This week", "This month"] as const).map((p) => {
    const [a, b] = getPeriodRange(p, todayPKT, todayPKT, todayPKT);
    const mins = allTaskSessions
      .filter((s) => s.date >= a && s.date <= b)
      .reduce((sum, r) => sum + r.durationMinutes, 0);
    return { label: p, mins };
  });

  const startDateStr = task.started_at
    ? toDateStringInZone(Date.parse(task.started_at), policyTz)
    : toDateStringInZone(Date.parse(task.created_at), policyTz);

  const detailItems = [
    { label: "Assignee", value: task.assigneeName },
    {
      label: "Estimated effort",
      value:
        task.estimated_hours != null && task.estimated_hours > 0
          ? formatMinutesHM(Math.round(task.estimated_hours * 60))
          : "Not set",
    },
    {
      label: "Lifetime session time",
      value: isRunning ? formatTimerDuration(lifetimeSeconds) : formatMinutesHM(lifetimeMins),
    },
    {
      label: "Start / due",
      value: `${formatShortDate(startDateStr)} / ${
        task.due_date ? formatShortDate(task.due_date) : "—"
      }`,
    },
    { label: "Working days since start", value: String(ageWorkingDays) },
    {
      label: "Latest session started",
      value:
        latest?.startAt != null
          ? formatStampInZone12hMs(latest.startAt, latest.ianaTimezone || policyTz)
          : "—",
    },
  ];

  return (
    <Sheet open={!!task} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        overlayClassName="ac-drawer-overlay"
        className="ac-page w-full sm:max-w-[540px] flex flex-col p-0 overflow-hidden"
      >
        <SheetHeader className="px-5 py-4 border-b">
          <SheetTitle className="text-base font-semibold">Task activity</SheetTitle>
          <SheetDescription className="text-xs">
            Task-level activity · {policyTz || "Asia/Karachi"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="ac-drawer-overview">
            <ProjectIcon project={{ name: task.projectName }} />
            <div className="ac-drawer-overview-info">
              <h3>{task.title}</h3>
              <small>
                {task.shortCode} · {task.projectName}
              </small>
            </div>
            <StatusPill
              label={
                isRunning && runningSession
                  ? `Working now · ${formatTimerDuration(runningSession.durationSeconds)}`
                  : task.statusName
              }
              tone={isRunning ? "green" : "neutral"}
            />
          </div>

          <div className="ac-drawer-stats">
            {periodSummaries.map((item) => (
              <div key={item.label}>
                <small>{item.label}</small>
                <strong>{formatMinutesHM(item.mins)}</strong>
              </div>
            ))}
          </div>

          <div className="ac-drawer-heading">
            <h3>Task details</h3>
          </div>

          <div className="ac-detail-grid">
            {detailItems.map((item) => (
              <div key={item.label}>
                <small>{item.label}</small>
                <strong>{item.value}</strong>
              </div>
            ))}
          </div>

          <EffortBar
            loggedMinutes={lifetimeMins}
            estimateHours={task.estimated_hours}
            liveTotalSeconds={isRunning ? lifetimeSeconds : undefined}
            liveSessionSeconds={runningSession?.durationSeconds}
          />

          {contributorBreakdown.length > 0 && (
            <>
              <div className="ac-drawer-heading">
                <h3 className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-muted-foreground" />
                  Individual vs. Team Effort ({contributorBreakdown.length})
                </h3>
                <strong className="text-xs font-semibold">
                  Team total: {formatCompactDuration(lifetimeSeconds)}
                </strong>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden mb-3 text-xs">
                {contributorBreakdown.map((c) => {
                  const pct =
                    lifetimeSeconds > 0
                      ? Math.round((c.totalSeconds / lifetimeSeconds) * 100)
                      : 0;
                  return (
                    <div
                      key={c.userId || c.userName}
                      className="px-3 py-2 bg-card flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate flex items-center gap-1.5">
                          <span>{c.userName}</span>
                          {c.isRunning && (
                            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" title="Currently running" />
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {c.sessionCount} session{c.sessionCount === 1 ? "" : "s"}
                          {c.unverifiedSeconds > 0
                            ? ` · ${formatCompactDuration(c.confirmedSeconds)} confirmed / ${formatCompactDuration(c.unverifiedSeconds)} live or unverified`
                            : " · Confirmed"}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-semibold text-foreground">
                          {formatCompactDuration(c.totalSeconds)}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">{pct}% share</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div className="ac-drawer-heading">
            <h3>Work sessions</h3>
            <strong className="text-xs font-semibold">
              {formatMinutesHM(selectedTotalMins)}
            </strong>
          </div>

          <SessionTable sessions={selectedSessions} timeZone={policyTz} />
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-end gap-2 bg-white">
          <button type="button" className="ac-btn" onClick={onClose}>
            Close
          </button>
          {task.projectSlug && (
            <button
              type="button"
              className="ac-btn primary"
              onClick={() => onOpenTaskInProject(task.projectSlug, task.id)}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open task
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
