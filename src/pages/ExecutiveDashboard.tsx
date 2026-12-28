import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  BarChart3,
  Briefcase,
  CheckSquare,
  Download,
  FolderKanban,
  Info,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MetricDefinitionsModal } from "@/components/executive/MetricDefinitionsModal";
import { ZrExecutiveOverviewTab } from "@/components/executive/redesign/ZrExecutiveOverviewTab";
import { ZrExecutiveWorkforceTab } from "@/components/executive/redesign/ZrExecutiveWorkforceTab";
import { ZrExecutivePortfolioTab } from "@/components/executive/redesign/ZrExecutivePortfolioTab";
import { ZrExecutiveDeliveryTab } from "@/components/executive/redesign/ZrExecutiveDeliveryTab";
import { ZrExecutiveComplianceTab } from "@/components/executive/redesign/ZrExecutiveComplianceTab";
import { ZrExecutiveAlertsTab } from "@/components/executive/redesign/ZrExecutiveAlertsTab";
import { ZrExecutiveClientsTab } from "@/components/executive/redesign/ZrExecutiveClientsTab";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { useComplianceAndClientData } from "@/hooks/useComplianceAndClientData";
import { exportToCSV } from "@/lib/exportEngine";
import { formatDate, formatHours, formatPercent } from "@/lib/formatters";
import type { DateRangePreset } from "@/lib/analytics-filter-utils";
import "@/styles/zielRedesign.css";

const PERIOD_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: "mtd", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "qtd", label: "This quarter" },
  { value: "last_30_days", label: "Last 30 days" },
  { value: "this_week", label: "This week" },
];

const EXEC_TABS = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "workforce", label: "Workforce & Skills", icon: Users },
  { id: "projects", label: "Projects & Financials", icon: FolderKanban },
  { id: "delivery", label: "Delivery & SLAs", icon: CheckSquare },
  { id: "compliance", label: "Discipline & Compliance", icon: ShieldCheck },
  { id: "alerts", label: "Alerts & Exceptions", icon: AlertCircle },
  { id: "clients_targets", label: "Clients & KPI Targets", icon: Briefcase },
] as const;

