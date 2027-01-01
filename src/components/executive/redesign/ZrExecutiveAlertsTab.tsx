import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, Eye, Flag } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAlertsEngine } from "@/hooks/useAlertsEngine";

export function ZrExecutiveAlertsTab() {
  const navigate = useNavigate();
  const { alerts, summary, isLoading, snoozeAlert } = useAlertsEngine();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="zr-grid3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[106px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-[260px] rounded-xl" />
      </div>
    );
  }

  const activeAlerts = alerts.filter((a) => !a.isSnoozed);

  return (
    <div>
      {/* 3-Column KPI Grid */}
      <div className="zr-grid3">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">High severity</span>
            <span className="zr-stat-icon red">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{summary.critical}</div>
          <div className="zr-stat-bottom">
            <span>Delivery risk</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Medium severity</span>
            <span className="zr-stat-icon orange">
              <Flag className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{summary.warning}</div>
          <div className="zr-stat-bottom">
            <span>Needs review</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Snoozed</span>
            <span className="zr-stat-icon green">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{summary.snoozed}</div>
          <div className="zr-stat-bottom">
            <span>Acknowledged this period</span>
          </div>
        </div>
      </div>

      {/* Active Exceptions Card */}
      <section className="zr-card zr-section-gap">
        <div className="zr-card-head">
          <div>
            <h2>Active exceptions</h2>
            <p>Prioritised by operational impact</p>
          </div>
        </div>

        <div className="px-2 py-1">
          {activeAlerts.length > 0 ? (
            activeAlerts.map((alert) => {
              const isHigh = alert.severity === "critical";
              return (
                <div key={alert.id} className="zr-list-row">
                  <div className={`zr-ico-box ${isHigh ? "red" : "orange"}`}>
                    <AlertTriangle className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold text-[#222225] truncate">
                      {alert.title}
                    </div>
                    <div className="text-[11px] text-[#737579] truncate">
                      {alert.category} · {alert.description}
                    </div>
                  </div>
                  <span className={`zr-pill ${isHigh ? "red" : "amber"}`}>
                    {isHigh ? "High" : "Medium"}
                  </span>
                  <button
                    type="button"
                    className="zr-btn sm"
                    onClick={() => navigate(alert.actionHref || "/analytics/department")}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Review
                  </button>
                  <button
                    type="button"
                    className="zr-btn sm ghost"
                    title="Snooze alert"
                    aria-label="Snooze alert"
                    onClick={() => snoozeAlert(alert.id, 1)}
                  >
                    <Clock className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          ) : (
            <div className="py-10 text-center text-xs text-[#737579]">
              No active exceptions right now.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
