import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, Eye, Layers, Shield } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AuditEventDrawer,
  type AuditEventRecord,
} from "@/components/audit/AuditEventDrawer";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import { settingsApi } from "@/lib/api";
import { exportToCSV } from "@/lib/exportEngine";
import { formatNumber } from "@/lib/formatters";
import { getInitials } from "@/lib/utils";
import "@/styles/zielRedesign.css";

const ACTION_LABELS: Record<string, string> = {
  "user.created": "User Created",
  "user.updated": "User Updated",
  "user.deactivated": "User Deactivated",
  "user.reactivated": "User Reactivated",
  "user.invited": "User Invited",
  "user.task_timer_enabled_changed": "Task Based Logs Mode Updated",
  "client.created": "Client Created",
  "client.updated": "Client Updated",
  "client.archived": "Client Archived",
  "project.created": "Project Created",
  "project.updated": "Project Updated",
  "project.status_changed": "Project Status Changed",
  "project.member_added": "Member Added to Project",
  "project.member_removed": "Member Removed from Project",
  "log.submitted": "Log Submitted",
  "log.bulk_submitted": "Daily Logs Submitted",
  "log.edited": "Log Edited",
  "log.admin_flagged": "Log Flagged",
  "log.locked": "Log Locked",
  "attendance.clocked_in": "Clocked In",
  "attendance.clocked_out": "Clocked Out",
  "attendance.clock_in": "Clocked In",
  "attendance.clock_out": "Clocked Out",
  "attendance.edited": "Attendance Edited",
  "attendance.session_extended": "Session Extended",
  "attendance.entered_closing": "Entered Wrap-Up Window",
  "attendance.closed": "Session Closed",
  "attendance.closed_with_missed_log": "Closed With Missed Log",
  "attendance.break_started": "Break Started",
  "attendance.break_ended": "Break Ended",
  "attendance.admin_terminated": "Session Ended by Admin",
  "attendance.admin_corrected": "Audited Attendance Correction",
  "policy.created": "Working Policy Created",
  "policy.updated": "Working Policy Updated",
  "policy.assigned": "Working Policy Assigned",
  "policy.unassigned": "Working Policy Unassigned",
  "category.created": "Work Category Created",
  "category.updated": "Work Category Updated",
  "category.retired": "Work Category Retired",
  "category.restored": "Work Category Restored",
  "timer.frozen": "Task Timer Frozen",
  "timer.stopped_zero_duration": "Zero-Duration Timer Closed",
  "session.safe_pause_on_signout": "Timer Safely Paused on Sign Out",
  "reconciliation.decided": "Reconciliation Case Reviewed",
  "leave.requested": "Leave Requested",
  "leave.approved": "Leave Approved",
  "leave.rejected": "Leave Rejected",
  "leave.cancelled": "Leave Cancelled",
  "leave.deleted": "Leave Deleted",
  "announcement.created": "Announcement Created",
  "announcement.updated": "Announcement Updated",
  "announcement.deleted": "Announcement Deleted",
  "settings.updated": "Settings Updated",
  "session.login": "User Logged In",
  "session.logout": "User Logged Out",
  "impersonation.started": "Impersonation Started",
  "impersonation.ended": "Impersonation Ended",
  "user.oversight_on": "Marked as Oversight",
  "user.oversight_off": "Removed from Oversight",
  "wfh.approved": "Work From Home Approved",
  "wfh.rejected": "Work From Home Rejected",
  "wfh.deleted": "Work From Home Deleted",
};

function deriveCategory(action: string, targetEntity: string): string {
  const prefix = (action || "").split(".")[0].toLowerCase();
  const map: Record<string, string> = {
    user: "Users",
    session: "Security",
    impersonation: "Security",
    attendance: "Attendance",
    wfh: "Attendance",
    log: "Work Logs",
    leave: "Leave",
    late: "Attendance",
    project: "Projects",
    task: "Tasks",
    client: "Clients",
    announcement: "Announcements",
    settings: "Settings",
    department: "Settings",
    policy: "Policies",
    category: "Categories",
    timer: "Timers",
    reconciliation: "Reconciliation",
    exception: "Reconciliation",
  };
  if (map[prefix]) return map[prefix];
  if (targetEntity) {
    return targetEntity
      .replace(/_/g, " ")
      .replace(/\b\w/g, (l) => l.toUpperCase());
  }
  return "System";
}

const CANONICAL_AUDIT_CATEGORIES = [
  "Announcements",
  "Attendance",
  "Categories",
  "Clients",
  "Leave",
  "Policies",
  "Projects",
  "Reconciliation",
  "Security",
  "Settings",
  "System",
  "Tasks",
  "Timers",
  "Users",
  "Work Logs",
];