export default function ExecutiveDashboardPage() {
  const { t } = useTranslation(["analytics", "common"]);
  const navigate = useNavigate();
  const analyticsData = useExecutiveAnalyticsData();
  const projectDeliveryData = useProjectAndDeliveryData();
  const complianceData = useComplianceAndClientData();

  const [activeTab, setActiveTab] = useState<string>("overview");
  const [drilldownKey, setDrilldownKey] = useState<string | null>(null);
  const [definitionsOpen, setDefinitionsOpen] = useState(false);

  const { summary, filterHook } = analyticsData;
  const currentPreset = filterHook.filters.preset;
  const currentPeriodLabel =
    PERIOD_PRESETS.find((p) => p.value === currentPreset)?.label || "Selected period";

  const handlePeriodChange = (preset: DateRangePreset) => {
    filterHook.setPreset(preset);
  };

  const handleExportSummary = () => {
    const rows = analyticsData.kpiCards.map((kpi) => ({
      Metric: kpi.title,
      Value: `${kpi.value}${kpi.unit ? ` ${kpi.unit}` : ""}`,
      Detail: kpi.subValue || "",
      Target: kpi.target || "",
    }));
    if (!rows.length) {
      toast.info("No executive metrics available to export.");
      return;
    }
    exportToCSV(rows, "Ziel_One_Executive_Summary.csv");
    toast.success("Executive summary exported to CSV.");
  };

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact Ziel One Redesign */}
      <div className="zr-page-head mb-3.5">
        <div>
          <h1>Executive Control Room</h1>
          <p>Business performance, delivery intelligence and exceptions.</p>
        </div>

        <div className="zr-head-actions">
          <select
            aria-label="Reporting period"
            className="zr-select"
            value={
              PERIOD_PRESETS.some((p) => p.value === currentPreset)
                ? currentPreset
                : "mtd"
            }
            onChange={(e) => handlePeriodChange(e.target.value as DateRangePreset)}
          >
            {PERIOD_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportSummary}
            className="zr-btn primary"
          >
            <Download className="h-3.5 w-3.5" />
            Export summary
          </button>
        </div>
      </div>

      {/* 2. Management Performance Snapshot Hero Strip */}
      <div className="zr-hero-strip mb-3.5">
        <div className="zr-today-icon">
          <TrendingUp className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h3>Management performance snapshot</h3>
          <p>
            Period: {currentPeriodLabel} · Live workspace metrics · Logged{" "}
            {formatHours(summary.totalLoggedHours, 0)} /{" "}
            {formatHours(summary.totalNetCapacity, 0)}
          </p>
        </div>
        <span className="zr-spacer" />
        <span className="zr-pill">Live dataset</span>
        <button
          type="button"
          className="zr-btn sm"
          onClick={() => setDefinitionsOpen(true)}
        >
          <Info className="h-3.5 w-3.5" />
          Metric definitions
        </button>
      </div>

      {/* 3. 7-Tab Charcoal Rail + Content */}
      <div className="space-y-3.5">
        <div className="zr-tabs" role="tablist" aria-label="Executive Control Room sections">
          {EXEC_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`zr-tab ${activeTab === id ? "active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {activeTab === "overview" && (
          <ZrExecutiveOverviewTab
            analyticsData={analyticsData}
            projectDeliveryData={projectDeliveryData}
            onSwitchTab={setActiveTab}
            onDrilldown={(key) => setDrilldownKey(key)}
          />
        )}

        {activeTab === "workforce" && (
          <ZrExecutiveWorkforceTab analyticsData={analyticsData} />
        )}

        {activeTab === "projects" && (
          <ZrExecutivePortfolioTab data={projectDeliveryData} />
        )}

        {activeTab === "delivery" && (
          <ZrExecutiveDeliveryTab data={projectDeliveryData} />
        )}

        {activeTab === "compliance" && (
          <ZrExecutiveComplianceTab
            complianceData={complianceData}
            analyticsData={analyticsData}
          />
        )}

        {activeTab === "alerts" && <ZrExecutiveAlertsTab />}

        {activeTab === "clients_targets" && (
          <ZrExecutiveClientsTab data={complianceData} />
        )}
      </div>

      {/* Metric Definitions Modal */}
      <MetricDefinitionsModal
        open={definitionsOpen}
        onOpenChange={setDefinitionsOpen}
      />

      {/* Drill-down modal (Active Projects / Work Mode / Client Hours) */}
      <Dialog open={!!drilldownKey} onOpenChange={(open) => !open && setDrilldownKey(null)}>
        <DialogContent className="zr-page max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {drilldownKey === "portfolio_health"
                ? "Active Project Portfolio Breakdown"
                : drilldownKey === "work_mode"
                  ? "Today's Clocked-In Workforce"
                  : drilldownKey === "client_hours"
                    ? "Logged Hours by Client / Stream"
                    : drilldownKey}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {t("analytics:executive.drilldownDesc")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto py-2">
            {drilldownKey === "portfolio_health" && (
              <table className="zr-table">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Client</th>
                    <th>Baseline End</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsData.drilldownData.activeProjects.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-[#737579]">
                        No active projects match current filters.
                      </td>
                    </tr>
                  ) : (
                    analyticsData.drilldownData.activeProjects.map((p) => (
                      <tr
                        key={p.id}
                        className="clickable"
                        onClick={() => {
                          setDrilldownKey(null);
                          navigate(`/projects/${p.slug || p.id}`);
                        }}
                      >
                        <td className="font-semibold text-[#ec581f]">{p.name}</td>
                        <td>{p.clientName}</td>
                        <td className="tabular-nums">
                          {p.baselineEndDate ? formatDate(p.baselineEndDate) : "—"}
                        </td>
                        <td>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${p.isDelayed
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                              }`}
                          >
                            {p.isDelayed ? "Delayed" : "On Track"}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {drilldownKey === "client_hours" && (() => {
              const rows = analyticsData.drilldownData.clientHours;
              const totalHrs = rows.reduce((acc, r) => acc + r.hours, 0);
              return (
                <table className="zr-table">
                  <thead>
                    <tr>
                      <th>Client / Stream</th>
                      <th>Logged Hours</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c, idx) => (
                      <tr key={idx}>
                        <td className="font-medium">{c.name}</td>
                        <td className="tabular-nums">{formatHours(c.hours, 0)}</td>
                        <td className="tabular-nums">
                          {formatPercent(
                            totalHrs > 0 ? Math.round((c.hours / totalHrs) * 100) : 0
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
