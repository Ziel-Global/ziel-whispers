import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, Plus } from "lucide-react";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import type { DateRangePreset } from "@/lib/analytics-filter-utils";
import { useTenantFeatures } from "@/lib/tenantFeatures";

const REPORT_PERIODS: { value: DateRangePreset; label: string }[] = [
  { value: "mtd", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "qtd", label: "This quarter" },
  { value: "last_30_days", label: "Last 30 days" },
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
import { ReportGeneratorModal } from "@/components/reports/ReportGeneratorModal";
import "@/styles/zielRedesign.css";

export default function ReportsPage() {
  const { t } = useTranslation(["reports", "common"]);
  const features = useTenantFeatures();
  const { filters, setPreset } = useAnalyticsFilters();

  const visibleTabs = features.attendanceReportsOnly
    ? [
        { value: "attendance", label: "Attendance Trends" },
        { value: "catalog", label: "Report library", count: 1 },
      ]
    : [
        { value: "catalog", label: "Report library", count: 13 },
        { value: "utilization", label: "Utilization" },
        { value: "heatmap", label: "Heatmap" },
        { value: "monthly", label: "Monthly Summary" },
        { value: "attendance", label: "Attendance Trends" },
        { value: "logs", label: "Daily Logs" },
        { value: "leave", label: "Leave Report" },
        { value: "missed", label: "Missed Logs" },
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
            onChange={(e) => setPreset(e.target.value as DateRangePreset)}
          >
            {REPORT_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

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
          {activeTab === "utilization" && <UtilizationReport />}
          {activeTab === "heatmap" && <HeatmapReport />}
          {activeTab === "monthly" && <MonthlySummaryReport />}
          {activeTab === "attendance" && <AttendanceTrendReport />}
          {activeTab === "logs" && <DailyLogsReport />}
          {activeTab === "leave" && <LeaveReport />}
          {activeTab === "missed" && <MissedLogsReport />}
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
