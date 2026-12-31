import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { analyticsApi } from "@/lib/api/analytics";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatTimeInZone12h,
} from "@/components/employee/attendance/attendanceFormatting";

export function OpsMonitoringTab() {
  const navigate = useNavigate();
  const { timezone: policyTz } = useWorkSettings();
  const tz = policyTz || "Asia/Karachi";

  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["ops-monitoring-summary"],
    queryFn: () => analyticsApi.getOpsMonitoringSummary(),
    refetchInterval: 30_000,
  });

  const m = data?.monitoring;

  return (
    <div className="space-y-4">
      {isLoading ? (
        <div className="zr-card p-10 flex items-center justify-center gap-2 text-xs text-[#737579]">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking operational health…
        </div>
      ) : error || !m ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
          Failed to load operational monitoring summary.
        </div>
      ) : (
        <>
          {/* Overall Status Banner */}
          <div
            className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
              m.healthy
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {m.healthy ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="text-sm font-semibold">
                  {m.healthy ? "All operational checks healthy" : "Operational items require attention"}
                </div>
                <div className="text-xs opacity-85 mt-0.5">
                  Last checked at {formatTimeInZone12h(m.server_now, tz)} ({tz}) · Auto-refreshes every 30s
                </div>
              </div>
            </div>
            <button
              type="button"
              className="zr-btn"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {/* Health Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="zr-card p-3.5">
              <div className="text-[11px] text-[#737579] flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Overdue Cutoffs (&gt;2m)
              </div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  m.overdue_cutoffs_count > 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {m.overdue_cutoffs_count}
              </div>
            </div>

            <div className="zr-card p-3.5">
              <div className="text-[11px] text-[#737579]">Overdue Wrap-Up (&gt;2m)</div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  m.overdue_closing_count > 0 ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                {m.overdue_closing_count}
              </div>
            </div>

            <div className="zr-card p-3.5">
              <div className="text-[11px] text-[#737579] flex items-center gap-1">
                <Send className="h-3.5 w-3.5" /> Failed Outbox
              </div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  m.failed_outbox_count > 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {m.failed_outbox_count}
              </div>
              <div className="text-[10.5px] text-[#737579]">Pending queue: {m.pending_outbox_count}</div>
            </div>

            <div className="zr-card p-3.5">
              <div className="text-[11px] text-[#737579] flex items-center gap-1">
                <ShieldAlert className="h-3.5 w-3.5" /> Unassigned Exceptions
              </div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  m.unassigned_exceptions_count > 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {m.unassigned_exceptions_count}
              </div>
            </div>

            <div className="zr-card p-3.5">
              <div className="text-[11px] text-[#737579] flex items-center gap-1">
                <Settings className="h-3.5 w-3.5" /> Policy Conflicts
              </div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  m.policy_conflict_departments.length > 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {m.policy_conflict_departments.length}
              </div>
            </div>
          </div>

          {/* Overdue Cutoffs Detail */}
          <div className="zr-card p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#222225]">
                Overdue Active Session Cutoffs (&gt; 2 min)
              </h3>
              <button type="button" className="zr-btn" onClick={() => navigate("/attendance")}>
                Open Attendance
              </button>
            </div>
            {m.overdue_cutoffs.length === 0 ? (
              <p className="text-xs text-[#737579]">No overdue active session cutoffs detected.</p>
            ) : (
              <div className="divide-y divide-[#efeeec] rounded-lg border border-[#e9e8e5] overflow-hidden text-xs">
                {m.overdue_cutoffs.map((o) => (
                  <div key={o.attendance_id} className="px-3 py-2 flex items-center justify-between gap-2 bg-white">
                    <div>
                      <div className="font-semibold text-[#222225]">{o.full_name}</div>
                      <div className="text-[11px] text-[#737579] tabular-nums">
                        Cutoff was {formatDateTimeInZone12h(o.cutoff_at, tz)}
                      </div>
                    </div>
                    <span className="zr-pill red">
                      Overdue {formatCompactDuration(o.overdue_seconds)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Policy Conflicts & Failed Outbox */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="zr-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#222225]">
                  Department Policy Conflicts
                </h3>
                <button type="button" className="zr-btn" onClick={() => navigate("/settings")}>
                  Manage Policies
                </button>
              </div>
              {m.policy_conflict_departments.length === 0 ? (
                <p className="text-xs text-[#737579]">No conflicting department policy assignments.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {m.policy_conflict_departments.map((d) => (
                    <span key={d} className="zr-pill red">{d}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="zr-card p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#222225]">
                Recent Failed Outbox Events ({m.recent_failed_outbox.length})
              </h3>
              {m.recent_failed_outbox.length === 0 ? (
                <p className="text-xs text-[#737579]">No failed outbox events.</p>
              ) : (
                <div className="divide-y divide-[#efeeec] rounded-lg border border-[#e9e8e5] overflow-hidden text-xs">
                  {m.recent_failed_outbox.map((ev) => (
                    <div key={ev.id} className="px-3 py-2 bg-white space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#222225]">{ev.event_type}</span>
                        <span className="text-[10.5px] text-[#737579] tabular-nums">
                          {ev.attempts} attempt{ev.attempts === 1 ? "" : "s"} · {formatDateTimeInZone12h(ev.created_at, tz)}
                        </span>
                      </div>
                      {ev.last_error && (
                        <div className="text-[11px] text-red-700 truncate">{ev.last_error}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
