import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, X, Eye } from "lucide-react";
import { format } from "date-fns";
import { useWorkSettings, getPKTDateString, getPKTISOString, formatTime12h } from "@/hooks/useWorkSettings";
import { useServerClock } from "@/hooks/useServerClock";
import { getCurrentLeaveYear, getLeaveYearRange, getLeaveYearOptions, getLeaveTypeName } from "@/lib/utils";
import { createNotification, getLeaveAdminIds } from "@/lib/notification-helpers";
import { deleteLeaveRequest } from "@/lib/leaveActions";
import { QuarterHourTimePicker } from "@/components/leave/QuarterHourTimePicker";
import { LateDeductionCard } from "@/components/leave/LateDeductionCard";
import { fetchLateDeductionDays } from "@/lib/lateDeductions";
import {
  calculateHourlyDuration,
  hasOverlappingLeave,
  addDaysToDateStr,
  getEarliestSelectableLeaveDate,
  getValidHourlyLeaveSlots,
  validateHourlyLeaveSelection,
  formatHourlyLeaveSummary,
  isTimeNextDayInShift,
  isOvernightShift,
  convertHourlyLeaveToDays,
} from "@/lib/hourlyLeave";

const LEAVE_CATEGORIES = [
  { value: "sick", label: "Sick Leave" },
  { value: "casual", label: "Casual Leave" },
  { value: "half_day", label: "Hourly Leave" },
  { value: "other", label: "Others" },
];

