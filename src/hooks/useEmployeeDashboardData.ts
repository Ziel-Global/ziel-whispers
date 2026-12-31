import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api/analytics";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSettings, getPKTDateString, isAttendanceLate } from "@/hooks/useWorkSettings";
import { isWorkingDay } from "@/lib/workingDays";
import { useServerClock } from "@/hooks/useServerClock";
import { addDaysToDateStr, convertHourlyLeaveToDays, getActiveHourlyLeave, getDailyRegularLogCap, getFullDayLeaveForDate } from "@/lib/hourlyLeave";
import { fetchLateDeductionDays } from "@/lib/lateDeductions";
import { getCurrentLeaveYear } from "@/lib/utils";
import {
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subDays,
  format,
  parseISO,
} from "date-fns";
import {
  calculateWorkingDaysInPeriod,
  calculateShiftHoursPerDay,
  calculateGrossCapacity,
  calculateLeaveHours,
  calculateNetCapacity,
  calculateUtilizationPercentage,
  calculateAttendanceRate,
  calculatePunctualityRate,
  calculateEstimateAccuracy,
  calculateOnTimeDeliveryRate,
  classifyUtilization,
  getUtilizationRAGColor,
} from "@/lib/metrics";
import { toast } from "sonner";

export function useEmployeeDashboardData() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const today = getPKTDateString();
  const {
    shiftStart,
    shiftEnd,
    workingDays,
    workingDaysOfWeek,
    graceMinutes,
    breakMinutes,
    annualLeaveEntitlement,
    tenantWorkingDayMinutes,
  } = useWorkSettings();

  const userId = user?.id;

  // Month and Week boundaries in PKT
  const now = useMemo(() => new Date(), []);
  const monthStartStr = useMemo(
    () => format(startOfMonth(now), "yyyy-MM-dd"),
    [now]
  );
  const monthEndStr = useMemo(
    () => format(endOfMonth(now), "yyyy-MM-dd"),
    [now]
  );
  const weekStartStr = useMemo(
    () => format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"),
    [now]
  );
  const weekEndStr = useMemo(
    () => format(endOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"),
    [now]
  );

  const currentLeaveYear = useMemo(() => getCurrentLeaveYear(), []);
  const yesterdayStr = useMemo(() => format(subDays(now, 1), "yyyy-MM-dd"), [now]);

  // Aggregated Employee Dashboard Hub
  const { data: hub, isLoading: loadingAttendance } = useQuery({
    queryKey: ["employee-dashboard-hub", userId, today, monthStartStr, currentLeaveYear.startYear],
    queryFn: async () =>
      analyticsApi.getEmployeeDashboardHub({
        today,
        yesterday: yesterdayStr,
        monthStart: monthStartStr,
        monthEnd: monthEndStr,
        year: now.getFullYear(),
        leaveYearStart: currentLeaveYear.start,
        leaveYearEnd: currentLeaveYear.end,
      }),
    enabled: !!userId,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const holidays = hub?.holidays || [];
  const holidayDateStrings = useMemo(() => holidays.map((h) => h.date), [holidays]);
  const todayAttendance = hub?.todayAttendance ?? null;
  const todayAttendanceRecords = hub?.todayAttendanceRecords || (todayAttendance ? [todayAttendance] : []);
  const todayBreaks = hub?.todayBreaks || [];
  const todayObligations = hub?.todayObligations || [];
  const monthAttendance = hub?.monthAttendance || [];
  const todayStandup = hub?.todayStandup ?? null;
  const todayLogs = hub?.todayLogs || [];
  const monthLogs = hub?.monthLogs || [];
  const myTasks = hub?.myTasks || [];
  const myProjects = hub?.myProjects || [];
  const hasTeammates = hub?.hasTeammates ?? false;
  const approvedLeavesMonth = hub?.approvedLeavesMonth || [];
  const unacknowledgedAutoClockout = hub?.unacknowledgedAutoClockout ?? null;

  // Live 30s poll for Today's Approved Leaves (+/-1 day for overnight hourly windows)
  const { data: polledTodayLeaves } = useQuery({
    queryKey: ["employee-approved-leave-today", userId, today],
    queryFn: async () => {
      const res = await analyticsApi.getEmployeeTodayLeaves(today);
      return (res.leaves || []) as any[];
    },
    enabled: !!userId,
    refetchInterval: 30000,
  });

  const todayApprovedLeaves = polledTodayLeaves ?? hub?.todayApprovedLeaves ?? [];

  const { serverNowMs } = useServerClock(todayApprovedLeaves);
  const todayApprovedLeave = useMemo(() => {
    return (
      getFullDayLeaveForDate(todayApprovedLeaves, today) ||
      getActiveHourlyLeave(todayApprovedLeaves, serverNowMs)
    );
  }, [todayApprovedLeaves, today, serverNowMs]);

  const todayHourlyLeaveCap = useMemo(
    () => getDailyRegularLogCap(todayApprovedLeaves, today, shiftStart, shiftEnd, breakMinutes),
    [todayApprovedLeaves, today, shiftStart, shiftEnd, breakMinutes]
  );

  const { data: lateDeductionDays = 0 } = useQuery({
    queryKey: ["employee-late-deduction-days", userId, currentLeaveYear.startYear],
    queryFn: async () => {
      if (!userId) return 0;
      return (await fetchLateDeductionDays(currentLeaveYear.startYear, userId))[userId] || 0;
    },
    enabled: !!userId,
  });

  const leaveBalances = useMemo(() => {
    if (!userId || !hub) return [];
    const data = hub.leaveYearRequests || [];
    const daySum = data.reduce((sum, r) => sum + (Number(r.days_count) || 0), 0);
    const hourSum = data.reduce((sum, r) => sum + (Number(r.hours) || 0), 0);
    const used =
      daySum + convertHourlyLeaveToDays(hourSum, tenantWorkingDayMinutes).days + lateDeductionDays;
    return [{ allocated: annualLeaveEntitlement, used }];
  }, [userId, hub, tenantWorkingDayMinutes, lateDeductionDays, annualLeaveEntitlement]);

  // Standup Toggle Mutation
  const standupMutation = useMutation({
    mutationFn: async () => {
      if (!userId) return;
      await analyticsApi.markStandupDone(today);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employee-dashboard-hub", userId] });
      queryClient.invalidateQueries({ queryKey: ["employee-standup-today", userId, today] });
      toast.success("Standup completed for today!");
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to mark standup");
    },
  });

  // Auto-Clockout Ack Mutation
  const acknowledgeAutoClockoutMutation = useMutation({
    mutationFn: async (attendanceId: string) => {
      if (!userId) return;
      await analyticsApi.acknowledgeAutoClockout(attendanceId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employee-dashboard-hub", userId] });
      queryClient.invalidateQueries({ queryKey: ["employee-auto-clockout-ack", userId] });
      toast.success("Auto clock-out acknowledged.");
    },
  });

  // ————— Derived Metrics Computation —————
  const shiftHours = useMemo(
    () => calculateShiftHoursPerDay(shiftStart, shiftEnd, breakMinutes),
    [shiftStart, shiftEnd, breakMinutes]
  );

  // Month working days
  const monthWorkingDays = useMemo(() => {
    return calculateWorkingDaysInPeriod(
      { start: monthStartStr, end: monthEndStr },
      {
        workingDaysPerWeek: workingDays,
        workingDaysOfWeek,
        holidays: holidayDateStrings,
        joinDate: profile?.join_date,
      }
    );
  }, [monthStartStr, monthEndStr, workingDays, workingDaysOfWeek, holidayDateStrings, profile?.join_date]);

  // Gross and Net Capacity for Month
  const grossMonthCapacity = useMemo(
    () => calculateGrossCapacity(monthWorkingDays, shiftHours),
    [monthWorkingDays, shiftHours]
  );

  const leaveHoursMonth = useMemo(() => {
    return approvedLeavesMonth.reduce((sum: number, l: any) => {
      return sum + calculateLeaveHours(Number(l.days_count) || 0, Number(l.hours) || 0, shiftHours);
    }, 0);
  }, [approvedLeavesMonth, shiftHours]);

  const netMonthCapacity = useMemo(
    () => calculateNetCapacity(grossMonthCapacity, leaveHoursMonth),
    [grossMonthCapacity, leaveHoursMonth]
  );

  // Month Logged Hours
  const monthLoggedHours = useMemo(() => {
    return monthLogs.reduce((sum, l) => sum + (Number(l.hours) || 0), 0);
  }, [monthLogs]);

  // Today Logged Hours
  const todaySubmittedHours = useMemo(() => {
    return todayLogs
      .filter((l) => l.status === "submitted")
      .reduce((sum, l) => sum + (Number(l.hours) || 0), 0);
  }, [todayLogs]);

  const todayDraftCount = useMemo(() => {
    return todayLogs.filter((l) => l.status === "draft").length;
  }, [todayLogs]);

  // Month Utilization %
  const monthUtilizationPct = useMemo(() => {
    return calculateUtilizationPercentage(monthLoggedHours, netMonthCapacity);
  }, [monthLoggedHours, netMonthCapacity]);

  // Attendance & Punctuality (deduplicated by date so multi-session days count once)
  const attendanceByDate = useMemo(() => {
    const byDate = new Map<string, { hasClockIn: boolean; isLate: boolean }>();
    for (const a of monthAttendance) {
      if (!a.clock_in) continue;
      const cur = byDate.get(a.date);
      if (!cur) {
        byDate.set(a.date, { hasClockIn: true, isLate: !!a.is_late });
      } else if (a.is_late) {
        cur.isLate = true;
      }
    }
    return byDate;
  }, [monthAttendance]);

  const attendanceDaysCount = attendanceByDate.size;

  const onTimeAttendanceDaysCount = useMemo(() => {
    let count = 0;
    attendanceByDate.forEach((v) => {
      if (!v.isLate) count++;
    });
    return count;
  }, [attendanceByDate]);

  const attendanceRate = useMemo(() => {
    return calculateAttendanceRate(attendanceDaysCount, monthWorkingDays);
  }, [attendanceDaysCount, monthWorkingDays]);

  const punctualityRate = useMemo(() => {
    return calculatePunctualityRate(onTimeAttendanceDaysCount, attendanceDaysCount);
  }, [onTimeAttendanceDaysCount, attendanceDaysCount]);

  // Completed Tasks & On-time Delivery (Last 30 Days)
  const completedTasks = useMemo(() => {
    return myTasks.filter((t: any) => t.workflow_statuses?.category === "done");
  }, [myTasks]);

  const onTimeDeliveryRate = useMemo(() => {
    const withDueDate = completedTasks.filter((t: any) => !!t.due_date && !!t.completed_at);
    if (!withDueDate.length) return 100;
    const onTime = withDueDate.filter(
      (t: any) => parseISO(t.completed_at.slice(0, 10)) <= parseISO(t.due_date)
    ).length;
    return calculateOnTimeDeliveryRate(onTime, withDueDate.length);
  }, [completedTasks]);

  // Estimate Accuracy
  const estimateAccuracy = useMemo(() => {
    const valid = completedTasks.filter(
      (t: any) => Number(t.estimated_hours) > 0
    );
    if (!valid.length) return 1.0;
    // Map tasks to logged hours
    const taskLoggedHoursMap: Record<string, number> = {};
    monthLogs.forEach((l) => {
      if (l.task_id) {
        taskLoggedHoursMap[l.task_id] = (taskLoggedHoursMap[l.task_id] || 0) + Number(l.hours);
      }
    });

    const ratios = valid
      .map((t) => {
        const logged = taskLoggedHoursMap[t.id] || Number(t.estimated_hours);
        return calculateEstimateAccuracy(logged, Number(t.estimated_hours));
      })
      .filter((r): r is number => r !== null);

    if (!ratios.length) return 1.0;
    return Math.round((ratios.reduce((s, r) => s + r, 0) / ratios.length) * 100) / 100;
  }, [completedTasks, monthLogs]);

  // Tasks Due buckets
  const tasksDueCounts = useMemo(() => {
    let dueToday = 0;
    let dueThisWeek = 0;
    let overdue = 0;

    myTasks.forEach((t: any) => {
      if (t.workflow_statuses?.category === "done" || !t.due_date) return;
      if (t.due_date < today) overdue++;
      else if (t.due_date === today) dueToday++;
      else if (t.due_date <= weekEndStr) dueThisWeek++;
    });

    return { dueToday, dueThisWeek, overdue };
  }, [myTasks, today, weekEndStr]);

  // Log Streak Calculation
  const logStreak = useMemo(() => {
    const datesWithLogs = new Set(monthLogs.map((l) => l.log_date));
    let streak = 0;
    let d = new Date();
    // Count backward consecutively
    for (let i = 0; i < 30; i++) {
      const dateStr = format(d, "yyyy-MM-dd");
      // Skip non-working days from breaking streak
      if (!isWorkingDay(dateStr, workingDaysOfWeek, workingDays)) {
        d = subDays(d, 1);
        continue;
      }
      if (datesWithLogs.has(dateStr)) {
        streak++;
      } else if (dateStr < today) {
        break;
      }
      d = subDays(d, 1);
    }
    return streak;
  }, [monthLogs, workingDays, workingDaysOfWeek, today]);

  // Hours by Category
  const hoursByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    monthLogs.forEach((l) => {
      const cat = l.category || "General";
      map[cat] = (map[cat] || 0) + Number(l.hours);
    });
    return Object.entries(map).map(([category, hours]) => ({
      category: category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      hours: Math.round(hours * 10) / 10,
    }));
  }, [monthLogs]);

  // Hours by Project
  const hoursByProject = useMemo(() => {
    const map: Record<string, number> = {};
    monthLogs.forEach((l: any) => {
      const projName = l.projects?.name || "General / Unlinked";
      map[projName] = (map[projName] || 0) + Number(l.hours);
    });
    return Object.entries(map).map(([project, hours]) => ({
      project,
      hours: Math.round(hours * 10) / 10,
    }));
  }, [monthLogs]);

  // Recent 7 workdays submitted hours (derived from existing monthLogs)
  const recentDailyHours = useMemo(() => {
    const byDate: Record<string, number> = {};
    monthLogs.forEach((l: any) => {
      if (!l.log_date) return;
      byDate[l.log_date] = (byDate[l.log_date] || 0) + Number(l.hours || 0);
    });
    const days: { date: string; hours: number }[] = [];
    let cursor = new Date(`${today}T12:00:00`);
    let guard = 0;
    while (days.length < 7 && guard < 21) {
      const dow = cursor.getDay();
      const isWorkday = dow !== 0 && (dow !== 6 || workingDays === 6);
      if (isWorkday) {
        const key = format(cursor, "yyyy-MM-dd");
        days.unshift({
          date: key,
          hours: Math.round((byDate[key] || 0) * 100) / 100,
        });
      }
      cursor = subDays(cursor, 1);
      guard++;
    }
    return days;
  }, [monthLogs, today, workingDays]);

  return {
    today,
    shiftStart,
    shiftEnd,
    shiftHours,
    todayAttendance,
    todayAttendanceRecords,
    todayBreaks,
    todayObligations,
    todayApprovedLeave,
    todayHourlyLeaveCap,
    loadingAttendance,
    todayStandup,
    todayLogs,
    todaySubmittedHours,
    todayDraftCount,
    monthWorkingDays,
    monthLoggedHours,
    netMonthCapacity,
    monthUtilizationPct,
    utilizationBand: classifyUtilization(monthUtilizationPct),
    utilizationColors: getUtilizationRAGColor(classifyUtilization(monthUtilizationPct)),
    attendanceRate,
    punctualityRate,
    logStreak,
    tasksDueCounts,
    onTimeDeliveryRate,
    estimateAccuracy,
    leaveBalances,
    annualLeaveEntitlement,
    myTasks,
    myProjects,
    hasTeammates,
    hoursByCategory,
    hoursByProject,
    recentDailyHours,
    unacknowledgedAutoClockout,
    standupMutation,
    acknowledgeAutoClockoutMutation,
  };
}
