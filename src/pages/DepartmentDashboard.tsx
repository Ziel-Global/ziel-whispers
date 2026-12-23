import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Calendar,
  Clock,
  Download,
  TrendingUp,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ZrBarChart,
  ZrHorizontalBars,
  ZrLegend,
} from "@/components/shared/ZrCharts";
import { ZrAllocationHeatmap } from "@/components/shared/ZrAllocationHeatmap";
import {
  ZrDataTable,
  type ZrDataTableColumn,
} from "@/components/shared/ZrDataTable";
import { useDepartmentAnalyticsData } from "@/hooks/useDepartmentAnalyticsData";
import type { DateRangePreset } from "@/lib/analytics-filter-utils";
import { exportToCSV } from "@/lib/exportEngine";
import { formatHours, formatPercent } from "@/lib/formatters";
import { getInitials } from "@/lib/utils";
import "@/styles/zielRedesign.css";

const PERIOD_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: "mtd", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "qtd", label: "This quarter" },
  { value: "last_30_days", label: "Last 30 days" },
  { value: "this_week", label: "This week" },
];

interface DeptTableRow {
  id: string;
  fullName: string;
  designation: string;
  utilizationRate: number;
  mode: string;
  logStatus: "Complete" | "Partial" | "Due later";
  attendance: "Clocked in" | "Clocked out" | "Not clocked in";
}

