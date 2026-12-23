import { formatHours } from "@/lib/formatters";
import { getInitials } from "@/lib/utils";

export interface ZrHeatmapProject {
  id: string;
  name: string;
  slug: string;
}

export interface ZrHeatmapRow {
  userId: string;
  userName: string;
  hoursByProject: Record<string, number>;
}

interface ZrAllocationHeatmapProps {
  projects: ZrHeatmapProject[];
  rows: ZrHeatmapRow[];
  onProjectClick?: (project: ZrHeatmapProject) => void;
}

function heatLevel(hours: number): 0 | 1 | 2 | 3 | 4 {
  if (hours <= 0) return 0;
  if (hours < 10) return 1;
  if (hours < 20) return 2;
  if (hours < 30) return 3;
  return 4;
}

/**
 * Reusable Resource Allocation Heatmap matching Ziel_One_Admin_Redesign.html `allocationHeat()`.
 * Used on Department Hub and Reports -> Heatmap.
 */
export function ZrAllocationHeatmap({
  projects,
  rows,
  onProjectClick,
}: ZrAllocationHeatmapProps) {
  const visibleProjects = projects.slice(0, 7);
  const visibleRows = rows.slice(0, 12);

  if (!visibleProjects.length || !visibleRows.length) {
    return (
      <p className="text-xs text-[#737579] py-8 text-center">
        No project allocations or logged hours recorded for this selection.
      </p>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <div
          className="zr-heatmap"
          style={{
            gridTemplateColumns: `165px repeat(${visibleProjects.length}, minmax(68px, 1fr))`,
          }}
        >
          <span className="zr-heatmap-head">Employee</span>
          {visibleProjects.map((p) => (
            <span
              key={p.id}
              className="zr-heatmap-head truncate text-center"
              title={p.name}
            >
              {p.name.split(" ")[0]}
            </span>
          ))}

          {visibleRows.map((row) => (
            <div key={row.userId} className="contents">
              <div className="zr-heat-person">
                <span
                  className="zr-avatar"
                  style={{ width: 24, height: 24, minWidth: 24, fontSize: 10 }}
                >
                  {getInitials(row.userName)}
                </span>
                <span className="truncate font-medium" title={row.userName}>
                  {row.userName}
                </span>
              </div>

              {visibleProjects.map((p) => {
                const hrs = Math.round((row.hoursByProject[p.id] || 0) * 10) / 10;
                const level = heatLevel(hrs);
                return (
                  <button
                    key={`${row.userId}-${p.id}`}
                    type="button"
                    className={`zr-heat-cell ${level > 0 ? `l${level}` : ""}`}
                    title={`${row.userName} · ${p.name} · ${formatHours(hrs, 0)}`}
                    onClick={() => onProjectClick?.(p)}
                  >
                    {hrs > 0 ? formatHours(hrs, 0) : "—"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="zr-legend" style={{ marginTop: 12 }}>
        <span>Hours logged:</span>
        <span>
          <i style={{ background: "#f7e9e2" }} />
          1–9h
        </span>
        <span>
          <i style={{ background: "#edc8b5" }} />
          10–19h
        </span>
        <span>
          <i style={{ background: "#df9470" }} />
          20–29h
        </span>
        <span>
          <i style={{ background: "#c65b2b" }} />
          30h+
        </span>
      </div>
    </div>
  );
}
