import { Calendar, Clock, List, Target } from "lucide-react";
import {
  ZrBarChart,
  ZrLegend,
  ZrLineChart,
} from "@/components/shared/ZrCharts";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { formatHours, formatPercent } from "@/lib/formatters";

interface ZrExecutiveDeliveryTabProps {
  data: ReturnType<typeof useProjectAndDeliveryData>;
}

function formatDurationShort(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "—";
  if (hours < 24) return formatHours(hours, 0);
  const days = Math.round((hours / 24) * 10) / 10;
  return `${days}d`;
}

export function ZrExecutiveDeliveryTab({ data }: ZrExecutiveDeliveryTabProps) {
  const { isLoading, deliveryMetrics } = data;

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

  // Strictly In-Progress tasks only (matches HTML: tasks.filter(t => t.status === 'In Progress').length)
  const openWip = deliveryMetrics.inProgressWipCount ?? 0;

  // Real weekly completed throughput & cycle/lead time series
  const weeklySeries = deliveryMetrics.weeklyCycleLeadTrend || [];
  const throughputLabels = weeklySeries.map((w) => w.week);
  const throughputValues = weeklySeries.map((w) => w.completed);

  const cycleLeadLabels = weeklySeries.map((w) => w.shortLabel);
  const cycleValues = weeklySeries.map((w) => w.cycleDays);
  const leadValues = weeklySeries.map((w) => w.leadDays);

  const maxThroughput = Math.max(
    10,
    Math.ceil((Math.max(0, ...throughputValues) + 1) / 5) * 5
  );
  const maxDays = Math.max(
    10,
    Math.ceil((Math.max(0, ...cycleValues, ...leadValues) + 1) / 2) * 2
  );

  return (
    <div>
      {/* 4-Column KPI Grid */}
      <div className="zr-grid4">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">On-time delivery</span>
            <span className="zr-stat-icon green">
              <Target className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatPercent(Math.round(deliveryMetrics.onTimeDeliveryRate))}
          </div>
          <div className="zr-stat-bottom">
            <span>Target 90%</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Cycle time</span>
            <span className="zr-stat-icon orange">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatDurationShort(deliveryMetrics.medianCycleHours)}
          </div>
          <div className="zr-stat-bottom">
            <span>Average task cycle</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Lead time</span>
            <span className="zr-stat-icon blue">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {formatDurationShort(deliveryMetrics.medianLeadHours)}
          </div>
          <div className="zr-stat-bottom">
            <span>Request to completion</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Open WIP</span>
            <span className="zr-stat-icon purple">
              <List className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{openWip}</div>
          <div className="zr-stat-bottom">
            <span>In-progress tasks only</span>
          </div>
        </div>
      </div>

      {/* 2-Column Charts Row — Exact HTML Delivery throughput & Cycle and lead time */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Delivery throughput</h2>
              <p>Completed tasks per week</p>
            </div>
          </div>
          <div className="zr-card-body">
            <ZrBarChart
              labels={throughputLabels}
              series={[
                {
                  name: "Completed",
                  data: throughputValues,
                  color: "#ec581f",
                },
              ]}
              max={maxThroughput}
              title="Delivery throughput"
            />
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Cycle and lead time</h2>
              <p>Average days by week</p>
            </div>
          </div>
          <div className="zr-card-body">
            <ZrLineChart
              labels={cycleLeadLabels}
              series={[
                {
                  name: "Cycle time",
                  data: cycleValues,
                  color: "#ec581f",
                  area: true,
                },
                {
                  name: "Lead time",
                  data: leadValues,
                  color: "#a0a0a7",
                },
              ]}
              max={maxDays}
              suffix="d"
              height={220}
              title="Cycle and lead time"
            />
            <ZrLegend
              items={[
                { name: "Cycle time", color: "#ec581f" },
                { name: "Lead time", color: "#a0a0a7" },
              ]}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
