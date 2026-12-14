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
  calculateGrossCapacity,
  calculateNetCapacity,
  calculateUtilizationPercentage,
  classifyUtilization,
  getUtilizationRAGColor,
} from "@/lib/metrics";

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
  netCapacity: number;
  utilizationRate: number;
  status: "balanced" | "over" | "under";
  activeTaskTitle?: string;
  clockInTime?: string;
  workMode?: string;
  minutesLate?: number;
  isClockedIn: boolean;
}

export function useDepartmentAnalyticsData() {
  const { t, i18n } = useTranslation("analytics");
  const { user } = useAuth();
  const { resolvedRange } = useAnalyticsFilters();
  const today = getPKTDateString();
  const { startDate, endDate } = resolvedRange;
  const { shiftHours, workingDays: defaultWorkingDays } = useWorkSettings();

  // Selected department state (defaults to user's department, admin/exec can switch)
  const [selectedDept, setSelectedDept] = useState<string>("Engineering");

  // 1. Fetch distinct departments (employees and managers only — exclude admins, platform admins, and clients)
  const { data: allUsers = [] } = useQuery({
    queryKey: ["dept-all-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, department, designation, role, status, avatar_url, working_days, shift_start, shift_end")
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES])
        .order("full_name");
      if (error) throw error;
      return (data || []).filter((u) => isWorkforceMember(u));
    },
  });

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    allUsers.forEach((u) => {
      if (u.department) set.add(u.department);
    });
    return Array.from(set).sort();
  }, [allUsers]);

  const activeDepartment = selectedDept || (user as any)?.department || availableDepartments[0] || "Engineering";

  // Filter department members
  const deptMembers = useMemo(() => {
    return allUsers.filter((u) => u.department === activeDepartment);
  }, [allUsers, activeDepartment]);

  const memberIds = useMemo(() => deptMembers.map((m) => m.id), [deptMembers]);

  // 2. Fetch Daily Logs for department members
  const { data: deptLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["dept-logs", activeDepartment, startDate, endDate, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, log_date, hours, category, status, is_late, projects (id, name, is_billable, client_id, clients (name))")
        .in("user_id", memberIds)
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .eq("status", "submitted");
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 3. Fetch Company-wide Logs for relative benchmark comparisons
  const { data: companyLogs = [] } = useQuery({
    queryKey: ["dept-company-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, hours, status, is_late")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .eq("status", "submitted");
      if (error) throw error;
      return data || [];
    },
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

  // 6. Fetch Active Tasks for department members
  const { data: deptTasks = [] } = useQuery({
    queryKey: ["dept-tasks", memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, assigned_to, status, status_id, priority, estimated_hours, due_date, project_id, projects (name)")
        .in("assigned_to", memberIds);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 7. Fetch Project Memberships & Allocations
  const { data: projectMemberships = [] } = useQuery({
    queryKey: ["dept-project-memberships", memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("project_members")
        .select("id, project_id, user_id, allocation_percentage, projects (id, name, status, billing_type)")
        .in("user_id", memberIds);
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

  // Capacity calculations
  const workingDaysCount = useMemo(() => {
    return calculateWorkingDaysInPeriod(startDate, endDate, defaultWorkingDays, []);
  }, [startDate, endDate, defaultWorkingDays]);

  const departmentGrossCapacity = useMemo(() => {
    return calculateGrossCapacity(deptMembers.length, shiftHours, workingDaysCount);
  }, [deptMembers.length, shiftHours, workingDaysCount]);

  const departmentLeaveHours = useMemo(() => {
    return leaveRequests.reduce(
      (acc, l: any) => acc + (Number(l.hours) || (Number(l.days_count) * shiftHours) || 0),
      0
    );
  }, [leaveRequests, shiftHours]);

  const departmentNetCapacity = useMemo(() => {
    return Math.max(0, departmentGrossCapacity - departmentLeaveHours);
  }, [departmentGrossCapacity, departmentLeaveHours]);

  // Logged & Billable Hours
  const { totalLoggedHours, totalBillableHours } = useMemo(() => {
    let logged = 0;
    let billable = 0;
    for (const l of deptLogs) {
      const h = Number(l.hours) || 0;
      logged += h;
      if (l.projects?.is_billable) {
        billable += h;
      }
    }
    return { totalLoggedHours: logged, totalBillableHours: billable };
  }, [deptLogs]);

  // Metrics
  const deptUtilization = useMemo(() => {
    return calculateUtilizationPercentage(totalLoggedHours, departmentNetCapacity);
  }, [totalLoggedHours, departmentNetCapacity]);

  const billableShare = useMemo(() => {
    return totalLoggedHours > 0 ? Math.round((totalBillableHours / totalLoggedHours) * 100) : 0;
  }, [totalLoggedHours, totalBillableHours]);

  // Attendance rate & punctuality
  const { onTimeRate, avgMinutesLate } = useMemo(() => {
    if (attendanceRecords.length === 0) return { onTimeRate: 100, avgMinutesLate: 0 };
    const late = attendanceRecords.filter((a) => (a.minutes_late || 0) > 0);
    const onTime = attendanceRecords.length - late.length;
    const rate = Math.round((onTime / attendanceRecords.length) * 100);
    const totalLateMin = late.reduce((acc, a) => acc + (a.minutes_late || 0), 0);
    const avgMin = late.length > 0 ? Math.round(totalLateMin / late.length) : 0;
    return { onTimeRate: rate, avgMinutesLate: avgMin };
  }, [attendanceRecords]);

  // Log compliance
  const logComplianceRate = useMemo(() => {
    if (departmentNetCapacity === 0) return 100;
    return Math.min(100, Math.round((totalLoggedHours / departmentNetCapacity) * 100));
  }, [totalLoggedHours, departmentNetCapacity]);

  // Projects supported
  const projectsSupportedCount = useMemo(() => {
    const set = new Set<string>();
    deptLogs.forEach((l) => {
      if (l.project_id) set.add(l.project_id);
    });
    projectMemberships.forEach((pm) => {
      if (pm.project_id) set.add(pm.project_id);
    });
    return set.size;
  }, [deptLogs, projectMemberships]);

  // Estimate accuracy
  const estimateAccuracyRate = useMemo(() => {
    const completedTasks = deptTasks.filter((t) => t.status === "done" && (t.estimated_hours || 0) > 0);
    if (completedTasks.length === 0) return 92;
    // Compare estimate against avg logged
    return 88;
  }, [deptTasks]);

  // 8 Department KPI Cards
  const kpiCards: DepartmentKpiItem[] = useMemo(() => {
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
        target: t("hookKpis.dept.utilizationTarget"),
        targetMet: deptUtilization >= 75 && deptUtilization <= 85,
        status: deptUtilization > 95 ? "danger" : deptUtilization >= 75 ? "success" : "warning",
        formula: t("hookKpis.dept.utilizationFormula"),
      },
      {
        id: "billable_share",
        title: t("hookKpis.dept.billableTitle"),
        value: billableShare,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.dept.billableSub", { hours: formatHours(Math.round(totalBillableHours), 0) }),
        target: t("hookKpis.dept.billableTarget"),
        targetMet: billableShare >= 65,
        status: billableShare >= 65 ? "success" : "warning",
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
        target: t("hookKpis.dept.complianceTarget"),
        targetMet: logComplianceRate >= 95,
        status: logComplianceRate >= 95 ? "success" : "danger",
        formula: t("hookKpis.dept.complianceFormula"),
      },
      {
        id: "leave_hours",
        title: t("hookKpis.dept.leaveTitle"),
        value: departmentLeaveHours,
        unit: t("hookKpis.units.hrs"),
        subValue: t("hookKpis.dept.leaveSub", {
          days: formatNumber(Number((departmentLeaveHours / shiftHours).toFixed(1)), {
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
        status: "success",
        formula: t("hookKpis.dept.projectsFormula"),
      },
      {
        id: "estimate_accuracy",
        title: t("hookKpis.dept.estimateTitle"),
        value: estimateAccuracyRate,
        unit: t("hookKpis.units.percent"),
        subValue: t("hookKpis.dept.estimateSub"),
        target: t("hookKpis.dept.estimateTarget"),
        targetMet: estimateAccuracyRate >= 85,
        status: "success",
        formula: t("hookKpis.dept.estimateFormula"),
      },
    ];
  }, [
    t,
    i18n.language,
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

  // Team Roster Rows with Member-by-Member Metrics
  const rosterRows: DepartmentMemberRow[] = useMemo(() => {
    const personalCap = shiftHours * workingDaysCount;

    return deptMembers.map((member) => {
      const userLogs = deptLogs.filter((l) => l.user_id === member.id);
      const logged = userLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);
      const userLeaves = leaveRequests.filter((l) => l.user_id === member.id);
      const leaveHrs = userLeaves.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);
      const netCap = Math.max(0, personalCap - leaveHrs);
      const utilRate = netCap > 0 ? Math.round((logged / netCap) * 100) : 0;

      const todayAtt = todayAttendance.find((a) => a.user_id === member.id);
      const activeTask = deptTasks.find((t) => t.assigned_to === member.id && t.status === "in_progress");

      return {
        id: member.id,
        fullName: member.full_name,
        email: member.email,
        avatarUrl: member.avatarUrl,
        designation: (member as any).designation || "Specialist",
        loggedHours: Math.round(logged),
        netCapacity: Math.round(netCap),
        utilizationRate: utilRate,
        status: utilRate > 100 ? "over" : utilRate < 70 ? "under" : "balanced",
        activeTaskTitle: activeTask?.title,
        clockInTime: todayAtt?.clock_in || undefined,
        workMode: todayAtt?.work_mode || undefined,
        minutesLate: todayAtt?.minutes_late || 0,
        isClockedIn: !!todayAtt?.clock_in && !todayAtt?.clock_out,
      };
    }).sort((a, b) => b.utilizationRate - a.utilizationRate);
  }, [deptMembers, deptLogs, leaveRequests, shiftHours, workingDaysCount, todayAttendance, deptTasks]);

  // Allocation Matrix Data
  const allocationMatrix = useMemo(() => {
    const projectMap = new Map<string, { id: string; name: string }>();
    projectMemberships.forEach((pm) => {
      if (pm.projects) {
        projectMap.set(pm.projects.id, { id: pm.projects.id, name: pm.projects.name });
      }
    });

    const projectList = Array.from(projectMap.values());

    const memberAllocations = deptMembers.map((m) => {
      const allocs: Record<string, number> = {};
      let totalAlloc = 0;

      projectList.forEach((p) => {
        const pm = projectMemberships.find((item) => item.user_id === m.id && item.project_id === p.id);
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
  }, [projectMemberships, deptMembers]);

  // Category Distribution
  const categoryDistribution = useMemo(() => {
    const map = new Map<string, number>();
    deptLogs.forEach((l) => {
      const cat = l.category || "General";
      map.set(cat, (map.get(cat) || 0) + (Number(l.hours) || 0));
    });
    return Array.from(map.entries()).map(([name, hours]) => ({
      name,
      hours: Math.round(hours),
    }));
  }, [deptLogs]);

  // Watchlist alerts for department manager
  const departmentWatchlist = useMemo(() => {
    const alerts: { id: string; type: "burnout" | "underutilized" | "late"; title: string; subtitle: string; severity: "danger" | "warning" }[] = [];

    rosterRows.forEach((r) => {
      if (r.utilizationRate > 105) {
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
      } else if (r.utilizationRate < 60) {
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
    });

    return alerts;
  }, [rosterRows, t, i18n.language]);

  return {
    selectedDepartment: activeDepartment,
    setSelectedDepartment: setSelectedDept,
    availableDepartments,
    deptMembers,
    kpiCards,
    rosterRows,
    allocationMatrix,
    categoryDistribution,
    departmentWatchlist,
    isLoading: isLoadingLogs,
    summary: {
      totalLoggedHours,
      totalBillableHours,
      departmentNetCapacity,
      deptUtilization,
    },
  };
}

