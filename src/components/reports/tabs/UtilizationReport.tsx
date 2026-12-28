import { Clock, TrendingUp, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ZrHorizontalBars,
  ZrLegend,
  ZrLineChart,
} from "@/components/shared/ZrCharts";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { formatHours, formatPercent } from "@/lib/formatters";

export function UtilizationReport() {
  const { isLoading, summary, utilizationTrend, departmentBreakdown } =
    useExecutiveAnalyticsData();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="zr-grid3">
          {Array.from({ length: 3 }).map((_, i) => (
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

  const utilPct = Math.round(summary.companyUtilization * 10) / 10;
  const trendData =
    utilizationTrend && utilizationTrend.length > 0
      ? utilizationTrend
      : [{ label: "Current", actual: Math.round(utilPct), target: 80 }];

  return (
    <div>
      {/* 3-Column KPI Grid — Exact HTML reportPage() Utilization */}
      <div className="zr-grid3">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Available capacity</span>
            <span className="zr-stat-icon blue">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatHours(summary.totalNetCapacity, 0)}
          </div>
          <div className="zr-stat-bottom">
            <span>Net working hours</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Allocated</span>
            <span className="zr-stat-icon orange">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatHours(summary.totalLoggedHours, 0)}
          </div>
          <div className="zr-stat-bottom">
            <span>Allocated hours</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Utilisation</span>
            <span className="zr-stat-icon green">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatPercent(utilPct, utilPct % 1 === 0 ? 0 : 1)}
          </div>
          <div className="zr-stat-bottom">
            <span>Target 80%</span>
          </div>
        </div>
      </div>

      {/* 2-Column Charts Row */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Utilisation trend</h2>
              <p>Actual vs target</p>
            </div>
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
              <h2>Department utilisation</h2>
              <p>Percentage of net capacity</p>
            </div>
          </div>
          <div className="zr-card-body">
            {departmentBreakdown.length > 0 ? (
              <ZrHorizontalBars
                entries={departmentBreakdown.slice(0, 7).map((d) => ({
                  name: d.department,
                  value: d.utilizationRate,
                }))}
              />
            ) : (
              <p className="text-xs text-[#737579] py-8 text-center">
                No department utilisation data in this period.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
