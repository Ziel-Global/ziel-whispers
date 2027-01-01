import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, Plus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import type { DateRangePreset } from "@/lib/analytics-filter-utils";
import { useTenantFeatures } from "@/lib/tenantFeatures";

const REPORT_PERIODS: { value: DateRangePreset; label: string }[] = [
  { value: "this_week", label: "This week" },
  { value: "mtd", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "qtd", label: "This quarter" },
  { value: "last_30_days", label: "Last 30 days" },
  { value: "custom", label: "Custom range" },
];

// Sub-report tab components
import { CatalogReportTab } from "@/components/reports/tabs/CatalogReportTab";
import { UtilizationReport } from "@/components/reports/tabs/UtilizationReport";
import { HeatmapReport } from "@/components/reports/tabs/HeatmapReport";
import { MonthlySummaryReport } from "@/components/reports/tabs/MonthlySummaryReport";
import { AttendanceTrendReport } from "@/components/reports/tabs/AttendanceTrendReport";
import { DailyLogsReport } from "@/components/reports/tabs/DailyLogsReport";
import { LeaveReport } from "@/components/reports/tabs/LeaveReport";
import { MissedLogsReport } from "@/components/reports/tabs/MissedLogsReport";
import { AttendanceVsWorkReport } from "@/components/reports/tabs/AttendanceVsWorkReport";
import { ComplianceExceptionsReport } from "@/components/reports/tabs/ComplianceExceptionsReport";
import { ProjectEffortExactReport } from "@/components/reports/tabs/ProjectEffortExactReport";
import { OpsMonitoringTab } from "@/components/reports/tabs/OpsMonitoringTab";
import { ReportGeneratorModal } from "@/components/reports/ReportGeneratorModal";
import "@/styles/zielRedesign.css";

