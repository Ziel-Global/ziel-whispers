import { AlertTriangle, Calendar, Clock, FileText } from "lucide-react";
import {
  ZrHorizontalBars,
  ZrLegend,
  ZrLineChart,
} from "@/components/shared/ZrCharts";
import { Skeleton } from "@/components/ui/skeleton";
import { useComplianceAndClientData } from "@/hooks/useComplianceAndClientData";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { formatPercent } from "@/lib/formatters";

interface ZrExecutiveComplianceTabProps {
  complianceData: ReturnType<typeof useComplianceAndClientData>;
  analyticsData: ReturnType<typeof useExecutiveAnalyticsData>;
}

export function ZrExecutiveComplianceTab({
  complianceData,
  analyticsData,
}: ZrExecutiveComplianceTabProps) {
  const {
    isLoading,
    lateLogsCount,
    missedLogsCount,
    onTimeLogsCount,
    punctualityRate,
    complianceTrend,
    departmentCompliance,
  } = complianceData;
  const { summary } = analyticsData;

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

  const totalLogs = onTimeLogsCount + lateLogsCount + missedLogsCount;
  const compliancePct =
    totalLogs > 0
      ? Math.round((onTimeLogsCount / totalLogs) * 100)
      : Math.round(summary.logComplianceRate);

  const trendPoints =
    complianceTrend && complianceTrend.length > 0
      ? complianceTrend
      : [{ label: "Current", compliance: compliancePct, target: 95 }];

  return (
    <div>
      {/* 4-Column KPI Grid — Exact HTML Discipline & Compliance */}
      <div className="zr-grid4">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Log compliance</span>
            <span className="zr-stat-icon green">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(compliancePct)}</div>
          <div className="zr-stat-bottom">
            <span>Submitted by deadline</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Punctuality</span>
            <span className="zr-stat-icon blue">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(punctualityRate)}</div>
          <div className="zr-stat-bottom">
            <span>Clock-ins within policy</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Missed logs</span>
            <span className="zr-stat-icon red">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{missedLogsCount}</div>
          <div className="zr-stat-bottom">
            <span>Past dates only</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Late logs</span>
            <span className="zr-stat-icon orange">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{lateLogsCount}</div>
          <div className="zr-stat-bottom">
            <span>This period</span>
          </div>
        </div>
      </div>

      {/* 2-Column Charts Row — Exact HTML Log compliance trend & Department compliance */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Log compliance trend</h2>
              <p>Completed expected logs / due logs</p>
            </div>
          </div>
          <div className="zr-card-body">
            <ZrLineChart
              labels={trendPoints.map((p) => p.label)}
              series={[
                {
                  name: "Compliance",
                  data: trendPoints.map((p) => p.compliance),
                  color: "#ec581f",
                  area: true,
                },
                {
                  name: "Target",
                  data: trendPoints.map((p) => p.target),
                  color: "#aaaab0",
                },
              ]}
              max={100}
              suffix="%"
              height={220}
              title="Log compliance trend"
            />
            <ZrLegend
              items={[
                { name: "Compliance", color: "#ec581f" },
                { name: "Target (95%)", color: "#aaaab0" },
              ]}
            />
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Department compliance</h2>
              <p>Completed logs by department</p>
            </div>
          </div>
          <div className="zr-card-body">
            {departmentCompliance.length > 0 ? (
              <ZrHorizontalBars
                entries={departmentCompliance.slice(0, 6).map((dept) => ({
                  name: dept.department,
                  value: dept.complianceRate,
                }))}
              />
            ) : (
              <p className="text-xs text-[#737579] py-8 text-center">
                No department compliance records in this period.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
