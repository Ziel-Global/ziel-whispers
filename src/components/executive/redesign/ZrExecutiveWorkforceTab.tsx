import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar, CheckCircle2, Clock, Users } from "lucide-react";
import {
  ZrBarChart,
  ZrHorizontalBars,
  ZrLegend,
} from "@/components/shared/ZrCharts";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { Skeleton } from "@/components/ui/skeleton";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { useSkillMetricsData } from "@/hooks/useSkillMetricsData";
import { formatHours, formatPercent } from "@/lib/formatters";
import { getInitials } from "@/lib/utils";

interface WorkforceRow {
  id: string;
  name: string;
  designation: string;
  department: string;
  utilizationRate: number;
  workMode: string;
  statusLabel: "Overallocated" | "Active" | "Bench";
}

interface ZrExecutiveWorkforceTabProps {
  analyticsData: ReturnType<typeof useExecutiveAnalyticsData>;
}

export function ZrExecutiveWorkforceTab({ analyticsData }: ZrExecutiveWorkforceTabProps) {
  const navigate = useNavigate();
  const { isLoading, summary, departmentBreakdown, individualUtilization } = analyticsData;
  const skillMetrics = useSkillMetricsData();

  const rows = useMemo<WorkforceRow[]>(
    () =>
      individualUtilization.map((emp: any) => ({
        id: emp.id,
        name: emp.name,
        designation: emp.designation || "Team member",
        department: emp.department,
        utilizationRate: emp.utilizationRate,
        workMode: emp.workMode || "Onsite",
        statusLabel:
          emp.utilizationRate > 100
            ? "Overallocated"
            : emp.utilizationRate >= 70
            ? "Active"
            : "Bench",
      })),
    [individualUtilization]
  );

  const deptOptions = useMemo(
    () => Array.from(new Set(rows.map((u) => u.department))).sort(),
    [rows]
  );

  const columns = useMemo<ZrDataTableColumn<WorkforceRow>[]>(
    () => [
      {
        key: "name",
        label: "Employee",
        sortable: true,
        sortValue: (r) => r.name,
        exportValue: (r) => r.name,
        render: (emp) => (
          <div className="flex items-center gap-2.5">
            <span className="zr-avatar">{getInitials(emp.name)}</span>
            <div>
              <div className="font-medium text-[#222225] leading-tight">{emp.name}</div>
              <div className="text-[10.8px] text-[#737579]">{emp.designation}</div>
            </div>
          </div>
        ),
      },
      {
        key: "department",
        label: "Department",
        sortable: true,
        sortValue: (r) => r.department,
        exportValue: (r) => r.department,
        render: (emp) => emp.department,
      },
      {
        key: "utilizationRate",
        label: "Utilisation",
        sortable: true,
        sortValue: (r) => r.utilizationRate,
        exportValue: (r) => `${r.utilizationRate}%`,
        render: (emp) => (
          <div style={{ minWidth: 105 }}>
            <span className="text-[11.5px] font-medium tabular-nums">
              {emp.utilizationRate}%
            </span>
            <div
              className={`zr-progress mt-1 ${
                emp.utilizationRate > 95
                  ? "amber"
                  : emp.utilizationRate >= 70
                  ? "green"
                  : ""
              }`}
            >
              <span style={{ width: `${Math.min(100, emp.utilizationRate)}%` }} />
            </div>
          </div>
        ),
      },
      {
        key: "workMode",
        label: "Mode",
        sortable: true,
        sortValue: (r) => r.workMode,
        exportValue: (r) => r.workMode,
        render: (emp) => emp.workMode,
      },
      {
        key: "statusLabel",
        label: "Status",
        sortable: true,
        sortValue: (r) => r.statusLabel,
        exportValue: (r) => r.statusLabel,
        render: (emp) => (
          <span
            className={`zr-pill ${
              emp.statusLabel === "Active"
                ? "green"
                : emp.statusLabel === "Overallocated"
                ? "amber"
                : "red"
            }`}
          >
            {emp.statusLabel}
          </span>
        ),
      },
    ],
    []
  );

  const tableFilters = useMemo<ZrDataTableFilter<WorkforceRow>[]>(
    () => [
      {
        key: "department",
        label: "Department",
        allLabel: "All departments",
        options: deptOptions,
        getValue: (r) => r.department,
      },
    ],
    [deptOptions]
  );

  const skillsByCategory = useMemo(() => {
    const skills = (skillMetrics as any)?.skills ?? [];
    const empSkills = (skillMetrics as any)?.employeeSkills ?? [];
    if (!skills.length) return [];
    const catMap = new Map<string, { total: number; covered: number }>();
    const coveredSkillIds = new Set(empSkills.map((es: any) => es.skill_id));
    skills.forEach((s: any) => {
      const cat = s.category || "General";
      const cur = catMap.get(cat) || { total: 0, covered: 0 };
      cur.total += 1;
      if (coveredSkillIds.has(s.id)) cur.covered += 1;
      catMap.set(cat, cur);
    });
    return Array.from(catMap.entries()).map(([name, v]) => ({
      name,
      pct: v.total > 0 ? Math.round((v.covered / v.total) * 100) : 0,
    }));
  }, [skillMetrics]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="zr-grid4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[108px] rounded-xl" />
          ))}
        </div>
        <div className="zr-grid2">
          <Skeleton className="h-[280px] rounded-xl" />
          <Skeleton className="h-[280px] rounded-xl" />
        </div>
      </div>
    );
  }

  const benchHours = Math.max(0, summary.totalNetCapacity - summary.totalLoggedHours);
  const utilPct = Math.round(summary.companyUtilization * 10) / 10;
  const avgSkillCoverage =
    skillsByCategory.length > 0
      ? Math.round(
          skillsByCategory.reduce((s, c) => s + c.pct, 0) / skillsByCategory.length
        )
      : 0;

  const deptChartData = departmentBreakdown.slice(0, 7).map((d) => ({
    name: d.department.length > 9 ? `${d.department.slice(0, 8)}.` : d.department,
    allocated: d.utilizationRate,
    capacity: 100,
  }));

  return (
    <div>
      {/* 4-Column KPI Grid */}
      <div className="zr-grid4">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Available capacity</span>
            <span className="zr-stat-icon blue">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatHours(summary.totalNetCapacity, 0)}</div>
          <div className="zr-stat-bottom">
            <span>Net working capacity</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Allocated hours</span>
            <span className="zr-stat-icon orange">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatHours(summary.totalLoggedHours, 0)}</div>
          <div className="zr-stat-bottom">
            <span>{formatPercent(utilPct, utilPct % 1 === 0 ? 0 : 1)} utilisation</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Bench capacity</span>
            <span className="zr-stat-icon green">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatHours(benchHours, 0)}</div>
          <div className="zr-stat-bottom">
            <span>Available for allocation</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Skills coverage</span>
            <span className="zr-stat-icon purple">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {skillsByCategory.length > 0 ? formatPercent(avgSkillCoverage) : "—"}
          </div>
          <div className="zr-stat-bottom">
            <span>Verified workspace skills</span>
          </div>
        </div>
      </div>

      {/* 2-Column Charts Row */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Utilisation by department</h2>
              <p>Allocated vs available hours</p>
            </div>
          </div>
          <div className="zr-card-body">
            <ZrBarChart
              labels={deptChartData.map((d) => d.name)}
              series={[
                {
                  name: "Allocated",
                  data: deptChartData.map((d) => d.allocated),
                  color: "#ec581f",
                },
                {
                  name: "Capacity",
                  data: deptChartData.map((d) => d.capacity),
                  color: "#dddde1",
                },
              ]}
              max={100}
              suffix="%"
              title="Utilisation by department"
            />
            <ZrLegend
              items={[
                { name: "Allocated", color: "#ec581f" },
                { name: "Capacity", color: "#dddde1" },
              ]}
            />
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Skills coverage</h2>
              <p>Verified proficiency by capability</p>
            </div>
          </div>
          <div className="zr-card-body">
            {skillsByCategory.length > 0 ? (
              <ZrHorizontalBars
                entries={skillsByCategory.map((item) => ({
                  name: item.name,
                  value: item.pct,
                }))}
              />
            ) : (
              <p className="text-xs text-[#737579] py-8 text-center">
                No skills configured yet for this workspace.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Workforce Table */}
      <div className="zr-section-gap">
        <ZrDataTable
          rows={rows}
          columns={columns}
          filters={tableFilters}
          searchPlaceholder="Search records..."
          searchPredicate={(r, q) =>
            r.name.toLowerCase().includes(q) ||
            r.department.toLowerCase().includes(q) ||
            r.designation.toLowerCase().includes(q)
          }
          exportFilename="Ziel_One_Workforce.csv"
          onRowClick={(emp) => navigate(`/employees/${emp.id}`)}
        />
      </div>
    </div>
  );
}
