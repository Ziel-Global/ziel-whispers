import { ExternalLink } from "lucide-react";
import { formatTimerDuration } from "@/lib/taskTimer";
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
  formatPKTStampHM,
  formatShortDate,
  getLatestSession,
  getPeriodRange,
  toPKTDateString,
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

  const periodSummaries = (["Today", "This week", "This month"] as const).map((p) => {
    const [a, b] = getPeriodRange(p, todayPKT, todayPKT, todayPKT);
    const mins = allTaskSessions
      .filter((s) => s.date >= a && s.date <= b)
      .reduce((sum, r) => sum + r.durationMinutes, 0);
    return { label: p, mins };
  });

  const startDateStr = task.started_at
    ? toPKTDateString(Date.parse(task.started_at))
    : toPKTDateString(Date.parse(task.created_at));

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
      value: latest?.startAt != null ? formatPKTStampHM(latest.startAt) : "—",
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
            Task-level activity · PKT (UTC+05:00)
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

          <div className="ac-drawer-heading">
            <h3>Work sessions</h3>
            <strong className="text-xs font-semibold">
              {formatMinutesHM(selectedTotalMins)}
            </strong>
          </div>

          <SessionTable sessions={selectedSessions} />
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