export default function ReportsPage() {
  const { t } = useTranslation(["reports", "common"]);
  const { profile } = useAuth();
  const features = useTenantFeatures();
  const {
    filters,
    resolvedRange,
    departments,
    employees,
    projects,
    setPreset,
    setDepartment,
    setUserId,
    setProjectId,
    clearNonDateFilters,
  } = useAnalyticsFilters();
  const hasScopedFilters = Boolean(filters.department || filters.userId || filters.projectId);
  const canViewOps = profile?.role === "admin" || profile?.role === "hr_manager";

  const visibleTabs = features.attendanceReportsOnly
    ? [
        { value: "attendance", label: "Attendance Trends" },
        { value: "attendance-vs-work", label: "Attendance vs. Work" },
        ...(canViewOps ? [{ value: "system-health", label: "System Health" }] : []),
        { value: "catalog", label: "Report library", count: 1 },
      ]
    : [
        { value: "catalog", label: "Report library", count: 13 },
        { value: "attendance-vs-work", label: "Attendance vs. Work" },
        { value: "compliance-exceptions", label: "Compliance & Exceptions" },
        { value: "project-effort", label: "Project Effort" },
        { value: "utilization", label: "Utilization" },
        { value: "heatmap", label: "Heatmap" },
        { value: "monthly", label: "Monthly Summary" },
        { value: "attendance", label: "Attendance Trends" },
        { value: "logs", label: "Daily Logs" },
        { value: "leave", label: "Leave Report" },
        { value: "missed", label: "Missed Logs" },
        ...(canViewOps ? [{ value: "system-health", label: "System Health" }] : []),
      ];

  const [tab, setTab] = useState<string>(
    features.attendanceReportsOnly ? "attendance" : "catalog"
  );
  const [isGeneratorModalOpen, setIsGeneratorModalOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string>(
    features.attendanceReportsOnly ? "REPORT_08_ATTENDANCE" : "REPORT_01_EXEC_WEEKLY"
  );

  const activeTab = visibleTabs.some((item) => item.value === tab)
    ? tab
    : visibleTabs[0].value;

  const handleOpenGenerator = (reportId?: string) => {
    if (reportId) {
      setSelectedReportId(reportId);
    } else if (features.attendanceReportsOnly) {
      setSelectedReportId("REPORT_08_ATTENDANCE");
    }
    setIsGeneratorModalOpen(true);
  };

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML reportPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Reports &amp; Intelligence Hub</h1>
          <p>
            {features.attendanceReportsOnly
              ? t("reports:subtitleAttendanceOnly")
              : "Build, preview and export operational and executive reports."}
          </p>
        </div>

        <div className="zr-head-actions">
          <select
            aria-label="Period"
            className="zr-select"
            value={
              REPORT_PERIODS.some((p) => p.value === filters.preset)
                ? filters.preset
                : "mtd"
            }
            onChange={(e) => {
              const next = e.target.value as DateRangePreset;
              if (next === "custom") {
                setPreset("custom", resolvedRange.startDate, resolvedRange.endDate);
              } else {
                setPreset(next);
              }
            }}
          >
            {REPORT_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          {filters.preset === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="From date"
                className="zr-select"
                value={filters.customStartDate || resolvedRange.startDate}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const end = filters.customEndDate || resolvedRange.endDate;
                  setPreset("custom", v, v > end ? v : end);
                }}
              />
              <span className="text-xs text-[#737579]">to</span>
              <input
                type="date"
                aria-label="To date"
                className="zr-select"
                min={filters.customStartDate || resolvedRange.startDate}
                value={filters.customEndDate || resolvedRange.endDate}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const start = filters.customStartDate || resolvedRange.startDate;
                  setPreset("custom", v < start ? v : start, v);
                }}
              />
            </div>
          )}

          <button
            type="button"
            className="zr-btn primary"
            onClick={() => handleOpenGenerator()}
          >
            <Plus className="h-3.5 w-3.5" />
            Generate report
          </button>
        </div>
      </div>

      {/* Filter Bar: Department, Employee, Project */}
      <div className="flex flex-wrap items-center gap-2 mb-3.5">
        <select
          aria-label="Department"
          className="zr-select"
          value={filters.department || ""}
          onChange={(e) => setDepartment(e.target.value || null)}
        >
          <option value="">All departments</option>
          {departments.map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>

        <select
          aria-label="Employee"
          className="zr-select"
          value={filters.userId || ""}
          onChange={(e) => setUserId(e.target.value || null)}
        >
          <option value="">All employees</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.full_name}
            </option>
          ))}
        </select>

        {!features.attendanceReportsOnly && (
          <select
            aria-label="Project"
            className="zr-select"
            value={filters.projectId || ""}
            onChange={(e) => setProjectId(e.target.value || null)}
          >
            <option value="">All projects</option>
            {projects.map((proj) => (
              <option key={proj.id} value={proj.id}>
                {proj.name}
              </option>
            ))}
          </select>
        )}

        {hasScopedFilters && (
          <button
            type="button"
            className="zr-btn"
            onClick={clearNonDateFilters}
          >
            Reset filters
          </button>
        )}
      </div>

      {/* 2. Dark Charcoal 8-Tab Rail */}
      <div className="space-y-3.5">
        <div className="zr-tabs" role="tablist" aria-label="Reports sections">
          {visibleTabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={activeTab === item.value}
              className={`zr-tab ${activeTab === item.value ? "active" : ""}`}
              onClick={() => setTab(item.value)}
            >
              {item.value === "catalog" && <FileText className="h-3.5 w-3.5" />}
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="zr-tab-count">{item.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* 3. Active Tab Content */}
        <div>
          {activeTab === "catalog" && (
            <CatalogReportTab onSelectReport={handleOpenGenerator} />
          )}
          {activeTab === "attendance-vs-work" && <AttendanceVsWorkReport />}
          {activeTab === "compliance-exceptions" && <ComplianceExceptionsReport />}
          {activeTab === "project-effort" && <ProjectEffortExactReport />}
          {activeTab === "utilization" && <UtilizationReport />}
          {activeTab === "heatmap" && <HeatmapReport />}
          {activeTab === "monthly" && <MonthlySummaryReport />}
          {activeTab === "attendance" && <AttendanceTrendReport />}
          {activeTab === "logs" && <DailyLogsReport />}
          {activeTab === "leave" && <LeaveReport />}
          {activeTab === "missed" && <MissedLogsReport />}
          {activeTab === "system-health" && canViewOps && <OpsMonitoringTab />}
        </div>
      </div>

      {/* On-Demand Report Generator Modal */}
      <ReportGeneratorModal
        isOpen={isGeneratorModalOpen}
        onClose={() => setIsGeneratorModalOpen(false)}
        initialReportId={selectedReportId}
      />
    </div>
  );
}
