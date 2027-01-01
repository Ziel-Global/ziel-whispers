import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { formatTimerDuration } from "@/lib/taskTimer";
import { formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import type { ActivitySort, TeamActivityComputed } from "../types";
import { formatMinutesHM, getLatestSession } from "../utils";
import {
  CardFooter,
  EffortBar,
  EmptyState,
  ExpandChevron,
  LatestSessionCell,
  PersonAvatar,
  SortSelect,
  StatusPill,
  TaskLinkCell,
} from "../ActivitySharedParts";

interface TeamViewTabProps {
  computed: TeamActivityComputed;
  sort: ActivitySort;
  showAll: boolean;
  expandedIds: Set<string>;
  onSortChange: (sort: ActivitySort) => void;
  onToggleExpand: (id: string) => void;
  onToggleShowAll: () => void;
  onOpenEmployee: (userId: string) => void;
  onOpenTask: (taskId: string) => void;
}

export function TeamViewTab({
  computed,
  sort,
  showAll,
  expandedIds,
  onSortChange,
  onToggleExpand,
  onToggleShowAll,
  onOpenEmployee,
  onOpenTask,
}: TeamViewTabProps) {
  const groups = showAll ? computed.groups : computed.groups.slice(0, 12);

  return (
    <section className="ac-card">
      <div className="ac-card-head">
        <div>
          <h2>Team activity</h2>
          <p>Latest task per employee. Expand for exact time on every task.</p>
        </div>
        <SortSelect value={sort} onChange={onSortChange} />
      </div>

      <div className="ac-scroll">
        <table className="ac-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Project / task</th>
              <th>Period time</th>
              <th>Task total / estimate</th>
              <th>Latest session</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const sortedTasks = g.tasks.slice().sort((a, b) => {
                const aRun = g.periodRecords.some((r) => r.taskId === a.id && r.running);
                const bRun = g.periodRecords.some((r) => r.taskId === b.id && r.running);
                if (aRun !== bRun) return Number(bRun) - Number(aRun);
                const aLatest = getLatestSession(
                  g.allRecords.filter((r) => r.taskId === a.id)
                );
                const bLatest = getLatestSession(
                  g.allRecords.filter((r) => r.taskId === b.id)
                );
                const endDiff = (bLatest?.endAt ?? 0) - (aLatest?.endAt ?? 0);
                if (endDiff !== 0) return endDiff;
                return (
                  Number(b.statusCategory === "in_progress") -
                  Number(a.statusCategory === "in_progress")
                );
              });

              const primaryTask = sortedTasks[0] ?? null;
              const isExpanded = expandedIds.has(g.user.id);
              const primaryTaskAll = primaryTask
                ? g.allRecords.filter((r) => r.taskId === primaryTask.id)
                : [];
              const primaryTaskPeriodMins = primaryTask
                ? g.periodRecords
                    .filter((r) => r.taskId === primaryTask.id)
                    .reduce((sum, r) => sum + r.durationMinutes, 0)
                : 0;
              const primaryRunningSession = primaryTask
                ? g.periodRecords.find((r) => r.taskId === primaryTask.id && r.running) ??
                  primaryTaskAll.find((r) => r.running)
                : g.periodRecords.find((r) => r.running);
              const groupPeriodSecs = g.periodRecords.reduce(
                (sum, r) => sum + (r.durationSeconds ?? r.durationMinutes * 60),
                0
              );
              const hasDraftLogged =
                !g.isRunning &&
                g.periodRecords.length > 0 &&
                g.periodRecords.every((r) => r.isDraft);

              const statusLabel = g.isRunning && primaryRunningSession
                ? `Working now · ${formatTimerDuration(primaryRunningSession.durationSeconds)}`
                : g.isRunning
                ? "Working now"
                : hasDraftLogged
                ? "Draft logged"
                : g.periodRecords.length > 0
                ? "Recorded work"
                : g.noLog
                ? "No log in period"
                : sortedTasks.length > 0
                ? "Assigned work"
                : "No assigned work";

              const statusTone: "green" | "amber" | "neutral" =
                g.isRunning || (g.periodRecords.length > 0 && !hasDraftLogged)
                  ? "green"
                  : hasDraftLogged || g.noLog
                  ? "amber"
                  : "neutral";

              return (
                <Fragment key={g.user.id}>
                  <tr>
                    <td>
                      <div className="ac-person">
                        {sortedTasks.length > 0 ? (
                          <ExpandChevron
                            expanded={isExpanded}
                            onClick={() => onToggleExpand(g.user.id)}
                          />
                        ) : (
                          <span className="ac-expand-placeholder" />
                        )}
                        <button
                          type="button"
                          className="ac-person-button"
                          onClick={() => onOpenEmployee(g.user.id)}
                        >
                          <PersonAvatar user={g.user} />
                          <span>
                            <strong>{g.user.full_name}</strong>
                            <small>
                              {g.user.department} · {g.user.designation}
                            </small>
                            {(g.user.sessionState === "ACTIVE" ||
                              g.user.sessionState === "ON_BREAK" ||
                              g.user.sessionState === "CLOSING") && (
                              <small className="block text-[11px] text-[#5c5f66] mt-0.5">
                                {g.user.attendanceStatus}
                                {g.user.confirmedEndAt
                                  ? ` · Expected end ${formatTimeInZone12h(
                                      g.user.confirmedEndAt,
                                      g.user.ianaTimezone || computed.policyTimezone
                                    )}`
                                  : ""}
                              </small>
                            )}
                          </span>
                        </button>
                      </div>
                    </td>

                    <td>
                      {primaryTask ? (
                        <div>
                          <TaskLinkCell task={primaryTask} onOpenTask={onOpenTask} />
                          {sortedTasks.length > 1 && (
                            <button
                              type="button"
                              className="ac-more"
                              onClick={() => onToggleExpand(g.user.id)}
                            >
                              {isExpanded
                                ? "Hide tasks"
                                : `${sortedTasks.length - 1} more ${
                                    sortedTasks.length - 1 === 1 ? "task" : "tasks"
                                  }`}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="ac-muted">No task activity</span>
                      )}
                    </td>

                    <td className="ac-number">
                      {g.isRunning && primaryRunningSession ? (
                        <strong className="ac-live-number font-mono text-[#15803d]">
                          {formatTimerDuration(groupPeriodSecs || primaryRunningSession.durationSeconds)}
                        </strong>
                      ) : (
                        <strong>{formatMinutesHM(g.periodMinutes)}</strong>
                      )}
                      <small className="ac-muted">
                        {g.periodRecords.length}{" "}
                        {g.periodRecords.length === 1 ? "session" : "sessions"}
                      </small>
                      {primaryTask && sortedTasks.length > 1 && (
                        <small className="ac-muted">
                          This task: {formatMinutesHM(primaryTaskPeriodMins)}
                        </small>
                      )}
                    </td>

                    <td>
                      {primaryTask ? (
                        <EffortBar
                          loggedMinutes={computed.taskTotalMinutes.get(primaryTask.id) ?? 0}
                          estimateHours={primaryTask.estimated_hours}
                          liveTotalSeconds={
                            primaryRunningSession
                              ? computed.taskTotalSeconds.get(primaryTask.id) ?? 0
                              : undefined
                          }
                          liveSessionSeconds={primaryRunningSession?.durationSeconds}
                        />
                      ) : (
                        "—"
                      )}
                    </td>

                    <td>
                      {primaryTask ? (
                        <LatestSessionCell
                          timeZone={g.user.ianaTimezone || computed.policyTimezone}
                          sessions={
                            primaryTaskAll.length > 0
                              ? primaryTaskAll
                              : computed.taskRecordsMap.get(primaryTask.id) ?? []
                          }
                        />
                      ) : g.allRecords.length > 0 ? (
                        <LatestSessionCell
                          timeZone={g.user.ianaTimezone || computed.policyTimezone}
                          sessions={g.allRecords}
                        />
                      ) : (
                        "—"
                      )}
                    </td>

                    <td>
                      <div className="flex flex-col items-start gap-1">
                        <StatusPill label={statusLabel} tone={statusTone} />
                        {g.user.sessionState === "ON_BREAK" && (
                          <StatusPill label="On break" tone="amber" />
                        )}
                        {g.user.sessionState === "CLOSING" && (
                          <StatusPill label="Wrap-up window" tone="amber" />
                        )}
                        {(g.user.pendingLogsCount ?? 0) > 0 && (
                          <small className="ac-muted">
                            {g.user.pendingLogsCount} pending{" "}
                            {g.user.pendingLogsCount === 1 ? "log" : "logs"}
                          </small>
                        )}
                        {(g.user.missedLogsCount ?? 0) > 0 && (
                          <small className="text-amber-700 font-medium">
                            {g.user.missedLogsCount} missed{" "}
                            {g.user.missedLogsCount === 1 ? "log" : "logs"}
                          </small>
                        )}
                        {primaryTask && (
                          <small className="ac-muted">{primaryTask.statusName}</small>
                        )}
                      </div>
                    </td>

                    <td>
                      <button
                        type="button"
                        className="ac-icon-btn"
                        aria-label={`View ${g.user.full_name} details`}
                        onClick={() => onOpenEmployee(g.user.id)}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>

                  {isExpanded &&
                    sortedTasks.map((task) => {
                      const tPeriodRecords = g.periodRecords.filter(
                        (r) => r.taskId === task.id
                      );
                      const tPeriodMins = tPeriodRecords.reduce(
                        (sum, r) => sum + r.durationMinutes,
                        0
                      );
                      const tPeriodSecs = tPeriodRecords.reduce(
                        (sum, r) => sum + (r.durationSeconds ?? r.durationMinutes * 60),
                        0
                      );
                      const tAllRecords = g.allRecords.filter((r) => r.taskId === task.id);
                      const tRunningSession =
                        tPeriodRecords.find((r) => r.running) ??
                        tAllRecords.find((r) => r.running);
                      const tRunning = Boolean(tRunningSession);
                      const tHasDraft = !tRunning && tPeriodRecords.some((r) => r.isDraft);
                      const flags = computed.taskFlagsMap.get(task.id);

                      return (
                        <tr key={`${g.user.id}-${task.id}`} className="ac-subrow">
                          <td>
                            <span className="ac-indent">
                              <ChevronRight className="h-3 w-3" /> Task
                            </span>
                          </td>
                          <td>
                            <TaskLinkCell task={task} onOpenTask={onOpenTask} />
                          </td>
                          <td className="ac-number">
                            {tRunning && tRunningSession ? (
                              <strong className="ac-live-number font-mono text-[#15803d]">
                                {formatTimerDuration(tPeriodSecs || tRunningSession.durationSeconds)}
                              </strong>
                            ) : (
                              formatMinutesHM(tPeriodMins)
                            )}
                          </td>
                          <td>
                            <EffortBar
                              loggedMinutes={computed.taskTotalMinutes.get(task.id) ?? 0}
                              estimateHours={task.estimated_hours}
                              liveTotalSeconds={
                                tRunning ? computed.taskTotalSeconds.get(task.id) ?? 0 : undefined
                              }
                              liveSessionSeconds={tRunningSession?.durationSeconds}
                            />
                          </td>
                          <td>
                            <LatestSessionCell
                              sessions={
                                tAllRecords.length > 0
                                  ? tAllRecords
                                  : computed.taskRecordsMap.get(task.id) ?? []
                              }
                            />
                          </td>
                          <td>
                            <StatusPill
                              label={
                                tRunning && tRunningSession
                                  ? `Working now · ${formatTimerDuration(tRunningSession.durationSeconds)}`
                                  : tHasDraft
                                  ? "Draft logged"
                                  : task.statusName
                              }
                              tone={tRunning ? "green" : tHasDraft ? "amber" : "neutral"}
                            />
                            {flags?.over && (
                              <small className="ac-over">Over estimate</small>
                            )}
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
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {!groups.length && (
        <EmptyState
          title="No matching employees"
          description="Try adjusting your filters or selected date range."
          icon="users"
        />
      )}

      <CardFooter
        total={computed.groups.length}
        shown={groups.length}
        label="employees"
        showAll={showAll}
        onToggleShowAll={onToggleShowAll}
      />
    </section>
  );
}
