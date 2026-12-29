import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api/analytics";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { formatHours, formatNumber } from "@/lib/formatters";
import { initialsFromName } from "./legacyReportHelpers";

interface LeaveReportRow {
  id: string;
  employee: string;
  department: string;
  type: string;
  from: string;
  to: string;
  days: number;
  hours: number | null;
  status: "Approved" | "Pending" | "Rejected" | "Cancelled";
}

function normalizeStatus(raw: string | null | undefined): LeaveReportRow["status"] {
  const s = String(raw || "").toLowerCase();
  if (s === "approved") return "Approved";
  if (s === "rejected") return "Rejected";
  if (s === "cancelled" || s === "canceled") return "Cancelled";
  return "Pending";
}

function getLeaveStatusTone(status: LeaveReportRow["status"]): string {
  switch (status) {
    case "Approved":
      return "green";
    case "Pending":
      return "amber";
    case "Rejected":
      return "red";
    default:
      return "";
  }
}

export function LeaveReport() {
  const { resolvedRange } = useAnalyticsFilters();
  const { startDate, endDate } = resolvedRange;

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ["zr-leave-report", startDate, endDate],
    queryFn: async () => {
      const res = await analyticsApi.getLeaveReport(startDate, endDate);
      return res.requests || [];
    },
  });

  const rows = useMemo<LeaveReportRow[]>(() => {
    return (requests as any[]).map((r) => ({
      id: r.id,
      employee: r.users?.full_name || "Unknown",
      department: r.users?.department || "General",
      type: r.leave_types?.name || "Leave",
      from: r.start_date || "—",
      to: r.end_date || "—",
      days: Number(r.days_count || 0),
      hours: r.hours ? Number(r.hours) : null,
      status: normalizeStatus(r.status),
    }));
  }, [requests]);

  const columns: ZrDataTableColumn<LeaveReportRow>[] = [
    {
      key: "employee",
      label: "Employee",
      sortable: true,
      sortValue: (r) => r.employee,
      exportValue: (r) => r.employee,
      render: (r) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="zr-avatar sm">{initialsFromName(r.employee)}</span>
          <div className="min-w-0">
            <div className="zr-main-cell truncate">{r.employee}</div>
            <div className="zr-cell-sub truncate">{r.department}</div>
          </div>
        </div>
      ),
    },
    {
      key: "type",
      label: "Type",
      sortable: true,
      sortValue: (r) => r.type,
      exportValue: (r) => r.type,
      render: (r) => <span>{r.type}</span>,
    },
    {
      key: "from",
      label: "From",
      sortable: true,
      sortValue: (r) => r.from,
      exportValue: (r) => r.from,
      render: (r) => <span className="tabular-nums">{r.from}</span>,
    },
    {
      key: "to",
      label: "To",
      sortable: true,
      sortValue: (r) => r.to,
      exportValue: (r) => r.to,
      render: (r) => <span className="tabular-nums">{r.to}</span>,
    },
    {
      key: "days",
      label: "Days",
      sortable: true,
      sortValue: (r) => (r.hours ? r.hours / 8 : r.days),
      exportValue: (r) =>
        r.hours ? formatHours(r.hours) : formatNumber(r.days),
      render: (r) => (
        <span className="tabular-nums font-medium text-[#222225]">
          {r.hours ? formatHours(r.hours) : formatNumber(r.days)}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (r) => r.status,
      exportValue: (r) => r.status,
      render: (r) => (
        <span className={`zr-pill ${getLeaveStatusTone(r.status)}`}>
          <span className="zr-pill-dot" />
          {r.status}
        </span>
      ),
    },
  ];

  const filters: ZrDataTableFilter<LeaveReportRow>[] = [
    {
      key: "status",
      label: "Status",
      allLabel: "All statuses",
      options: ["Approved", "Pending", "Rejected"],
      getValue: (r) => r.status,
    },
  ];

  if (isLoading) {
    return <Skeleton className="h-[400px] rounded-xl" />;
  }

  return (
    <ZrDataTable
      rows={rows}
      columns={columns}
      filters={filters}
      searchPlaceholder="Search leave records..."
      searchPredicate={(r, q) =>
        `${r.employee} ${r.department} ${r.type} ${r.status} ${r.from} ${r.to}`
          .toLowerCase()
          .includes(q)
      }
      exportFilename={`Leave_Report_${startDate}_to_${endDate}.csv`}
      emptyTitle="No leave requests in this period"
      emptySubtitle="No workforce leave records overlap the selected reporting period."
    />
  );
}