function formatAuditDateTime12h(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const d = new Date(ms);
  try {
    const datePart = new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(d);
    const timePart = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    }).format(d);
    return `${datePart} · ${timePart}`;
  } catch {
    return d.toLocaleString("en-US");
  }
}

function formatMetadata(
  metadata: any,
  userMap?: Record<string, string>
): string {
  if (!metadata) return "—";
  if (typeof metadata === "string") return metadata;
  const resolveValue = (val: any) => {
    if (typeof val === "string" && userMap && userMap[val]) return userMap[val];
    return typeof val === "object" ? JSON.stringify(val) : String(val);
  };
  if (Array.isArray(metadata)) return metadata.map(resolveValue).join(", ");
  if (typeof metadata === "object") {
    return Object.entries(metadata)
      .map(([key, value]) => {
        const formattedKey = key
          .replace(/_/g, " ")
          .replace(/\b\w/g, (l) => l.toUpperCase());
        return `${formattedKey}: ${resolveValue(value)}`;
      })
      .join(" | ");
  }
  return JSON.stringify(metadata);
}

export default function AuditLogPage() {
  const { t } = useTranslation(["communication", "common"]);
  const { isSSA } = useAuth();
  const { timezone: policyTz } = useWorkSettings();
  const displayTz = policyTz || "Asia/Karachi";
  const [selectedTenantId, setSelectedTenantId] = useState("all");
  const [activeEvent, setActiveEvent] = useState<AuditEventRecord | null>(null);

  const getActionLabel = (action: string) =>
    t(`communication:audit.actions.${action}`, {
      defaultValue:
        ACTION_LABELS[action] ||
        action.replace(/[._]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()),
    });

  const { data: auditData, isLoading } = useQuery({
    queryKey: ["audit-logs-redesign", selectedTenantId],
    queryFn: async () =>
      settingsApi.getAuditLogs({
        tenantId: isSSA && selectedTenantId !== "all" ? selectedTenantId : undefined,
        limit: 500,
      }),
  });

  const tenantsList = auditData?.tenants ?? [];
  const userNamesMap = auditData?.userNamesMap ?? {};
  const logs = auditData?.logs ?? [];

  const rows = useMemo<AuditEventRecord[]>(() => {
    return logs.map((l: any) => {
      const actorName = l.users?.full_name || "System";
      const actorRole = l.users?.designation || l.users?.role || "System";
      const actionLabel = getActionLabel(l.action || "");
      const category = deriveCategory(l.action || "", l.target_entity || "");
      const resolvedTarget =
        (l.target_id && userNamesMap[l.target_id]) ||
        (l.target_entity
          ? `${l.target_entity.replace(/_/g, " ")}${
              l.target_id ? ` · ${String(l.target_id).slice(0, 8)}` : ""
            }`
          : "Workspace");
      const isFailed =
        String(l.action || "").toLowerCase().includes("failed") ||
        String(l.metadata?.result || "").toLowerCase() === "failed";

      return {
        id: l.id,
        shortId: `AUD-${String(l.id).replace(/-/g, "").slice(0, 6).toUpperCase()}`,
        timeLabel: formatAuditDateTime12h(l.created_at, displayTz),
        timeZone: displayTz,
        actorName,
        actorRole,
        actionLabel,
        actionRaw: l.action || "",
        targetLabel: resolvedTarget,
        category,
        result: isFailed ? "Failed" : "Success",
        command: l.command || null,
        reason: l.reason || null,
        beforeState: l.before_state || null,
        afterState: l.after_state || null,
        metadataSummary: formatMetadata(l.metadata, userNamesMap),
        rawMetadata: l.metadata,
      };
    });
  }, [logs, userNamesMap, displayTz]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set([...CANONICAL_AUDIT_CATEGORIES, ...rows.map((r) => r.category)])
      ).sort(),
    [rows]
  );

  const successCount = rows.filter((r) => r.result === "Success").length;

  const columns = useMemo<ZrDataTableColumn<AuditEventRecord>[]>(
    () => [
      {
        key: "timeLabel",
        label: "Date & time",
        sortable: true,
        sortValue: (r) => r.timeLabel,
        exportValue: (r) => r.timeLabel,
        render: (r) => (
          <span className="tabular-nums whitespace-nowrap text-[11.5px]">
            {r.timeLabel}
          </span>
        ),
      },
      {
        key: "actorName",
        label: "Actor",
        sortable: true,
        sortValue: (r) => r.actorName,
        exportValue: (r) => r.actorName,
        render: (r) => (
          <div className="flex items-center gap-2">
            <span className="zr-avatar" style={{ width: 26, height: 26, minWidth: 26, fontSize: 10 }}>
              {getInitials(r.actorName)}
            </span>
            <span className="font-medium text-[#222225] whitespace-nowrap">
              {r.actorName}
            </span>
          </div>
        ),
      },
      {
        key: "actionLabel",
        label: "Event",
        sortable: true,
        sortValue: (r) => r.actionLabel,
        exportValue: (r) => r.actionLabel,
        render: (r) => (
          <span className="font-medium text-[#222225]">{r.actionLabel}</span>
        ),
      },
      {
        key: "targetLabel",
        label: "Target",
        sortable: true,
        sortValue: (r) => r.targetLabel,
        exportValue: (r) => r.targetLabel,
        render: (r) => (
          <span className="text-[#5c5f66] truncate block max-w-[200px]">
            {r.targetLabel}
          </span>
        ),
      },
      {
        key: "category",
        label: "Category",
        sortable: true,
        sortValue: (r) => r.category,
        exportValue: (r) => r.category,
        render: (r) => <span className="zr-pill">{r.category}</span>,
      },
      {
        key: "result",
        label: "Result",
        sortable: true,
        sortValue: (r) => r.result,
        exportValue: (r) => r.result,
        render: (r) => (
          <span className={`zr-pill ${r.result === "Success" ? "green" : "red"}`}>
            {r.result}
          </span>
        ),
      },
      {
        key: "actions",
        label: "",
        sortable: false,
        render: (r) => (
          <div
            className="flex justify-end"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="zr-icon-btn border-transparent hover:border-[#dedee1]"
              title="View event"
              aria-label="View audit event"
              onClick={() => setActiveEvent(r)}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          </div>
        ),
      },
    ],
    []
  );

  const tableFilters = useMemo<ZrDataTableFilter<AuditEventRecord>[]>(
    () => [
      {
        key: "category",
        label: "Categories",
        allLabel: "All categories",
        options: categories,
        getValue: (r) => r.category,
      },
    ],
    [categories]
  );

  const handleExportLog = () => {
    if (!rows.length) {
      toast.info("No audit records to export.");
      return;
    }
    exportToCSV(
      rows.map((r) => ({
        "Date & time (PKT)": r.timeLabel,
        Actor: r.actorName,
        Event: r.actionLabel,
        Target: r.targetLabel,
        Category: r.category,
        Result: r.result,
        Details: r.metadataSummary,
      })),
      "Ziel_One_Audit_Log.csv"
    );
    toast.success("Audit log exported to CSV.");
  };

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML auditPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Audit Log</h1>
          <p>Review administrative events and activity history.</p>
        </div>

        <div className="zr-head-actions">
          {isSSA && tenantsList.length > 0 && (
            <select
              aria-label="Filter by tenant"
              className="zr-select"
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
            >
              <option value="all">All tenants</option>
              {tenantsList.map((tenant: any) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </option>
              ))}
            </select>
          )}

          <button type="button" className="zr-btn" onClick={handleExportLog}>
            <Download className="h-3.5 w-3.5" />
            Export log
          </button>
        </div>
      </div>

      {/* 2. 3-Column KPI Strip */}
      <div className="zr-grid3">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Events</span>
            <span className="zr-stat-icon blue">
              <Shield className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(rows.length)}</div>
          <div className="zr-stat-bottom">
            <span>Recorded event history</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Successful events</span>
            <span className="zr-stat-icon green">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(successCount)}</div>
          <div className="zr-stat-bottom">
            <span>Recorded activity</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Categories</span>
            <span className="zr-stat-icon orange">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(categories.length)}</div>
          <div className="zr-stat-bottom">
            <span>Event types</span>
          </div>
        </div>
      </div>

      {/* 3. Audit Log Table */}
      <div className="zr-section-gap">
        {isLoading ? (
          <Skeleton className="h-[360px] rounded-xl" />
        ) : (
          <ZrDataTable
            rows={rows}
            columns={columns}
            filters={tableFilters}
            searchPlaceholder="Search actor, event or target..."
            searchPredicate={(r, q) =>
              r.actorName.toLowerCase().includes(q) ||
              r.actionLabel.toLowerCase().includes(q) ||
              r.targetLabel.toLowerCase().includes(q) ||
              r.category.toLowerCase().includes(q)
            }
            exportFilename="Ziel_One_Audit_Log.csv"
            onRowClick={(r) => setActiveEvent(r)}
          />
        )}
      </div>

      {/* Audit Event Slide-over Drawer */}
      <AuditEventDrawer
        event={activeEvent}
        onClose={() => setActiveEvent(null)}
      />
    </div>
  );
}
