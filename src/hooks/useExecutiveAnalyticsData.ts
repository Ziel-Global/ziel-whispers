import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { formatDate, formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { useWorkSettings, getPKTDateString } from "@/hooks/useWorkSettings";
import { useAnalyticsFilters, ResolvedDateRange } from "@/hooks/useAnalyticsFilters";
import {
  calculateWorkingDaysInPeriod,
  calculateShiftHoursPerDay,
  calculateGrossCapacity,
  calculateLeaveHours,
  calculateNetCapacity,
  calculateUtilizationPercentage,
  calculateAttendanceRate,
  calculateOnTimeDeliveryRate,
  calculateScheduleVariance,
  classifyUtilization,
  getUtilizationRAGColor,
} from "@/lib/metrics";
import {
  parseISO,
  differenceInDays,
  eachWeekOfInterval,
  eachMonthOfInterval,
  endOfWeek,
  endOfMonth,
  format,
} from "date-fns";
import { toSlug } from "@/lib/utils";
import { useKpiTargets } from "@/lib/kpiTargetConfig";

export interface ExecutiveKpiItem {
  id: string;
  title: string;
  value: string | number;
  unit?: string;
  subValue?: string;
  deltaPercent?: number; // vs prior period comparison window
  target?: string;
  targetMet: boolean;
  status: "success" | "warning" | "danger" | "neutral";
  formula: string;
}

export interface NeedsAttentionItem {
  id: string;
  type: "project_at_risk" | "stale_blocker" | "burnout_risk" | "underutilized";
  title: string;
  subtitle: string;
  metric: string;
  severity: "danger" | "warning";
  linkUrl?: string;
}

export function useExecutiveAnalyticsData() {
  const { t, i18n } = useTranslation("analytics");
  const filterHook = useAnalyticsFilters();
  const kpiTargets = useKpiTargets();
  const { filters, resolvedRange } = filterHook;
  const today = getPKTDateString();
  const {
    tenantShiftStart,
    tenantShiftEnd,
    workingDays: orgWorkingDays,
    breakMinutes,
  } = useWorkSettings();

  const { startDate, endDate, comparisonStartDate, comparisonEndDate } = resolvedRange;

  // 1. Fetch Users (employees and managers only — exclude admins, platform admins, and clients)
  const { data: users = [], isLoading: isLoadingUsers } = useQuery({
    queryKey: ["executive-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, role, designation, department, join_date, status, avatar_url, shift_start, shift_end, has_custom_shift, working_days")
        .in("role", [...WORKFORCE_ROLES])
        .order("full_name");
      if (error) throw error;
      return (data || []).filter((u) => isWorkforceMember(u));
    },
  });

  // 1b. Fetch Company Holidays in Period (Blueprint 1.4)
  const { data: holidays = [] } = useQuery({
    queryKey: ["executive-holidays", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("holidays" as any)
        .select("date")
        .gte("date", startDate)
        .lte("date", endDate);
      if (error) return [];
      return (data || []).map((h: any) => String(h.date).slice(0, 10));
    },
  });

  // 2. Fetch Projects and Sprints
  const { data: projects = [], isLoading: isLoadingProjects } = useQuery({
    queryKey: ["executive-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, status, budget_hours, baseline_end_date, client_id, is_billable, billing_type, clients(name)")
        .order("name");
      if (error) throw error;
      return data || [];
    },
  });

  // 3. Fetch Primary Period Daily Logs
  const { data: currentLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["executive-logs", startDate, endDate, filters.projectId],
    queryFn: async () => {
      let query = supabase
        .from("daily_logs")
        .select("id, user_id, project_id, task_id, log_date, hours, category, status, submitted_at, users(department), projects(client_id, is_billable, name, clients(name))")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .in("status", ["submitted", "approved"]);

      if (filters.projectId) query = query.eq("project_id", filters.projectId);

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
  });

  // 4. Fetch Comparison Period Daily Logs (if comparison enabled)
  const { data: comparisonLogs = [] } = useQuery({
    queryKey: ["executive-logs-compare", comparisonStartDate, comparisonEndDate, filters.projectId],
    queryFn: async () => {
      if (!comparisonStartDate || !comparisonEndDate || filters.comparison === "none") return [];
      let query = supabase
        .from("daily_logs")
        .select("id, user_id, project_id, task_id, log_date, hours, status, projects(client_id, is_billable)")
        .gte("log_date", comparisonStartDate)
        .lte("log_date", comparisonEndDate)
        .in("status", ["submitted", "approved"]);

      if (filters.projectId) query = query.eq("project_id", filters.projectId);

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    enabled: !!comparisonStartDate && !!comparisonEndDate && filters.comparison !== "none",
  });

  // 5. Fetch Attendance for Current Period
  const { data: attendanceRecords = [] } = useQuery({
    queryKey: ["executive-attendance", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, date, clock_in, clock_out, work_mode, minutes_late, auto_clocked_out")
        .gte("date", startDate)
        .lte("date", endDate);
      if (error) throw error;
      return data || [];
    },
  });

  // 6. Fetch Today Attendance
  const { data: todayAttendance = [] } = useQuery({
    queryKey: ["executive-today-attendance", today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, clock_in, clock_out, work_mode")
        .eq("date", today);
      if (error) throw error;
      return data || [];
    },
  });

  // 7. Fetch Approved Leaves in Current Period
  const { data: leaveRequests = [] } = useQuery({
    queryKey: ["executive-leaves", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, user_id, start_date, end_date, hours, days_count, status")
        .eq("status", "approved")
        .lte("start_date", endDate)
        .gte("end_date", startDate);
      if (error) throw error;
      return data || [];
    },
  });

  // 8. Fetch Tasks in Scope (for On-Time Delivery, Sprint mapping, and Blockers)
  const { data: tasks = [] } = useQuery({
    queryKey: ["executive-tasks", filters.projectId],
    queryFn: async () => {
      let query = supabase
        .from("tasks")
        .select("id, title, project_id, sprint_id, assigned_to, status, status_id, due_date, completed_at, is_flagged, created_at, workflow_statuses:status_id(name, category)");

      if (filters.projectId) query = query.eq("project_id", filters.projectId);

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
  });

  // Filter scoped users based on department / role / userId
  const scopedUsers = useMemo(() => {
    return users.filter((u) => {
      if (filters.department && u.department !== filters.department) return false;
      if (filters.role && u.role !== filters.role && u.designation !== filters.role) return false;
      if (filters.userId && u.id !== filters.userId) return false;
      return true;
    });
  }, [users, filters.department, filters.role, filters.userId]);

  const activeEmployees = useMemo(() => {
    return scopedUsers.filter((u) => u.status === "active");
  }, [scopedUsers]);

  const activeUserIds = useMemo(() => new Set(activeEmployees.map((u) => u.id)), [activeEmployees]);
  const hasUserFilter = !!(filters.department || filters.role || filters.userId);

  // Normalize workMode helper
  const matchesWorkMode = (rawMode?: string | null) => {
    if (filters.workMode === "all") return true;
    const m = (rawMode || "").toLowerCase();
    if (filters.workMode === "onsite") return m === "onsite" || m === "office";
    if (filters.workMode === "remote") return m === "remote" || m === "wfh";
    return true;
  };

  // Attendance work mode lookup by (user_id + date) for filtering logs by workMode
  const attendanceModeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attendanceRecords) {
      if (a.user_id && a.date && a.work_mode) {
        map.set(`${a.user_id}_${a.date}`, a.work_mode);
      }
    }
    return map;
  }, [attendanceRecords]);

  // Task sprint lookup for filtering logs by sprintId
  const taskSprintMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const t of tasks) {
      map.set(t.id, (t as any).sprint_id || null);
    }
    return map;
  }, [tasks]);

  // Scoped Projects (filtered by clientId, projectId, billableOnly)
  const scopedProjects = useMemo(() => {
    return projects.filter((p) => {
      if (filters.clientId && p.client_id !== filters.clientId) return false;
      if (filters.projectId && p.id !== filters.projectId) return false;
      if (filters.billableOnly && p.is_billable === false) return false;
      return true;
    });
  }, [projects, filters.clientId, filters.projectId, filters.billableOnly]);

  const scopedProjectIds = useMemo(() => new Set(scopedProjects.map((p) => p.id)), [scopedProjects]);

  // Scoped Logs (apply all Global Filter Bar dimensions)
  const scopedLogs = useMemo(() => {
    return currentLogs.filter((l: any) => {
      if (l.user_id && !activeUserIds.has(l.user_id)) return false;
      if (filters.clientId && l.projects?.client_id !== filters.clientId) return false;
      if (filters.projectId && l.project_id !== filters.projectId) return false;
      if (filters.billableOnly && l.projects?.is_billable === false) return false;
      if (filters.sprintId) {
        if (!l.task_id || taskSprintMap.get(l.task_id) !== filters.sprintId) return false;
      }
      if (filters.workMode !== "all") {
        const mode = attendanceModeMap.get(`${l.user_id}_${l.log_date}`);
        if (!matchesWorkMode(mode)) return false;
      }
      return true;
    });
  }, [currentLogs, activeUserIds, filters.clientId, filters.projectId, filters.billableOnly, filters.sprintId, filters.workMode, taskSprintMap, attendanceModeMap]);

  // Scoped Comparison Logs
  const scopedComparisonLogs = useMemo(() => {
    return comparisonLogs.filter((l: any) => {
      if (l.user_id && !activeUserIds.has(l.user_id)) return false;
      if (filters.clientId && l.projects?.client_id !== filters.clientId) return false;
      if (filters.projectId && l.project_id !== filters.projectId) return false;
      if (filters.billableOnly && l.projects?.is_billable === false) return false;
      if (filters.sprintId && (!l.task_id || taskSprintMap.get(l.task_id) !== filters.sprintId)) return false;
      return true;
    });
  }, [comparisonLogs, activeUserIds, filters.clientId, filters.projectId, filters.billableOnly, filters.sprintId, taskSprintMap]);

  // Scoped Tasks
  const scopedTasks = useMemo(() => {
    return tasks.filter((t: any) => {
      if ((filters.clientId || filters.projectId || filters.billableOnly) && !scopedProjectIds.has(t.project_id)) {
        return false;
      }
      if (filters.sprintId && t.sprint_id !== filters.sprintId) return false;
      if (hasUserFilter && t.assigned_to && !activeUserIds.has(t.assigned_to)) return false;
      return true;
    });
  }, [tasks, filters.clientId, filters.projectId, filters.billableOnly, filters.sprintId, scopedProjectIds, hasUserFilter, activeUserIds]);

  // Scoped Leave Requests (only for scoped active workforce)
  const scopedLeaveRequests = useMemo(() => {
    return leaveRequests.filter((r) => !!r.user_id && activeUserIds.has(r.user_id));
  }, [leaveRequests, activeUserIds]);

  // Capacity Math (Blueprint Section 1.4 Single Source of Truth)
  const defaultShiftHours = useMemo(
    () => calculateShiftHoursPerDay(tenantShiftStart || "09:00", tenantShiftEnd || "18:00", breakMinutes),
    [tenantShiftStart, tenantShiftEnd, breakMinutes]
  );

  const workingDaysCount = useMemo(() => {
    return calculateWorkingDaysInPeriod(
      { start: startDate, end: endDate },
      { workingDaysPerWeek: orgWorkingDays || 5, holidays }
    );
  }, [startDate, endDate, orgWorkingDays, holidays]);

  // Per-employee capacity map (accounts for join_date, per-user shift & working_days, holidays, and clipped approved leaves)
  const userCapacityMap = useMemo(() => {
    const map = new Map<string, { gross: number; leave: number; net: number; workingDays: number; shiftHours: number }>();

    const leavesByUser = new Map<string, typeof scopedLeaveRequests>();
    for (const r of scopedLeaveRequests) {
      if (!r.user_id) continue;
      const list = leavesByUser.get(r.user_id) || [];
      list.push(r);
      leavesByUser.set(r.user_id, list);
    }

    for (const u of activeEmployees) {
      const uWorkingDaysPerWeek = Number((u as any).working_days) || orgWorkingDays || 5;
      const uShiftHours = (u as any).has_custom_shift && (u as any).shift_start && (u as any).shift_end
        ? calculateShiftHoursPerDay((u as any).shift_start, (u as any).shift_end, breakMinutes)
        : defaultShiftHours;

      const uWorkDays = calculateWorkingDaysInPeriod(
        { start: startDate, end: endDate },
        { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: u.join_date }
      );
      const gross = calculateGrossCapacity(uWorkDays, uShiftHours);

      let uLeaveHours = 0;
      for (const lr of leavesByUser.get(u.id) || []) {
        if (lr.hours && Number(lr.hours) > 0) {
          uLeaveHours += Number(lr.hours);
        } else {
          const clippedStart = lr.start_date > startDate ? lr.start_date : startDate;
          const clippedEnd = lr.end_date < endDate ? lr.end_date : endDate;
          if (clippedStart <= clippedEnd) {
            const leaveWorkDays = calculateWorkingDaysInPeriod(
              { start: clippedStart, end: clippedEnd },
              { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: u.join_date }
            );
            uLeaveHours += calculateLeaveHours(leaveWorkDays, 0, uShiftHours);
          }
        }
      }

      const net = calculateNetCapacity(gross, uLeaveHours);
      map.set(u.id, { gross, leave: uLeaveHours, net, workingDays: uWorkDays, shiftHours: uShiftHours });
    }

    return map;
  }, [activeEmployees, scopedLeaveRequests, startDate, endDate, orgWorkingDays, holidays, breakMinutes, defaultShiftHours]);

  const { totalGrossCapacity, totalLeaveHours, totalNetCapacity } = useMemo(() => {
    let gross = 0;
    let leave = 0;
    let net = 0;
    userCapacityMap.forEach((c) => {
      gross += c.gross;
      leave += c.leave;
      net += c.net;
    });
    return {
      totalGrossCapacity: Math.round(gross * 100) / 100,
      totalLeaveHours: Math.round(leave * 100) / 100,
      totalNetCapacity: Math.round(net * 100) / 100,
    };
  }, [userCapacityMap]);

  const shiftHours = defaultShiftHours;

  // Logged Hours Aggregation
  const { totalLoggedHours, totalBillableHours } = useMemo(() => {
    let logged = 0;
    let billable = 0;

    for (const l of scopedLogs) {
      const h = Number((l as any).hours) || 0;
      const isBillable = (l as any).projects?.is_billable ?? true;
      logged += h;
      billable += isBillable ? h : 0;
    }
    return { totalLoggedHours: logged, totalBillableHours: billable };
  }, [scopedLogs]);

  // Prior period logged hours for delta
  const comparisonLoggedHours = useMemo(() => {
    return scopedComparisonLogs.reduce((acc, l: any) => acc + (Number(l.hours) || 0), 0);
  }, [scopedComparisonLogs]);

  // Utilization Calculations
  const companyUtilization = useMemo(() => {
    return calculateUtilizationPercentage(totalLoggedHours, totalNetCapacity);
  }, [totalLoggedHours, totalNetCapacity]);

  const billableUtilization = useMemo(() => {
    return calculateUtilizationPercentage(totalBillableHours, totalNetCapacity);
  }, [totalBillableHours, totalNetCapacity]);

  const priorNetCapacity = useMemo(() => {
    if (!comparisonStartDate || !comparisonEndDate || filters.comparison === "none") return 0;
    let priorCap = 0;
    for (const u of activeEmployees) {
      const uWorkingDaysPerWeek = Number((u as any).working_days) || orgWorkingDays || 5;
      const uShiftHours = (u as any).has_custom_shift && (u as any).shift_start && (u as any).shift_end
        ? calculateShiftHoursPerDay((u as any).shift_start, (u as any).shift_end, breakMinutes)
        : defaultShiftHours;
      const uPriorDays = calculateWorkingDaysInPeriod(
        { start: comparisonStartDate, end: comparisonEndDate },
        { workingDaysPerWeek: uWorkingDaysPerWeek, joinDate: u.join_date }
      );
      priorCap += calculateGrossCapacity(uPriorDays, uShiftHours);
    }
    return priorCap;
  }, [activeEmployees, comparisonStartDate, comparisonEndDate, filters.comparison, orgWorkingDays, breakMinutes, defaultShiftHours]);

  const priorUtilization = useMemo(() => {
    if (!priorNetCapacity || filters.comparison === "none") return null;
    return calculateUtilizationPercentage(comparisonLoggedHours, priorNetCapacity);
  }, [comparisonLoggedHours, priorNetCapacity, filters.comparison]);

  const utilizationDelta = useMemo(() => {
    if (priorUtilization === null) return undefined;
    return Number((companyUtilization - priorUtilization).toFixed(1));
  }, [companyUtilization, priorUtilization]);

  // Today's Attendance & WFH (scoped to activeEmployees + workMode, excluding staff on approved leave today)
  const { attendanceRateToday, onsiteCount, remoteCount, clockedInCount, todayAttendanceDetail } = useMemo(() => {
    const onLeaveToday = new Set<string>();
    for (const lr of scopedLeaveRequests) {
      if (lr.user_id && !lr.hours && lr.start_date <= today && lr.end_date >= today) {
        onLeaveToday.add(lr.user_id);
      }
    }
    const expectedTodayCount = Math.max(0, activeEmployees.length - onLeaveToday.size);
    const userMap = new Map(activeEmployees.map((u) => [u.id, u]));
    const clockedIn = todayAttendance.filter(
      (a) => !!a.clock_in && !!a.user_id && activeUserIds.has(a.user_id) && matchesWorkMode(a.work_mode)
    );
    const onsite = clockedIn.filter((a) => {
      const m = (a.work_mode || "").toLowerCase();
      return m === "onsite" || m === "office";
    }).length;
    const remote = clockedIn.filter((a) => {
      const m = (a.work_mode || "").toLowerCase();
      return m === "remote" || m === "wfh";
    }).length;
    const rate = expectedTodayCount > 0 ? Math.min(100, (clockedIn.length / expectedTodayCount) * 100) : 0;
    const detail = clockedIn.map((a) => {
      const u = userMap.get(a.user_id!);
      return {
        id: a.id,
        name: u?.full_name || "Employee",
        department: u?.department || "General",
        workMode: (a.work_mode || "onsite").toLowerCase(),
        clockIn: a.clock_in,
      };
    });
    return {
      attendanceRateToday: Math.round(rate),
      onsiteCount: onsite,
      remoteCount: remote,
      clockedInCount: clockedIn.length,
      todayAttendanceDetail: detail,
    };
  }, [todayAttendance, activeEmployees, activeUserIds, scopedLeaveRequests, today, filters.workMode]);

  // On-time task delivery
  const { onTimeRate, completedTasksCount } = useMemo(() => {
    let completed = 0;
    let onTime = 0;

    for (const t of scopedTasks) {
      if (t.completed_at) {
        completed++;
        if (t.due_date) {
          const completedDate = t.completed_at.slice(0, 10);
          if (completedDate <= t.due_date) onTime++;
        } else {
          onTime++;
        }
      }
    }
    return {
      onTimeRate: completed > 0 ? Math.round((onTime / completed) * 100) : 100,
      completedTasksCount: completed,
    };
  }, [scopedTasks]);

  // Blockers
  const { openBlockersCount, staleBlockersCount } = useMemo(() => {
    let open = 0;
    let stale = 0;
    const now = new Date();

    for (const t of scopedTasks) {
      if (t.is_flagged) {
        open++;
        const daysOld = t.created_at ? differenceInDays(now, parseISO(t.created_at)) : 1;
        if (daysOld >= 3) stale++;
      }
    }
    return { openBlockersCount: open, staleBlockersCount: stale };
  }, [scopedTasks]);

  // Active Projects Breakdown
  const { activeProjectsCount, delayedProjectsCount, healthyProjectsCount } = useMemo(() => {
    const active = scopedProjects.filter((p) => p.status === "active");
    let delayed = 0;
    for (const p of active) {
      if (p.baseline_end_date && p.baseline_end_date < today) delayed++;
    }
    return {
      activeProjectsCount: active.length,
      delayedProjectsCount: delayed,
      healthyProjectsCount: Math.max(0, active.length - delayed),
    };
  }, [scopedProjects, today]);

  // Log Compliance % (Blueprint 1.4 & 1.2 Data Trust Score: working days with submitted log / expected working days)
  const logComplianceRate = useMemo(() => {
    if (activeEmployees.length === 0) return 0;
    const effectiveEnd = endDate < today ? endDate : today;
    if (effectiveEnd < startDate) return 0;

    let expectedEmployeeDays = 0;
    userCapacityMap.forEach((cap) => {
      const leaveDays = cap.shiftHours > 0 ? cap.leave / cap.shiftHours : 0;
      expectedEmployeeDays += Math.max(0, cap.workingDays - leaveDays);
    });
    if (expectedEmployeeDays <= 0) return 0;

    const loggedUserDays = new Set<string>();
    for (const l of scopedLogs) {
      if (l.user_id && l.log_date && l.log_date <= effectiveEnd) {
        loggedUserDays.add(`${l.user_id}_${l.log_date}`);
      }
    }
    return Math.min(100, Math.round((loggedUserDays.size / expectedEmployeeDays) * 100));
  }, [activeEmployees.length, startDate, endDate, today, userCapacityMap, scopedLogs]);

  // Bench Hours (Blueprint 2.1: Net capacity minus logged hours, ONLY for staff with utilization < 50%)
  const benchHours = useMemo(() => {
    const userLogMap = new Map<string, number>();
    for (const l of scopedLogs) {
      if (l.user_id) {
        userLogMap.set(l.user_id, (userLogMap.get(l.user_id) || 0) + (Number((l as any).hours) || 0));
      }
    }
    let totalBench = 0;
    for (const u of activeEmployees) {
      const cap = userCapacityMap.get(u.id)?.net || 0;
      if (cap <= 0) continue;
      const logged = userLogMap.get(u.id) || 0;
      const utilPct = (logged / cap) * 100;
      if (utilPct < 50) {
        totalBench += Math.max(0, cap - logged);
      }
    }
    return totalBench;
  }, [activeEmployees, scopedLogs, userCapacityMap]);

  // 10 Executive KPI Cards (Section 2.1)
  const kpiCards: ExecutiveKpiItem[] = useMemo(() => {
    return [
      {
        id: "active_employees",
        title: t("hookKpis.exec.activeHeadcountTitle"),
        value: activeEmployees.length,
        unit: t("hookKpis.units.staff"),
        subValue: t("hookKpis.exec.activeHeadcountSub", { total: formatNumber(scopedUsers.length) }),
        target: t("hookKpis.exec.activeHeadcountTarget"),
        targetMet: true,
        status: "neutral",
        formula: t("hookKpis.exec.activeHeadcountFormula"),
      },
      {
        id: "company_utilization",
        title: t("hookKpis.exec.companyUtilTitle"),
        value: companyUtilization,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.exec.companyUtilSub", {
          logged: formatHours(Math.round(totalLoggedHours), 0),
          cap: formatHours(Math.round(totalNetCapacity), 0),
        }),
        deltaPercent: utilizationDelta,
        target: `${formatPercent(kpiTargets.companyUtilizationMin)} – ${formatPercent(kpiTargets.companyUtilizationMax)}`,
        targetMet:
          companyUtilization >= kpiTargets.companyUtilizationMin &&
          companyUtilization <= kpiTargets.companyUtilizationMax,
        status:
          companyUtilization >= kpiTargets.companyUtilizationMin &&
          companyUtilization <= kpiTargets.companyUtilizationMax
            ? "success"
            : companyUtilization > kpiTargets.companyUtilizationMax
            ? "danger"
            : "warning",
        formula: t("hookKpis.exec.companyUtilFormula"),
      },
      {
        id: "billable_utilization",
        title: t("hookKpis.exec.billableUtilTitle"),
        value: billableUtilization,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.exec.billableUtilSub", { hours: formatHours(Math.round(totalBillableHours), 0) }),
        target: `≥ ${formatPercent(kpiTargets.billableUtilizationTarget)}`,
        targetMet: billableUtilization >= kpiTargets.billableUtilizationTarget,
        status: billableUtilization >= kpiTargets.billableUtilizationTarget ? "success" : "warning",
        formula: t("hookKpis.exec.billableUtilFormula"),
      },
      {
        id: "active_projects",
        title: t("hookKpis.exec.activeProjectsTitle"),
        value: activeProjectsCount,
        unit: t("hookKpis.units.projects"),
        subValue: t("hookKpis.exec.activeProjectsSub", { count: formatNumber(healthyProjectsCount) }),
        target: t("hookKpis.exec.activeProjectsTarget"),
        targetMet: true,
        status: "neutral",
        formula: t("hookKpis.exec.activeProjectsFormula"),
      },
      {
        id: "projects_at_risk",
        title: t("hookKpis.exec.projectsAtRiskTitle"),
        value: delayedProjectsCount,
        unit: t("hookKpis.units.projects"),
        subValue: t("hookKpis.exec.projectsAtRiskSub", {
          pct: formatPercent(activeProjectsCount > 0 ? Math.round((delayedProjectsCount / activeProjectsCount) * 100) : 0),
        }),
        target: t("hookKpis.exec.projectsAtRiskTarget"),
        targetMet: activeProjectsCount === 0 || (delayedProjectsCount / activeProjectsCount) * 100 < 15,
        status:
          activeProjectsCount === 0 || (delayedProjectsCount / activeProjectsCount) * 100 < 15
            ? "success"
            : "danger",
        formula: t("hookKpis.exec.projectsAtRiskFormula"),
      },
      {
        id: "today_attendance",
        title: t("hookKpis.exec.todayAttendanceTitle"),
        value: attendanceRateToday,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.exec.todayAttendanceSub", {
          present: formatNumber(clockedInCount),
          onsite: formatNumber(onsiteCount),
          remote: formatNumber(remoteCount),
        }),
        target: t("hookKpis.exec.todayAttendanceTarget"),
        targetMet: attendanceRateToday >= 90,
        status: attendanceRateToday >= 90 ? "success" : "warning",
        formula: t("hookKpis.exec.todayAttendanceFormula"),
      },
      {
        id: "log_compliance",
        title: t("hookKpis.exec.logComplianceTitle"),
        value: logComplianceRate,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.exec.logComplianceSub", { hours: formatHours(Math.round(totalLoggedHours), 0) }),
        target: `≥ ${formatPercent(kpiTargets.logComplianceTarget)}`,
        targetMet: logComplianceRate >= kpiTargets.logComplianceTarget,
        status: logComplianceRate >= kpiTargets.logComplianceTarget ? "success" : "warning",
        formula: t("hookKpis.exec.logComplianceFormula"),
      },
      {
        id: "on_time_delivery",
        title: t("hookKpis.exec.onTimeDeliveryTitle"),
        value: onTimeRate,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.exec.onTimeDeliverySub", { count: formatNumber(completedTasksCount) }),
        target: `≥ ${formatPercent(kpiTargets.onTimeDeliveryTarget)}`,
        targetMet: onTimeRate >= kpiTargets.onTimeDeliveryTarget,
        status: onTimeRate >= kpiTargets.onTimeDeliveryTarget ? "success" : "warning",
        formula: t("hookKpis.exec.onTimeDeliveryFormula"),
      },
      {
        id: "open_blockers",
        title: t("hookKpis.exec.openBlockersTitle"),
        value: openBlockersCount,
        unit: t("hookKpis.units.tasks"),
        subValue: t("hookKpis.exec.openBlockersSub", { count: formatNumber(staleBlockersCount) }),
        target: t("hookKpis.exec.openBlockersTarget"),
        targetMet: staleBlockersCount === 0,
        status: staleBlockersCount === 0 ? "success" : "danger",
        formula: t("hookKpis.exec.openBlockersFormula"),
      },
      {
        id: "bench_hours",
        title: t("hookKpis.exec.benchHoursTitle"),
        value: Math.round(benchHours),
        unit: t("hookKpis.units.hrs"),
        subValue: t("hookKpis.exec.benchHoursSub", {
          pct: formatPercent(totalNetCapacity > 0 ? Math.round((benchHours / totalNetCapacity) * 100) : 0),
        }),
        target: t("hookKpis.exec.benchHoursTarget"),
        targetMet: totalNetCapacity > 0 && (benchHours / totalNetCapacity) <= 0.05,
        status: (benchHours / (totalNetCapacity || 1)) <= 0.1 ? "success" : "warning",
        formula: t("hookKpis.exec.benchHoursFormula"),
      },
    ];
  }, [
    t,
    i18n.language,
    activeEmployees.length,
    scopedUsers.length,
    companyUtilization,
    totalLoggedHours,
    totalNetCapacity,
    utilizationDelta,
    billableUtilization,
    totalBillableHours,
    activeProjectsCount,
    healthyProjectsCount,
    delayedProjectsCount,
    attendanceRateToday,
    clockedInCount,
    onsiteCount,
    remoteCount,
    logComplianceRate,
    onTimeRate,
    completedTasksCount,
    openBlockersCount,
    staleBlockersCount,
    benchHours,
    kpiTargets,
  ]);

  // "Needs Attention Now" Exception Items
  const needsAttentionItems: NeedsAttentionItem[] = useMemo(() => {
    const list: NeedsAttentionItem[] = [];

    // 1. Projects delayed or past baseline
    scopedProjects.forEach((p) => {
      if (p.status === "active" && p.baseline_end_date && p.baseline_end_date < today) {
        list.push({
          id: `proj-${p.id}`,
          type: "project_at_risk",
          title: p.name,
          subtitle: t("hookKpis.exec.pastBaselineSub", { date: formatDate(p.baseline_end_date) }),
          metric: t("hookKpis.exec.delayedMetric"),
          severity: "danger",
          linkUrl: `/projects/${toSlug(p.name) || p.id}`,
        });
      }
    });

    // 2. Stale Blockers
    scopedTasks.forEach((tTask) => {
      if (tTask.is_flagged) {
        const daysOld = tTask.created_at ? differenceInDays(new Date(), parseISO(tTask.created_at)) : 1;
        if (daysOld >= 3) {
          list.push({
            id: `task-${tTask.id}`,
            type: "stale_blocker",
            title: tTask.title,
            subtitle: t("hookKpis.exec.blockedDaysSub", { days: formatNumber(daysOld) }),
            metric: t("hookKpis.exec.staleDaysMetric", { days: formatNumber(daysOld) }),
            severity: "danger",
          });
        }
      }
    });

    return list.slice(0, 6);
  }, [scopedProjects, scopedTasks, today, t, i18n.language]);

  // Chart Data Collections (sorted descending)
  const clientHoursDistribution = useMemo(() => {
    const clientMap = new Map<string, number>();
    for (const l of scopedLogs) {
      const clientName = (l.projects as any)?.clients?.name || (l.projects as any)?.name || "Direct / Internal";
      const hours = Number((l as any).hours) || 0;
      clientMap.set(clientName, (clientMap.get(clientName) || 0) + hours);
    }
    return Array.from(clientMap.entries())
      .map(([client, hours]) => ({
        name: client,
        hours: Math.round(hours),
      }))
      .sort((a, b) => b.hours - a.hours);
  }, [scopedLogs]);

  const categoryDistribution = useMemo(() => {
    const catMap = new Map<string, number>();
    for (const l of scopedLogs) {
      const cat = l.category || "General";
      const hours = Number((l as any).hours) || 0;
      catMap.set(cat, (catMap.get(cat) || 0) + hours);
    }
    return Array.from(catMap.entries())
      .map(([name, hours]) => ({
        name,
        hours: Math.round(hours),
      }))
      .sort((a, b) => b.hours - a.hours);
  }, [scopedLogs]);

  // Department Utilization Breakdown
  const departmentBreakdown = useMemo(() => {
    const deptMap = new Map<string, { logged: number; capacity: number; staffCount: number }>();

    for (const u of activeEmployees) {
      const dept = u.department || "General";
      const curr = deptMap.get(dept) || { logged: 0, capacity: 0, staffCount: 0 };
      curr.staffCount++;
      curr.capacity += userCapacityMap.get(u.id)?.net || 0;
      deptMap.set(dept, curr);
    }

    for (const l of scopedLogs) {
      const dept = (l.users as any)?.department || "General";
      const curr = deptMap.get(dept);
      if (curr) {
        curr.logged += Number((l as any).hours) || 0;
      }
    }

    return Array.from(deptMap.entries()).map(([department, data]) => {
      const rate = calculateUtilizationPercentage(data.logged, data.capacity);
      return {
        department,
        loggedHours: Math.round(data.logged),
        capacityHours: Math.round(data.capacity),
        utilizationRate: Math.round(rate),
        staffCount: data.staffCount,
      };
    }).sort((a, b) => b.utilizationRate - a.utilizationRate);
  }, [activeEmployees, scopedLogs, userCapacityMap]);

  // Individual Utilization Roster (Top/Bottom 10)
  const individualUtilization = useMemo(() => {
    const userLogMap = new Map<string, number>();
    for (const l of scopedLogs) {
      if (l.user_id) {
        userLogMap.set(l.user_id, (userLogMap.get(l.user_id) || 0) + (Number((l as any).hours) || 0));
      }
    }

    const todayModeByUser = new Map<string, string>();
    for (const a of todayAttendanceDetail) {
      if ((a as any).userId) {
        todayModeByUser.set(
          (a as any).userId,
          a.workMode === "remote" || a.workMode === "wfh" ? "Remote" : "Onsite"
        );
      }
    }

    return activeEmployees.map((u) => {
      const logged = userLogMap.get(u.id) || 0;
      const personalNetCap = userCapacityMap.get(u.id)?.net || 0;
      const rate = Math.round(calculateUtilizationPercentage(logged, personalNetCap));
      const mode =
        todayModeByUser.get(u.id) ||
        ((u as any).remote_access ? "Remote" : "Onsite");
      return {
        id: u.id,
        name: u.full_name || "Employee",
        designation: (u as any).designation || "Team member",
        department: u.department || "General",
        avatarUrl: u.avatar_url,
        workMode: mode,
        loggedHours: Math.round(logged),
        netCapacity: Math.round(personalNetCap),
        utilizationRate: rate,
        band: classifyUtilization(rate),
      };
    }).sort((a, b) => b.utilizationRate - a.utilizationRate);
  }, [activeEmployees, scopedLogs, userCapacityMap, todayAttendanceDetail]);

  // Real Utilisation Trend across selected period (monthly if > 62 days, else weekly)
  const utilizationTrend = useMemo(() => {
    const startObj = parseISO(startDate);
    const endObj = parseISO(endDate);
    const spanDays = Math.max(1, differenceInDays(endObj, startObj) + 1);
    const useMonthly = spanDays > 62;
    const intervals = useMonthly
      ? eachMonthOfInterval({ start: startObj, end: endObj })
      : eachWeekOfInterval({ start: startObj, end: endObj }, { weekStartsOn: 1 });

    const targetVal = kpiTargets.companyUtilizationMin || 80;
    const empCount = Math.max(1, activeEmployees.length);

    return intervals.slice(-8).map((bucketStart) => {
      const rawEnd = useMonthly
        ? endOfMonth(bucketStart)
        : endOfWeek(bucketStart, { weekStartsOn: 1 });
      const bStartStr = format(bucketStart < startObj ? startObj : bucketStart, "yyyy-MM-dd");
      const bEndStr = format(rawEnd > endObj ? endObj : rawEnd, "yyyy-MM-dd");

      const bucketLogged = scopedLogs
        .filter((l: any) => l.log_date >= bStartStr && l.log_date <= bEndStr)
        .reduce((sum: number, l: any) => sum + (Number(l.hours) || 0), 0);

      const workDays = calculateWorkingDaysInPeriod(
        { start: bStartStr, end: bEndStr },
        { workingDaysPerWeek: orgWorkingDays || 5 }
      );
      const bucketCap = empCount * calculateGrossCapacity(workDays, defaultShiftHours);
      const actual =
        bucketCap > 0
          ? Math.min(100, Math.round(calculateUtilizationPercentage(bucketLogged, bucketCap)))
          : 0;

      return {
        label: useMonthly ? format(bucketStart, "MMM") : format(bucketStart, "MMM d"),
        actual,
        target: targetVal,
      };
    });
  }, [
    startDate,
    endDate,
    scopedLogs,
    activeEmployees.length,
    orgWorkingDays,
    defaultShiftHours,
    kpiTargets.companyUtilizationMin,
  ]);

  const overUtilizedList = useMemo(() => {
    return individualUtilization.filter((u) => u.utilizationRate > kpiTargets.companyUtilizationMax).slice(0, 10);
  }, [individualUtilization, kpiTargets.companyUtilizationMax]);

  const underUtilizedList = useMemo(() => {
    return individualUtilization.filter((u) => u.utilizationRate < 70).slice(0, 10);
  }, [individualUtilization]);

  const benchReportList = useMemo(() => {
    // Blueprint 2.2: Free allocation / capacity > 30% => utilizationRate < 70%
    return individualUtilization.filter((u) => u.utilizationRate < 70);
  }, [individualUtilization]);

  // 5-bucket Utilization Histogram
  const utilizationHistogram = useMemo(() => {
    const buckets = [
      { band: "< 40%", count: 0, color: "#ef4444" },
      { band: "40% – 60%", count: 0, color: "#f59e0b" },
      { band: "60% – 80%", count: 0, color: "#3b82f6" },
      { band: "80% – 100%", count: 0, color: "#10b981" },
      { band: "> 100%", count: 0, color: "#8b5cf6" },
    ];

    for (const u of individualUtilization) {
      if (u.utilizationRate < 40) buckets[0].count++;
      else if (u.utilizationRate <= 60) buckets[1].count++;
      else if (u.utilizationRate <= 80) buckets[2].count++;
      else if (u.utilizationRate <= 100) buckets[3].count++;
      else buckets[4].count++;
    }

    return buckets;
  }, [individualUtilization]);

  return {
    filterHook,
    isLoading: isLoadingUsers || isLoadingProjects || isLoadingLogs,
    kpiCards,
    needsAttentionItems,
    clientHoursDistribution,
    categoryDistribution,
    departmentBreakdown,
    individualUtilization,
    overUtilizedList,
    underUtilizedList,
    benchReportList,
    utilizationHistogram,
    utilizationTrend,
    drilldownData: {
      activeProjects: scopedProjects
        .filter((p) => p.status === "active")
        .map((p) => ({
          id: p.id,
          slug: toSlug(p.name),
          name: p.name,
          clientName: (p.clients as any)?.name || "Direct / Internal",
          baselineEndDate: p.baseline_end_date,
          isDelayed: !!p.baseline_end_date && p.baseline_end_date < today,
        })),
      todayAttendance: todayAttendanceDetail,
      clientHours: clientHoursDistribution,
    },
    summary: {
      totalLoggedHours,
      totalBillableHours,
      totalNetCapacity,
      companyUtilization,
      billableUtilization,
      attendanceRateToday,
      onsiteCount,
      remoteCount,
      activeProjectsCount,
      delayedProjectsCount,
      logComplianceRate,
    },
  };
}

