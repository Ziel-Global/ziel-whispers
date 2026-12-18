import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/formatters";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useTenantFeatures } from "@/lib/tenantFeatures";

// Sub-report tab components
import { CatalogReportTab } from "@/components/reports/tabs/CatalogReportTab";
import { UtilizationReport } from "@/components/reports/tabs/UtilizationReport";
import { HeatmapReport } from "@/components/reports/tabs/HeatmapReport";
import { MonthlySummaryReport } from "@/components/reports/tabs/MonthlySummaryReport";
import { AttendanceTrendReport } from "@/components/reports/tabs/AttendanceTrendReport";
import { DailyLogsReport } from "@/components/reports/tabs/DailyLogsReport";
import { LeaveReport } from "@/components/reports/tabs/LeaveReport";
import { MissedLogsReport } from "@/components/reports/tabs/MissedLogsReport";

// Modal (used by Catalog cards; top header buttons remain hidden for now)
import { ReportGeneratorModal } from "@/components/reports/ReportGeneratorModal";

export default function ReportsPage() {
  const { t } = useTranslation(["reports", "common"]);
  const features = useTenantFeatures();
  const visibleTabs = features.attendanceReportsOnly
    ? [
        { value: "attendance", label: t("reports:tabs.attendance") },
        { value: "catalog", label: t("reports:tabs.catalog", { count: formatNumber(1) }) },
      ]
    : [
        { value: "catalog", label: t("reports:tabs.catalog", { count: formatNumber(13) }) },
        { value: "utilization", label: t("reports:tabs.utilization") },
        { value: "heatmap", label: t("reports:tabs.heatmap") },
        { value: "monthly", label: t("reports:tabs.monthly") },
        { value: "attendance", label: t("reports:tabs.attendance") },
        { value: "logs", label: t("reports:tabs.logs") },
        { value: "leave", label: t("reports:tabs.leave") },
        { value: "missed", label: t("reports:tabs.missed") },
      ];

  const [tab, setTab] = useState<string>(features.attendanceReportsOnly ? "attendance" : "catalog");
  const [isGeneratorModalOpen, setIsGeneratorModalOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string>(
    features.attendanceReportsOnly ? "REPORT_08_ATTENDANCE" : "REPORT_01_EXEC_WEEKLY"
  );

  const activeTab = visibleTabs.some((t) => t.value === tab)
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

  const tabBodyClass =
    "mt-0 flex-1 min-h-0 overflow-y-auto focus-visible:outline-none";

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 gap-4 overflow-hidden">
      {/* Top Header (Scheduled Deliveries & Export Any Report buttons hidden for now) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.55px] leading-[1.15] text-[#17171A]">
            {t("reports:title")}
          </h1>
          <p className="text-[12px] text-[#8B8B92] mt-[5px] leading-relaxed">
            {features.attendanceReportsOnly
              ? t("reports:subtitleAttendanceOnly")
              : t("reports:subtitleFull")}
          </p>
        </div>
      </div>

      {/* Tabs Navigation */}
      <Tabs value={activeTab} onValueChange={setTab} className="flex flex-col flex-1 min-h-0 overflow-hidden gap-4">
        <TabsList className="flex flex-wrap w-full h-auto gap-1 bg-[#F6F5F3] border border-black/[0.06] rounded-[11px] p-[5px] justify-start shrink-0">
          {visibleTabs.map((item) => (
            <TabsTrigger
              key={item.value}
              value={item.value}
              className={cn(
                "h-[34px] px-3.5 rounded-lg text-[11.5px] font-medium text-[#7D7D84] whitespace-nowrap shrink-0 shadow-none",
                "data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold",
                "hover:text-[#3F3F45] data-[state=inactive]:bg-transparent"
              )}
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Active Tab Content (mounted lazily to prevent background query contention & layout jank) */}
        <TabsContent value="catalog" className={tabBodyClass}>
          {activeTab === "catalog" && <CatalogReportTab onSelectReport={handleOpenGenerator} />}
        </TabsContent>
        <TabsContent value="utilization" className={tabBodyClass}>
          {activeTab === "utilization" && <UtilizationReport />}
        </TabsContent>
        <TabsContent value="heatmap" className={tabBodyClass}>
          {activeTab === "heatmap" && <HeatmapReport />}
        </TabsContent>
        <TabsContent value="monthly" className={tabBodyClass}>
          {activeTab === "monthly" && <MonthlySummaryReport />}
        </TabsContent>
        <TabsContent value="attendance" className={tabBodyClass}>
          {activeTab === "attendance" && <AttendanceTrendReport />}
        </TabsContent>
        <TabsContent value="logs" className={tabBodyClass}>
          {activeTab === "logs" && <DailyLogsReport />}
        </TabsContent>
        <TabsContent value="leave" className={tabBodyClass}>
          {activeTab === "leave" && <LeaveReport />}
        </TabsContent>
        <TabsContent value="missed" className={tabBodyClass}>
          {activeTab === "missed" && <MissedLogsReport />}
        </TabsContent>
      </Tabs>

      {/* On-Demand Report Generator Modal */}
      <ReportGeneratorModal
        isOpen={isGeneratorModalOpen}
        onClose={() => setIsGeneratorModalOpen(false)}
        initialReportId={selectedReportId}
      />
    </div>
  );
}
