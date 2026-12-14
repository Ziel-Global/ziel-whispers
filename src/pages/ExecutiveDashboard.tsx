import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/formatters";
import { GlobalFilterBar } from "@/components/analytics/GlobalFilterBar";
import { ExecutiveOverviewTab } from "@/components/executive/overview/ExecutiveOverviewTab";
import { ExecutiveWorkforceTab } from "@/components/executive/workforce/ExecutiveWorkforceTab";
import { ExecutiveProjectPortfolioTab } from "@/components/executive/portfolio/ExecutiveProjectPortfolioTab";
import { ExecutiveDeliveryTab } from "@/components/executive/delivery/ExecutiveDeliveryTab";
import { ExecutiveComplianceTab } from "@/components/executive/compliance/ExecutiveComplianceTab";
import { ExecutiveClientsTab } from "@/components/executive/clients/ExecutiveClientsTab";
import { ExecutiveAlertsTab } from "@/components/executive/alerts/ExecutiveAlertsTab";
import { AnalyticsBreadcrumbs, BreadcrumbSegment } from "@/components/analytics/AnalyticsBreadcrumbs";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { useComplianceAndClientData } from "@/hooks/useComplianceAndClientData";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Share2,
  BarChart3,
  Users,
  FolderKanban,
  CheckSquare,
  ShieldCheck,
  Briefcase,
  AlertCircle,
  Sliders,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export default function ExecutiveDashboardPage() {
  const { t } = useTranslation(["analytics", "common"]);
  const analyticsData = useExecutiveAnalyticsData();
  const projectDeliveryData = useProjectAndDeliveryData();
  const complianceData = useComplianceAndClientData();
  const [activeTab, setActiveTab] = useState<string>("overview");
  const [drilldownModalTitle, setDrilldownModalTitle] = useState<string | null>(null);

  const { summary } = analyticsData;

  const copyShareableUrl = () => {
    navigator.clipboard.writeText(window.location.href);
    toast.success(t("analytics:executive.shareCopied"));
  };

  const getTabLabel = (tab: string) => {
    switch (tab) {
      case "overview":
        return t("analytics:executive.tabs.overview");
      case "workforce":
        return t("analytics:executive.tabs.workforce");
      case "projects":
        return t("analytics:executive.tabs.projects");
      case "delivery":
        return t("analytics:executive.tabs.delivery");
      case "compliance":
        return t("analytics:executive.tabs.compliance");
      case "alerts":
        return t("analytics:executive.tabs.alerts");
      case "clients_targets":
        return t("analytics:executive.tabs.clientsTargets");
      default:
        return t("analytics:executive.tabs.overview");
    }
  };

  const breadcrumbs: BreadcrumbSegment[] = [
    { label: t("analytics:executive.title"), level: "company" },
    { label: getTabLabel(activeTab), level: "department" },
  ];

  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 overflow-hidden gap-5 max-w-7xl mx-auto w-full">
      {/* 1. Header Toolbar & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="space-y-1">
          <AnalyticsBreadcrumbs segments={breadcrumbs} />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("analytics:executive.title")}
          </h1>
          <p className="text-xs text-muted-foreground">
            {t("analytics:executive.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveTab("alerts")}
            className="h-8 text-xs font-semibold gap-1.5 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/40 hover:bg-rose-50"
          >
            <AlertCircle className="h-3.5 w-3.5" />
            {t("analytics:executive.alertsAndRules")}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveTab("clients_targets")}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <Sliders className="h-3.5 w-3.5 text-primary" />
            {t("analytics:executive.kpiTargets")}
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs font-semibold gap-1.5"
            onClick={copyShareableUrl}
          >
            <Share2 className="h-3.5 w-3.5" /> {t("analytics:executive.shareView")}
          </Button>
        </div>
      </div>

      {/* 2. Global Filter Bar */}
      <GlobalFilterBar
        complianceRate={
          summary.totalNetCapacity > 0
            ? Math.min(100, Math.round((summary.totalLoggedHours / summary.totalNetCapacity) * 100))
            : 95
        }
        loggedHours={Math.round(summary.totalLoggedHours)}
        expectedHours={Math.round(summary.totalNetCapacity)}
        missingHours={Math.max(0, Math.round(summary.totalNetCapacity - summary.totalLoggedHours))}
      />

      {/* 3. Executive Tabs Navigation */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 gap-4">
        <div className="shrink-0 border-b border-black/[0.08] dark:border-white/[0.08] overflow-x-auto">
          <TabsList className="bg-transparent h-10 p-0 gap-1 flex justify-start">
            <TabsTrigger
              value="overview"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.overview")}
            </TabsTrigger>

            <TabsTrigger
              value="workforce"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <Users className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.workforce")}
            </TabsTrigger>

            <TabsTrigger
              value="projects"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.projects")}
            </TabsTrigger>

            <TabsTrigger
              value="delivery"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.delivery")}
            </TabsTrigger>

            <TabsTrigger
              value="compliance"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.compliance")}
            </TabsTrigger>

            <TabsTrigger
              value="alerts"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
              {t("analytics:executive.tabs.alerts")}
            </TabsTrigger>

            <TabsTrigger
              value="clients_targets"
              className="data-[state=active]:bg-primary/10 data-[state=active]:text-primary border-b-2 border-transparent data-[state=active]:border-primary rounded-none h-10 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <Briefcase className="h-3.5 w-3.5" />
              {t("analytics:executive.tabs.clientsKpiTargets")}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Only the tab content scrolls, inside a bordered box; header, filters and tabs stay put */}
        <div className="flex-1 min-h-0 overflow-y-auto rounded-[14px] border border-black/[0.08] dark:border-white/[0.08] p-4">
        {/* Tab 1: Overview */}
        <TabsContent value="overview" className="outline-none focus:outline-none">
          <ExecutiveOverviewTab
            analyticsData={analyticsData}
            onDrilldown={(title) => setDrilldownModalTitle(title)}
          />
        </TabsContent>

        {/* Tab 2: Workforce & Skills */}
        <TabsContent value="workforce" className="outline-none focus:outline-none">
          <ExecutiveWorkforceTab analyticsData={analyticsData} />
        </TabsContent>

        {/* Tab 3: Projects & Financials */}
        <TabsContent value="projects" className="outline-none focus:outline-none">
          <ExecutiveProjectPortfolioTab data={projectDeliveryData} />
        </TabsContent>

        {/* Tab 4: Delivery & SLAs */}
        <TabsContent value="delivery" className="outline-none focus:outline-none">
          <ExecutiveDeliveryTab data={projectDeliveryData} />
        </TabsContent>

        {/* Tab 5: Discipline & Compliance */}
        <TabsContent value="compliance" className="outline-none focus:outline-none">
          <ExecutiveComplianceTab data={complianceData} />
        </TabsContent>

        {/* Tab 6: Alerts & Exceptions */}
        <TabsContent value="alerts" className="outline-none focus:outline-none">
          <ExecutiveAlertsTab />
        </TabsContent>

        {/* Tab 7: Clients & KPI Targets */}
        <TabsContent value="clients_targets" className="outline-none focus:outline-none">
          <ExecutiveClientsTab data={complianceData} />
        </TabsContent>
        </div>
      </Tabs>

      {/* Drill-down modal */}
      <Dialog open={!!drilldownModalTitle} onOpenChange={(open) => !open && setDrilldownModalTitle(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">{drilldownModalTitle}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {t("analytics:executive.drilldownDesc")}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 text-xs text-muted-foreground">
            {t("analytics:executive.drilldownBody", {
              projects: formatNumber(analyticsData.summary.activeProjectsCount),
              departments: formatNumber(analyticsData.departmentBreakdown.length),
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
