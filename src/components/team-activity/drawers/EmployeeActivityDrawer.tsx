import { ChevronRight, ExternalLink } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { ActivitySession, ActivityTask, ActivityUser } from "../types";
import {
  formatMinutesHM,
  formatShortDate,
  getPeriodRange,
} from "../utils";
import {
  EmptyState,
  PersonAvatar,
  SessionTable,
  StatusPill,
} from "../ActivitySharedParts";

interface EmployeeActivityDrawerProps {
  user: ActivityUser | null;
  allUserSessions: ActivitySession[];
  allTasks: ActivityTask[];
  rangeFrom: string;
  rangeTo: string;
  todayPKT: string;
  canViewProfile: boolean;
  onClose: () => void;
  onOpenTask: (taskId: string) => void;
  onOpenEmployeeProfile: (userId: string) => void;
}

export function EmployeeActivityDrawer({
  user,
  allUserSessions,
  allTasks,
  rangeFrom,
  rangeTo,
  todayPKT,
  canViewProfile,
  onClose,
  onOpenTask,
  onOpenEmployeeProfile,
}: EmployeeActivityDrawerProps) {
  if (!user) return null;

  const selectedSessions = allUserSessions.filter(
    (s) => s.date >= rangeFrom && s.date <= rangeTo
  );
  const selectedTotalMins = selectedSessions.reduce((s, r) => s + r.durationMinutes, 0);

  const periodSummaries = (["Today", "This week", "This month"] as const).map((p) => {
    const [a, b] = getPeriodRange(p, todayPKT, todayPKT, todayPKT);
    const mins = allUserSessions
      .filter((s) => s.date >= a && s.date <= b)
      .reduce((sum, r) => sum + r.durationMinutes, 0);
    return { label: p, mins };
  });

  const selectedTaskIds = new Set(
    selectedSessions.map((s) => s.taskId).filter((id): id is string => Boolean(id))
  );
  const relevantTasks = allTasks.filter(
    (t) =>
      (t.assigned_to === user.id && t.statusCategory !== "done") ||
      selectedTaskIds.has(t.id)
  );

  const attendanceTone: "green" | "amber" | "neutral" =
    user.attendanceStatus.includes("In") || user.attendanceStatus.includes("in")
      ? user.attendanceStatus === "Not clocked in"
        ? "neutral"
        : "green"
      : "neutral";

  return (
    <Sheet open={!!user} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        overlayClassName="ac-drawer-overlay"
        className="ac-page w-full sm:max-w-[540px] flex flex-col p-0 overflow-hidden"
      >
        <SheetHeader className="px-5 py-4 border-b">
          <SheetTitle className="text-base font-semibold">Employee activity</SheetTitle>
          <SheetDescription className="text-xs">
            Task-level activity · PKT (UTC+05:00)
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="ac-drawer-overview">
            <PersonAvatar user={user} size="lg" />
            <div className="ac-drawer-overview-info">
              <h3>{user.full_name}</h3>
              <small>
                {user.designation} · {user.department}
              </small>
            </div>
            <StatusPill label={user.attendanceStatus} tone={attendanceTone} />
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
            <h3>Assigned &amp; recorded tasks</h3>
            <small>
              {formatShortDate(rangeFrom)}
              {rangeFrom !== rangeTo ? ` – ${formatShortDate(rangeTo)}` : ""}
            </small>
          </div>

          {relevantTasks.length > 0 ? (
            <div>
              {relevantTasks.map((task) => {
                const taskMins = selectedSessions
                  .filter((s) => s.taskId === task.id)
                  .reduce((sum, r) => sum + r.durationMinutes, 0);
                return (
                  <button
                    key={task.id}
                    type="button"
                    className="ac-drawer-task"
                    onClick={() => onOpenTask(task.id)}
                  >
                    <span>
                      <strong>{task.title}</strong>
                      <small>
                        {task.projectName} · {task.statusName}
                      </small>
                    </span>
                    <span className="text-right">
                      <strong>{formatMinutesHM(taskMins)}</strong>
                      <small>Period time</small>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No tasks"
              description="No assigned or recorded tasks in this period."
              icon="briefcase"
            />
          )}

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
          {canViewProfile && (
            <button
              type="button"
              className="ac-btn primary"
              onClick={() => onOpenEmployeeProfile(user.id)}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Employee profile
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
