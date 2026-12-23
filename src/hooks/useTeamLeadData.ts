import { useMemo, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import {
  calculateWorkingDaysInPeriod,
  calculateShiftHoursPerDay,
  calculateGrossCapacity,
  calculateLeaveHours,
  calculateNetCapacity,
} from "@/lib/metrics";
import { createNotification } from "@/lib/notification-helpers";
import { toast } from "sonner";
import { format, subDays, isWeekend, parseISO } from "date-fns";
import i18n from "@/i18n";
import { translateError } from "@/lib/errorTranslator";
import { formatNumber } from "@/lib/formatters";
import { toSlug } from "@/lib/utils";

export interface TeamMemberLiveStatus {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  designation: string;
  department: string;
  // Today's attendance
  isClockedIn: boolean;
  hasClockedOutToday: boolean;
  clockInTime?: string;
  clockOutTime?: string;
  workMode?: string;
  minutesLate: number;
  // Today's logs
  loggedTodayHours: number;
  // Yesterday's logs
  loggedYesterdayHours: number;
  hasLoggedYesterday: boolean;
  wasOnLeaveYesterday: boolean;
  // Open tasks & 30-day utilization
  openTasksCount: number;
  utilizationRate: number;
  // Active task
  activeTask?: {
    id: string;
    title: string;
    priority: string;
    status: string;
    projectName: string;
  };
}

export interface ReviewOrBlockedTask {
  id: string;
  title: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  assigneeName: string;
  assigneeAvatar?: string | null;
  status: string;
  priority: string;
  isFlagged: boolean;
  dueDate?: string | null;
  estimatedHours?: number | null;
}

export interface MemberPerformancePack {
  memberId: string;
  fullName: string;
  designation: string;
  avatarUrl?: string | null;
  totalLoggedHours: number;
  expectedCapacity: number;
  utilizationRate: number;
  onTimeAttendanceRate: number;
  daysPresent: number;
  completedTasksCount: number;
  recentDeliverables: { id: string; title: string; projectName: string; completedAt: string }[];
}

export function useTeamLeadData() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const {
    shiftHours,
    tenantShiftStart,
    tenantShiftEnd,
    workingDays: defaultWorkingDays,
    breakMinutes,
  } = useWorkSettings();

  const todayStr = getPKTDateString();

  // Compute yesterday from PKT todayStr (skip weekend if Monday -> Friday)
  const yesterdayStr = useMemo(() => {
    let d = subDays(parseISO(todayStr), 1);
    while (isWeekend(d)) {
      d = subDays(d, 1);
    }
    return format(d, "yyyy-MM-dd");
  }, [todayStr]);

  // 30 days ago (PKT) for 1:1 prep pack
  const thirtyDaysAgoStr = useMemo(() => {
    return format(subDays(parseISO(todayStr), 30), "yyyy-MM-dd");
  }, [todayStr]);

  const urlDept = searchParams.get("dept") || "";
  const [selectedDeptLocal, setSelectedDeptLocal] = useState<string>(urlDept);

  const setSelectedDept = useCallback(
    (dept: string) => {
      setSelectedDeptLocal(dept);
      const next = new URLSearchParams(searchParams);
      if (dept) next.set("dept", dept);
      else next.delete("dept");
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  // 1a. Fetch dynamic tenant departments
  const { data: tenantDepartments = [] } = useQuery({
    queryKey: ["team-lead-departments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments" as any)
        .select("name")
        .order("name", { ascending: true });
      if (error) return [];
      return (data || []).map((d: any) => String(d.name).trim()).filter(Boolean);
    },
  });

  // 1b. Fetch Active Workforce Users (exclude admins, platform admins, and clients)
  const { data: allUsers = [] } = useQuery({
    queryKey: ["team-lead-users"],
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

  const availableDepartments = useMemo(() => {
    const set = new Set<string>(tenantDepartments);
    allUsers.forEach((u) => {
      if (u.department) set.add(u.department);
    });
    return Array.from(set).sort();
  }, [tenantDepartments, allUsers]);

  const activeDepartment = useMemo(() => {
    if (urlDept && availableDepartments.includes(urlDept)) return urlDept;
    if (selectedDeptLocal && availableDepartments.includes(selectedDeptLocal)) return selectedDeptLocal;
    const userDept = (user as any)?.department;
    if (userDept && availableDepartments.includes(userDept)) return userDept;
    return availableDepartments[0] || "";
  }, [urlDept, selectedDeptLocal, user, availableDepartments]);

  const teamMembers = useMemo(() => {
    return allUsers.filter((u) => u.department === activeDepartment);
  }, [allUsers, activeDepartment]);

  const memberIds = useMemo(() => teamMembers.map((m) => m.id), [teamMembers]);

  // 2. Fetch Today's Attendance
  const { data: todayAttendance = [] } = useQuery({
    queryKey: ["team-lead-attendance-today", todayStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, clock_in, clock_out, work_mode, minutes_late")
        .in("user_id", memberIds)
        .eq("date", todayStr);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 3. Fetch Yesterday's Daily Logs (submitted or approved)
  const { data: yesterdayLogs = [] } = useQuery({
    queryKey: ["team-lead-logs-yesterday", yesterdayStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, hours, status")
        .in("user_id", memberIds)
        .eq("log_date", yesterdayStr)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 4. Fetch Today's Daily Logs (submitted or approved)
  const { data: todayLogs = [] } = useQuery({
    queryKey: ["team-lead-logs-today", todayStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, hours, status")
        .in("user_id", memberIds)
        .eq("log_date", todayStr)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 5. Fetch Team Active Tasks & Blockers (join workflow_statuses for In Review / QA detection)
  const { data: teamTasks = [] } = useQuery({
    queryKey: ["team-lead-tasks", memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, assigned_to, project_id, status, status_id, priority, estimated_hours, due_date, completed_at, is_flagged, projects (name), workflow_statuses:status_id (name, category)")
        .in("assigned_to", memberIds);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 6. Fetch 30-day Logs for 1:1 performance dossiers (submitted or approved)
  const { data: pastMonthLogs = [] } = useQuery({
    queryKey: ["team-lead-past-month-logs", thirtyDaysAgoStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, hours, log_date")
        .in("user_id", memberIds)
        .gte("log_date", thirtyDaysAgoStr)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 6b. Fetch Approved Leaves over last 30 days (for Yesterday leave exclusion + 1:1 net capacity)
  const { data: approvedLeaves = [] } = useQuery({
    queryKey: ["team-lead-approved-leaves", thirtyDaysAgoStr, todayStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, user_id, start_date, end_date, days_count, hours, status")
        .in("user_id", memberIds)
        .eq("status", "approved")
        .lte("start_date", todayStr)
        .gte("end_date", thirtyDaysAgoStr);
      if (error) return [];
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 6c. Fetch Holidays over last 30 days (for 1:1 net capacity)
  const { data: holidays = [] } = useQuery({
    queryKey: ["team-lead-holidays", thirtyDaysAgoStr, todayStr],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("holidays" as any)
        .select("date")
        .gte("date", thirtyDaysAgoStr)
        .lte("date", todayStr);
      if (error) return [];
      return (data || []).map((h: any) => String(h.date).slice(0, 10));
    },
  });

  // 7. Fetch 30-day Attendance for 1:1 performance dossiers
  const { data: pastMonthAttendance = [] } = useQuery({
    queryKey: ["team-lead-past-month-attendance", thirtyDaysAgoStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, date, minutes_late")
        .in("user_id", memberIds)
        .gte("date", thirtyDaysAgoStr);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // 8. Fetch Completed deliverables in the last 30 days for 1:1 packs
  const { data: completedTasks = [] } = useQuery({
    queryKey: ["team-lead-completed-tasks", thirtyDaysAgoStr, memberIds],
    queryFn: async () => {
      if (memberIds.length === 0) return [];
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, assigned_to, completed_at, projects (name)")
        .in("assigned_to", memberIds)
        .not("completed_at", "is", null)
        .gte("completed_at", `${thirtyDaysAgoStr}T00:00:00Z`)
        .order("completed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data || [];
    },
    enabled: memberIds.length > 0,
  });

  // Structure Live Status for each member
  const liveTeamStatuses: TeamMemberLiveStatus[] = useMemo(() => {
    const onLeaveYesterday = new Set<string>();
    approvedLeaves.forEach((lr: any) => {
      if (lr.user_id && !lr.hours && lr.start_date <= yesterdayStr && lr.end_date >= yesterdayStr) {
        onLeaveYesterday.add(lr.user_id);
      }
    });

    return teamMembers.map((m) => {
      const att = todayAttendance.find((a) => a.user_id === m.id);
      const todayUserLogs = todayLogs.filter((l) => l.user_id === m.id);
      const todayHours = todayUserLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);

      const yesterdayUserLogs = yesterdayLogs.filter((l) => l.user_id === m.id);
      const yesterdayHours = yesterdayUserLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);

      const inProgressTask = teamTasks.find(
        (t: any) => !t.completed_at && t.assigned_to === m.id && (t.status === "in_progress" || t.workflow_statuses?.category === "in_progress")
      );

      const memberOpenTasks = teamTasks.filter(
        (t: any) =>
          t.assigned_to === m.id &&
          !t.completed_at &&
          t.workflow_statuses?.category !== "done"
      );

      const member30dLogged = pastMonthLogs
        .filter((l: any) => l.user_id === m.id)
        .reduce((sum: number, l: any) => sum + (Number(l.hours) || 0), 0);
      const uWorkingDaysPerWeek = Number((m as any).working_days) || defaultWorkingDays || 5;
      const uShiftHours =
        (m as any).has_custom_shift && (m as any).shift_start && (m as any).shift_end
          ? calculateShiftHoursPerDay((m as any).shift_start, (m as any).shift_end, breakMinutes)
          : calculateShiftHoursPerDay(tenantShiftStart || "09:00", tenantShiftEnd || "18:00", breakMinutes);
      const workDays30 = calculateWorkingDaysInPeriod(
        { start: thirtyDaysAgoStr, end: todayStr },
        { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: (m as any).join_date }
      );
      const grossCap30 = calculateGrossCapacity(workDays30, uShiftHours);
      const util30 = grossCap30 > 0 ? Math.round((member30dLogged / grossCap30) * 100) : 0;

      return {
        id: m.id,
        fullName: m.full_name,
        email: m.email,
        avatarUrl: m.avatar_url,
        designation: (m as any).designation || "Software Engineer",
        department: m.department || activeDepartment,
        isClockedIn: !!att?.clock_in && !att?.clock_out,
        hasClockedOutToday: !!att?.clock_in && !!att?.clock_out,
        clockInTime: att?.clock_in || undefined,
        clockOutTime: att?.clock_out || undefined,
        workMode: att?.work_mode || undefined,
        minutesLate: att?.minutes_late || 0,
        loggedTodayHours: todayHours,
        loggedYesterdayHours: yesterdayHours,
        hasLoggedYesterday: yesterdayHours > 0,
        wasOnLeaveYesterday: onLeaveYesterday.has(m.id),
        openTasksCount: memberOpenTasks.length,
        utilizationRate: util30,
        activeTask: inProgressTask
          ? {
              id: inProgressTask.id,
              title: inProgressTask.title,
              priority: inProgressTask.priority,
              status: (inProgressTask as any).workflow_statuses?.name || inProgressTask.status,
              projectName: (inProgressTask.projects as any)?.name || "Project",
            }
          : undefined,
      };
    });
  }, [
    teamMembers,
    todayAttendance,
    todayLogs,
    yesterdayLogs,
    pastMonthLogs,
    teamTasks,
    approvedLeaves,
    holidays,
    yesterdayStr,
    thirtyDaysAgoStr,
    todayStr,
    activeDepartment,
    defaultWorkingDays,
    tenantShiftStart,
    tenantShiftEnd,
    breakMinutes,
  ]);

  // All open (non-done) tasks for Team Operations Deck priorities & KPI counts
  const openTeamTasks = useMemo(() => {
    const userMap = new Map(teamMembers.map((m) => [m.id, m.full_name]));
    const priorityRank: Record<string, number> = { high: 0, medium: 1, low: 2 };

    return teamTasks
      .filter((t: any) => !t.completed_at && t.workflow_statuses?.category !== "done")
      .map((t: any) => {
        const projName = (t.projects as any)?.name || "Project";
        const words = projName.trim().split(/\s+/).filter(Boolean);
        const prefix =
          words.length >= 2
            ? `${words[0][0]}${words[1][0]}`.toUpperCase()
            : projName.slice(0, 2).toUpperCase() || "TS";
        const shortCode = `${prefix}-${String(t.id).replace(/-/g, "").slice(0, 4).toUpperCase()}`;
        return {
          id: t.id as string,
          shortCode,
          title: t.title as string,
          projectId: t.project_id as string,
          projectSlug: toSlug(projName),
          projectName: projName,
          assigneeName: (t.assigned_to && userMap.get(t.assigned_to)) || "Unassigned",
          priority: String(t.priority || "medium").toLowerCase(),
          status: (t.workflow_statuses?.name || t.status || "Open") as string,
        };
      })
      .sort((a, b) => (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1));
  }, [teamTasks, teamMembers]);

  // Yesterday Strip Counts (exclude staff who were on full-day approved leave yesterday)
  const expectedYesterdayMembers = liveTeamStatuses.filter((m) => !m.wasOnLeaveYesterday);
  const yesterdayTotalCount = expectedYesterdayMembers.length;
  const yesterdaySubmittedCount = expectedYesterdayMembers.filter((m) => m.hasLoggedYesterday).length;
  const yesterdayMissingCount = yesterdayTotalCount - yesterdaySubmittedCount;

  // Blocked and Review Queue (checks workflow_statuses.name + excludes completed tasks)
  const blockedAndReviewQueue: ReviewOrBlockedTask[] = useMemo(() => {
    const list: ReviewOrBlockedTask[] = [];

    teamTasks.forEach((t: any) => {
      if (t.completed_at || t.workflow_statuses?.category === "done" || t.status === "complete") return;
      const wfName = (t.workflow_statuses?.name || "").toLowerCase();
      const statusLower = `${wfName} ${(t.status || "").toLowerCase()}`;
      const isReview = statusLower.includes("review") || statusLower.includes("qa") || statusLower.includes("testing");
      const isBlocked = !!t.is_flagged || statusLower.includes("block");

      if (isReview || isBlocked) {
        const assignee = teamMembers.find((m) => m.id === t.assigned_to);
        const projName = (t.projects as any)?.name || "Project";
        list.push({
          id: t.id,
          title: t.title,
          projectId: t.project_id,
          projectSlug: toSlug(projName),
          projectName: projName,
          assigneeName: assignee ? assignee.full_name : "Unassigned",
          assigneeAvatar: assignee?.avatar_url,
          status: t.workflow_statuses?.name || t.status,
          priority: t.priority,
          isFlagged: isBlocked,
          dueDate: t.due_date,
          estimatedHours: t.estimated_hours,
        });
      }
    });

    return list;
  }, [teamTasks, teamMembers]);

  // Function to build 30-day dossier for 1:1 prep (SSoT working days, holidays & clipped leaves)
  const getMemberPerformancePack = (memberId: string): MemberPerformancePack | null => {
    const member = teamMembers.find((m) => m.id === memberId);
    if (!member) return null;

    const userLogs = pastMonthLogs.filter((l) => l.user_id === memberId);
    const totalLogged = userLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);

    const userAtt = pastMonthAttendance.filter((a) => a.user_id === memberId);
    const daysPresent = userAtt.length;
    const onTimeDays = userAtt.filter((a) => (a.minutes_late || 0) === 0).length;
    const punctuality = daysPresent > 0 ? Math.round((onTimeDays / daysPresent) * 100) : 100;

    const uWorkingDaysPerWeek = Number((member as any).working_days) || defaultWorkingDays || 5;
    const uShiftHours = (member as any).has_custom_shift && (member as any).shift_start && (member as any).shift_end
      ? calculateShiftHoursPerDay((member as any).shift_start, (member as any).shift_end, breakMinutes)
      : calculateShiftHoursPerDay(tenantShiftStart || "09:00", tenantShiftEnd || "18:00", breakMinutes);

    const workDays30 = calculateWorkingDaysInPeriod(
      { start: thirtyDaysAgoStr, end: todayStr },
      { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: (member as any).join_date }
    );
    const grossCap = calculateGrossCapacity(workDays30, uShiftHours);

    let leaveHours30 = 0;
    approvedLeaves
      .filter((lr: any) => lr.user_id === memberId)
      .forEach((lr: any) => {
        if (lr.hours && Number(lr.hours) > 0) {
          leaveHours30 += Number(lr.hours);
        } else {
          const clippedStart = lr.start_date > thirtyDaysAgoStr ? lr.start_date : thirtyDaysAgoStr;
          const clippedEnd = lr.end_date < todayStr ? lr.end_date : todayStr;
          if (clippedStart <= clippedEnd) {
            const leaveDays = calculateWorkingDaysInPeriod(
              { start: clippedStart, end: clippedEnd },
              { workingDaysPerWeek: uWorkingDaysPerWeek, holidays, joinDate: (member as any).join_date }
            );
            leaveHours30 += calculateLeaveHours(leaveDays, 0, uShiftHours);
          }
        }
      });

    const expectedCap = Math.round(calculateNetCapacity(grossCap, leaveHours30));
    const utilRate = expectedCap > 0 ? Math.round((totalLogged / expectedCap) * 100) : 0;

    const userCompletedTasks = completedTasks.filter((t) => t.assigned_to === memberId);
    const recentDeliverables = userCompletedTasks.slice(0, 5).map((t) => ({
      id: t.id,
      title: t.title,
      projectName: (t.projects as any)?.name || "Project",
      completedAt: t.completed_at || "",
    }));

    return {
      memberId: member.id,
      fullName: member.full_name,
      designation: (member as any).designation || "Engineer",
      avatarUrl: member.avatar_url,
      totalLoggedHours: Math.round(totalLogged),
      expectedCapacity: expectedCap,
      utilizationRate: utilRate,
      onTimeAttendanceRate: punctuality,
      daysPresent,
      completedTasksCount: userCompletedTasks.length,
      recentDeliverables,
    };
  };

  // Nudge mutation (creates notification)
  const nudgeMutation = useMutation({
    mutationFn: async ({ userId, memberName }: { userId: string; memberName: string }) => {
      await createNotification({
        userId,
        type: "project_update",
        title: "Daily Work Log Reminder",
        message: `Hi ${memberName}, your team lead noticed your work log for yesterday (${yesterdayStr}) is missing. Please submit your daily log.`,
      });
    },
    onSuccess: (_, vars) => {
      toast.success(i18n.t("analytics:teamLead.toasts.nudgeSent", { name: vars.memberName }));
    },
    onError: (err) => {
      toast.error(i18n.t("analytics:teamLead.toasts.nudgeFailed", { error: translateError(err) }));
    },
  });

  // Nudge All Missing (excludes staff on approved leave yesterday)
  const [isNudgingAll, setIsNudgingAll] = useState(false);
  const nudgeAllMissing = async () => {
    const missingMembers = liveTeamStatuses.filter((m) => !m.hasLoggedYesterday && !m.wasOnLeaveYesterday);
    if (missingMembers.length === 0) {
      toast.info(i18n.t("analytics:teamLead.toasts.everyoneSubmitted"));
      return;
    }

    setIsNudgingAll(true);
    try {
      for (const m of missingMembers) {
        await createNotification({
          userId: m.id,
          type: "project_update",
          title: "Daily Work Log Reminder",
          message: `Hi ${m.fullName}, your daily work log for yesterday (${yesterdayStr}) is pending. Please log your hours to keep sprint velocity accurate.`,
        });
      }
      toast.success(i18n.t("analytics:teamLead.toasts.nudgeAllSent", { count: formatNumber(missingMembers.length) }));
    } catch (err: any) {
      toast.error(i18n.t("analytics:teamLead.toasts.nudgeAllError", { error: translateError(err) }));
    } finally {
      setIsNudgingAll(false);
    }
  };

  // Custom Nudge Modal dispatcher (sends real in-app notifications)
  const [isSendingCustomNudge, setIsSendingCustomNudge] = useState(false);
  const sendCustomNudge = async (recipientId: string, message: string) => {
    const trimmed = message.trim();
    if (!trimmed) {
      toast.error("Please enter a reminder message.");
      return false;
    }

    const targets =
      recipientId === "team"
        ? liveTeamStatuses
        : liveTeamStatuses.filter((m) => m.id === recipientId);

    if (targets.length === 0) {
      toast.info("No recipients available in the selected team.");
      return false;
    }

    setIsSendingCustomNudge(true);
    try {
      for (const member of targets) {
        await createNotification({
          userId: member.id,
          type: "project_update",
          title: "Team Lead Reminder",
          message: trimmed,
        });
      }
      toast.success(
        targets.length === 1
          ? `Reminder sent to ${targets[0].fullName}.`
          : `Reminder sent to ${targets.length} team members.`
      );
      return true;
    } catch (err: any) {
      toast.error(translateError(err));
      return false;
    } finally {
      setIsSendingCustomNudge(false);
    }
  };

  return {
    todayStr,
    yesterdayStr,
    shiftHours,
    selectedDepartment: activeDepartment,
    setSelectedDepartment: setSelectedDept,
    availableDepartments,
    liveTeamStatuses,
    openTeamTasks,
    yesterdayTotalCount,
    yesterdaySubmittedCount,
    yesterdayMissingCount,
    blockedAndReviewQueue,
    getMemberPerformancePack,
    nudgeMember: (userId: string, name: string) => nudgeMutation.mutate({ userId, memberName: name }),
    nudgeAllMissing,
    sendCustomNudge,
    isNudging: nudgeMutation.isPending || isNudgingAll || isSendingCustomNudge,
  };
}

