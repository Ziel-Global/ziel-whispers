import { useNavigate } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { ZrAllocationHeatmap } from "@/components/shared/ZrAllocationHeatmap";
import { useDepartmentAnalyticsData } from "@/hooks/useDepartmentAnalyticsData";

export function HeatmapReport() {
  const navigate = useNavigate();
  const {
    selectedDepartment,
    setSelectedDepartment,
    availableDepartments,
    projectHoursHeatmap,
    isLoading,
  } = useDepartmentAnalyticsData();

  return (
    <section className="zr-card">
      <div className="zr-card-head">
        <div>
          <h2>Resource allocation</h2>
          <p>Hours assigned per person and project</p>
        </div>

        <select
          aria-label="Department"
          className="zr-select"
          value={selectedDepartment}
          onChange={(e) => setSelectedDepartment(e.target.value)}
        >
          {availableDepartments.map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>
      </div>

      <div className="zr-card-body">
        {isLoading ? (
          <Skeleton className="h-[260px] w-full rounded-xl" />
        ) : (
          <ZrAllocationHeatmap
            projects={projectHoursHeatmap.projects}
            rows={projectHoursHeatmap.rows}
            onProjectClick={(p) => navigate(`/projects/${p.slug}`)}
          />
        )}
      </div>
    </section>
  );
}
