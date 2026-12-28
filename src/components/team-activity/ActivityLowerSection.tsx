import { ChevronRight } from "lucide-react";
import type { ExceptionKey, TeamActivityComputed } from "./types";
import { EXCEPTION_META, formatMinutesHM } from "./utils";
import { EmptyState, ExceptionIcon } from "./ActivitySharedParts";

interface ManagementAttentionCardProps {
  counts: Record<ExceptionKey, number>;
  activeFlag: ExceptionKey | "";
  onSelectException: (key: ExceptionKey) => void;
}

export function ManagementAttentionCard({
  counts,
  activeFlag,
  onSelectException,
}: ManagementAttentionCardProps) {
  return (
    <section className="ac-card">
      <div className="ac-card-head">
        <div>
          <h2>Management attention</h2>
          <p>Select an exception to find the related tasks or employees.</p>
        </div>
      </div>
      <div className="ac-ex-list">
        {EXCEPTION_META.map((item) => {
          const count = counts[item.key] ?? 0;
          return (
            <button
              key={item.key}
              type="button"
              className={`ac-ex ${activeFlag === item.key ? "selected" : ""}`}
              onClick={() => onSelectException(item.key)}
            >
              <span className="ac-ex-icon">
                <ExceptionIcon icon={item.icon} />
              </span>
              <span>{item.label}</span>
              <span className={`ac-count ${count > 0 ? "has" : ""}`}>{count}</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface ActivityLowerSectionProps {
  computed: TeamActivityComputed;
  activeFlag: ExceptionKey | "";
  onSelectProject: (projectId: string) => void;
  onSelectException: (key: ExceptionKey) => void;
}

export function ActivityLowerSection({
  computed,
  activeFlag,
  onSelectProject,
  onSelectException,
}: ActivityLowerSectionProps) {
  const topProjects = computed.projects.filter((p) => p.periodMinutes > 0).slice(0, 7);
  const maxMinutes = topProjects[0]?.periodMinutes || 1;
  const totalMinutes = computed.totalMinutes || 1;

  return (
    <div className="ac-lower">
      <section className="ac-card">
        <div className="ac-card-head">
          <div>
            <h2>Hours by project</h2>
            <p>Distribution of work in the selected period.</p>
          </div>
          <span className="ac-card-head-right">
            {formatMinutesHM(computed.totalMinutes)}
          </span>
        </div>

        <div className="ac-project-bars">
          {topProjects.length > 0 ? (
            topProjects.map((pg, idx) => {
              const barPct = Math.max(2, (pg.periodMinutes / maxMinutes) * 100);
              const sharePct = Math.round((pg.periodMinutes / totalMinutes) * 100);
              return (
                <button
                  key={pg.project.id}
                  type="button"
                  className="ac-project-bar"
                  onClick={() => onSelectProject(pg.project.id)}
                >
                  <div>
                    <span>{pg.project.name}</span>
                    <strong>{formatMinutesHM(pg.periodMinutes)}</strong>
                  </div>
                  <div className="ac-track">
                    <i
                      style={{
                        width: `${barPct}%`,
                        opacity: Math.max(0.35, 1 - 0.09 * idx),
                      }}
                    />
                  </div>
                  <small>
                    {pg.peopleCount} contributing · {sharePct}% of recorded hours
                  </small>
                </button>
              );
            })
          ) : (
            <EmptyState
              title="No project hours"
              description="No task time in this period."
              icon="clock"
            />
          )}
        </div>
      </section>

      <ManagementAttentionCard
        counts={computed.counts}
        activeFlag={activeFlag}
        onSelectException={onSelectException}
      />
    </div>
  );
}
