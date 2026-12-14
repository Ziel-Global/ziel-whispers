import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/formatters";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BLUEPRINT_REPORTS_REGISTRY, ReportDefinition } from "@/lib/reports/reportDefinitions";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { FileText, Download, Search, Play, FileSpreadsheet, FileCode } from "lucide-react";

interface CatalogReportTabProps {
  onSelectReport: (reportId: string) => void;
}

export function CatalogReportTab({ onSelectReport }: CatalogReportTabProps) {
  const { t } = useTranslation(["reports", "common"]);
  const features = useTenantFeatures();
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const availableReports = features.attendanceReportsOnly
    ? BLUEPRINT_REPORTS_REGISTRY.filter((r) => r.id === "REPORT_08_ATTENDANCE")
    : BLUEPRINT_REPORTS_REGISTRY;

  const filteredReports = availableReports.filter((r) => {
    if (!features.attendanceReportsOnly && categoryFilter !== "all" && r.category !== categoryFilter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      const locTitle = t(`reports:blueprints.${r.id}.title`, { defaultValue: r.title }).toLowerCase();
      const locDesc = t(`reports:blueprints.${r.id}.description`, { defaultValue: r.description }).toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        locTitle.includes(q) ||
        locDesc.includes(q) ||
        r.code.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const categories = [
    { value: "all", label: t("reports:categories.all", { count: formatNumber(13) }) },
    { value: "executive", label: t("reports:categories.executiveCount", { count: formatNumber(2) }) },
    { value: "workforce", label: t("reports:categories.workforceCount", { count: formatNumber(3) }) },
    { value: "project", label: t("reports:categories.projectCount", { count: formatNumber(3) }) },
    { value: "compliance", label: t("reports:categories.complianceCount", { count: formatNumber(3) }) },
    { value: "delivery", label: t("reports:categories.deliveryCount", { count: formatNumber(2) }) },
  ];

  return (
    <div className="space-y-4">
      {/* Category Buttons & Search Toolbar */}
      {!features.attendanceReportsOnly && (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div className="flex items-center gap-1.5 flex-wrap">
          {categories.map((c) => (
            <Button
              key={c.value}
              variant={categoryFilter === c.value ? "default" : "outline"}
              size="sm"
              onClick={() => setCategoryFilter(c.value)}
              className="text-xs h-7 px-2.5 rounded-lg"
            >
              {c.label}
            </Button>
          ))}
        </div>

        <div className="relative w-56">
          <Search className="absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            type="text"
            placeholder={t("reports:catalog.searchPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-8 ps-8 text-xs"
          />
        </div>
      </div>
      )}

      {/* Grid of Report Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {filteredReports.map((report) => (
          <Card
            key={report.id}
            className="p-4 bg-card border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm flex flex-col justify-between hover:border-primary/40 hover:shadow-md transition-all"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="outline" className="font-mono text-[10px] font-bold">
                  {report.code}
                </Badge>
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="text-[10px] uppercase font-semibold">
                    {t(`reports:categories.${report.category}`, { defaultValue: report.category })}
                  </Badge>
                  <Badge variant="default" className="text-[10px] uppercase font-bold">
                    {report.defaultFormat}
                  </Badge>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground leading-tight">
                  {t(`reports:blueprints.${report.id}.title`, { defaultValue: report.title })}
                </h4>
                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                  {t(`reports:blueprints.${report.id}.description`, { defaultValue: report.description })}
                </p>
              </div>

              <div className="pt-2 border-t border-black/[0.04] dark:border-white/[0.04] text-[11px] text-muted-foreground space-y-0.5">
                <p>
                  {t("reports:catalog.cadenceLabel")}{" "}
                  <strong className="text-foreground">
                    {t(`reports:cadences.${report.cadence}`, { defaultValue: report.cadence.toUpperCase() })}
                  </strong>
                </p>
                <p>
                  {t("reports:catalog.columnsLabel")}{" "}
                  <strong className="text-foreground">
                    {t("reports:catalog.metricFields", { count: formatNumber(report.columns.length) })}
                  </strong>
                </p>
              </div>
            </div>

            <div className="pt-3 mt-3 border-t border-black/[0.05] dark:border-white/[0.05] flex items-center justify-between gap-2">
              <span className="text-[10px] text-muted-foreground">
                {t("reports:catalog.forLabel", {
                  roles: report.audienceRoles
                    .slice(0, 2)
                    .map((role) => t(`reports:roles.${role}`, { defaultValue: role }))
                    .join(", "),
                })}
              </span>

              <Button
                size="sm"
                onClick={() => onSelectReport(report.id)}
                className="h-7 text-xs px-2.5 gap-1.5 font-semibold"
              >
                <Play className="h-3 w-3 rtl-flip" /> {t("reports:catalog.generate")}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

