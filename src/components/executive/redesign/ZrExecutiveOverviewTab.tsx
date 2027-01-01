import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Clock,
  FileText,
  Target,
  Users,
} from "lucide-react";
import {
  ZrDonutChart,
  ZrHorizontalBars,
  ZrLegend,
  ZrLineChart,
} from "@/components/shared/ZrCharts";
import { Skeleton } from "@/components/ui/skeleton";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { formatPercent } from "@/lib/formatters";

interface ZrExecutiveOverviewTabProps {
  analyticsData: ReturnType<typeof useExecutiveAnalyticsData>;
  projectDeliveryData: ReturnType<typeof useProjectAndDeliveryData>;
  onSwitchTab: (tab: string) => void;
  onDrilldown?: (key: string) => void;
}

export function ZrExecutiveOverviewTab({
  analyticsData,
  projectDeliveryData,
  onSwitchTab,
  onDrilldown,
}: ZrExecutiveOverviewTabProps) {
  const navigate = useNavigate();
  const {
    isLoading,
    summary,
    kpiCards,
    departmentBreakdown,
    needsAttentionItems,
    utilizationTrend,
  } = analyticsData;
  const { deliveryMetrics, portfolioItems } = projectDeliveryData;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="zr-grid5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[106px] rounded-xl" />
          ))}
        </div>
        <div className="zr-layout-2-1">
          <Skeleton className="h-[310px] rounded-xl" />
          <Skeleton className="h-[310px] rounded-xl" />
        </div>
      </div>
    );
  }

  const utilPct = Math.round(summary.companyUtilization * 10) / 10;
  const onTimePct = Math.round(deliveryMetrics.onTimeDeliveryRate);
  const compliancePct = Math.round(summary.logComplianceRate);
  const atRiskCount = summary.delayedProjectsCount;
  const utilKpiDelta = kpiCards.find((k) => k.id === "company_utilization")?.deltaPercent;

  // Real period utilisation trend points
  const trendData =
    utilizationTrend && utilizationTrend.length > 0
      ? utilizationTrend
      : [{ label: "Current", actual: Math.round(utilPct), target: 80 }];

  // Portfolio health donut buckets
  const onTrackCount = Math.max(0, summary.activeProjectsCount - atRiskCount);
  const notAssessedCount = portfolioItems.filter(
    (p: any) => p.status === "active" && !p.baselineEndDate
  ).length;
  const adjustedOnTrack = Math.max(0, onTrackCount - notAssessedCount);

  const donutData = [
    { name: "On track", value: adjustedOnTrack, color: "#787d7b" },
    { name: "At risk", value: atRiskCount, color: "#bb815f" },
    { name: "Not assessed", value: notAssessedCount, color: "#c9ccd4" },
  ].filter((d) => d.value > 0);

  const chartDonut =
    donutData.length > 0
      ? donutData
      : [{ name: "On track", value: 1, color: "#e5e4e1" }];

  return (
    <div>
      {/* 5-Column KPI Strip */}
      <div className="zr-grid5">
        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Utilisation</span>
            <span className="zr-stat-icon orange">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(utilPct, utilPct % 1 === 0 ? 0 : 1)}</div>
          <div className="zr-stat-bottom">
            <span>Target 80%</span>
            {utilKpiDelta !== undefined && utilKpiDelta !== 0 && (
              <span className={`zr-pill ${utilKpiDelta > 0 ? "green" : "red"}`}>
                {utilKpiDelta > 0 ? `+${utilKpiDelta}%` : `${utilKpiDelta}%`}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          className="zr-stat text-left cursor-pointer"
          onClick={() => onDrilldown?.("portfolio_health")}
        >
          <div className="zr-stat-top">
            <span className="zr-stat-label">Active projects</span>
            <span className="zr-stat-icon blue">
              <Briefcase className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{summary.activeProjectsCount}</div>
          <div className="zr-stat-bottom">
            <span>Across clients</span>
          </div>
        </button>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">On-time delivery</span>
            <span className="zr-stat-icon green">
              <Target className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(onTimePct)}</div>
          <div className="zr-stat-bottom">
            <span>Target 90%</span>
            <span className={`zr-pill ${onTimePct >= 90 ? "green" : "amber"}`}>
              {onTimePct >= 90 ? "Healthy" : "Watch"}
            </span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Log compliance</span>
            <span className="zr-stat-icon purple">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(compliancePct)}</div>
          <div className="zr-stat-bottom">
            <span>Target 95%</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">At-risk projects</span>
            <span className="zr-stat-icon red">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{atRiskCount}</div>
          <div className="zr-stat-bottom">
            <span>Requires attention</span>
          </div>
        </div>
      </div>

      {/* 2:1 Row — Utilisation Trend & Portfolio Health */}
      <div className="zr-layout-2-1 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Utilisation trend</h2>
              <p>Actual utilisation compared with target</p>
            </div>
            <button
              type="button"
              className="zr-btn sm ghost"
              onClick={() => onSwitchTab("workforce")}
            >
              Workforce
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="zr-card-body">
            <ZrLineChart
              labels={trendData.map((d) => d.label)}
              series={[
                {
                  name: "Actual utilisation",
                  data: trendData.map((d) => d.actual),
                  color: "#ec581f",
                  area: true,
                },
                {
                  name: "Target",
                  data: trendData.map((d) => d.target),
                  color: "#a4a4aa",
                },
              ]}
              max={100}
              suffix="%"
              height={226}
              title="Utilisation trend"
            />
            <ZrLegend
              items={[
                { name: "Actual utilisation", color: "#ec581f" },
                { name: "Target", color: "#a4a4aa" },
              ]}
            />
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Portfolio health</h2>
              <p>Active project risk distribution</p>
            </div>
            <button
              type="button"
              className="zr-btn sm ghost"
              onClick={() => onSwitchTab("projects")}
            >
              Projects
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="zr-card-body">
            <ZrDonutChart
              entries={[
                { name: "On track", value: adjustedOnTrack, color: "#787d7b" },
                { name: "At risk", value: atRiskCount, color: "#bb815f" },
                { name: "Not assessed", value: notAssessedCount, color: "#c9ccd4" },
              ]}
              center={summary.activeProjectsCount}
              sub="active"
              size={154}
            />
          </div>
        </section>
      </div>

      {/* 2-Column Row — Department Capacity & Priority Exceptions */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Department capacity</h2>
              <p>Allocated capacity by department</p>
            </div>
          </div>
          <div className="zr-card-body">
            {departmentBreakdown.length > 0 ? (
              <ZrHorizontalBars
                entries={departmentBreakdown.slice(0, 6).map((dept) => ({
                  name: dept.department,
                  value: dept.utilizationRate,
                }))}
              />
            ) : (
              <p className="text-xs text-[#737579] py-6 text-center">
                No department utilisation data in this period.
              </p>
            )}
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Priority exceptions</h2>
              <p>Items requiring leadership action</p>
            </div>
          </div>
          <div className="px-2 py-1">
            {needsAttentionItems.length > 0 ? (
              needsAttentionItems.slice(0, 5).map((item) => {
                const isHigh = item.severity === "danger";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="zr-list-row w-full text-left cursor-pointer"
                    onClick={() => item.linkUrl && navigate(item.linkUrl)}
                  >
                    <span className={`zr-ico-box ${isHigh ? "red" : "orange"}`}>
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold text-[#222225] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[#737579] truncate">
                        {item.subtitle}
                      </div>
                    </div>
                    <span className={`zr-pill ${isHigh ? "red" : "amber"}`}>
                      {isHigh ? "High" : "Medium"}
                    </span>
                  </button>
                );
              })
            ) : (
              <>
                {compliancePct < 95 && (
                  <button
                    type="button"
                    className="zr-list-row w-full text-left cursor-pointer"
                    onClick={() => onSwitchTab("compliance")}
                  >
                    <span className="zr-ico-box orange">
                      <Clock className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold text-[#222225]">
                        Log compliance below target
                      </div>
                      <div className="text-[11px] text-[#737579]">
                        Organisation-wide · {compliancePct}% vs 95%
                      </div>
                    </div>
                    <span className="zr-pill amber">Medium</span>
                  </button>
                )}
                {compliancePct >= 95 && (
                  <p className="text-xs text-[#737579] py-8 text-center">
                    No priority exceptions detected in this period.
                  </p>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
