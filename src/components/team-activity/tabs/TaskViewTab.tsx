import { ChevronRight } from "lucide-react";
import { formatTimerDuration } from "@/lib/taskTimer";
import type { ActivitySort, ActivityUser, TeamActivityComputed } from "../types";
import { formatMinutesHM, getLatestSession } from "../utils";
import {
  CardFooter,
  EffortBar,
  EmptyState,
  LatestSessionCell,
  PersonAvatar,
  SortSelect,
  StatusPill,
  TaskLinkCell,
} from "../ActivitySharedParts";

interface TaskViewTabProps {
  computed: TeamActivityComputed;
  users: ActivityUser[];
  sort: ActivitySort;
  showAll: boolean;
  onSortChange: (sort: ActivitySort) => void;
  onToggleShowAll: () => void;
  onOpenEmployee: (userId: string) => void;
  onOpenTask: (taskId: string) => void;
}

export function TaskViewTab({
  computed,
  users,
  sort,
  showAll,
  onSortChange,
  onToggleShowAll,
  onOpenEmployee,
  onOpenTask,
}: TaskViewTabProps) {
  const userMap = new Map(users.map((u) => [u.id, u]));

  const sortedTasks = computed.tasks.slice().sort((a, b) => {
    const aAll = computed.taskRecordsMap.get(a.id) ?? [];
    const bAll = computed.taskRecordsMap.get(b.id) ?? [];
    const aRunning = aAll.some((r) => r.running);
    const bRunning = bAll.some((r) => r.running);
    if (sort === "Name") return a.title.localeCompare(b.title);
    const aPeriodSec = (computed.taskPeriodRecordsMap.get(a.id) ?? []).reduce(
      (s, r) => s + (r.durationSeconds ?? r.durationMinutes * 60),
      0
    );
    const bPeriodSec = (computed.taskPeriodRecordsMap.get(b.id) ?? []).reduce(
      (s, r) => s + (r.durationSeconds ?? r.durationMinutes * 60),
      0
    );
    if (sort === "Most hours") return bPeriodSec - aPeriodSec;
    if (aRunning !== bRunning) return Number(bRunning) - Number(aRunning);
    const aLast = getLatestSession(aAll);
    const bLast = getLatestSession(bAll);
    return (
      (bLast?.endAt ?? 0) - (aLast?.endAt ?? 0) ||
      (bLast?.date ?? "").localeCompare(aLast?.date ?? "")
    );
  });

  const shown = showAll ? sortedTasks : sortedTasks.slice(0, 12);

  return (
    <section className="ac-card">
      <div className="ac-card-head">
        <div>
          <h2>Task effort</h2>
          <p>Recorded hours for the selected period versus lifetime task effort.</p>
        </div>
        <SortSelect value={sort} onChange={onSortChange} />
      </div>

      <div className="ac-scroll">
        <table className="ac-table">
          <thead>
            <tr>
              <th>Assignee</th>
              <th>Project / task</th>
              <th>Period time</th>
              <th>Task total / estimate</th>
              <th>Latest session (PKT)</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((task) => {
              const assignee = task.assigned_to ? userMap.get(task.assigned_to) : null;
              const periodRecords = computed.taskPeriodRecordsMap.get(task.id) ?? [];
              const allRecords = computed.taskRecordsMap.get(task.id) ?? [];
              const periodMins = periodRecords.reduce((s, r) => s + r.durationMinutes, 0);
              const periodSecs = periodRecords.reduce(
                (s, r) => s + (r.durationSeconds ?? r.durationMinutes * 60),
                0
              );
              const runningSession =
                periodRecords.find((r) => r.running) ?? allRecords.find((r) => r.running);
              const isRunning = Boolean(runningSession);
              const totalTaskSecs = computed.taskTotalSeconds.get(task.id) ?? 0;
              const hasDraftLogged = !isRunning && periodRecords.some((r) => r.isDraft);
              const flags = computed.taskFlagsMap.get(task.id);

              return (
                <tr key={task.id}>
                  <td>
                    {assignee ? (
                      <button
                        type="button"
                        className="ac-person-button"
                        onClick={() => onOpenEmployee(assignee.id)}
                      >
                        <PersonAvatar user={assignee} />
                        <span>
                          <strong>{assignee.full_name}</strong>
                          <small>{assignee.department}</small>
                        </span>
                      </button>
                    ) : (
                      <span className="ac-muted">Unassigned</span>
                    )}
                  </td>

                  <td>
                    <TaskLinkCell task={task} onOpenTask={onOpenTask} />
                  </td>

                  <td className="ac-number">
                    {isRunning && runningSession ? (
                      <>
                        <strong className="ac-live-number font-mono text-[#15803d]">
                          {formatTimerDuration(periodSecs || runningSession.durationSeconds)}
                        </strong>
                        <small className="ac-live-label ac-live-number font-mono">
                          Session {formatTimerDuration(runningSession.durationSeconds)}
                        </small>
                      </>
                    ) : (
                      <strong>{formatMinutesHM(periodMins)}</strong>
                    )}
                  </td>

                  <td>
                    <EffortBar
                      loggedMinutes={computed.taskTotalMinutes.get(task.id) ?? 0}
                      estimateHours={task.estimated_hours}
                      liveTotalSeconds={isRunning ? totalTaskSecs : undefined}
                      liveSessionSeconds={runningSession?.durationSeconds}
                    />
                  </td>

                  <td>
                    <LatestSessionCell
                      sessions={periodRecords.length > 0 ? periodRecords : allRecords}
                    />
                  </td>

                  <td>
                    <StatusPill
                      label={
                        isRunning && runningSession
                          ? `Working now · ${formatTimerDuration(runningSession.durationSeconds)}`
                          : hasDraftLogged
                          ? "Draft logged"
                          : task.statusName
                      }
                      tone={isRunning ? "green" : hasDraftLogged ? "amber" : "neutral"}
                    />
                    {isRunning && (
                      <small className="ac-muted" style={{ display: "block", marginTop: 2 }}>
                        {task.statusName}
                      </small>
                    )}
                    {flags?.over && <small className="ac-over">Over estimate</small>}
                  </td>

                  <td>
                    <button
                      type="button"
                      className="ac-icon-btn"
                      aria-label={`View task ${task.title}`}
                      onClick={() => onOpenTask(task.id)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!shown.length && (
        <EmptyState
          title="No matching tasks"
          description="Try adjusting your filters or selected date range."
          icon="file"
        />
      )}

      <CardFooter
        total={sortedTasks.length}
        shown={shown.length}
        label="tasks"
        showAll={showAll}
        onToggleShowAll={onToggleShowAll}
      />
    </section>
  );
}
