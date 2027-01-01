import { Fragment } from "react";
import type { TeamActivityComputed } from "../types";
import {
  addDays,
  countWeekdaysInclusive,
  formatMinutesHM,
  formatSessionRangeHM,
  formatShortDate,
  formatTimeInZone12hMs,
  getZonedMidnightMs,
  PROJECT_PALETTE,
} from "../utils";
import { CardFooter, EmptyState, PersonAvatar } from "../ActivitySharedParts";

interface TimelineViewTabProps {
  computed: TeamActivityComputed;
  showAll: boolean;
  onToggleShowAll: () => void;
  onOpenEmployee: (userId: string, rangeFrom?: string, rangeTo?: string) => void;
  onOpenTask: (taskId: string) => void;
}

export function TimelineViewTab({
  computed,
  showAll,
  onToggleShowAll,
  onOpenEmployee,
  onOpenTask,
}: TimelineViewTabProps) {
  const [rangeFrom, rangeTo] = computed.range;
  const groups = showAll ? computed.groups : computed.groups.slice(0, 12);
  const activeProjects = computed.projects.filter(
    (p) => p.periodMinutes > 0 || p.isRunning
  );
  const projectColor = (projectId: string | null) => {
    const idx = activeProjects.findIndex((p) => p.project.id === projectId);
    return PROJECT_PALETTE[Math.max(0, idx) % PROJECT_PALETTE.length];
  };

  // Single-day exact time-of-day lanes
  if (rangeFrom === rangeTo) {
    const activeTz = computed.policyTimezone || "Asia/Karachi";
    const dayStart = getZonedMidnightMs(rangeFrom, activeTz);
    const dayEnd = dayStart + 86400000;
    const timedRecords = computed.records.filter(
      (r) => r.startAt != null && r.endAt != null
    );
    const first = timedRecords.length
      ? Math.min(...timedRecords.map((r) => r.startAt!))
      : dayStart + 8 * 3600000;
    const last = timedRecords.length
      ? Math.max(...timedRecords.map((r) => r.endAt!))
      : dayStart + 18 * 3600000;

    const fromMs = Math.max(
      dayStart,
      Math.min(
        dayStart + 8 * 3600000,
        dayStart + Math.floor((first - dayStart) / 3600000) * 3600000
      )
    );
    const toMs = Math.min(
      dayEnd,
      Math.max(
        dayStart + 18 * 3600000,
        dayStart + Math.ceil((last - dayStart) / 3600000) * 3600000
      )
    );
    const span = Math.max(3600000, toMs - fromMs);
    const cols = Math.max(1, Math.round(span / 3600000));

    return (
      <section className="ac-card">
        <div className="ac-card-head">
          <div>
            <h2>Daily work timeline</h2>
            <p>
              Actual start and stop times · {formatShortDate(rangeFrom)} · {activeTz}
            </p>
          </div>
        </div>

        {activeProjects.length > 0 && (
          <div className="ac-legend">
            {activeProjects.map((pg) => (
              <span key={pg.project.id}>
                <i style={{ background: projectColor(pg.project.id) }} />
                {pg.project.name}
              </span>
            ))}
          </div>
        )}

        <div className="ac-scroll">
          <div className="ac-day-grid">
            <div className="ac-tl-head ac-tl-person">Employee</div>
            <div className="ac-day-head">
              {Array.from({ length: cols + 1 }, (_, i) => {
                const tickMs = fromMs + i * 3600000;
                const label = new Intl.DateTimeFormat("en-US", {
                  hour: "numeric",
                  hour12: true,
                  timeZone: activeTz,
                }).format(new Date(tickMs));
                return (
                  <span key={i} style={{ left: `${(i / cols) * 100}%` }}>
                    {label}
                  </span>
                );
              })}
            </div>
            <div className="ac-tl-head">Time spent</div>

            {groups.map((g) => (
              <Fragment key={g.user.id}>
                <div className="ac-tl-person">
                  <button
                    type="button"
                    className="ac-person-button"
                    onClick={() => onOpenEmployee(g.user.id)}
                  >
                    <PersonAvatar user={g.user} />
                    <span>
                      <strong>{g.user.full_name}</strong>
                      <small>{g.user.department}</small>
                    </span>
                  </button>
                </div>

                <div
                  className="ac-day-lane"
                  style={{ ["--ac-cols" as any]: cols }}
                >
                  {g.periodRecords
                    .filter((r) => r.startAt != null && r.endAt != null)
                    .map((r) => {
                      const left = Math.max(0, ((r.startAt! - fromMs) / span) * 100);
                      const width = Math.max(
                        0.8,
                        ((Math.min(r.endAt!, toMs) - Math.max(r.startAt!, fromMs)) / span) *
                          100
                      );
                      return (
                        <button
                          key={r.id}
                          type="button"
                          className={`ac-session-block ${r.running ? "running" : ""}`}
                          style={{
                            left: `${left}%`,
                            width: `${Math.min(width, 100 - left)}%`,
                            background: projectColor(r.projectId),
                          }}
                          title={`${r.task?.title || r.projectName} · ${formatSessionRangeHM(
                            r,
                            activeTz
                          )} · ${formatMinutesHM(r.durationMinutes)}`}
                          onClick={() =>
                            r.taskId ? onOpenTask(r.taskId) : onOpenEmployee(g.user.id)
                          }
                        >
                          <span>{r.task?.shortCode || r.projectName}</span>
                        </button>
                      );
                    })}
                </div>

                <div className="ac-tl-total">{formatMinutesHM(g.periodMinutes)}</div>
              </Fragment>
            ))}
          </div>
        </div>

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

  // Multi-day or weekly timeline
  const totalDays =
    Math.round(
      (Date.parse(`${rangeTo}T00:00:00Z`) - Date.parse(`${rangeFrom}T00:00:00Z`)) /
        86400000
    ) + 1;

  if (totalDays > 245) {
    return (
      <section className="ac-card">
        <EmptyState
          title="Choose a shorter range"
          description="The detailed timeline supports up to 35 weeks."
          icon="calendar"
        />
      </section>
    );
  }

  const step = totalDays > 14 ? 7 : 1;
  const buckets: [string, string][] = [];
  for (let i = 0; i < totalDays; i += step) {
    buckets.push([
      addDays(rangeFrom, i),
      addDays(rangeFrom, Math.min(totalDays - 1, i + step - 1)),
    ]);
  }

  return (
    <section className="ac-card">
      <div className="ac-card-head">
        <div>
          <h2>Work timeline</h2>
          <p>
            Recorded durations by {step === 7 ? "week" : "day"} — select a cell for exact
            session start/end times.
          </p>
        </div>
      </div>

      {activeProjects.length > 0 && (
        <div className="ac-legend">
          {activeProjects.map((pg) => (
            <span key={pg.project.id}>
              <i style={{ background: projectColor(pg.project.id) }} />
              {pg.project.name}
            </span>
          ))}
        </div>
      )}

      <div className="ac-scroll">
        <div
          className="ac-timeline"
          style={{
            ["--cols" as any]: buckets.length,
            ["--cell" as any]:
              buckets.length === 1 ? "minmax(300px,1fr)" : "minmax(110px,1fr)",
          }}
        >
          <div className="ac-tl-head ac-tl-person">Employee</div>
          {buckets.map(([a, b]) => (
            <div key={`${a}-${b}`} className="ac-tl-head">
              {formatShortDate(a)}
              {a !== b ? ` – ${formatShortDate(b)}` : ""}
            </div>
          ))}
          <div className="ac-tl-head">Total</div>

          {groups.map((g) => (
            <Fragment key={g.user.id}>
              <div className="ac-tl-person">
                <button
                  type="button"
                  className="ac-person-button"
                  onClick={() => onOpenEmployee(g.user.id)}
                >
                  <PersonAvatar user={g.user} />
                  <span>
                    <strong>{g.user.full_name}</strong>
                    <small>{g.user.department}</small>
                  </span>
                </button>
              </div>

              {buckets.map(([a, b]) => {
                const cellRecords = g.periodRecords.filter(
                  (r) => r.date >= a && r.date <= b
                );
                const cellMins = cellRecords.reduce((s, r) => s + r.durationMinutes, 0);
                const nominalMins = Math.max(
                  cellMins,
                  countWeekdaysInclusive(a, b) * 8 * 60 || 8 * 60
                );

                return (
                  <button
                    key={`${g.user.id}-${a}-${b}`}
                    type="button"
                    className={`ac-tl-cell ${cellMins === 0 ? "zero" : ""}`}
                    title={`${g.user.full_name} · ${formatShortDate(a)} · ${formatMinutesHM(
                      cellMins
                    )}`}
                    onClick={() => onOpenEmployee(g.user.id, a, b)}
                  >
                    <span>{formatMinutesHM(cellMins)}</span>
                    <div className="ac-tl-track">
                      {activeProjects.map((pg) => {
                        const pMins = cellRecords
                          .filter((r) => r.projectId === pg.project.id)
                          .reduce((s, r) => s + r.durationMinutes, 0);
                        if (!pMins) return null;
                        return (
                          <i
                            key={pg.project.id}
                            style={{
                              width: `${(pMins / nominalMins) * 100}%`,
                              background: projectColor(pg.project.id),
                            }}
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}

              <div className="ac-tl-total">{formatMinutesHM(g.periodMinutes)}</div>
            </Fragment>
          ))}
        </div>
      </div>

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
