import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { LocalizedInput, LocalizedTextarea } from "@/components/ui/localized-field";
import {
  buildTranslationsPayload,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, X, Eye, Calendar } from "lucide-react";
import { EmployeeRequestsHeader } from "@/components/employee/requests/EmployeeRequestsHeader";
import { EmployeeLeaveTab } from "@/components/employee/requests/EmployeeLeaveTab";
import { EmployeeWfhTab } from "@/components/employee/requests/EmployeeWfhTab";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { useWorkSettings, getPKTDateString, getPKTISOString, formatTime12h } from "@/hooks/useWorkSettings";
import { countWorkingDaysInRange, isWorkingDay } from "@/lib/workingDays";
import { useServerClock } from "@/hooks/useServerClock";
import { getCurrentLeaveYear, getLeaveYearRange, getLeaveYearOptions, getLeaveTypeName } from "@/lib/utils";
import { formatDate, formatHours, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { createNotification, getLeaveAdminIds } from "@/lib/notification-helpers";
import { deleteLeaveRequest } from "@/lib/leaveActions";
import { QuarterHourTimePicker } from "@/components/leave/QuarterHourTimePicker";
import { LateDeductionCard } from "@/components/leave/LateDeductionCard";
import { fetchLateDeductionDays } from "@/lib/lateDeductions";
import { LeaveDatePicker } from "@/components/leave/LeaveDatePicker";
import { fetchCapacityFullDates, fullDatesInRange, formatFullDates } from "@/lib/leaveCapacity";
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
  const { t } = useTranslation(["leave", "common"]);
  const { user, profile } = useAuth();
  const { language } = useLanguage();
  const isEmployeePortal = profile?.role === "employee";
  const [activeTab, setActiveTab] = useState<"leave" | "wfh">("leave");
  const [typeFilter, setTypeFilter] = useState("all");
  const queryClient = useQueryClient();
  const tLeaveType = (name: string) => t(`leave:categories.${name}`, { defaultValue: name });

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
  const [reasonTranslated, setReasonTranslated] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [otherReasonTranslated, setOtherReasonTranslated] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyYear, setHistoryYear] = useState<number>(getCurrentLeaveYear().startYear);
  const { shiftStart, shiftEnd, workingDays, workingDaysOfWeek, tenantWorkingDayMinutes } = useWorkSettings();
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

  // Helper using custom workingDaysOfWeek (also passed to EmployeeWfhTab)
  const countWorkingDays = (start: string, end: string, fallbackWd?: number) =>
    Math.max(1, countWorkingDaysInRange(start, end, workingDaysOfWeek, { fallbackCount: fallbackWd ?? workingDays }));

  // Daily capacity limits: dates already full for this user over the next year ([] when off / not installed)
  const capacityFrom = addDaysToDateStr(today, -1);
  const capacityTo = addDaysToDateStr(today, 366);
  const { data: leaveFullDates = [] } = useQuery({
    queryKey: ["capacity-full-dates", "leave", user?.id, capacityFrom],
    queryFn: () => fetchCapacityFullDates("leave", capacityFrom, capacityTo),
    enabled: !!user?.id && !!today,
  });
  const { data: remoteFullDates = [] } = useQuery({
    queryKey: ["capacity-full-dates", "remote", user?.id, capacityFrom],
    queryFn: () => fetchCapacityFullDates("remote", capacityFrom, capacityTo),
    enabled: !!user?.id && !!today,
  });
  const isNonWorking = (d: string) => !isWorkingDay(d, workingDaysOfWeek, workingDays);

  // Work From Home state
  const [wfhStartDate, setWfhStartDate] = useState("");
  const [wfhEndDate, setWfhEndDate] = useState("");
  const [wfhReason, setWfhReason] = useState("");
  const [wfhReasonTranslated, setWfhReasonTranslated] = useState("");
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
    if (!wfhStartDate || !wfhEndDate) { toast.error(t("leave:my.toasts.selectFromTo")); return; }
    if (wfhStartDate <= today) { toast.error(t("leave:my.toasts.startFuture")); return; }
    if (wfhEndDate < wfhStartDate) { toast.error(t("leave:my.toasts.endAfterStart")); return; }
    if (!wfhReason.trim() && language === "en") { toast.error(t("leave:my.toasts.enterReason")); return; }
    const wfhReasonCheck = validateLocalizedField(wfhReason, wfhReasonTranslated, language, {
      required: true,
    });
    if (!wfhReasonCheck.valid) { toast.error(wfhReasonCheck.error); return; }

    const wfhDaysCount = Math.max(1, countWorkingDaysInRange(wfhStartDate, wfhEndDate, workingDaysOfWeek, { fallbackCount: workingDays }));

    // Check if there is already a pending or approved request overlapping this range
    const existing = wfhRequests.find((r: any) =>
      r.start_date <= wfhEndDate && r.end_date >= wfhStartDate &&
      (r.status === "pending" || r.status === "approved")
    );
    if (existing) {
      toast.error(
        t("leave:my.toasts.wfhOverlap", {
          status: t(`common:statuses.${existing.status}`, { defaultValue: existing.status }),
        })
      );
      return;
    }

    const wfhFull = await fetchCapacityFullDates("remote", wfhStartDate, wfhEndDate);
    if (wfhFull.length) {
      toast.error(t("leave:capacity.remoteFull", { dates: formatFullDates(wfhFull) }));
      return;
    }

    setWfhSubmitting(true);
    try {
      const wfhTranslations = buildTranslationsPayload(null, language, {
        reason: wfhReasonTranslated,
      });
      const { data: newRequest, error } = await supabase.from("remote_work_requests").insert({
        user_id: user!.id,
        start_date: wfhStartDate,
        end_date: wfhEndDate,
        days_count: wfhDaysCount,
        reason: wfhReason.trim(),
        translations: wfhTranslations,
        status: "pending"
      } as any).select("id").single();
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

      toast.success(t("leave:my.toasts.wfhSubmitted"));
      setWfhStartDate("");
      setWfhEndDate("");
      setWfhReason("");
      setWfhReasonTranslated("");
      queryClient.invalidateQueries({ queryKey: ["my-wfh-requests"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) {
      toast.error(translateError(err));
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
      return hourlyValidation.reason
        ? translateError(hourlyValidation.reason)
        : t("leave:my.toasts.invalidTime");
    }
    if (leaveStartTime && hourlySlotAvailability && !hourlySlotAvailability.validStartTimes.includes(leaveStartTime)) {
      return t("leave:my.toasts.startTimeUnavailable");
    }
    return "";
  }, [leaveCategory, hourlyValidation, leaveStartTime, hourlySlotAvailability, t]);

  const hourlySummary = useMemo(() => {
    if (leaveCategory !== "half_day" || !leaveStartTime || !leaveEndTime) return null;
    return formatHourlyLeaveSummary(leaveStartTime, leaveEndTime, shiftStart, shiftEnd);
  }, [leaveCategory, leaveStartTime, leaveEndTime, shiftStart, shiftEnd]);

  const hourlySubmitDisabled =
    leaveCategory === "half_day" &&
    (!!hourlySlotAvailability?.shiftEnded || !!hourlySlotAvailability?.noSlotsLeft);

  const availableLeaveTypes = useMemo(() => {
    const set = new Set<string>(LEAVE_CATEGORIES.map((c) => c.label));
    requests.forEach((r: any) => {
      const name = getLeaveTypeName(r);
      if (name) set.add(name);
    });
    return Array.from(set);
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const yearRange = getLeaveYearRange(historyYear);
    return requests.filter((r: any) => {
      const matchStatus = statusFilter === "all" || r.status === statusFilter;
      const matchType = typeFilter === "all" || getLeaveTypeName(r) === typeFilter;
      const matchYear = r.start_date >= yearRange.start && r.start_date <= yearRange.end;
      return matchStatus && matchType && matchYear;
    });
  }, [requests, statusFilter, typeFilter, historyYear]);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  const workingDaysCount = startDate && endDate
    ? Math.max(1, countWorkingDaysInRange(startDate, endDate, workingDaysOfWeek, { fallbackCount: workingDays }))
    : 0;

  // Full dates inside the selected range (a range can span a full day even if both ends are free)
  const leaveRangeFull = startDate
    ? fullDatesInRange(leaveFullDates, startDate, leaveCategory === "half_day" ? startDate : endDate || startDate)
    : [];

  const wfhRangeFull = wfhStartDate
    ? fullDatesInRange(remoteFullDates, wfhStartDate, wfhEndDate || wfhStartDate)
    : [];

  const handleApply = async () => {
    if (!leaveCategory || !startDate || (leaveCategory !== "half_day" && !endDate)) { toast.error(t("leave:my.toasts.fillRequired")); return; }

    const finalEndDate = leaveCategory === "half_day" ? startDate : endDate;
    const finalDaysCount = leaveCategory === "half_day" ? 0 : workingDaysCount;

    // Prevent non-working day selection
    if (!isWorkingDay(startDate, workingDaysOfWeek, workingDays) || !isWorkingDay(finalEndDate, workingDaysOfWeek, workingDays)) {
      toast.error(t("leave:my.toasts.nonWorkingDay", { defaultValue: "Selected date is not one of your assigned working days." }));
      return;
    }
    const minAllowedDate = leaveCategory === "half_day" ? earliestHourlyDate : today;
    if (startDate < minAllowedDate) { toast.error(t("leave:my.toasts.startNotPast")); return; }
    if (finalEndDate < startDate) { toast.error(t("leave:my.toasts.endAfterStart")); return; }

    if (isExhausted) { toast.error(t("leave:my.toasts.balanceExhausted")); return; }
    if (finalDaysCount > remainingDays) {
      toast.error(t("leave:my.toasts.insufficientBalance", { days: formatNumber(remainingDays) }));
      return;
    }

    const leaveFull = await fetchCapacityFullDates("leave", startDate, finalEndDate);
    if (leaveFull.length) {
      toast.error(t("leave:capacity.leaveFull", { dates: formatFullDates(leaveFull) }));
      return;
    }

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
        toast.error(check.reason ? translateError(check.reason) : t("leave:my.toasts.invalidTime"));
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
        toast.error(t("leave:my.toasts.leaveOverlap"));
        return;
      }
    }

    if (leaveCategory === "other") {
      const otherCheck = validateLocalizedField(otherReason, otherReasonTranslated, language, {
        required: true,
      });
      if (!otherCheck.valid) {
        toast.error(otherCheck.error);
        return;
      }
    }
    const notesCheck = validateLocalizedField(reason, reasonTranslated, language, {
      required: false,
    });
    if (!notesCheck.valid) {
      toast.error(notesCheck.error);
      return;
    }

    const categoryLabel = LEAVE_CATEGORIES.find(c => c.value === leaveCategory)?.label;
    const localizedCategoryLabel = t(`leave:categories.${leaveCategory}`, { defaultValue: categoryLabel });
    const { data: leaveTypes } = await supabase.from("leave_types").select("id").ilike("name", `%${categoryLabel}%`).limit(1);
    const leaveType = leaveTypes?.[0] ?? null;
    const finalReason = leaveCategory === "other"
      ? `${categoryLabel}: ${otherReason.trim()}`
      : `${categoryLabel}${reason.trim() ? ` - ${reason.trim()}` : ""}`;
    const localizedReason =
      language !== "en"
        ? leaveCategory === "other"
          ? `${localizedCategoryLabel}: ${otherReasonTranslated.trim()}`
          : reasonTranslated.trim()
            ? `${localizedCategoryLabel} - ${reasonTranslated.trim()}`
            : ""
        : "";
    const leaveTranslations = buildTranslationsPayload(null, language, {
      reason: localizedReason,
    });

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
        translations: leaveTranslations,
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

      toast.success(t("leave:my.toasts.leaveSubmitted"));
      setApplyOpen(false);
      setLeaveCategory(""); setStartDate(""); setEndDate(""); setReason(""); setReasonTranslated(""); setOtherReason(""); setOtherReasonTranslated(""); setLeaveStartTime(""); setLeaveEndTime("");
      queryClient.invalidateQueries({ queryKey: ["my-leave-requests", user!.id] });
      queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSubmitting(false); }
  };

  const deleteRequest = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteLeaveRequest(deleteId);
      toast.success(t("leave:my.toasts.leaveCancelled"));
      setDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["my-leave-requests", user!.id] });
      queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] });
      queryClient.invalidateQueries({ queryKey: ["my-half-day-hours"] });
      queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] });
    } catch (err: any) {
      toast.error(err?.message ? translateError(err) : t("leave:my.toasts.cancelFailed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {isEmployeePortal ? (
        <>
          <EmployeeRequestsHeader activeTab={activeTab} onTabChange={setActiveTab} />

          {activeTab === "leave" ? (
            <EmployeeLeaveTab
              currentLeaveYear={currentLeaveYear}
              remainingDays={remainingDays}
              totalDays={totalDays}
              usedDays={usedDays}
              lateDays={lateDays}
              halfDayHours={halfDayHours}
              isExhausted={isExhausted}
              onApplyOpen={() => setApplyOpen(true)}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              typeFilter={typeFilter}
              setTypeFilter={setTypeFilter}
              availableLeaveTypes={availableLeaveTypes}
              historyYear={historyYear}
              setHistoryYear={setHistoryYear}
              filteredRequests={filteredRequests}
              onDeleteRequest={setDeleteId}
            />
          ) : (
            <EmployeeWfhTab
              today={today}
              tomorrow={tomorrow}
              workingDays={workingDays}
              wfhStartDate={wfhStartDate}
              setWfhStartDate={setWfhStartDate}
              wfhEndDate={wfhEndDate}
              setWfhEndDate={setWfhEndDate}
              wfhReason={wfhReason}
              setWfhReason={setWfhReason}
              wfhSubmitting={wfhSubmitting}
              onWfhSubmit={handleWfhSubmit}
              wfhRequests={wfhRequests}
              countWorkingDays={countWorkingDays}
              isDateDisabled={isNonWorking}
              remoteFullDates={remoteFullDates}
            />
          )}
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold tracking-tight">{t("leave:my.title")}</h1>
          </div>

          <Tabs defaultValue="leave" className="space-y-6">
        <TabsList>
          <TabsTrigger value="leave">{t("leave:my.tabs.leave")}</TabsTrigger>
          <TabsTrigger value="wfh">{t("leave:my.tabs.wfh")}</TabsTrigger>
        </TabsList>

        <TabsContent value="leave" className="space-y-6 mt-0">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">{t("leave:my.myLeaveTitle")}</h2>
            <Button onClick={() => setApplyOpen(true)} disabled={isExhausted} className="rounded-button">
              <Plus className="h-4 w-4 me-2" />{t("leave:my.applyForLeave")}
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 flex flex-col justify-between">
              <div>
                <p className="text-sm font-medium">{t("leave:my.annualLeaves")}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{toArabicDigits(currentLeaveYear.label)}</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className={`text-2xl font-bold ${remainingDays <= 2 ? "text-destructive" : "text-foreground"}`}>
                    {formatNumber(remainingDays)}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t("leave:my.daysRemainingSuffix", { total: formatNumber(totalDays) })}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {t("leave:my.usedCount", { count: formatNumber(usedDays) })}
                </p>
                {lateDays > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t(lateDays === 1 ? "leave:my.lateDeducted" : "leave:my.lateDeductedPlural", {
                      count: formatNumber(lateDays),
                    })}
                  </p>
                )}
                {halfDayHours > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t(halfDayHours === 1 ? "leave:my.halfDayUsed" : "leave:my.halfDayUsedPlural", {
                      count: formatNumber(halfDayHours),
                    })}
                  </p>
                )}
                {isExhausted && (
                  <p className="text-sm text-destructive mt-2 font-medium">
                    {t("leave:my.exhaustedBanner")}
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
            <SelectItem value="all">{t("common:all")}</SelectItem>
            <SelectItem value="pending">{t("common:statuses.pending")}</SelectItem>
            <SelectItem value="approved">{t("common:statuses.approved")}</SelectItem>
            <SelectItem value="rejected">{t("common:statuses.rejected")}</SelectItem>
            <SelectItem value="cancelled">{t("common:statuses.cancelled")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={String(historyYear)} onValueChange={(v) => setHistoryYear(Number(v))}>
          <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {getLeaveYearOptions().map((y) => (
              <SelectItem key={y.startYear} value={String(y.startYear)}>{toArabicDigits(y.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {filteredRequests.length === 0 ? (
        <Card><div className="py-12 text-center text-muted-foreground">{t("leave:my.noLeaveRequests")}</div></Card>
      ) : (
        <div>
          <TableHeader gridCols="1fr 112px 112px 80px 96px 112px 80px">
            <span>{t("leave:my.columns.type")}</span>
            <span>{t("leave:my.columns.from")}</span>
            <span>{t("leave:my.columns.to")}</span>
            <span>{t("leave:my.columns.days")}</span>
            <span>{t("leave:my.columns.status")}</span>
            <span>{t("leave:my.columns.appliedOn")}</span>
            <span className="text-end">{t("leave:my.columns.actions")}</span>
          </TableHeader>
          {filteredRequests.map((r: any) => (
            <DataRow key={r.id} gridCols="1fr 112px 112px 80px 96px 112px 80px">
              <div className="min-w-0">
                <RowPrimary>
                  {tLeaveType(getLeaveTypeName(r))}
                </RowPrimary>
                {r.reason ? (() => {
                  const displayReason = getLocalizedText(r.reason, r.translations, "reason", language);
                  return (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="min-w-0 max-w-full">
                            <RowSecondary>{displayReason}</RowSecondary>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-sm whitespace-normal break-words">
                          {displayReason}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  );
                })() : (
                  <RowSecondary>—</RowSecondary>
                )}
                {r.admin_comment && (() => {
                  const displayAdminComment = getLocalizedText(r.admin_comment, r.translations, "admin_comment", language);
                  return (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <p
                            className={`text-xs mt-1 truncate italic ${
                              r.status === "rejected"
                                ? "text-destructive"
                                : "text-blue-600 dark:text-blue-400"
                            }`}
                          >
                            <span className="font-semibold not-italic">Admin: </span>
                            {displayAdminComment}
                          </p>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-sm whitespace-normal break-words text-xs">
                          <span className="font-semibold">Admin: </span>
                          {displayAdminComment}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  );
                })()}
              </div>
              <RowDataItem label={t("leave:my.columns.from")}>{formatDate(new Date(r.start_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
              <RowDataItem label={t("leave:my.columns.to")}>{formatDate(new Date(r.end_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
              <RowDataItem label={t("leave:my.columns.days")}>
                {r.hours ? t("leave:my.hoursShort", { hours: formatNumber(r.hours) }) : formatNumber(r.days_count)}
              </RowDataItem>
              <RowDataItem label={t("leave:my.columns.status")}><StatusBadge status={r.status} /></RowDataItem>
              <RowDataItem label={t("leave:my.columns.appliedOn")}>{formatDate(new Date(r.created_at), "MMM d, yyyy")}</RowDataItem>
              {r.status === "pending" ? (
                <RowActions className="justify-self-end">
                  <button onClick={() => setDeleteId(r.id)} className="shrink-0 p-1.5 rounded hover:bg-[#f3f4f6] transition-colors text-destructive" title={t("leave:my.cancelTitle")}>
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
          <h2 className="text-lg font-semibold tracking-tight">{t("leave:my.wfh.title")}</h2>
        </div>

        <Card className="p-6">
          <form onSubmit={handleWfhSubmit} className="space-y-4 max-w-lg">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="wfhStartDate">{t("leave:my.wfh.fromDate")} <span className="text-destructive">*</span></Label>
                <LeaveDatePicker
                  id="wfhStartDate"
                  value={wfhStartDate}
                  isDateDisabled={isNonWorking}
                  fullDates={remoteFullDates}
                  fullDateLabel={t("leave:capacity.remoteDateFullNote")}
                  onChange={(v) => {
                    if (!v) { setWfhStartDate(v); return; }
                    if (v <= today) { toast.error(t("leave:my.toasts.startFuture")); return; }
                    if (!isWorkingDay(v, workingDaysOfWeek, workingDays)) { toast.error(t("leave:my.toasts.nonWorkingDay", { defaultValue: "Date cannot be on a non-working day" })); return; }
                    setWfhStartDate(v);
                  }}
                  min={tomorrow}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wfhEndDate">{t("leave:my.wfh.toDate")} <span className="text-destructive">*</span></Label>
                <LeaveDatePicker
                  id="wfhEndDate"
                  value={wfhEndDate}
                  isDateDisabled={isNonWorking}
                  fullDates={remoteFullDates}
                  fullDateLabel={t("leave:capacity.remoteDateFullNote")}
                  onChange={(v) => {
                    if (!v) { setWfhEndDate(v); return; }
                    if (v <= today) { toast.error(t("leave:my.toasts.endFuture")); return; }
                    if (!isWorkingDay(v, workingDaysOfWeek, workingDays)) { toast.error(t("leave:my.toasts.nonWorkingDay", { defaultValue: "Date cannot be on a non-working day" })); return; }
                    setWfhEndDate(v);
                  }}
                  min={wfhStartDate || tomorrow}
                />
              </div>
            </div>
            {wfhRangeFull.length > 0 && (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                {t("leave:capacity.remoteFull", { dates: formatFullDates(wfhRangeFull) })}
              </div>
            )}
            {wfhStartDate && wfhEndDate && (
              <p className="text-sm text-muted-foreground">
                {t("leave:my.wfh.workingDays", { count: formatNumber(countWorkingDays(wfhStartDate, wfhEndDate, workingDays)) })}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="wfhReason">{t("leave:my.wfh.reason")} <span className="text-destructive">*</span></Label>
              <LocalizedTextarea
                id="wfhReason"
                value={wfhReason}
                onChange={setWfhReason}
                translatedValue={wfhReasonTranslated}
                onTranslatedChange={setWfhReasonTranslated}
                placeholder={t("leave:my.wfh.reasonPlaceholder")}
                rows={3}
              />
            </div>
            <Button type="submit" disabled={wfhSubmitting}>
              {wfhSubmitting ? t("common:submitting") : t("leave:my.wfh.submitRequest")}
            </Button>
          </form>
        </Card>

        {wfhRequests.length === 0 ? (
          <Card><div className="py-12 text-center text-muted-foreground">{t("leave:my.wfh.noRequests")}</div></Card>
        ) : (
          <div>
            <TableHeader gridCols="1fr 80px 96px 160px">
              <span>{t("leave:my.columns.dateRange")}</span>
              <span>{t("leave:my.columns.days")}</span>
              <span>{t("leave:my.columns.status")}</span>
              <span>{t("leave:my.columns.reviewed")}</span>
            </TableHeader>
            {wfhRequests.map((r: any) => (
              <DataRow key={r.id} gridCols="1fr 80px 96px 160px">
                <div className="min-w-0">
                  <RowPrimary>
                    {r.start_date === r.end_date
                      ? formatDate(new Date(r.start_date + "T00:00:00"), "MMM d, yyyy")
                      : `${formatDate(new Date(r.start_date + "T00:00:00"), "MMM d")} – ${formatDate(new Date(r.end_date + "T00:00:00"), "MMM d, yyyy")}`}
                  </RowPrimary>
                  {r.reason ? (() => {
                    const displayWfhReason = getLocalizedText(r.reason, r.translations, "reason", language);
                    return (
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="min-w-0 max-w-full">
                              <RowSecondary>{displayWfhReason}</RowSecondary>
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-sm break-words">
                            {displayWfhReason}
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    );
                  })() : (
                    <RowSecondary>—</RowSecondary>
                  )}
                </div>
                <RowDataItem label={t("leave:my.columns.days")}>{formatNumber(r.days_count ?? 1)}</RowDataItem>
                <RowDataItem label={t("leave:my.columns.status")}><StatusBadge status={r.status} /></RowDataItem>
                <RowDataItem label={t("leave:my.columns.reviewed")}>
                  {r.reviewed_at ? (
                    <>
                      {formatDate(new Date(r.reviewed_at), "MMM d, yyyy")}{" "}
                      <span className="text-[11px] text-[#9ca3af]">
                        {t("leave:my.wfh.byAdmin", { name: r.users?.full_name || t("leave:my.wfh.adminFallback") })}
                      </span>
                    </>
                  ) : "—"}
                </RowDataItem>
              </DataRow>
            ))}
          </div>
        )}
      </TabsContent>
    </Tabs>
        </div>
      )}

      <Dialog open={applyOpen} onOpenChange={setApplyOpen}>
        <DialogContent className="max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden sm:max-w-md">
          <DialogHeader className="px-6 pt-6 pb-4 shrink-0 border-b">
            <DialogTitle>{t("leave:my.applyDialog.title")}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {isExhausted ? (
              <p className="text-sm text-destructive font-medium py-4">
                {t("leave:my.applyDialog.exhausted")}
              </p>
            ) : (
              <div className="space-y-4">
                {isEmployeePortal && (
                  <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <PortalFeatureIcon tone="brand" size="sm">
                        <Calendar className="h-4 w-4" />
                      </PortalFeatureIcon>
                      <span className="text-[12.5px] font-medium text-[#66666d] dark:text-muted-foreground">
                        {t("leave:my.annualLeaves")}
                      </span>
                    </div>
                    <strong className="text-[13px] font-semibold text-[#17171a] dark:text-foreground tabular-nums">
                      {formatNumber(remainingDays)} {remainingDays === 1 ? "day" : "days"}
                    </strong>
                  </div>
                )}
                <div className="space-y-1">
                  <Label>{t("leave:my.applyDialog.leaveType")} <span className="text-destructive">*</span></Label>
                  <Select value={leaveCategory} onValueChange={setLeaveCategory}>
                    <SelectTrigger><SelectValue placeholder={t("leave:my.applyDialog.selectType")} /></SelectTrigger>
                    <SelectContent>
                      {LEAVE_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {t(`leave:categories.${c.value}`, { defaultValue: c.label })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {leaveCategory === "other" && (
                  <div className="space-y-1">
                    <Label>{t("leave:my.applyDialog.pleaseSpecify")} <span className="text-destructive">*</span></Label>
                    <LocalizedInput
                      value={otherReason}
                      onChange={setOtherReason}
                      translatedValue={otherReasonTranslated}
                      onTranslatedChange={setOtherReasonTranslated}
                      placeholder={t("leave:my.applyDialog.reasonPlaceholder")}
                    />
                  </div>
                )}
                {leaveCategory === "half_day" ? (
                  <div className="space-y-1">
                    <Label>
                      {t("leave:my.applyDialog.date")} <span className="text-destructive">*</span>
                      {isOvernightShift(shiftStart, shiftEnd) && earliestHourlyDate < today && (
                        <span className="ms-1.5 text-[11px] font-normal text-muted-foreground">
                          {t("leave:my.applyDialog.overnightStarted", { date: toArabicDigits(earliestHourlyDate) })}
                        </span>
                      )}
                    </Label>
                    <LeaveDatePicker
                      value={startDate}
                      isDateDisabled={isNonWorking}
                      fullDates={leaveFullDates}
                      fullDateLabel={t("leave:capacity.leaveDateFullNote")}
                      onChange={(v) => {
                        if (!v) { setStartDate(v); setEndDate(v); return; }
                        if (!isWorkingDay(v, workingDaysOfWeek, workingDays)) {
                          toast.error(t("leave:my.toasts.nonWorkingDay", { defaultValue: "Date cannot be on a non-working day" }));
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
                      <Label>{t("leave:my.applyDialog.startDate")} <span className="text-destructive">*</span></Label>
                      <LeaveDatePicker value={startDate} isDateDisabled={isNonWorking} fullDates={leaveFullDates} fullDateLabel={t("leave:capacity.leaveDateFullNote")} onChange={(v) => {
                        if (!v) { setStartDate(v); return; }
                        if (!isWorkingDay(v, workingDaysOfWeek, workingDays)) { toast.error(t("leave:my.toasts.startNonWorkingDay", { defaultValue: "Start date cannot be on a non-working day" })); setStartDate(""); return; }
                        setStartDate(v);
                      }} min={today} />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("leave:my.applyDialog.endDate")} <span className="text-destructive">*</span></Label>
                      <LeaveDatePicker value={endDate} isDateDisabled={isNonWorking} fullDates={leaveFullDates} fullDateLabel={t("leave:capacity.leaveDateFullNote")} onChange={(v) => {
                        if (!v) { setEndDate(v); return; }
                        if (!isWorkingDay(v, workingDaysOfWeek, workingDays)) { toast.error(t("leave:my.toasts.endNonWorkingDay", { defaultValue: "End date cannot be on a non-working day" })); setEndDate(""); return; }
                        setEndDate(v);
                      }} min={startDate || today} />
                    </div>
                  </div>
                )}

                {leaveRangeFull.length > 0 && (
                  <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                    {t("leave:capacity.leaveFull", { dates: formatFullDates(leaveRangeFull) })}
                  </div>
                )}

                {leaveCategory === "half_day" && (
                  <div className="space-y-3">
                    {shiftStart && shiftEnd && (
                      <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground flex items-center justify-between gap-2">
                        <span>
                          {t("leave:my.applyDialog.shiftLabel")}{" "}
                          <strong className="text-foreground">
                            {toArabicDigits(`${formatTime12h(shiftStart)} – ${formatTime12h(shiftEnd)}`)}
                            {isOvernightShift(shiftStart, shiftEnd) ? t("leave:my.applyDialog.nextDayParen") : ""}{" "}
                            {t("leave:my.applyDialog.pkt")}
                          </strong>
                        </span>
                        {hourlySlotAvailability && !hourlySlotAvailability.shiftEnded && (
                          <span className="shrink-0">
                            {t("leave:my.applyDialog.maxHours", {
                              hours: formatHours(hourlySlotAvailability.maxRemainingHours),
                            })}
                          </span>
                        )}
                      </div>
                    )}

                    {startDate && hourlySlotAvailability?.shiftEnded ? (
                      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                        {t("leave:my.applyDialog.shiftEnded")}
                      </div>
                    ) : startDate && hourlySlotAvailability?.noSlotsLeft ? (
                      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
                        {hourlySlotAvailability.hasFullDayConflict
                          ? t("leave:my.applyDialog.fullDayConflict")
                          : t("leave:my.applyDialog.noSlotsLeft")}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label htmlFor="hourly-from-time">
                            {t("leave:my.applyDialog.fromPkt")} <span className="text-destructive">*</span>
                          </Label>
                          <QuarterHourTimePicker
                            id="hourly-from-time"
                            label={t("leave:my.applyDialog.fromLabel")}
                            value={leaveStartTime}
                            onChange={(val) => setLeaveStartTime(val)}
                            validTimes={hourlySlotAvailability?.validStartTimes || []}
                            disabled={!startDate || !hourlySlotAvailability || hourlySlotAvailability.noSlotsLeft}
                            hasError={!!hoursError}
                            placeholder={startDate ? t("leave:my.applyDialog.selectFrom") : t("leave:my.applyDialog.pickDateFirst")}
                            isNextDayTime={(val) => isTimeNextDayInShift(val, shiftStart, shiftEnd)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="hourly-to-time">
                            {t("leave:my.applyDialog.toPkt")} <span className="text-destructive">*</span>
                          </Label>
                          <QuarterHourTimePicker
                            id="hourly-to-time"
                            label={t("leave:my.applyDialog.toLabel")}
                            value={leaveEndTime}
                            onChange={(val) => setLeaveEndTime(val)}
                            validTimes={hourlySlotAvailability?.validEndTimes || []}
                            disabled={!startDate || !leaveStartTime || !hourlySlotAvailability || hourlySlotAvailability.validEndTimes.length === 0}
                            hasError={!!hoursError}
                            placeholder={leaveStartTime ? t("leave:my.applyDialog.selectTo") : t("leave:my.applyDialog.pickFromFirst")}
                            isNextDayTime={(val) =>
                              isTimeNextDayInShift(val, shiftStart, shiftEnd) ||
                              (!!leaveStartTime && val <= leaveStartTime)
                            }
                          />
                        </div>
                      </div>
                    )}

                    {hourlySummary && !hoursError && (
                      <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-medium text-foreground">
                        {toArabicDigits(hourlySummary)}
                      </div>
                    )}

                    {hoursError && (
                      <p className="text-xs text-destructive font-medium">{hoursError}</p>
                    )}
                  </div>
                )}

                {leaveCategory === "half_day" ? (
                  startDate && (
                    <p className="text-sm text-muted-foreground">
                      {t("leave:my.applyDialog.hourlyRemaining", { days: formatNumber(remainingDays) })}
                    </p>
                  )
                ) : (
                  workingDaysCount > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {t(
                        workingDaysCount === 1
                          ? "leave:my.applyDialog.workingDaysRemaining"
                          : "leave:my.applyDialog.workingDaysRemainingPlural",
                        { working: formatNumber(workingDaysCount), days: formatNumber(remainingDays) }
                      )}
                    </p>
                  )
                )}
                <div className="space-y-1">
                  <Label>{t("leave:my.applyDialog.additionalNotes")}</Label>
                  <LocalizedTextarea
                    value={reason}
                    onChange={setReason}
                    translatedValue={reasonTranslated}
                    onTranslatedChange={setReasonTranslated}
                    placeholder={t("leave:my.applyDialog.optionalPlaceholder")}
                    rows={2}
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="px-6 py-4 shrink-0 border-t bg-background">
            <Button variant="outline" onClick={() => setApplyOpen(false)}>{t("common:cancel")}</Button>
            {!isExhausted && (
              <Button
                onClick={handleApply}
                disabled={submitting || hourlySubmitDisabled}
              >
                {submitting ? t("common:submitting") : t("common:submit")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave:my.cancelDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leave:my.cancelDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("leave:my.cancelDialog.keepIt")}</AlertDialogCancel>
            <AlertDialogAction onClick={deleteRequest} disabled={deleting} className="bg-destructive hover:bg-destructive/90">
              {deleting ? t("leave:my.cancelDialog.cancelling") : t("leave:my.cancelDialog.yesCancel")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}