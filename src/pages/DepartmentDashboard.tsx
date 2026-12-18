import React from "react";
import { useTranslation } from "react-i18next";
import { GlobalFilterBar } from "@/components/analytics/GlobalFilterBar";
import { AnalyticsBreadcrumbs, BreadcrumbSegment } from "@/components/analytics/AnalyticsBreadcrumbs";
import { DepartmentKpiGrid } from "@/components/department/DepartmentKpiGrid";
import { DepartmentRosterTable } from "@/components/department/DepartmentRosterTable";
import { DepartmentAllocationMatrix } from "@/components/department/DepartmentAllocationMatrix";
import { DepartmentCategoryChart } from "@/components/department/DepartmentCategoryChart";
import { DepartmentWatchlist } from "@/components/department/DepartmentWatchlist";
import { useDepartmentAnalyticsData } from "@/hooks/useDepartmentAnalyticsData";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Building2, Share2 } from "lucide-react";
import { toast } from "sonner";

export default function DepartmentDashboardPage() {
  const { t } = useTranslation("analytics");
  const {
    selectedDepartment,
    setSelectedDepartment,
    availableDepartments,
    kpiCards,
    rosterRows,
    allocationMatrix,
    categoryDistribution,
    departmentWatchlist,
    isLoading,
    summary,
  } = useDepartmentAnalyticsData();

  const copyShareableUrl = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement("input");
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
      }
      toast.success(t("executive.shareCopied"));
    } catch {
      toast.success(t("executive.shareCopied"));
    }
  };

  const breadcrumbs: BreadcrumbSegment[] = [
    { label: t("executive.title"), href: "/analytics" },
    { label: t("department.departmentsBreadcrumb"), level: "department" },
    { label: selectedDepartment, level: "department" },
  ];

  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 overflow-hidden gap-5 max-w-7xl mx-auto w-full">
      {/* 1. Header Toolbar & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="space-y-1">
          <AnalyticsBreadcrumbs segments={breadcrumbs} />
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {t("department.title")}
            </h1>
            {/* Department Selector */}
            <div className="w-[180px]">
              <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
                <SelectTrigger className="h-8 text-xs font-semibold bg-background">
                  <div className="flex items-center gap-1.5 truncate">
                    <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
                    <SelectValue placeholder={t("department.selectDepartment")} />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  {availableDepartments.map((dept) => (
                    <SelectItem key={dept} value={dept} className="text-xs">
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("department.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={copyShareableUrl}
            className="text-xs h-8 gap-1.5"
          >
            <Share2 className="h-3.5 w-3.5" />
            {t("executive.shareView")}
          </Button>
        </div>
      </div>

      {/* 2. Global Filter Bar */}
      <GlobalFilterBar
        complianceRate={summary.logComplianceRate}
        loggedHours={Math.round(summary.totalLoggedHours)}
        expectedHours={Math.round(summary.departmentNetCapacity)}
        missingHours={Math.max(0, Math.round(summary.departmentNetCapacity - summary.totalLoggedHours))}
      />

      {/* Everything below the filter bar scrolls inside a bordered box; header and filters stay put */}
      <div className="flex-1 min-h-0 overflow-y-auto rounded-[14px] border border-black/[0.08] dark:border-white/[0.08] p-4 flex flex-col gap-5">
      {/* 3. 8 SSoT KPI Cards */}
      <DepartmentKpiGrid items={kpiCards} />

      {/* 4. Category Breakdown & Manager Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DepartmentCategoryChart data={categoryDistribution} isLoading={isLoading} />
        <DepartmentWatchlist alerts={departmentWatchlist} />
      </div>

      {/* 5. Member x Project Allocation Matrix */}
      <DepartmentAllocationMatrix
        projects={allocationMatrix.projects}
        rows={allocationMatrix.rows}
      />

      {/* 6. Member Roster Table */}
      <DepartmentRosterTable members={rosterRows} />
      </div>
    </div>
  );
}

