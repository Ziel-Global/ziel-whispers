import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSettings, getPKTDateString } from "@/hooks/useWorkSettings";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import {
  calculateWorkingDaysInPeriod,
  calculateShiftHoursPerDay,
  calculateGrossCapacity,
  calculateLeaveHours,
  calculateNetCapacity,
  calculateUtilizationPercentage,
} from "@/lib/metrics";
import { useKpiTargets } from "@/lib/kpiTargetConfig";
import { toSlug } from "@/lib/utils";
import { eachWeekOfInterval, endOfWeek, format, parseISO } from "date-fns";

export interface DepartmentKpiItem {
  id: string;
  title: string;
  value: string | number;
  unit?: string;
  subValue?: string;
  target?: string;
  targetMet: boolean;
  status: "success" | "warning" | "danger" | "neutral";
  formula: string;
}

export interface DepartmentMemberRow {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  designation: string;
  loggedHours: number;
  todayLoggedHours: number;
  netCapacity: number;
  utilizationRate: number;
  status: "balanced" | "over" | "under";
  activeTaskTitle?: string;
  clockInTime?: string;
  workMode?: string;
  minutesLate?: number;
  isClockedIn: boolean;
  hasClockedOutToday?: boolean;
}

export function useDepartmentAnalyticsData() {
  const { t, i18n } = useTranslation("analytics");
  const { user } = useAuth();
  const { filters, resolvedRange, setDepartment, setPreset } = useAnalyticsFilters();
  const kpiTargets = useKpiTargets();
  const today = getPKTDateString();
  const { startDate, endDate } = resolvedRange;
  const {
    tenantShiftStart,
    tenantShiftEnd,
    workingDays: defaultWorkingDays,
    breakMinutes,
  } = useWorkSettings();

  // Selected department state (synced with Global Filter Bar's department filter)
  const [selectedDept, setSelectedDeptLocal] = useState<string>("");

  const setSelectedDept = (dept: string) => {
    setSelectedDeptLocal(dept);
    setDepartment(dept);
  };

  // 1a. Fetch dynamic tenant departments
  const { data: tenantDepartments = [] } = useQuery({
    queryKey: ["dept-tenant-departments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments" as any)
        .select("name")
        .order("name", { ascending: true });
      if (error) return [];
      return (data || []).map((d: any) => String(d.name).trim()).filter(Boolean);
    },
  });

  // 1b. Fetch active workforce users (employees and managers only — exclude admins, platform admins, and clients)
  const { data: allUsers = [] } = useQuery({
    queryKey: ["dept-all-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, department, designation, role, status, avatar_url, join_date, working_days, shift_start, shift_end, has_custom_shift")
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES])
        .order("full_name");
      if (error) throw error;
      return (data || []).filter((u) => isWorkforceMember(u));
    },
  });

  // 1c. Fetch company holidays in period (Blueprint 1.4)
  const { data: holidays = [] } = useQuery({
    queryKey: ["dept-holidays", startDate, endDate],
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

  const availableDepartments = useMemo(() => {
    const set = new Set<string>(tenantDepartments);
    allUsers.forEach((u) => {
      if (u.department) set.add(u.department);
    });
    return Array.from(set).sort();
  }, [tenantDepartments, allUsers]);

  const activeDepartment = useMemo(() => {
    if (filters.department && availableDepartments.includes(filters.department)) return filters.department;
    if (selectedDept && availableDepartments.includes(selectedDept)) return selectedDept;
    const userDept = (user as any)?.department;
    if (userDept && availableDepartments.includes(userDept)) return userDept;
    return availableDepartments[0] || "";
  }, [filters.department, selectedDept, user, availableDepartments]);

  // Filter department members (also respects Global Filter Bar role & userId)
  const deptMembers = useMemo(() => {
    return allUsers.filter((u) => {
      if (u.department !== activeDepartment) return false;
      if (filters.role && u.role !== filters.role && u.designation !== filters.role) return false;
      if (filters.userId && u.id !== filters.userId) return false;
      return true;
    });
  }, [allUsers, activeDepartment, filters.role, filters.userId]);

  const memberIds = useMemo(() => deptMembers.map((m) => m.id), [deptMembers]);

  // 2. Fetch Daily Logs for department members (Blueprint 1.4: submitted or approved)
  const { data: deptLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["dept-logs", activeDepartment, startDate, endDate, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, task_id, log_date, hours, category, status, is_late, projects (id, name, is_billable, client_id, clients (name))")
        .in("user_id", memberIds)
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 4. Fetch Attendance for department members
  const { data: attendanceRecords = [] } = useQuery({
    queryKey: ["dept-attendance", activeDepartment, startDate, endDate, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, date, clock_in, clock_out, work_mode, minutes_late, auto_clocked_out")
        .in("user_id", memberIds)
        .gte("date", startDate)
        .lte("date", endDate);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 5. Today's live attendance for roster
  const { data: todayAttendance = [] } = useQuery({
    queryKey: ["dept-today-attendance", today, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, clock_in, clock_out, work_mode, minutes_late")
        .in("user_id", memberIds)
        .eq("date", today);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 6. Fetch Active & Completed Tasks for department members
  const { data: deptTasks = [] } = useQuery({
    queryKey: ["dept-tasks", memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, assigned_to, status, status_id, sprint_id, priority, estimated_hours, due_date, completed_at, project_id, projects (name)")
        .in("assigned_to", memberIds);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 7. Fetch Active Project Memberships & Allocations (exclude removed members)
  const { data: projectMemberships = [] } = useQuery({
    queryKey: ["dept-project-memberships", memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("project_members")
        .select("id, project_id, user_id, allocation_percentage, projects (id, name, status, billing_type, client_id, is_billable)")
        .in("user_id", memberIds)
        .is("removed_at", null);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 8. Fetch Leaves for Department
  const { data: leaveRequests = [] } = useQuery({
    queryKey: ["dept-leaves", startDate, endDate, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, user_id, start_date, end_date, days_count, hours, start_time, end_time, status")
        .in("user_id", memberIds)
        .eq("status", "approved")
        .lte("start_date", endDate)
        .gte("end_date", startDate);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // Capacity calculations (Blueprint Section 1.4 Single Source of Truth)
  const defaultShiftHours = useMemo(
    () => calculateShiftHoursPerDay(tenantShiftStart || "09:00", tenantShiftEnd || "18:00", breakMinutes),
    [tenantShiftStart, tenantShiftEnd, breakMinutes]
  );

  const userCapacityMap = useMemo(() => {
    const map = new Map<string, { gross: number; leave: number; net: number; workingDays: number; shiftHours: number }>();

    const leavesByUser = new Map<string, typeof leaveRequests>();
    for (const lr of leaveRequests) {
      if (!lr.user_id) continue;
      const list = leavesByUser.get(lr.user_id) || [];
      list.push(lr);
      leavesByUser.set(lr.user_id, list);
    }

    for (const u of deptMembers) {
      const uWorkingDaysPerWeek = Number((u as any).working_days) || defaultWorkingDays || 5;
      const uShiftHours = (u as any).has_custom_shift && (u as any).shift_start && (u as any).shift_end
        ? calculateShiftHoursPerDay((u as any).shift_start, (u as any).shift_end, breakMinutes)
        : defaultShiftHours;

      const uWorkDays = calculateWorkingDaysInPeriod(
        { start: startDate, end: endDate },
        { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: (u as any).join_date }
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
              { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: (u as any).join_date }
            );
            uLeaveHours += calculateLeaveHours(leaveWorkDays, 0, uShiftHours);
          }
        }
      }

      const net = calculateNetCapacity(gross, uLeaveHours);
      map.set(u.id, { gross, leave: uLeaveHours, net, workingDays: uWorkDays, shiftHours: uShiftHours });
    }

    return map;
  }, [deptMembers, leaveRequests, startDate, endDate, defaultWorkingDays, holidays, breakMinutes, defaultShiftHours]);

  const { departmentGrossCapacity, departmentLeaveHours, departmentNetCapacity } = useMemo(() => {
    let gross = 0;
    let leave = 0;
    let net = 0;
    userCapacityMap.forEach((c) => {
      gross += c.gross;
      leave += c.leave;
      net += c.net;
    });
    return {
      departmentGrossCapacity: Math.round(gross * 100) / 100,
      departmentLeaveHours: Math.round(leave * 100) / 100,
      departmentNetCapacity: Math.round(net * 100) / 100,
    };
  }, [userCapacityMap]);

  const shiftHours = defaultShiftHours;

  // Scoped datasets respecting Global Filter Bar (clientId, projectId, sprintId, workMode, billableOnly)
  const matchesWorkMode = (rawMode?: string | null) => {
    if (filters.workMode === "all") return true;
    const m = (rawMode || "").toLowerCase();
    if (filters.workMode === "onsite") return m === "onsite" || m === "office";
    if (filters.workMode === "remote") return m === "remote" || m === "wfh";
    return true;
  };

  const attendanceModeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of attendanceRecords) {
      if (a.user_id && a.date && a.work_mode) {
        map.set(`${a.user_id}_${a.date}`, a.work_mode);
      }
    }
    return map;
  }, [attendanceRecords]);

  const taskSprintMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const t of deptTasks) {
      map.set(t.id, (t as any).sprint_id || null);
    }
    return map;
  }, [deptTasks]);

  const scopedLogs = useMemo(() => {
    return deptLogs.filter((l: any) => {
      if (filters.clientId && l.projects?.client_id !== filters.clientId) return false;
      if (filters.projectId && l.project_id !== filters.projectId) return false;
      if (filters.billableOnly && l.projects?.is_billable === false) return false;
      if (filters.sprintId && (!l.task_id || taskSprintMap.get(l.task_id) !== filters.sprintId)) return false;
      if (filters.workMode !== "all") {
        const mode = attendanceModeMap.get(`${l.user_id}_${l.log_date}`);
        if (!matchesWorkMode(mode)) return false;
      }
      return true;
    });
  }, [deptLogs, filters.clientId, filters.projectId, filters.billableOnly, filters.sprintId, filters.workMode, taskSprintMap, attendanceModeMap]);

  const scopedAttendance = useMemo(() => {
    return attendanceRecords.filter((a) => matchesWorkMode(a.work_mode));
  }, [attendanceRecords, filters.workMode]);

  const scopedTodayAttendance = useMemo(() => {
    return todayAttendance.filter((a) => matchesWorkMode(a.work_mode));
  }, [todayAttendance, filters.workMode]);

  const scopedTasks = useMemo(() => {
    return deptTasks.filter((t: any) => {
      if (filters.projectId && t.project_id !== filters.projectId) return false;
      if (filters.sprintId && t.sprint_id !== filters.sprintId) return false;
      return true;
    });
  }, [deptTasks, filters.projectId, filters.sprintId]);

  const scopedMemberships = useMemo(() => {
    return projectMemberships.filter((pm: any) => {
      if (filters.projectId && pm.project_id !== filters.projectId) return false;
      if (filters.clientId && pm.projects?.client_id !== filters.clientId) return false;
      if (filters.billableOnly && pm.projects?.is_billable === false) return false;
      return true;
    });
  }, [projectMemberships, filters.projectId, filters.clientId, filters.billableOnly]);

  // Logged & Billable Hours
  const { totalLoggedHours, totalBillableHours } = useMemo(() => {
    let logged = 0;
    let billable = 0;
    for (const l of scopedLogs) {
      const h = Number(l.hours) || 0;
      logged += h;
      if ((l as any).projects?.is_billable !== false) {
        billable += h;
      }
    }
    return { totalLoggedHours: logged, totalBillableHours: billable };
  }, [scopedLogs]);

  // Metrics
  const deptUtilization = useMemo(() => {
    return calculateUtilizationPercentage(totalLoggedHours, departmentNetCapacity);
  }, [totalLoggedHours, departmentNetCapacity]);

  const billableShare = useMemo(() => {
    return totalLoggedHours > 0 ? Math.round((totalBillableHours / totalLoggedHours) * 100) : 0;
  }, [totalLoggedHours, totalBillableHours]);

  // Attendance rate & punctuality
  const { onTimeRate, avgMinutesLate } = useMemo(() => {
    if (scopedAttendance.length === 0) return { onTimeRate: 100, avgMinutesLate: 0 };
    const late = scopedAttendance.filter((a) => (a.minutes_late || 0) > 0);
    const onTime = scopedAttendance.length - late.length;
    const rate = Math.round((onTime / scopedAttendance.length) * 100);
    const totalLateMin = late.reduce((acc, a) => acc + (a.minutes_late || 0), 0);
    const avgMin = late.length > 0 ? Math.round(totalLateMin / late.length) : 0;
    return { onTimeRate: rate, avgMinutesLate: avgMin };
  }, [scopedAttendance]);

  // Log compliance % (Blueprint 1.4: working days with submitted/approved log / expected working days net of leave)
  const logComplianceRate = useMemo(() => {
    if (deptMembers.length === 0) return 0;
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
  }, [deptMembers.length, startDate, endDate, today, userCapacityMap, scopedLogs]);

  // Projects supported
  const projectsSupportedCount = useMemo(() => {
    const set = new Set<string>();
    scopedLogs.forEach((l) => {
      if (l.project_id) set.add(l.project_id);
    });
    scopedMemberships.forEach((pm) => {
      if (pm.project_id) set.add(pm.project_id);
    });
    return set.size;
  }, [scopedLogs, scopedMemberships]);

  // Estimate accuracy (real calculation on completed tasks with estimated_hours > 0 and linked logs)
  const estimateAccuracyRate = useMemo<number | null>(() => {
    const completedWithEst = scopedTasks.filter(
      (t: any) => (!!t.completed_at || t.status === "complete" || t.status === "done") && Number(t.estimated_hours) > 0
    );
    if (completedWithEst.length === 0) return null;

    const taskLoggedMap = new Map<string, number>();
    for (const l of scopedLogs) {
      if ((l as any).task_id) {
        taskLoggedMap.set((l as any).task_id, (taskLoggedMap.get((l as any).task_id) || 0) + (Number(l.hours) || 0));
      }
    }

    let totalEst = 0;
    let totalLogged = 0;
    for (const t of completedWithEst) {
      const logged = taskLoggedMap.get(t.id) || 0;
      if (logged > 0) {
        totalEst += Number(t.estimated_hours);
        totalLogged += logged;
      }
    }
    if (totalEst <= 0) return null;
    const accuracy = Math.max(0, Math.round((1 - Math.abs(totalLogged - totalEst) / totalEst) * 100));
    return Math.min(100, accuracy);
  }, [scopedTasks, scopedLogs]);

  // 8 Department KPI Cards (wired to live KPI Targets)
  const kpiCards: DepartmentKpiItem[] = useMemo(() => {
    const utilMin = kpiTargets.companyUtilizationMin;
    const utilMax = kpiTargets.companyUtilizationMax;
    const utilInRange = deptUtilization >= utilMin && deptUtilization <= utilMax;
    return [
      {
        id: "dept_utilization",
        title: t("hookKpis.dept.utilizationTitle"),
        value: deptUtilization,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.dept.utilizationSub", {
          logged: formatHours(Math.round(totalLoggedHours), 0),
          cap: formatHours(Math.round(departmentNetCapacity), 0),
        }),
        target: `${formatPercent(utilMin)} – ${formatPercent(utilMax)}`,
        targetMet: utilInRange,
        status: deptUtilization > kpiTargets.burnoutUtilizationPct ? "danger" : utilInRange ? "success" : "warning",
        formula: t("hookKpis.dept.utilizationFormula"),
      },
      {
        id: "billable_share",
        title: t("hookKpis.dept.billableTitle"),
        value: billableShare,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.dept.billableSub", { hours: formatHours(Math.round(totalBillableHours), 0) }),
        target: `≥ ${formatPercent(kpiTargets.billableUtilizationTarget)}`,
        targetMet: billableShare >= kpiTargets.billableUtilizationTarget,
        status: billableShare >= kpiTargets.billableUtilizationTarget ? "success" : "warning",
        formula: t("hookKpis.dept.billableFormula"),
      },
      {
        id: "headcount",
        title: t("hookKpis.dept.headcountTitle"),
        value: deptMembers.length,
        unit: t("hookKpis.units.staff"),
        subValue: t("hookKpis.dept.headcountSub", { cap: formatHours(Math.round(departmentNetCapacity), 0) }),
        targetMet: true,
        status: "neutral",
        formula: t("hookKpis.dept.headcountFormula"),
      },
      {
        id: "punctuality",
        title: t("hookKpis.dept.punctualityTitle"),
        value: onTimeRate,
        unit: t("hookKpis.units.percent"),
        subValue:
          avgMinutesLate > 0
            ? t("hookKpis.dept.punctualitySubLate", { mins: formatNumber(avgMinutesLate) })
            : t("hookKpis.dept.punctualitySubOnTime"),
        target: t("hookKpis.dept.punctualityTarget"),
        targetMet: onTimeRate >= 90,
        status: onTimeRate >= 90 ? "success" : "warning",
        formula: t("hookKpis.dept.punctualityFormula"),
      },
      {
        id: "log_compliance",
        title: t("hookKpis.dept.complianceTitle"),
        value: logComplianceRate,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.dept.complianceSub", {
          hours: formatHours(Math.max(0, Math.round(departmentNetCapacity - totalLoggedHours)), 0),
        }),
        target: `≥ ${formatPercent(kpiTargets.logComplianceTarget)}`,
        targetMet: logComplianceRate >= kpiTargets.logComplianceTarget,
        status: logComplianceRate >= kpiTargets.logComplianceTarget ? "success" : "danger",
        formula: t("hookKpis.dept.complianceFormula"),
      },
      {
        id: "leave_hours",
        title: t("hookKpis.dept.leaveTitle"),
        value: Math.round(departmentLeaveHours),
        unit: t("hookKpis.units.hrs"),
        subValue: t("hookKpis.dept.leaveSub", {
          days: formatNumber(Number((departmentLeaveHours / (shiftHours || 8)).toFixed(1)), {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
        }),
        targetMet: true,
        status: "neutral",
        formula: t("hookKpis.dept.leaveFormula"),
      },
      {
        id: "projects_supported",
        title: t("hookKpis.dept.projectsTitle"),
        value: projectsSupportedCount,
        unit: t("hookKpis.units.projects"),
        subValue: t("hookKpis.dept.projectsSub"),
        targetMet: projectsSupportedCount > 0,
        status: projectsSupportedCount > 0 ? "success" : "neutral",
        formula: t("hookKpis.dept.projectsFormula"),
      },
      {
        id: "estimate_accuracy",
        title: t("hookKpis.dept.estimateTitle"),
        value: estimateAccuracyRate !== null ? estimateAccuracyRate : "N/A",
        unit: estimateAccuracyRate !== null ? t("hookKpis.units.percent") : undefined,
        subValue: estimateAccuracyRate !== null ? t("hookKpis.dept.estimateSub") : "No completed tasks with estimates",
        target: t("hookKpis.dept.estimateTarget"),
        targetMet: estimateAccuracyRate !== null && estimateAccuracyRate >= 85,
        status: estimateAccuracyRate === null ? "neutral" : estimateAccuracyRate >= 85 ? "success" : "warning",
        formula: t("hookKpis.dept.estimateFormula"),
      },
    ];
  }, [
    t,
    i18n.language,
    kpiTargets,
    deptUtilization,
    totalLoggedHours,
    departmentNetCapacity,
    billableShare,
    totalBillableHours,
    deptMembers.length,
    onTimeRate,
    avgMinutesLate,
    logComplianceRate,
    departmentLeaveHours,
    shiftHours,
    projectsSupportedCount,
    estimateAccuracyRate,
  ]);

  // Team Roster Rows with Member-by-Member Metrics (SSoT per-user capacity)
  const rosterRows: DepartmentMemberRow[] = useMemo(() => {
    return deptMembers.map((member) => {
      const userLogs = scopedLogs.filter((l) => l.user_id === member.id);
      const logged = userLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);
      const todayLogged = userLogs
        .filter((l) => l.log_date === today)
        .reduce((acc, l) => acc + (Number(l.hours) || 0), 0);
      const netCap = userCapacityMap.get(member.id)?.net || 0;
      const utilRate = Math.round(calculateUtilizationPercentage(logged, netCap));

      const todayAtt = scopedTodayAttendance.find((a) => a.user_id === member.id);
      const activeTask = scopedTasks.find((t) => t.assigned_to === member.id && t.status === "in_progress");

      return {
        id: member.id,
        fullName: member.full_name,
        email: member.email,
        avatarUrl: member.avatar_url || null,
        designation: (member as any).designation || "Specialist",
        loggedHours: Math.round(logged * 10) / 10,
        todayLoggedHours: Math.round(todayLogged * 10) / 10,
        netCapacity: Math.round(netCap),
        utilizationRate: utilRate,
        status: utilRate > 100 ? "over" : utilRate < 70 ? "under" : "balanced",
        activeTaskTitle: activeTask?.title,
        clockInTime: todayAtt?.clock_in || undefined,
        workMode: todayAtt?.work_mode || undefined,
        minutesLate: todayAtt?.minutes_late || 0,
        isClockedIn: !!todayAtt?.clock_in && !todayAtt?.clock_out,
        hasClockedOutToday: !!todayAtt?.clock_in && !!todayAtt?.clock_out,
      };
    }).sort((a, b) => b.utilizationRate - a.utilizationRate);
  }, [deptMembers, scopedLogs, userCapacityMap, scopedTodayAttendance, scopedTasks]);

  // Allocation Matrix Data
  const allocationMatrix = useMemo(() => {
    const projectMap = new Map<string, { id: string; name: string }>();
    scopedMemberships.forEach((pm) => {
      if (pm.projects) {
        projectMap.set(pm.projects.id, { id: pm.projects.id, name: pm.projects.name });
      }
    });

    const projectList = Array.from(projectMap.values());

    const memberAllocations = deptMembers.map((m) => {
      const allocs: Record<string, number> = {};
      let totalAlloc = 0;

      projectList.forEach((p) => {
        const pm = scopedMemberships.find((item) => item.user_id === m.id && item.project_id === p.id);
        const pct = pm ? Number(pm.allocation_percentage) || 0 : 0;
        allocs[p.id] = pct;
        totalAlloc += pct;
      });

      return {
        user: m,
        allocations: allocs,
        totalAllocation: totalAlloc,
      };
    });

    return { projects: projectList, rows: memberAllocations };
  }, [scopedMemberships, deptMembers]);

  // Category Distribution
  const categoryDistribution = useMemo(() => {
    const map = new Map<string, number>();
    scopedLogs.forEach((l) => {
      const cat = l.category || "General";
      map.set(cat, (map.get(cat) || 0) + (Number(l.hours) || 0));
    });
    return Array.from(map.entries())
      .map(([name, hours]) => ({
        name,
        hours: Math.round(hours * 10) / 10,
      }))
      .sort((a, b) => b.hours - a.hours);
  }, [scopedLogs]);

  // Watchlist alerts for department manager (burnout, underutilized, and chronic lateness >= 3 days)
  const departmentWatchlist = useMemo(() => {
    const alerts: { id: string; type: "burnout" | "underutilized" | "late"; title: string; subtitle: string; severity: "danger" | "warning" }[] = [];

    const lateCountMap = new Map<string, number>();
    for (const a of scopedAttendance) {
      if (a.user_id && (a.minutes_late || 0) > 0) {
        lateCountMap.set(a.user_id, (lateCountMap.get(a.user_id) || 0) + 1);
      }
    }

    rosterRows.forEach((r) => {
      if (r.utilizationRate > kpiTargets.burnoutUtilizationPct) {
        alerts.push({
          id: `burnout-${r.id}`,
          type: "burnout",
          title: t("hookKpis.dept.watchlistOverTitle", {
            name: r.fullName,
            pct: formatPercent(r.utilizationRate),
          }),
          subtitle: t("hookKpis.dept.watchlistOverSub", {
            logged: formatHours(r.loggedHours, 0),
            cap: formatHours(r.netCapacity, 0),
          }),
          severity: "danger",
        });
      } else if (r.utilizationRate < 60 && r.netCapacity > 0) {
        alerts.push({
          id: `under-${r.id}`,
          type: "underutilized",
          title: t("hookKpis.dept.watchlistUnderTitle", {
            name: r.fullName,
            pct: formatPercent(r.utilizationRate),
          }),
          subtitle: t("hookKpis.dept.watchlistUnderSub", {
            logged: formatHours(r.loggedHours, 0),
          }),
          severity: "warning",
        });
      }

      const lateDays = lateCountMap.get(r.id) || 0;
      if (lateDays >= 3) {
        alerts.push({
          id: `late-${r.id}`,
          type: "late",
          title: `${r.fullName} — Chronic Lateness (${formatNumber(lateDays)} days)`,
          subtitle: `Late ${formatNumber(lateDays)} times in selected period`,
          severity: "warning",
        });
      }
    });

    return alerts;
  }, [rosterRows, scopedAttendance, kpiTargets.burnoutUtilizationPct, t, i18n.language]);

  // Weekly Capacity vs Allocated Hours series (for Department Hub bar chart)
  const weeklyCapacitySeries = useMemo(() => {
    const startObj = parseISO(startDate);
    const endObj = parseISO(endDate);
    const weeks = eachWeekOfInterval(
      { start: startObj, end: endObj },
      { weekStartsOn: 1 }
    ).slice(-6);

    const memberCount = Math.max(0, deptMembers.length);
    return weeks.map((ws, idx) => {
      const rawEnd = endOfWeek(ws, { weekStartsOn: 1 });
      const bStart = format(ws < startObj ? startObj : ws, "yyyy-MM-dd");
      const bEnd = format(rawEnd > endObj ? endObj : rawEnd, "yyyy-MM-dd");

      const workDays = calculateWorkingDaysInPeriod(
        { start: bStart, end: bEnd },
        { workingDaysPerWeek: defaultWorkingDays || 5, holidayDates: holidays }
      );
      const available = Math.round(memberCount * calculateGrossCapacity(workDays, shiftHours));
      const allocated = Math.round(
        scopedLogs
          .filter((l) => l.log_date >= bStart && l.log_date <= bEnd)
          .reduce((sum, l) => sum + (Number(l.hours) || 0), 0)
      );

      return {
        label: `Week ${idx + 1}`,
        available,
        allocated,
      };
    });
  }, [startDate, endDate, deptMembers.length, defaultWorkingDays, holidays, shiftHours, scopedLogs]);

  // Project Hours Heatmap (Hours logged per employee × project)
  const projectHoursHeatmap = useMemo(() => {
    const projTotals = new Map<string, { id: string; name: string; slug: string; total: number }>();

    scopedLogs.forEach((l) => {
      const proj = (l as any).projects;
      if (!proj?.id) return;
      const cur = projTotals.get(proj.id) || {
        id: proj.id,
        name: proj.name || "Project",
        slug: toSlug(proj.name || proj.id),
        total: 0,
      };
      cur.total += Number(l.hours) || 0;
      projTotals.set(proj.id, cur);
    });

    scopedMemberships.forEach((pm) => {
      if (pm.projects?.id && !projTotals.has(pm.projects.id)) {
        projTotals.set(pm.projects.id, {
          id: pm.projects.id,
          name: pm.projects.name,
          slug: toSlug(pm.projects.name),
          total: 0,
        });
      }
    });

    const projects = Array.from(projTotals.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 7)
      .map(({ id, name, slug }) => ({ id, name, slug }));

    const rows = deptMembers.map((m) => {
      const hoursByProject: Record<string, number> = {};
      scopedLogs
        .filter((l) => l.user_id === m.id && l.project_id)
        .forEach((l) => {
          hoursByProject[l.project_id!] =
            (hoursByProject[l.project_id!] || 0) + (Number(l.hours) || 0);
        });
      return {
        userId: m.id,
        userName: m.full_name,
        hoursByProject,
      };
    });

    return { projects, rows };
  }, [scopedLogs, scopedMemberships, deptMembers]);

  return {
    selectedDepartment: activeDepartment,
    setSelectedDepartment: setSelectedDept,
    availableDepartments,
    preset: filters.preset,
    setPreset,
    deptMembers,
    kpiCards,
    rosterRows,
    allocationMatrix,
    projectHoursHeatmap,
    weeklyCapacitySeries,
    categoryDistribution,
    departmentWatchlist,
    isLoading: isLoadingLogs,
    summary: {
      totalLoggedHours,
      totalBillableHours,
      departmentNetCapacity,
      deptUtilization,
      logComplianceRate,
      punctualityRate: onTimeRate,
    },
  };
}

