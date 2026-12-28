import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import type { TeamActivityComputed } from "../types";
import { formatMinutesHM, formatShortDate } from "../utils";
import {
  CardFooter,
  EffortBar,
  EmptyState,
  ExpandChevron,
  ProjectIcon,
  StatusPill,
  TaskLinkCell,
} from "../ActivitySharedParts";

interface ProjectViewTabProps {
  computed: TeamActivityComputed;
  expandedIds: Set<string>;
  onToggleExpand: (projectId: string) => void;
  onOpenProject: (projectSlug: string) => void;
  onOpenTask: (taskId: string) => void;
}

export function ProjectViewTab({
  computed,
  expandedIds,
  onToggleExpand,
  onOpenProject,
  onOpenTask,
}: ProjectViewTabProps) {
  return (
    <section className="ac-card">
      <div className="ac-card-head">
        <div>
          <h2>Project activity</h2>
          <p>Expand projects to review tasks and resource effort.</p>
        </div>
      </div>

      <div className="ac-scroll">
        <table className="ac-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>People with logs</th>
              <th>Active tasks</th>
              <th>Period time</th>
              <th>Task total / estimate</th>
              <th>Last log</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {computed.projects.map((pg) => {
              const isExpanded = expandedIds.has(pg.project.id);
              const activeTasks = pg.tasks.filter(
                (t) => t.statusCategory === "in_progress"
              ).length;
              const lifetimeLoggedMins = pg.tasks.reduce(
                (sum, t) => sum + (computed.taskTotalMinutes.get(t.id) ?? 0),
                0
              );
              const totalEstimateHours = pg.tasks.reduce(
                (sum, t) => sum + (t.estimated_hours ?? 0),
                0
              );

              return (
                <Fragment key={pg.project.id}>
                  <tr>
                    <td>
                      <div className="ac-person">
                        {pg.tasks.length > 0 ? (
                          <ExpandChevron
                            expanded={isExpanded}
                            onClick={() => onToggleExpand(pg.project.id)}
                          />
                        ) : (
                          <span className="ac-expand-placeholder" />
                        )}
                        <button
                          type="button"
                          className="ac-person-button"
                          onClick={() => onOpenProject(pg.project.slug)}
                        >
                          <ProjectIcon project={pg.project} />
                          <span>
                            <strong>{pg.project.name}</strong>
                            <small>{pg.project.clientName}</small>
                          </span>
                        </button>
                      </div>
                    </td>

                    <td className="ac-number">{pg.peopleCount}</td>
                    <td className="ac-number">{activeTasks}</td>
                    <td className="ac-number">
                      <strong>{formatMinutesHM(pg.periodMinutes)}</strong>
                    </td>
                    <td>
                      <EffortBar
                        loggedMinutes={lifetimeLoggedMins}
                        estimateHours={totalEstimateHours > 0 ? totalEstimateHours : null}
                      />
                    </td>
                    <td>{pg.lastDate ? formatShortDate(pg.lastDate) : "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="ac-icon-btn"
                        aria-label={`Open project ${pg.project.name}`}
                        onClick={() => onOpenProject(pg.project.slug)}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>

                  {isExpanded &&
                    pg.tasks.map((task) => {
                      const taskPeriodRecords =
                        computed.taskPeriodRecordsMap.get(task.id) ?? [];
                      const taskPeriodMins = taskPeriodRecords.reduce(
                        (sum, r) => sum + r.durationMinutes,
                        0
                      );
                      const isRunning = taskPeriodRecords.some((r) => r.running);

                      return (
                        <tr key={`${pg.project.id}-${task.id}`} className="ac-subrow">
                          <td colSpan={2}>
                            <div style={{ paddingLeft: 29 }}>
                              <TaskLinkCell task={task} onOpenTask={onOpenTask} />
                            </div>
                          </td>
                          <td>{task.assigneeName}</td>
                          <td className="ac-number">{formatMinutesHM(taskPeriodMins)}</td>
                          <td>
                            <EffortBar
                              loggedMinutes={computed.taskTotalMinutes.get(task.id) ?? 0}
                              estimateHours={task.estimated_hours}
                            />
                          </td>
                          <td>
                            <StatusPill
                              label={isRunning ? "Working now" : task.statusName}
                              tone={isRunning ? "green" : "neutral"}
                            />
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

      {!computed.projects.length && (
        <EmptyState
          title="No matching projects"
          description="Try adjusting your filters or selected date range."
          icon="briefcase"
        />
      )}

      <CardFooter
        total={computed.projects.length}
        shown={computed.projects.length}
        label="projects"
        showAll={true}
        onToggleShowAll={() => {}}
      />
    </section>
  );
}