export default function DepartmentDashboardPage() {
  const navigate = useNavigate();
  const {
    selectedDepartment,
    setSelectedDepartment,
    availableDepartments,
    preset,
    setPreset,
    deptMembers,
    rosterRows,
    projectHoursHeatmap,
    weeklyCapacitySeries,
    isLoading,
    summary,
  } = useDepartmentAnalyticsData();

  const tableRows = useMemo<DeptTableRow[]>(() => {
    return rosterRows.map((r) => {
      const mode =
        r.workMode?.toLowerCase() === "remote" || r.workMode?.toLowerCase() === "wfh"
          ? "Remote"
          : "Onsite";
      const logStatus: DeptTableRow["logStatus"] =
        r.todayLoggedHours >= 8
          ? "Complete"
          : r.todayLoggedHours > 0
          ? "Partial"
          : "Due later";
      const attendance: DeptTableRow["attendance"] = r.isClockedIn
        ? "Clocked in"
        : r.hasClockedOutToday
        ? "Clocked out"
        : "Not clocked in";

      return {
        id: r.id,
        fullName: r.fullName,
        designation: r.designation,
        utilizationRate: r.utilizationRate,
        mode,
        logStatus,
        attendance,
      };
    });
  }, [rosterRows]);

  const columns = useMemo<ZrDataTableColumn<DeptTableRow>[]>(
    () => [
      {
        key: "fullName",
        label: "Employee",
        sortable: true,
        sortValue: (r) => r.fullName,
        exportValue: (r) => r.fullName,
        render: (r) => (
          <div className="flex items-center gap-2.5">
            <span className="zr-avatar">{getInitials(r.fullName)}</span>
            <div>
              <div className="font-medium text-[#222225] leading-tight">
                {r.fullName}
              </div>
              <div className="text-[10.8px] text-[#737579]">{r.designation}</div>
            </div>
          </div>
        ),
      },
      {
        key: "utilizationRate",
        label: "Allocation",
        sortable: true,
        sortValue: (r) => r.utilizationRate,
        exportValue: (r) => `${r.utilizationRate}%`,
        render: (r) => (
          <div style={{ minWidth: 105 }}>
            <span className="text-[11.5px] font-medium tabular-nums">
              {r.utilizationRate}%
            </span>
            <div
              className={`zr-progress mt-1 ${
                r.utilizationRate > 90 ? "amber" : ""
              }`}
            >
              <span style={{ width: `${Math.min(100, r.utilizationRate)}%` }} />
            </div>
          </div>
        ),
      },
      {
        key: "mode",
        label: "Mode",
        sortable: true,
        sortValue: (r) => r.mode,
        exportValue: (r) => r.mode,
        render: (r) => r.mode,
      },
      {
        key: "logStatus",
        label: "Log status",
        sortable: true,
        sortValue: (r) => r.logStatus,
        exportValue: (r) => r.logStatus,
        render: (r) => (
          <span
            className={`zr-pill ${
              r.logStatus === "Complete"
                ? "green"
                : r.logStatus === "Partial"
                ? "amber"
                : ""
            }`}
          >
            {r.logStatus}
          </span>
        ),
      },
      {
        key: "attendance",
        label: "Attendance",
        sortable: true,
        sortValue: (r) => r.attendance,
        exportValue: (r) => r.attendance,
        render: (r) => (
          <span
            className={`zr-pill ${
              r.attendance === "Clocked in" ? "green" : ""
            }`}
          >
            {r.attendance}
          </span>
        ),
      },
    ],
    []
  );

  const handleHeaderExport = () => {
    if (!tableRows.length) {
      toast.info("No department records to export.");
      return;
    }
    exportToCSV(
      tableRows.map((r) => ({
        Department: selectedDepartment,
        Employee: r.fullName,
        Role: r.designation,
        Allocation: `${r.utilizationRate}%`,
        Mode: r.mode,
        "Log status": r.logStatus,
        Attendance: r.attendance,
      })),
      `Ziel_One_Department_${selectedDepartment || "Hub"}.csv`
    );
    toast.success("Department Hub data exported to CSV.");
  };

  const netCap = summary.departmentNetCapacity;
  const utilPct = Math.round(summary.deptUtilization);
  const availableCap = Math.max(0, netCap - summary.totalLoggedHours);
  const compliancePct = Math.round(summary.logComplianceRate);
  const punctualityPct = Math.round(summary.punctualityRate ?? 100);

  const maxWeeklyVal = Math.max(
    100,
    Math.ceil(
      (Math.max(
        0,
        ...weeklyCapacitySeries.map((w) => Math.max(w.available, w.allocated))
      ) +
        1) /
        50
    ) * 50
  );

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML departmentPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Department Hub</h1>
          <p>Capacity, utilisation, team health and allocation.</p>
        </div>

        <div className="zr-head-actions">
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

          <select
            aria-label="Period"
            className="zr-select"
            value={
              PERIOD_PRESETS.some((p) => p.value === preset) ? preset : "mtd"
            }
            onChange={(e) => setPreset(e.target.value as DateRangePreset)}
          >
            {PERIOD_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="zr-btn"
            onClick={handleHeaderExport}
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </div>

      {isLoading ? (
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
          <Skeleton className="h-[260px] rounded-xl" />
        </div>
      ) : (
        <>
          {/* 2. 4-Column KPI Grid */}
          <div className="zr-grid4">
            <div className="zr-stat">
              <div className="zr-stat-top">
                <span className="zr-stat-label">Department members</span>
                <span className="zr-stat-icon blue">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <div className="zr-stat-value">{deptMembers.length}</div>
              <div className="zr-stat-bottom">
                <span>{selectedDepartment || "Selected department"}</span>
              </div>
            </div>

            <div className="zr-stat orange">
              <div className="zr-stat-top">
                <span className="zr-stat-label">Net capacity</span>
                <span className="zr-stat-icon orange">
                  <Calendar className="h-4 w-4" />
                </span>
              </div>
              <div className="zr-stat-value">{formatHours(netCap, 0)}</div>
              <div className="zr-stat-bottom">
                <span>Working capacity</span>
              </div>
            </div>

            <div className="zr-stat">
              <div className="zr-stat-top">
                <span className="zr-stat-label">Utilisation</span>
                <span className="zr-stat-icon green">
                  <TrendingUp className="h-4 w-4" />
                </span>
              </div>
              <div className="zr-stat-value">{formatPercent(utilPct)}</div>
              <div className="zr-stat-bottom">
                <span>Allocated / available</span>
              </div>
            </div>

            <div className="zr-stat">
              <div className="zr-stat-top">
                <span className="zr-stat-label">Available capacity</span>
                <span className="zr-stat-icon purple">
                  <Clock className="h-4 w-4" />
                </span>
              </div>
              <div className="zr-stat-value">{formatHours(availableCap, 0)}</div>
              <div className="zr-stat-bottom">
                <span>Unallocated hours</span>
              </div>
            </div>
          </div>

          {/* 3. 2-Column Charts Row — Capacity & Allocation + Operational Health */}
          <div className="zr-grid2 zr-section-gap">
            <section className="zr-card">
              <div className="zr-card-head">
                <div>
                  <h2>Capacity and allocation</h2>
                  <p>Available hours by week</p>
                </div>
              </div>
              <div className="zr-card-body">
                <ZrBarChart
                  labels={weeklyCapacitySeries.map((w) => w.label)}
                  series={[
                    {
                      name: "Available",
                      data: weeklyCapacitySeries.map((w) => w.available),
                      color: "#dddde2",
                    },
                    {
                      name: "Allocated",
                      data: weeklyCapacitySeries.map((w) => w.allocated),
                      color: "#ec581f",
                    },
                  ]}
                  max={maxWeeklyVal}
                  suffix="h"
                  title="Capacity and allocation"
                />
                <ZrLegend
                  items={[
                    { name: "Available", color: "#dddde2" },
                    { name: "Allocated", color: "#ec581f" },
                  ]}
                />
              </div>
            </section>

            <section className="zr-card">
              <div className="zr-card-head">
                <div>
                  <h2>Operational health</h2>
                  <p>Department performance</p>
                </div>
              </div>
              <div className="zr-card-body">
                <ZrHorizontalBars
                  entries={[
                    { name: "Utilisation", value: utilPct, tone: "orange" },
                    { name: "Log compliance", value: compliancePct, tone: "green" },
                    { name: "Punctuality", value: punctualityPct, tone: "blue" },
                  ]}
                />
              </div>
            </section>
          </div>

          {/* 4. Resource Allocation Matrix (Heatmap) */}
          <section className="zr-card zr-section-gap">
            <div className="zr-card-head">
              <div>
                <h2>Resource allocation matrix</h2>
                <p>Hours per employee and project</p>
              </div>
            </div>
            <div className="zr-card-body">
              <ZrAllocationHeatmap
                projects={projectHoursHeatmap.projects}
                rows={projectHoursHeatmap.rows}
                onProjectClick={(p) => navigate(`/projects/${p.slug}`)}
              />
            </div>
          </section>

          {/* 5. Department Roster Table */}
          <div className="zr-section-gap">
            <ZrDataTable
              rows={tableRows}
              columns={columns}
              searchPlaceholder="Search records..."
              searchPredicate={(r, q) =>
                r.fullName.toLowerCase().includes(q) ||
                r.designation.toLowerCase().includes(q) ||
                r.mode.toLowerCase().includes(q)
              }
              exportFilename={`Ziel_One_Department_${selectedDepartment || "Hub"}.csv`}
              onRowClick={(r) => navigate(`/employees/${r.id}`)}
            />
          </div>
        </>
      )}
    </div>
  );
}
