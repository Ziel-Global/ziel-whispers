import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { leavesApi } from "@/lib/api/leaves";
import { settingsApi } from "@/lib/api/settings";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, subMonths } from "date-fns";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { getLeaveTypeName, getCurrentLeaveYear, getLeaveYearRange } from "@/lib/utils";
import { reviewLeaveRequest, deleteLeaveRequest } from "@/lib/leaveActions";
import { getTenantWorkingDayMinutes, convertHourlyLeaveToDays } from "@/lib/hourlyLeave";
import { fetchLateDeductionDays } from "@/lib/lateDeductions";

export const LEAVE_CATEGORIES = ["Sick Leave", "Casual Leave", "Hourly Leave", "Others"];

export function useLeaveAdminData() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("all");
  const [actionModal, setActionModal] = useState<{ type: "approve" | "reject"; request: any } | null>(null);
  const [adminComment, setAdminComment] = useState("");
  const [processing, setProcessing] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [wfhDeleteId, setWfhDeleteId] = useState<string | null>(null);
  const [wfhDeleting, setWfhDeleting] = useState(false);
  const [selectedLeaveIds, setSelectedLeaveIds] = useState<Set<string>>(new Set());
  const [bulkDeleteLeaveOpen, setBulkDeleteLeaveOpen] = useState(false);
  const [selectedWfhIds, setSelectedWfhIds] = useState<Set<string>>(new Set());
  const [bulkDeleteWfhOpen, setBulkDeleteWfhOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(new Date());
  const [wfhStatusFilter, setWfhStatusFilter] = useState("all");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("all");
  const [submittedDate, setSubmittedDate] = useState("");
  const [selectedYear, setSelectedYear] = useState<number>(getCurrentLeaveYear().startYear);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<string | null>(null);
  const [showBalanceDialog, setShowBalanceDialog] = useState(false);
  const [namesModal, setNamesModal] = useState<{ date: string; leaves: any[] } | null>(null);

  // Annual leave entitlement setting
  const [annualEntitlement, setAnnualEntitlement] = useState("12");
  const [savingEntitlement, setSavingEntitlement] = useState(false);

  // Bulk remote access
  const [bulkRemoteFrom, setBulkRemoteFrom] = useState("");
  const [bulkRemoteTo, setBulkRemoteTo] = useState("");
  const [bulkRemoteSubmitting, setBulkRemoteSubmitting] = useState(false);
  const [showBulkEnableConfirm, setShowBulkEnableConfirm] = useState(false);
  const [showBulkDisableConfirm, setShowBulkDisableConfirm] = useState(false);

  // 1. Fetch system settings
  const { data: settings } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const res = await settingsApi.getSystemSettings();
      return res.settings;
    },
  });

  useEffect(() => {
    if (settings?.annual_leave_entitlement) {
      setAnnualEntitlement(settings.annual_leave_entitlement);
    }
  }, [settings]);

  const handleSaveEntitlement = async () => {
    setSavingEntitlement(true);
    try {
      await leavesApi.updateEntitlement(annualEntitlement);
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      toast.success("Annual leave entitlement updated");
    } catch (err: any) { toast.error(err.message); }
    finally { setSavingEntitlement(false); }
  };

  const handleBulkEnable = async () => {
    if (!bulkRemoteFrom) { toast.error("Please select From date"); return; }
    const to = bulkRemoteTo || bulkRemoteFrom;
    setBulkRemoteSubmitting(true);
    try {
      await leavesApi.bulkEnableRemote(bulkRemoteFrom, to);
      toast.success("Remote access enabled for all non-admin users");
      setShowBulkEnableConfirm(false);
      queryClient.invalidateQueries({ queryKey: ["admin-all-employees"] });
      queryClient.invalidateQueries({ queryKey: ["admin-leave-requests"] });
    } catch (err: any) { toast.error(err.message); }
    finally { setBulkRemoteSubmitting(false); }
  };

  const handleBulkDisable = async () => {
    setBulkRemoteSubmitting(true);
    try {
      await leavesApi.bulkDisableRemote();
      toast.success("Bulk remote access disabled for all non-admin users");
      setShowBulkDisableConfirm(false);
      queryClient.invalidateQueries({ queryKey: ["admin-all-employees"] });
      queryClient.invalidateQueries({ queryKey: ["admin-leave-requests"] });
    } catch (err: any) { toast.error(err.message); }
    finally { setBulkRemoteSubmitting(false); }
  };

  // 2-5. Aggregated Admin Leave Overview (leave requests, WFH requests, leave types, active employees, approved in year)
  const selectedYearRange = useMemo(() => getLeaveYearRange(selectedYear), [selectedYear]);
  const { data: adminOverview } = useQuery({
    queryKey: ["admin-leave-requests", selectedYear],
    queryFn: async () => leavesApi.getAdminOverview(selectedYearRange.start, selectedYearRange.end),
  });

  const requests = adminOverview?.requests ?? [];
  const wfhRequests = adminOverview?.wfhRequests ?? [];
  const leaveTypes = adminOverview?.leaveTypes ?? [];
  const allEmployees = adminOverview?.allEmployees ?? [];

  const filtered = useMemo(() => {
    const yearRange = getLeaveYearRange(selectedYear);
    return requests.filter((r: any) => {
      const matchStatus = statusFilter === "all" || r.status === statusFilter;
      const matchYear = r.start_date >= yearRange.start && r.start_date <= yearRange.end;
      const typeName = getLeaveTypeName(r);
      const matchLeaveType = leaveTypeFilter === "all" || typeName.startsWith(leaveTypeFilter);
      const matchSubmitted = !submittedDate || (r.created_at && r.created_at.startsWith(submittedDate));
      return matchStatus && matchYear && matchLeaveType && matchSubmitted;
    });
  }, [requests, statusFilter, selectedYear, leaveTypeFilter, submittedDate]);

  const tenantWorkingDayMinutes = useMemo(
    () => getTenantWorkingDayMinutes(settings?.default_shift_start, settings?.default_shift_end),
    [settings?.default_shift_start, settings?.default_shift_end]
  );

  // 6. Late deduction days for selected year
  const { data: lateDaysByUser = {} as Record<string, number> } = useQuery({
    queryKey: ["admin-employee-usage", selectedYear],
    queryFn: () => fetchLateDeductionDays(selectedYear),
  });

  const employeeUsage = useMemo(() => {
    const approved = adminOverview?.approvedInYear ?? [];
    const usage: Record<string, { used: number; total: number; halfDayHours?: number }> = {};
    const ent = Number(annualEntitlement) || 12;
    approved.forEach((r: any) => {
      if (!usage[r.user_id]) usage[r.user_id] = { used: 0, total: ent, halfDayHours: 0 };
      usage[r.user_id].used += r.days_count;
      usage[r.user_id].halfDayHours = (usage[r.user_id].halfDayHours || 0) + Number(r.hours || 0);
    });
    for (const id of Object.keys(usage)) {
      usage[id].used += convertHourlyLeaveToDays(usage[id].halfDayHours || 0, tenantWorkingDayMinutes).days;
      delete usage[id].halfDayHours;
    }
    for (const [id, days] of Object.entries(lateDaysByUser)) {
      if (!usage[id]) usage[id] = { used: 0, total: ent };
      usage[id].used += days;
    }
    return usage as Record<string, { used: number; total: number }>;
  }, [adminOverview?.approvedInYear, annualEntitlement, tenantWorkingDayMinutes, lateDaysByUser]);

  const today = getPKTDateString();
  const currentMonth = today.substring(0, 7);

  const summaryStats = useMemo(() => {
    const employeesOnLeaveToday = new Set(
      requests.filter((r: any) =>
        r.status === "approved" && r.start_date <= today && r.end_date >= today
      ).map((r: any) => r.user_id)
    ).size;

    const leavesThisMonth = requests.filter((r: any) =>
      r.status === "approved" && r.start_date.startsWith(currentMonth)
    ).length;

    const entitlementVal = Number(annualEntitlement) || 12;
    const employeesAtLimit = Object.values(employeeUsage).filter(
      (u: any) => u.used >= entitlementVal
    ).length;

    return { employeesOnLeaveToday, leavesThisMonth, employeesAtLimit };
  }, [requests, today, currentMonth, employeeUsage, annualEntitlement]);

  const groupedByUser = useMemo(() => {
    const userMap = new Map<string, any[]>();
    filtered.forEach((r: any) => {
      const uid = r.user_id;
      if (!userMap.has(uid)) userMap.set(uid, []);
      userMap.get(uid)!.push(r);
    });

    for (const [, reqs] of userMap) {
      reqs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    return Array.from(userMap.entries())
      .map(([userId, reqs]) => ({
        userId,
        user: reqs[0]?.users || null,
        requests: reqs,
        latest: reqs[0],
        usedDays: employeeUsage[userId]?.used || 0,
        totalDays: employeeUsage[userId]?.total || Number(annualEntitlement) || 12,
        isOversight: reqs[0]?.users?.is_oversight === true,
      }))
      .sort((a, b) => new Date(b.latest.created_at).getTime() - new Date(a.latest.created_at).getTime());
  }, [filtered, employeeUsage, annualEntitlement]);

  const employeeBalanceData = useMemo(() => {
    const entitlementVal = Number(annualEntitlement) || 12;
    return allEmployees
      .map((emp: any) => {
        const usage = employeeUsage[emp.id];
        const used = usage?.used || 0;
        const total = usage?.total || entitlementVal;
        const remaining = Math.max(0, total - used);
        return { id: emp.id, name: emp.full_name, remaining, used, total };
      })
      .sort((a, b) => a.remaining - b.remaining);
  }, [allEmployees, employeeUsage, annualEntitlement]);

  const expandedEmployeeRequests = useMemo(() => {
    if (!expandedEmployeeId) return [];
    const yearRange = getLeaveYearRange(selectedYear);
    return requests
      .filter((r: any) =>
        r.user_id === expandedEmployeeId &&
        r.start_date >= yearRange.start &&
        r.start_date <= yearRange.end
      )
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [expandedEmployeeId, requests, selectedYear]);

  const wfhFiltered = useMemo(() => {
    if (wfhStatusFilter === "all") return wfhRequests;
    return wfhRequests.filter((r: any) => r.status === wfhStatusFilter);
  }, [wfhRequests, wfhStatusFilter]);

  const handleWfhAction = async (id: string, type: "approve" | "reject", userId: string): Promise<boolean> => {
    try {
      await leavesApi.reviewWfhRequest(id, {
        action: type,
        user_id: userId,
        reviewer_name: profile?.full_name || "HR/Admin",
        app_url: window.location.origin,
      });

      toast.success(`Work From Home request ${type}d`);
      await queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["admin-wfh-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" });
      return true;
    } catch (err: any) {
      toast.error(err.message);
      return false;
    }
  };

  /** True when the decision was saved. */
  const handleAction = async (modal = actionModal, translationsPayload?: any): Promise<boolean> => {
    if (!modal) return false;
    const { type, request } = modal;
    if (type === "reject" && !adminComment.trim()) { toast.error("Rejection reason is required"); return false; }

    setProcessing(true);
    try {
      await reviewLeaveRequest({
        requestId: request.id,
        action: type,
        adminComment,
        translations: translationsPayload,
      });

      toast.success(`Leave request ${type}d`);
      setActionModal(null);
      setAdminComment("");
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" }),
        queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-pending-leaves"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] }),
        queryClient.invalidateQueries({ queryKey: ["my-half-day-hours"] }),
      ]);
      return true;
    } catch (err: any) { toast.error(err.message); return false; }
    finally { setProcessing(false); }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteLeaveRequest(deleteId);
      toast.success("Leave request deleted");
      setDeleteId(null);
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" }),
        queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-pending-leaves"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] }),
        queryClient.invalidateQueries({ queryKey: ["my-half-day-hours"] }),
      ]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleWfhDelete = async () => {
    if (!wfhDeleteId) return;
    setWfhDeleting(true);
    try {
      await leavesApi.deleteWfhRequest(wfhDeleteId);
      toast.success("Remote work request deleted");
      setWfhDeleteId(null);
      await queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["admin-wfh-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" });
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setWfhDeleting(false);
    }
  };

  const handleBulkDeleteLeave = async () => {
    const ids = Array.from(selectedLeaveIds);
    if (!ids.length) return;
    setDeleting(true);
    try {
      for (const id of ids) {
        await deleteLeaveRequest(id);
      }
      toast.success(`${ids.length} leave request${ids.length > 1 ? "s" : ""} deleted`);
      setSelectedLeaveIds(new Set());
      setBulkDeleteLeaveOpen(false);
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" }),
        queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-pending-leaves"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
      ]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDeleteWfh = async () => {
    const ids = Array.from(selectedWfhIds);
    if (!ids.length) return;
    setWfhDeleting(true);
    try {
      await leavesApi.bulkDeleteWfhRequests(ids);
      toast.success(`${ids.length} remote work request${ids.length > 1 ? "s" : ""} deleted`);
      setSelectedWfhIds(new Set());
      setBulkDeleteWfhOpen(false);
      await queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["admin-wfh-requests"], type: "all" });
      await queryClient.refetchQueries({ queryKey: ["pending-leave-count"], type: "all" });
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setWfhDeleting(false);
    }
  };

  const monthStart = startOfMonth(calMonth);
  const monthEnd = endOfMonth(calMonth);
  const calDays = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const approvedRequests = requests.filter((r: any) => r.status === "approved");

  const getLeavesForDay = (d: Date) => {
    const ds = format(d, "yyyy-MM-dd");
    return approvedRequests.filter((r: any) => r.start_date <= ds && r.end_date >= ds);
  };

  return {
    user,
    profile,
    statusFilter,
    setStatusFilter,
    actionModal,
    setActionModal,
    adminComment,
    setAdminComment,
    processing,
    deleteId,
    setDeleteId,
    deleting,
    wfhDeleteId,
    setWfhDeleteId,
    wfhDeleting,
    selectedLeaveIds,
    setSelectedLeaveIds,
    bulkDeleteLeaveOpen,
    setBulkDeleteLeaveOpen,
    selectedWfhIds,
    setSelectedWfhIds,
    bulkDeleteWfhOpen,
    setBulkDeleteWfhOpen,
    calMonth,
    setCalMonth,
    wfhStatusFilter,
    setWfhStatusFilter,
    leaveTypeFilter,
    setLeaveTypeFilter,
    submittedDate,
    setSubmittedDate,
    selectedYear,
    setSelectedYear,
    expandedId,
    setExpandedId,
    expandedEmployeeId,
    setExpandedEmployeeId,
    showBalanceDialog,
    setShowBalanceDialog,
    namesModal,
    setNamesModal,
    annualEntitlement,
    setAnnualEntitlement,
    savingEntitlement,
    bulkRemoteFrom,
    setBulkRemoteFrom,
    bulkRemoteTo,
    setBulkRemoteTo,
    bulkRemoteSubmitting,
    showBulkEnableConfirm,
    setShowBulkEnableConfirm,
    showBulkDisableConfirm,
    setShowBulkDisableConfirm,
    requests,
    filtered,
    wfhRequests,
    wfhFiltered,
    leaveTypes,
    allEmployees,
    employeeUsage,
    today,
    summaryStats,
    groupedByUser,
    employeeBalanceData,
    expandedEmployeeRequests,
    handleSaveEntitlement,
    handleBulkEnable,
    handleBulkDisable,
    handleWfhAction,
    handleAction,
    handleDelete,
    handleWfhDelete,
    handleBulkDeleteLeave,
    handleBulkDeleteWfh,
    calDays,
    getLeavesForDay,
    subMonths,
    addMonths,
  };
}
