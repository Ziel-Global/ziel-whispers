import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import {
  differenceInDays,
  parseISO,
  format,
  eachWeekOfInterval,
  eachMonthOfInterval,
  endOfWeek,
  endOfMonth,
} from "date-fns";

export interface RepeatLateEmployee {
  userId: string;
  name: string;
  department: string;
  avatarUrl: string | null;
  lateDaysCount: number;
  totalMinutesLate: number;
  lastLateDate: string;
}

export interface ClientPortfolioItem {
  id: string;
  name: string;
  status: string;
  activeProjectsCount: number;
  periodHours: number;
  totalHours: number;
  concentrationPercent: number;
  pendingActionItems: number;
  isHighConcentration: boolean; // > 25% of company hours
}

export function useComplianceAndClientData() {
  const { filters, resolvedRange } = useAnalyticsFilters();
  const today = getPKTDateString();
  const { startDate, endDate } = resolvedRange;

  // 1. Fetch Users
  const { data: users = [], isLoading: isLoadingUsers } = useQuery({
    queryKey: ["compliance-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, department, role, status, avatar_url")
        .eq("status", "active")
        .order("full_name");
      if (error) throw error;
      return data || [];
    },
  });

  // 2. Fetch Attendance for Period
  const { data: attendanceRecords = [], isLoading: isLoadingAttendance } = useQuery({
    queryKey: ["compliance-attendance", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, date, clock_in, clock_out, minutes_late, auto_clocked_out, work_mode, edited_by")
        .gte("date", startDate)
        .lte("date", endDate);
      if (error) throw error;
      return data || [];
    },
  });

  // 3. Fetch Daily Logs for Compliance
  const { data: dailyLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["compliance-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, log_date, hours, status, is_late, is_missed, submitted_at, projects (client_id, is_billable)")
        .gte("log_date", startDate)
        .lte("log_date", endDate);
      if (error) throw error;
      return data || [];
    },
  });

  // 4. Fetch Clients & Active Projects
  const { data: clients = [], isLoading: isLoadingClients } = useQuery({
    queryKey: ["compliance-clients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("id, name, status, contact_name, contact_email, industry")
        .order("name");
      if (error) throw error;
      return data || [];
    },
  });

  const { data: projects = [] } = useQuery({
    queryKey: ["compliance-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, client_id, status");
      if (error) throw error;
      return data || [];
    },
  });

  // 5. Fetch Client Action Items
  const { data: clientActionItems = [] } = useQuery({
    queryKey: ["compliance-client-action-items"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_action_items")
        .select("id, project_id, title, status, due_date, created_at, projects (client_id)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  // 6. Fetch Standup Submissions
  const { data: standups = [] } = useQuery({
    queryKey: ["compliance-standups", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_standups")
        .select("user_id, date, is_done")
        .gte("date", startDate)
        .lte("date", endDate);
      if (error) throw error;
      return data || [];
    },
  });

  // 7. Fetch Security / Login Attempts
  const { data: loginAttempts = [] } = useQuery({
    queryKey: ["compliance-logins"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("login_attempts")
        .select("id, email, success, attempted_at, ip_address")
        .order("attempted_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data || [];
    },
  });

  // ─── SCOPING (Global Filter Bar) ─────────────────────────────────────────────

  const scopedUsers = useMemo(() => {
    return users.filter((u) => {
      if (filters.department && u.department !== filters.department) return false;
      if (filters.role && u.role !== filters.role) return false;
      if (filters.userId && u.id !== filters.userId) return false;
      return true;
    });
  }, [users, filters.department, filters.role, filters.userId]);

  const scopedUserIds = useMemo(() => new Set(scopedUsers.map((u) => u.id)), [scopedUsers]);
  const hasUserFilter = !!(filters.department || filters.role || filters.userId);

  const scopedAttendance = useMemo(() => {
    return attendanceRecords.filter((a) => {
      if (hasUserFilter && (!a.user_id || !scopedUserIds.has(a.user_id))) return false;
      if (filters.workMode !== "all") {
        const m = (a.work_mode || "").toLowerCase();
        if (filters.workMode === "onsite" && m !== "onsite" && m !== "office") return false;
        if (filters.workMode === "remote" && m !== "remote" && m !== "wfh") return false;
      }
      return true;
    });
  }, [attendanceRecords, hasUserFilter, scopedUserIds, filters.workMode]);

  const scopedLogs = useMemo(() => {
    return dailyLogs.filter((l: any) => {
      if (hasUserFilter && (!l.user_id || !scopedUserIds.has(l.user_id))) return false;
      if (filters.clientId && l.projects?.client_id !== filters.clientId) return false;
      if (filters.projectId && l.project_id !== filters.projectId) return false;
      if (filters.billableOnly && l.projects?.is_billable === false) return false;
      return true;
    });
  }, [dailyLogs, hasUserFilter, scopedUserIds, filters.clientId, filters.projectId, filters.billableOnly]);

  const scopedStandups = useMemo(() => {
    if (!hasUserFilter) return standups;
    return standups.filter((s) => !!s.user_id && scopedUserIds.has(s.user_id));
  }, [standups, hasUserFilter, scopedUserIds]);

  const scopedClients = useMemo(() => {
    if (!filters.clientId) return clients;
    return clients.filter((c) => c.id === filters.clientId);
  }, [clients, filters.clientId]);

  // ─── COMPUTATIONS ─────────────────────────────────────────────────────────────

  // Repeat Late Attendance (Repeat Offenders >= 3 late days)
  const repeatLateOffenders = useMemo<RepeatLateEmployee[]>(() => {
    const userLateMap = new Map<string, { count: number; totalMinutes: number; lastDate: string }>();

    for (const rec of scopedAttendance) {
      if (rec.minutes_late && rec.minutes_late > 0) {
        const curr = userLateMap.get(rec.user_id) || { count: 0, totalMinutes: 0, lastDate: rec.date };
        curr.count++;
        curr.totalMinutes += Number(rec.minutes_late);
        if (rec.date > curr.lastDate) curr.lastDate = rec.date;
        userLateMap.set(rec.user_id, curr);
      }
    }

    const userMap = new Map(scopedUsers.map((u) => [u.id, u]));

    const list: RepeatLateEmployee[] = [];
    userLateMap.forEach((val, userId) => {
      const u = userMap.get(userId);
      if (u) {
        list.push({
          userId,
          name: u.full_name,
          department: u.department || "General",
          avatarUrl: u.avatar_url,
          lateDaysCount: val.count,
          totalMinutesLate: val.totalMinutes,
          lastLateDate: val.lastDate,
        });
      }
    });

    return list.sort((a, b) => b.lateDaysCount - a.lateDaysCount);
  }, [scopedAttendance, scopedUsers]);

  // Auto Clock-Out Summary
  const autoClockOutCount = useMemo(() => {
    return scopedAttendance.filter((a) => a.auto_clocked_out).length;
  }, [scopedAttendance]);

  // Log Compliance & Late Submissions Share
  const { lateLogsCount, missedLogsCount, onTimeLogsCount } = useMemo(() => {
    let late = 0;
    let missed = 0;
    let onTime = 0;

    for (const l of scopedLogs) {
      if (l.is_missed) missed++;
      else if (l.is_late) late++;
      else onTime++;
    }

    return { lateLogsCount: late, missedLogsCount: missed, onTimeLogsCount: onTime };
  }, [scopedLogs]);

  // Punctuality % (clock-ins within policy)
  const punctualityRate = useMemo(() => {
    if (scopedAttendance.length === 0) return 100;
    const onTime = scopedAttendance.filter((a) => !a.minutes_late || Number(a.minutes_late) <= 0).length;
    return Math.round((onTime / scopedAttendance.length) * 100);
  }, [scopedAttendance]);

  // Log Compliance Trend over selected period (monthly if > 62 days, else weekly)
  const complianceTrend = useMemo(() => {
    const startObj = parseISO(startDate);
    const endObj = parseISO(endDate);
    const spanDays = Math.max(1, differenceInDays(endObj, startObj) + 1);
    const useMonthly = spanDays > 62;
    const intervals = useMonthly
      ? eachMonthOfInterval({ start: startObj, end: endObj })
      : eachWeekOfInterval({ start: startObj, end: endObj }, { weekStartsOn: 1 });

    return intervals.slice(-8).map((bucketStart) => {
      const rawEnd = useMonthly
        ? endOfMonth(bucketStart)
        : endOfWeek(bucketStart, { weekStartsOn: 1 });
      const bStartStr = format(bucketStart < startObj ? startObj : bucketStart, "yyyy-MM-dd");
      const bEndStr = format(rawEnd > endObj ? endObj : rawEnd, "yyyy-MM-dd");

      const bLogs = scopedLogs.filter(
        (l: any) => l.log_date >= bStartStr && l.log_date <= bEndStr
      );
      const total = bLogs.length;
      const onTime = bLogs.filter((l: any) => !l.is_missed && !l.is_late).length;
      const pct = total > 0 ? Math.round((onTime / total) * 100) : 0;

      return {
        label: useMonthly ? format(bucketStart, "MMM") : format(bucketStart, "MMM d"),
        compliance: pct,
        target: 95,
      };
    });
  }, [startDate, endDate, scopedLogs]);

  // Department Log Compliance % (on-time logs / total logs per department)
  const departmentCompliance = useMemo(() => {
    const userDeptMap = new Map(scopedUsers.map((u) => [u.id, u.department || "General"]));
    const deptCounts = new Map<string, { total: number; onTime: number }>();

    for (const u of scopedUsers) {
      const d = u.department || "General";
      if (!deptCounts.has(d)) deptCounts.set(d, { total: 0, onTime: 0 });
    }

    for (const l of scopedLogs) {
      const dept = (l.user_id && userDeptMap.get(l.user_id)) || "General";
      const cur = deptCounts.get(dept) || { total: 0, onTime: 0 };
      cur.total++;
      if (!l.is_missed && !l.is_late) cur.onTime++;
      deptCounts.set(dept, cur);
    }

    return Array.from(deptCounts.entries())
      .map(([department, c]) => ({
        department,
        complianceRate: c.total > 0 ? Math.round((c.onTime / c.total) * 100) : 0,
      }))
      .sort((a, b) => b.complianceRate - a.complianceRate);
  }, [scopedUsers, scopedLogs]);

  // WFH Usage vs Office Mix
  const { wfhCount, officeCount } = useMemo(() => {
    let wfh = 0;
    let office = 0;
    for (const a of scopedAttendance) {
      const mode = (a.work_mode || "").toLowerCase();
      if (mode === "remote" || mode === "wfh") wfh++;
      else if (mode === "onsite" || mode === "office") office++;
    }
    return { wfhCount: wfh, officeCount: office };
  }, [scopedAttendance]);

  // Standup Adherence %
  const standupAdherenceRate = useMemo(() => {
    if (scopedStandups.length === 0) return 100;
    const done = scopedStandups.filter((s) => s.is_done).length;
    return Math.round((done / scopedStandups.length) * 100);
  }, [scopedStandups]);

  // Security Events (failed logins)
  const failedLogins = useMemo(() => {
    return loginAttempts.filter((l) => !l.success);
  }, [loginAttempts]);

  // Client Portfolio & Concentration Pareto Analysis
  const clientPortfolio = useMemo<ClientPortfolioItem[]>(() => {
    // 1. Total period hours logged across company
    let totalCompanyHours = 0;
    const clientHoursMap = new Map<string, number>();

    for (const log of scopedLogs) {
      const hours = Number(log.hours) || 0;
      totalCompanyHours += hours;
      const clientId = (log.projects as any)?.client_id;
      if (clientId) {
        clientHoursMap.set(clientId, (clientHoursMap.get(clientId) || 0) + hours);
      }
    }

    // 2. Count active projects per client
    const clientProjectsMap = new Map<string, number>();
    for (const p of projects) {
      if (p.client_id && p.status === "active") {
        clientProjectsMap.set(p.client_id, (clientProjectsMap.get(p.client_id) || 0) + 1);
      }
    }

    // 3. Count pending action items per client
    const clientActionsMap = new Map<string, number>();
    for (const a of clientActionItems) {
      const clientId = (a.projects as any)?.client_id;
      if (clientId && a.status === "pending") {
        clientActionsMap.set(clientId, (clientActionsMap.get(clientId) || 0) + 1);
      }
    }

    return scopedClients.map((c) => {
      const periodHours = Math.round((clientHoursMap.get(c.id) || 0) * 10) / 10;
      const concentration = totalCompanyHours > 0 ? Math.round((periodHours / totalCompanyHours) * 100) : 0;
      const activeProjs = clientProjectsMap.get(c.id) || 0;
      const pendingItems = clientActionsMap.get(c.id) || 0;

      return {
        id: c.id,
        name: c.name,
        status: c.status,
        activeProjectsCount: activeProjs,
        periodHours,
        totalHours: periodHours,
        concentrationPercent: concentration,
        pendingActionItems: pendingItems,
        isHighConcentration: concentration > 25,
      };
    }).sort((a, b) => b.periodHours - a.periodHours);
  }, [scopedClients, scopedLogs, projects, clientActionItems]);

  return {
    isLoading: isLoadingUsers || isLoadingAttendance || isLoadingLogs || isLoadingClients,
    repeatLateOffenders,
    autoClockOutCount,
    lateLogsCount,
    missedLogsCount,
    onTimeLogsCount,
    wfhCount,
    officeCount,
    standupAdherenceRate,
    punctualityRate,
    complianceTrend,
    departmentCompliance,
    failedLogins,
    clientPortfolio,
    attendanceRecords,
  };
}

