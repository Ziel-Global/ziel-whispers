import { ChevronRight } from "lucide-react";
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
    if (sort === "Name") return a.title.localeCompare(b.title);
    const aPeriodMins = (computed.taskPeriodRecordsMap.get(a.id) ?? []).reduce(
      (s, r) => s + r.durationMinutes,
      0
    );
    const bPeriodMins = (computed.taskPeriodRecordsMap.get(b.id) ?? []).reduce(
      (s, r) => s + r.durationMinutes,
      0
    );
    if (sort === "Most hours") return bPeriodMins - aPeriodMins;
    const aLast = getLatestSession(computed.taskRecordsMap.get(a.id) ?? []);
    const bLast = getLatestSession(computed.taskRecordsMap.get(b.id) ?? []);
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
              const isRunning = periodRecords.some((r) => r.running);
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
                    <strong>{formatMinutesHM(periodMins)}</strong>
                  </td>

                  <td>
                    <EffortBar
                      loggedMinutes={computed.taskTotalMinutes.get(task.id) ?? 0}
                      estimateHours={task.estimated_hours}
                    />
                  </td>

                  <td>
                    <LatestSessionCell
                      sessions={periodRecords.length > 0 ? periodRecords : allRecords}
                    />
                  </td>

                  <td>
                    <StatusPill
                      label={isRunning ? "Working now" : task.statusName}
                      tone={isRunning ? "green" : "neutral"}
                    />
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
