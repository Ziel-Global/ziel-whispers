import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Clock,
  Users,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ZrBarChart, ZrLegend } from "@/components/shared/ZrCharts";
import { useExecutiveAnalyticsData } from "@/hooks/useExecutiveAnalyticsData";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { useAlertsEngine } from "@/hooks/useAlertsEngine";
import { formatPercent } from "@/lib/formatters";

export function MonthlySummaryReport() {
  const navigate = useNavigate();
  const analyticsData = useExecutiveAnalyticsData();
  const deliveryData = useProjectAndDeliveryData();
  const alertsData = useAlertsEngine();

  const isLoading = analyticsData.isLoading || deliveryData.isLoading;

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

  const { summary, individualUtilization } = analyticsData;
  const { deliveryMetrics, portfolioItems } = deliveryData;

  const utilPct = Math.round(summary.companyUtilization);
  const logsPct = Math.round(summary.logComplianceRate);
  const deliveryPct = Math.round(deliveryMetrics.onTimeDeliveryRate);
  const attPct = Math.round(summary.attendanceRateToday);
  const openAlertsCount = alertsData.summary.totalActive;

  return (
    <div>
      {/* 4-Column KPI Grid — Exact HTML reportPage() Monthly Summary */}
      <div className="zr-grid4">
        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Projects</span>
            <span className="zr-stat-icon orange">
              <Briefcase className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{portfolioItems.length}</div>
          <div className="zr-stat-bottom">
            <span>All engagements</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Workforce</span>
            <span className="zr-stat-icon blue">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{individualUtilization.length}</div>
          <div className="zr-stat-bottom">
            <span>Registered employees</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Compliance</span>
            <span className="zr-stat-icon green">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatPercent(logsPct)}</div>
          <div className="zr-stat-bottom">
            <span>Due daily logs</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Alerts</span>
            <span className="zr-stat-icon red">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{openAlertsCount}</div>
          <div className="zr-stat-bottom">
            <span>Open exceptions</span>
          </div>
        </div>
      </div>

      {/* 2-Column Row — Monthly Performance & Management Summary */}
      <div className="zr-grid2 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Monthly performance</h2>
              <p>Index against target</p>
            </div>
          </div>
          <div className="zr-card-body">
            <ZrBarChart
              labels={["Utilisation", "Logs", "Delivery", "Attendance"]}
              series={[
                {
                  name: "Actual",
                  data: [utilPct, logsPct, deliveryPct, attPct],
                  color: "#ec581f",
                },
                {
                  name: "Target",
                  data: [80, 95, 90, 95],
                  color: "#dddde1",
                },
              ]}
              max={100}
              suffix="%"
              title="Monthly performance"
            />
            <ZrLegend
              items={[
                { name: "Actual", color: "#ec581f" },
                { name: "Target", color: "#dddde1" },
              ]}
            />
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Management summary</h2>
              <p>Exceptions and next steps</p>
            </div>
          </div>
          <div className="px-2 pb-2">
            <button
              type="button"
              className="zr-list-row w-full text-left cursor-pointer"
              onClick={() => navigate("/projects")}
            >
              <span className="zr-ico-box red">
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  {summary.delayedProjectsCount} delivery{" "}
                  {summary.delayedProjectsCount === 1 ? "risk" : "risks"}
                </div>
                <div className="text-[11px] text-[#737579]">
                  Review at-risk projects
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#9a9ca2]" />
            </button>

            <button
              type="button"
              className="zr-list-row w-full text-left cursor-pointer"
              onClick={() => navigate("/logs/all")}
            >
              <span className="zr-ico-box orange">
                <Clock className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  Log compliance
                </div>
                <div className="text-[11px] text-[#737579]">
                  Target 95% · Actual {logsPct}%
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#9a9ca2]" />
            </button>

            <button
              type="button"
              className="zr-list-row w-full text-left cursor-pointer"
              onClick={() => navigate("/analytics")}
            >
              <span className="zr-ico-box green">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  On-time delivery
                </div>
                <div className="text-[11px] text-[#737579]">
                  Target 90% · Actual {deliveryPct}%
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#9a9ca2]" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