export default function MyLeavePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (user?.id) {
      localStorage.setItem(`leave_last_seen_${user.id}`, new Date().toISOString());
      queryClient.invalidateQueries({ queryKey: ["employee-unseen-requests"] });
    }
  }, [user?.id, queryClient]);
  const [applyOpen, setApplyOpen] = useState(false);
  const [leaveCategory, setLeaveCategory] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyYear, setHistoryYear] = useState<number>(getCurrentLeaveYear().startYear);
  const { shiftStart, shiftEnd, workingDays, tenantWorkingDayMinutes } = useWorkSettings();
  const { serverNowMs, pktDateStr: today } = useServerClock();
  const tomorrow = addDaysToDateStr(today, 1);
  const earliestHourlyDate = useMemo(
    () => getEarliestSelectableLeaveDate(serverNowMs, shiftStart, shiftEnd, true),
    [serverNowMs, shiftStart, shiftEnd]
  );
  const [leaveStartTime, setLeaveStartTime] = useState("");
  const [leaveEndTime, setLeaveEndTime] = useState("");
  const computedLeaveHours = useMemo(
    () => calculateHourlyDuration(leaveStartTime, leaveEndTime),
    [leaveStartTime, leaveEndTime]
  );

  // Work From Home state
  const [wfhStartDate, setWfhStartDate] = useState("");
  const [wfhEndDate, setWfhEndDate] = useState("");
  const [wfhReason, setWfhReason] = useState("");
  const [wfhSubmitting, setWfhSubmitting] = useState(false);

  const { data: wfhRequests = [] } = useQuery({
    queryKey: ["my-wfh-requests", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("remote_work_requests").select("*, users!remote_work_requests_reviewed_by_fkey(full_name)").eq("user_id", user!.id).order("created_at", { ascending: false });
      return data || [];
    },
    enabled: !!user?.id,
  });

  const handleWfhSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfhStartDate || !wfhEndDate) { toast.error("Please select both From and To dates"); return; }
    if (wfhStartDate <= today) { toast.error("Start date must be a future date (tomorrow or later)"); return; }
    if (wfhEndDate < wfhStartDate) { toast.error("End date must be on or after start date"); return; }
    if (!wfhReason.trim()) { toast.error("Please enter a reason"); return; }

    const wfhDaysCount = countWorkingDays(wfhStartDate, wfhEndDate, workingDays);

    // Check if there is already a pending or approved request overlapping this range
    const existing = wfhRequests.find((r: any) =>
      r.start_date <= wfhEndDate && r.end_date >= wfhStartDate &&
      (r.status === "pending" || r.status === "approved")
    );
    if (existing) {
      toast.error(`You already have a ${existing.status} request that overlaps this date range.`);
      return;
    }

    setWfhSubmitting(true);
    try {
      const { data: newRequest, error } = await supabase.from("remote_work_requests").insert({
        user_id: user!.id,
        start_date: wfhStartDate,
        end_date: wfhEndDate,
        days_count: wfhDaysCount,
        reason: wfhReason.trim(),
        status: "pending"
      }).select("id").single();
      if (error) throw error;

      await supabase.from("audit_logs").insert({ actor_id: user!.id, action: "wfh.requested", target_entity: "remote_work_requests" });

      const wfhAdminIds = await getLeaveAdminIds(user!.id);
      for (const adminId of wfhAdminIds) {
        await createNotification({
          userId: adminId,
          type: "remote_work_request",
          title: "New Remote Work Request",
          message: `${user!.email} submitted a remote work request from ${wfhStartDate} to ${wfhEndDate}`,
        });
      }

      supabase.functions.invoke("send-request-notification", {
        body: { type: "wfh", action: "new", request_id: newRequest.id, app_url: window.location.origin },
      }).catch(() => {});

      toast.success("Work From Home request submitted");
      setWfhStartDate("");
      setWfhEndDate("");
      setWfhReason("");
      queryClient.invalidateQueries({ queryKey: ["my-wfh-requests"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setWfhSubmitting(false);
    }
  };

  const calculateMaxLeaveHours = (dateStr: string) => {
    if (!dateStr || !shiftStart || !shiftEnd) return 9; // default fallback
    const parseShiftTime = (timeStr: string) => {
      const parts = timeStr.split(":");
      return {
        hours: Number(parts[0]) || 0,
        minutes: Number(parts[1]) || 0,
      };
    };
    const s = parseShiftTime(shiftStart);
    const e = parseShiftTime(shiftEnd);
    const sMin = s.hours * 60 + s.minutes;
    let eMin = e.hours * 60 + e.minutes;
    if (eMin < sMin) eMin += 24 * 60; // overnight
    
    const isToday = dateStr === today;
    let remainingMinutes = eMin - sMin;
    
    if (isToday) {
      const pktIso = getPKTISOString();
      const pktTimePart = pktIso.split("T")[1].split("+")[0];
      const currentPkt = parseShiftTime(pktTimePart);
      let nowMin = currentPkt.hours * 60 + currentPkt.minutes;
      
      if (eMin > 24 * 60 && nowMin < (eMin - 24 * 60)) {
        nowMin += 24 * 60;
      }
      
      if (nowMin >= sMin && nowMin < eMin) {
        remainingMinutes = eMin - nowMin;
      } else if (nowMin >= eMin) {
        remainingMinutes = 0;
      }
    }
    
    return Math.max(0, Number((remainingMinutes / 60).toFixed(1)));
  };

  const maxLeaveHours = useMemo(() => calculateMaxLeaveHours(startDate), [startDate, today, shiftStart, shiftEnd]);

  // Live global entitlement from system_settings
  const { data: annualEntitlement = 12 } = useQuery({
    queryKey: ["system-setting-annual-leave"],
    queryFn: async () => {
      const { data } = await supabase.from("system_settings").select("value").eq("key", "annual_leave_entitlement").maybeSingle();
      return data ? Number(data.value) : 12;
    },
    refetchInterval: 30000, // poll every 30s for real-time sync
  });

  // Current leave year for balance calculations
  const currentLeaveYear = useMemo(() => getCurrentLeaveYear(), []);

  // Calculate used days from approved leave requests (live calculation, current leave year)
  // Includes full-day leaves (days_count) + hourly leaves converted using tenant gross working-day length
  const { data: usedDays = 0 } = useQuery({
    queryKey: ["my-used-leave-days", user?.id, currentLeaveYear.startYear, tenantWorkingDayMinutes],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("days_count, hours")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .gte("start_date", currentLeaveYear.start)
        .lte("start_date", currentLeaveYear.end);
      const daySum = (data || []).reduce((sum, r) => sum + r.days_count, 0);
      const hourSum = (data || []).reduce((sum, r) => sum + Number(r.hours || 0), 0);
      return daySum + convertHourlyLeaveToDays(hourSum, tenantWorkingDayMinutes).days;
    },
    enabled: !!user?.id,
  });

  // Remaining hourly leave hours (modulo tenant working-day length, current leave year)
  const { data: halfDayHours = 0 } = useQuery({
    queryKey: ["my-half-day-hours", user?.id, currentLeaveYear.startYear, tenantWorkingDayMinutes],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("hours")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .not("hours", "is", null)
        .gte("start_date", currentLeaveYear.start)
        .lte("start_date", currentLeaveYear.end);
      const hourSum = (data || []).reduce((sum, r) => sum + Number(r.hours), 0);
      return convertHourlyLeaveToDays(hourSum, tenantWorkingDayMinutes).remainderHours;
    },
    enabled: !!user?.id,
  });

  // Leave days taken for late arrivals (0 if the feature is off / not installed)
  const { data: lateDays = 0 } = useQuery({
    queryKey: ["my-late-deduction-days", user?.id, currentLeaveYear.startYear],
    queryFn: async () => (await fetchLateDeductionDays(currentLeaveYear.startYear, user!.id))[user!.id] || 0,
    enabled: !!user?.id,
  });

  const totalDays = annualEntitlement;
  const remainingDays = Math.max(0, totalDays - usedDays - lateDays);
  const isExhausted = remainingDays <= 0;

  const { data: requests = [] } = useQuery({
    queryKey: ["my-leave-requests", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("leave_requests").select("*, leave_types(name), users!leave_requests_reviewed_by_fkey(full_name)").eq("user_id", user!.id).order("created_at", { ascending: false });
      return data || [];
    },
    enabled: !!user?.id,
  });

  const hourlySlotAvailability = useMemo(() => {
    if (leaveCategory !== "half_day" || !startDate || !shiftStart || !shiftEnd) return null;
    return getValidHourlyLeaveSlots({
      dateStr: startDate,
      shiftStart,
      shiftEnd,
      serverNowMs,
      existingLeaves: requests as any[],
      selectedStartTime: leaveStartTime || null,
    });
  }, [leaveCategory, startDate, shiftStart, shiftEnd, serverNowMs, requests, leaveStartTime]);

  const hourlyValidation = useMemo(() => {
    if (leaveCategory !== "half_day" || !startDate || !leaveStartTime || !leaveEndTime) return null;
    return validateHourlyLeaveSelection({
      dateStr: startDate,
      startTime: leaveStartTime,
      endTime: leaveEndTime,
      shiftStart,
      shiftEnd,
      serverNowMs,
      existingLeaves: requests as any[],
    });
  }, [leaveCategory, startDate, leaveStartTime, leaveEndTime, shiftStart, shiftEnd, serverNowMs, requests]);

  const hoursError = useMemo(() => {
    if (leaveCategory !== "half_day") return "";
    if (hourlyValidation && !hourlyValidation.valid) {
      return hourlyValidation.reason || "Selected time is invalid. Please choose again.";
    }
    if (leaveStartTime && hourlySlotAvailability && !hourlySlotAvailability.validStartTimes.includes(leaveStartTime)) {
      return "Your selected start time is no longer available. Please choose a new time.";
    }
    return "";
  }, [leaveCategory, hourlyValidation, leaveStartTime, hourlySlotAvailability]);

  const hourlySummary = useMemo(() => {
    if (leaveCategory !== "half_day" || !leaveStartTime || !leaveEndTime) return null;
    return formatHourlyLeaveSummary(leaveStartTime, leaveEndTime, shiftStart, shiftEnd);
  }, [leaveCategory, leaveStartTime, leaveEndTime, shiftStart, shiftEnd]);

  const hourlySubmitDisabled =
    leaveCategory === "half_day" &&
    (!!hourlySlotAvailability?.shiftEnded || !!hourlySlotAvailability?.noSlotsLeft);



  const filteredRequests = useMemo(() => {
    const yearRange = getLeaveYearRange(historyYear);
    return requests.filter((r: any) => {
      const matchStatus = statusFilter === "all" || r.status === statusFilter;
      const matchYear = r.start_date >= yearRange.start && r.start_date <= yearRange.end;
      return matchStatus && matchYear;
    });
  }, [requests, statusFilter, historyYear]);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  function countWorkingDays(start: string, end: string, daysPerWeek: number) {
    const startDate = new Date(start + "T00:00:00");
    const endDate = new Date(end + "T00:00:00");
    let count = 0;
    const current = new Date(startDate);
    while (current <= endDate) {
      const d = current.getDay();
      if (daysPerWeek === 5) {
        if (d !== 0 && d !== 6) count++;
      } else {
        if (d !== 0) count++;
      }
      current.setDate(current.getDate() + 1);
    }
    return Math.max(1, count);
  }
  const workingDaysCount = startDate && endDate ? countWorkingDays(startDate, endDate, workingDays) : 0;

  const handleApply = async () => {
    if (!leaveCategory || !startDate || (leaveCategory !== "half_day" && !endDate)) { toast.error("Fill all required fields"); return; }
    
    const finalEndDate = leaveCategory === "half_day" ? startDate : endDate;
    const finalDaysCount = leaveCategory === "half_day" ? 0 : workingDaysCount;

    // Prevent non-working day selection
    const sDay = new Date(startDate + "T00:00:00").getDay();
    const eDay = new Date(finalEndDate + "T00:00:00").getDay();
    const isNonWorkingDay = (d: number) => d === 0 || (workingDays === 5 && d === 6);
    if (isNonWorkingDay(sDay) || isNonWorkingDay(eDay)) {
      toast.error(workingDays === 5 ? "Date cannot be on Saturday or Sunday." : "Date cannot be on Sunday.");
      return;
    }
    const minAllowedDate = leaveCategory === "half_day" ? earliestHourlyDate : today;
    if (startDate < minAllowedDate) { toast.error("Start date cannot be in the past"); return; }
    if (finalEndDate < startDate) { toast.error("End date must be on or after start date"); return; }

    if (isExhausted) { toast.error("You have exhausted your annual leave balance."); return; }
    if (finalDaysCount > remainingDays) { toast.error(`Insufficient balance. You have ${remainingDays} days remaining.`); return; }

    // Fetch fresh pending/approved leaves around the target date range for revalidation on submit
    const windowMinDate = addDaysToDateStr(startDate, -1);
    const windowMaxDate = addDaysToDateStr(finalEndDate, 1);
    const { data: existingLeaves } = await supabase
      .from("leave_requests")
      .select("id, status, start_date, end_date, days_count, hours, start_time, end_time")
      .eq("user_id", user!.id)
      .in("status", ["pending", "approved"])
      .lte("start_date", windowMaxDate)
      .gte("end_date", windowMinDate);

    // Revalidate hourly leave against live server time + fresh DB leaves (never silently alter user selection)
    let validatedHourlyDuration = computedLeaveHours;
    if (leaveCategory === "half_day") {
      const { data: serverTimeData } = await (supabase.rpc as any)("get_server_time_pkt");
      const serverRow = Array.isArray(serverTimeData) ? serverTimeData[0] : serverTimeData;
      const freshNowMs = serverRow?.server_now ? new Date(serverRow.server_now).getTime() : serverNowMs;

      const check = validateHourlyLeaveSelection({
        dateStr: startDate,
        startTime: leaveStartTime,
        endTime: leaveEndTime,
        shiftStart,
        shiftEnd,
        serverNowMs: freshNowMs,
        existingLeaves: (existingLeaves || []) as any[],
      });

      if (!check.valid) {
        toast.error(check.reason || "Your selected time is no longer valid. Please choose again.");
        return;
      }
      validatedHourlyDuration = check.durationHours ?? computedLeaveHours;
    } else {
      const candidateLeave = {
        start_date: startDate,
        end_date: finalEndDate,
        days_count: finalDaysCount,
        hours: null,
        start_time: null,
        end_time: null,
      };
      if (existingLeaves && hasOverlappingLeave(candidateLeave, existingLeaves as any)) {
        toast.error("This leave request overlaps with an existing pending or approved leave");
        return;
      }
    }

    const categoryLabel = LEAVE_CATEGORIES.find(c => c.value === leaveCategory)?.label;
    const { data: leaveTypes } = await supabase.from("leave_types").select("id").ilike("name", `%${categoryLabel}%`).limit(1);
    const leaveType = leaveTypes?.[0] ?? null;
    const finalReason = leaveCategory === "other"
      ? `${LEAVE_CATEGORIES.find(c => c.value === leaveCategory)?.label}: ${otherReason}`
      : `${LEAVE_CATEGORIES.find(c => c.value === leaveCategory)?.label}${reason ? ` - ${reason}` : ""}`;

    setSubmitting(true);
    try {
      const { data: newRequest, error } = await supabase.from("leave_requests").insert({
        user_id: user!.id,
        leave_type_id: leaveType?.id || null,
        start_date: startDate,
        end_date: finalEndDate,
        days_count: finalDaysCount,
        hours: leaveCategory === "half_day" ? validatedHourlyDuration : null,
        start_time: leaveCategory === "half_day" ? leaveStartTime : null,
        end_time: leaveCategory === "half_day" ? leaveEndTime : null,
        reason: finalReason || null,
        status: "pending",
      } as any).select("id").single();
      if (error) throw error;
      await supabase.from("audit_logs").insert({ actor_id: user!.id, action: "leave.requested", target_entity: "leave_requests" });
      
      const leaveAdminIds = await getLeaveAdminIds(user!.id);
      for (const adminId of leaveAdminIds) {
        await createNotification({
          userId: adminId,
          type: "leave_request",
          title: "New Leave Request",
          message: `${user!.email} submitted a leave request from ${startDate} to ${finalEndDate}`,
        });
      }
      
      supabase.functions.invoke("send-request-notification", {
        body: { type: "leave", action: "new", request_id: newRequest.id, app_url: window.location.origin },
      }).catch(() => {});
      
      toast.success("Leave request submitted");
      setApplyOpen(false);
      setLeaveCategory(""); setStartDate(""); setEndDate(""); setReason(""); setOtherReason(""); setLeaveStartTime(""); setLeaveEndTime("");
      queryClient.invalidateQueries({ queryKey: ["my-leave-requests", user!.id] });
      queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) { toast.error(err.message); }
    finally { setSubmitting(false); }
  };

  const deleteRequest = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteLeaveRequest(deleteId);
      toast.success("Leave request cancelled");
      setDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["my-leave-requests", user!.id] });
      queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] });
      queryClient.invalidateQueries({ queryKey: ["my-half-day-hours"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) {
      toast.error(err.message || "Could not cancel leave request.");
    } finally {
      setDeleting(false);
    }
  };


  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Leave & Requests</h1>
      </div>

      <Tabs defaultValue="leave" className="space-y-6">
        <TabsList>
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="wfh">Work From Home</TabsTrigger>
        </TabsList>

        <TabsContent value="leave" className="space-y-6 mt-0">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">My Leave</h2>
            <Button onClick={() => setApplyOpen(true)} disabled={isExhausted} className="rounded-button">
              <Plus className="h-4 w-4 mr-2" />Apply for Leave
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 flex flex-col justify-between">
              <div>
                <p className="text-sm font-medium">Annual Leaves</p>
                <p className="text-xs text-muted-foreground mt-0.5">{currentLeaveYear.label}</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className={`text-2xl font-bold ${remainingDays <= 2 ? "text-destructive" : "text-foreground"}`}>{remainingDays}</span>
                  <span className="text-sm text-muted-foreground">/ {totalDays} days remaining</span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">{usedDays} used</p>
                {lateDays > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">{lateDays} day{lateDays !== 1 ? "s" : ""} deducted for late arrivals</p>
                )}
                {halfDayHours > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">{halfDayHours} hour{halfDayHours !== 1 ? "s" : ""} of half day leave used this year</p>
                )}
                {isExhausted && (
                  <p className="text-sm text-destructive mt-2 font-medium">
                    You have 0 leave days left this leave year, so you can't apply for leave. Please contact the admin.
                  </p>
                )}
              </div>
            </Card>

            <LateDeductionCard leaveYear={currentLeaveYear.startYear} />


          </div>

      <div className="flex gap-3 flex-wrap">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
        <Select value={String(historyYear)} onValueChange={(v) => setHistoryYear(Number(v))}>
          <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {getLeaveYearOptions().map((y) => (
              <SelectItem key={y.startYear} value={String(y.startYear)}>{y.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {filteredRequests.length === 0 ? (
        <Card><div className="py-12 text-center text-muted-foreground">No leave requests</div></Card>
      ) : (
        <div>
          <TableHeader gridCols="1fr 112px 112px 80px 96px 112px 80px">
            <span>TYPE</span>
            <span>FROM</span>
            <span>TO</span>
            <span>DAYS</span>
            <span>STATUS</span>
            <span>APPLIED ON</span>
            <span className="text-right">ACTIONS</span>
          </TableHeader>
          {filteredRequests.map((r: any) => (
            <DataRow key={r.id} gridCols="1fr 112px 112px 80px 96px 112px 80px">
              <div className="min-w-0">
                <RowPrimary>
                  {getLeaveTypeName(r)}
                </RowPrimary>
                {r.reason ? (
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="min-w-0 max-w-full">
                          <RowSecondary>{r.reason}</RowSecondary>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="max-w-sm break-words">
                        {r.reason}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : (
                  <RowSecondary>—</RowSecondary>
                )}
              </div>
              <RowDataItem label="FROM">{format(new Date(r.start_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
              <RowDataItem label="TO">{format(new Date(r.end_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
              <RowDataItem label="DAYS">{r.hours ? `${r.hours} hrs` : r.days_count}</RowDataItem>
              <RowDataItem label="STATUS"><StatusBadge status={r.status} /></RowDataItem>
              <RowDataItem label="APPLIED ON">{format(new Date(r.created_at), "MMM d, yyyy")}</RowDataItem>
              {r.status === "pending" ? (
                <RowActions className="justify-self-end">
                  <button onClick={() => setDeleteId(r.id)} className="shrink-0 p-1.5 rounded hover:bg-[#f3f4f6] transition-colors text-destructive" title="Cancel">
                    <X className="h-4 w-4" />
                  </button>
                </RowActions>
              ) : (
                <div />
              )}
            </DataRow>
          ))}
        </div>
      )}
      </TabsContent>
      
      <TabsContent value="wfh" className="space-y-6 mt-0">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Work From Home</h2>
        </div>

        <Card className="p-6">
          <form onSubmit={handleWfhSubmit} className="space-y-4 max-w-lg">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="wfhStartDate">From Date <span className="text-destructive">*</span></Label>
                <Input
                  id="wfhStartDate"
                  type="date"
                  value={wfhStartDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) { setWfhStartDate(v); return; }
                    if (v <= today) { toast.error("Start date must be a future date (tomorrow or later)"); return; }
                    const d = new Date(v + "T00:00:00");
                    const day = d.getDay();
                    if (day === 0 || (day === 6 && workingDays === 5)) { toast.error(workingDays === 5 ? "Date cannot be on Saturday or Sunday" : "Date cannot be on Sunday"); return; }
                    setWfhStartDate(v);
                  }}
                  min={tomorrow}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wfhEndDate">To Date <span className="text-destructive">*</span></Label>
                <Input
                  id="wfhEndDate"
                  type="date"
                  value={wfhEndDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) { setWfhEndDate(v); return; }
                    if (v <= today) { toast.error("End date must be a future date (tomorrow or later)"); return; }
                    const d = new Date(v + "T00:00:00");
                    const day = d.getDay();
                    if (day === 0 || (day === 6 && workingDays === 5)) { toast.error(workingDays === 5 ? "Date cannot be on Saturday or Sunday" : "Date cannot be on Sunday"); return; }
                    setWfhEndDate(v);
                  }}
                  min={wfhStartDate || tomorrow}
                />
              </div>
            </div>
            {wfhStartDate && wfhEndDate && (
              <p className="text-sm text-muted-foreground">
                {countWorkingDays(wfhStartDate, wfhEndDate, workingDays)} working day(s)
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="wfhReason">Reason <span className="text-destructive">*</span></Label>
              <Textarea
                id="wfhReason"
                value={wfhReason}
                onChange={(e) => setWfhReason(e.target.value)}
                placeholder="Why are you requesting to work from home?"
                rows={3}
              />
            </div>
            <Button type="submit" disabled={wfhSubmitting}>
              {wfhSubmitting ? "Submitting..." : "Submit Request"}
            </Button>
          </form>
        </Card>

        {wfhRequests.length === 0 ? (
          <Card><div className="py-12 text-center text-muted-foreground">No Work From Home requests</div></Card>
        ) : (
          <div>
            <TableHeader gridCols="1fr 80px 96px 160px">
              <span>DATE RANGE</span>
              <span>DAYS</span>
              <span>STATUS</span>
              <span>REVIEWED</span>
            </TableHeader>
            {wfhRequests.map((r: any) => (
              <DataRow key={r.id} gridCols="1fr 80px 96px 160px">
                <div className="min-w-0">
                  <RowPrimary>
                    {r.start_date === r.end_date
                      ? format(new Date(r.start_date + "T00:00:00"), "MMM d, yyyy")
                      : `${format(new Date(r.start_date + "T00:00:00"), "MMM d")} – ${format(new Date(r.end_date + "T00:00:00"), "MMM d, yyyy")}`}
                  </RowPrimary>
                  {r.reason ? (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="min-w-0 max-w-full">
                            <RowSecondary>{r.reason}</RowSecondary>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-sm break-words">
                          {r.reason}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <RowSecondary>—</RowSecondary>
                  )}
                </div>
                <RowDataItem label="DAYS">{r.days_count ?? 1}</RowDataItem>
                <RowDataItem label="STATUS"><StatusBadge status={r.status} /></RowDataItem>
                <RowDataItem label="REVIEWED">
                  {r.reviewed_at ? (
                    <>{format(new Date(r.reviewed_at), "MMM d, yyyy")} <span className="text-[11px] text-[#9ca3af]">by {r.users?.full_name || "Admin"}</span></>
                  ) : "—"}
                </RowDataItem>
              </DataRow>
            ))}
          </div>
        )}
      </TabsContent>
    </Tabs>

      <Dialog open={applyOpen} onOpenChange={setApplyOpen}>
        <DialogContent className="max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden sm:max-w-md">
          <DialogHeader className="px-6 pt-6 pb-4 shrink-0 border-b">
            <DialogTitle>Apply for Leave</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {isExhausted ? (
              <p className="text-sm text-destructive font-medium py-4">
                Your leave limit for this leave year has been reached. Please contact the admin.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1">
                  <Label>Leave Type <span className="text-destructive">*</span></Label>
                  <Select value={leaveCategory} onValueChange={setLeaveCategory}>
                    <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                    <SelectContent>
                      {LEAVE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {leaveCategory === "other" && (
                  <div className="space-y-1">
                    <Label>Please specify <span className="text-destructive">*</span></Label>
                    <Input value={otherReason} onChange={(e) => setOtherReason(e.target.value)} placeholder="Reason for leave" />
                  </div>
                )}
                {leaveCategory === "half_day" ? (
                  <div className="space-y-1">
                    <Label>
                      Date <span className="text-destructive">*</span>
                      {isOvernightShift(shiftStart, shiftEnd) && earliestHourlyDate < today && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                          (Active overnight shift started {earliestHourlyDate})
                        </span>
                      )}
                    </Label>
                    <Input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!v) { setStartDate(v); setEndDate(v); return; }
                        const d = new Date(v + "T00:00:00");
                        const day = d.getDay();
                        if (day === 0 || (day === 6 && workingDays === 5)) {
                          toast.error(workingDays === 5 ? "Date cannot be on Saturday or Sunday" : "Date cannot be on Sunday");
                          setStartDate(""); setEndDate(""); return;
                        }
                        setStartDate(v);
                        setEndDate(v);
                        setLeaveStartTime("");
                        setLeaveEndTime("");
                      }}
                      min={earliestHourlyDate}
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label>Start Date <span className="text-destructive">*</span></Label>
                      <Input type="date" value={startDate} onChange={(e) => {
                        const v = e.target.value;
                        if (!v) { setStartDate(v); return; }
                        const d = new Date(v + "T00:00:00");
                        const day = d.getDay();
                        if (day === 0 || (day === 6 && workingDays === 5)) { toast.error(workingDays === 5 ? "Start date cannot be on Saturday or Sunday" : "Start date cannot be on Sunday"); setStartDate(""); return; }
                        setStartDate(v);
                      }} min={today} />
                    </div>
                    <div className="space-y-1">
                      <Label>End Date <span className="text-destructive">*</span></Label>
                      <Input type="date" value={endDate} onChange={(e) => {
                        const v = e.target.value;
                        if (!v) { setEndDate(v); return; }
                        const d = new Date(v + "T00:00:00");
                        const day = d.getDay();
                        if (day === 0 || (day === 6 && workingDays === 5)) { toast.error(workingDays === 5 ? "End date cannot be on Saturday or Sunday" : "End date cannot be on Sunday"); setEndDate(""); return; }
                        setEndDate(v);
                      }} min={startDate || today} />
                    </div>
                  </div>
                )}

                {leaveCategory === "half_day" && (
                  <div className="space-y-3">
                    {shiftStart && shiftEnd && (
                      <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground flex items-center justify-between gap-2">
                        <span>
                          Shift:{" "}
                          <strong className="text-foreground">
                            {formatTime12h(shiftStart)} – {formatTime12h(shiftEnd)}
                            {isOvernightShift(shiftStart, shiftEnd) ? " (next day)" : ""} PKT
                          </strong>
                        </span>
                        {hourlySlotAvailability && !hourlySlotAvailability.shiftEnded && (
                          <span className="shrink-0">Max: {hourlySlotAvailability.maxRemainingHours}h</span>
                        )}
                      </div>
                    )}

                    {startDate && hourlySlotAvailability?.shiftEnded ? (
                      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                        Your shift for this date has already ended. Please choose an upcoming working date.
                      </div>
                    ) : startDate && hourlySlotAvailability?.noSlotsLeft ? (
                      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                        {hourlySlotAvailability.hasFullDayConflict
                          ? "You already have a full-day leave on this date."
                          : "No available hourly leave slots remain for this shift."}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label htmlFor="hourly-from-time">From (PKT) <span className="text-destructive">*</span></Label>
                          <QuarterHourTimePicker
                            id="hourly-from-time"
                            label="From"
                            value={leaveStartTime}
                            onChange={(t) => setLeaveStartTime(t)}
                            validTimes={hourlySlotAvailability?.validStartTimes || []}
                            disabled={!startDate || !hourlySlotAvailability || hourlySlotAvailability.noSlotsLeft}
                            hasError={!!hoursError}
                            placeholder={startDate ? "Select From" : "Pick date first"}
                            isNextDayTime={(t) => isTimeNextDayInShift(t, shiftStart, shiftEnd)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="hourly-to-time">To (PKT) <span className="text-destructive">*</span></Label>
                          <QuarterHourTimePicker
                            id="hourly-to-time"
                            label="To"
                            value={leaveEndTime}
                            onChange={(t) => setLeaveEndTime(t)}
                            validTimes={hourlySlotAvailability?.validEndTimes || []}
                            disabled={!startDate || !leaveStartTime || !hourlySlotAvailability || hourlySlotAvailability.validEndTimes.length === 0}
                            hasError={!!hoursError}
                            placeholder={leaveStartTime ? "Select To" : "Pick From first"}
                            isNextDayTime={(t) =>
                              isTimeNextDayInShift(t, shiftStart, shiftEnd) ||
                              (!!leaveStartTime && t <= leaveStartTime)
                            }
                          />
                        </div>
                      </div>
                    )}

                    {hourlySummary && !hoursError && (
                      <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-medium text-foreground">
                        {hourlySummary}
                      </div>
                    )}

                    {hoursError && (
                      <p className="text-xs text-destructive font-medium">{hoursError}</p>
                    )}
                  </div>
                )}

                {leaveCategory === "half_day" ? (
                  startDate && (
                    <p className="text-sm text-muted-foreground">Hourly Leave · {remainingDays} days remaining</p>
                  )
                ) : (
                  workingDaysCount > 0 && (
                    <p className="text-sm text-muted-foreground">{workingDaysCount} working day{workingDaysCount > 1 ? "s" : ""} · {remainingDays} days remaining</p>
                  )
                )}
                <div className="space-y-1">
                  <Label>Additional Notes</Label>
                  <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" rows={2} />
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="px-6 py-4 shrink-0 border-t bg-background">
            <Button variant="outline" onClick={() => setApplyOpen(false)}>Cancel</Button>
            {!isExhausted && (
              <Button
                onClick={handleApply}
                disabled={submitting || hourlySubmitDisabled}
              >
                {submitting ? "Submitting…" : "Submit"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Leave Request?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to cancel this leave request?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>No, Keep It</AlertDialogCancel>
            <AlertDialogAction onClick={deleteRequest} disabled={deleting} className="bg-destructive hover:bg-destructive/90">
              {deleting ? "Cancelling..." : "Yes, Cancel"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
