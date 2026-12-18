import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkSettings, formatShiftTime, formatLateness, getPKTDateString, isAttendanceLate, isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { addDaysToDateStr, isFullDayLeave, isWithinHourlyLeaveWindow, formatHourlyLeaveWindow } from "@/lib/hourlyLeave";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Navigate, useNavigate } from "react-router-dom";
import { Clock, AlertTriangle, Users, FileText, Calendar, FolderKanban, Plus, Building2, BarChart3, CheckCircle, XCircle, MapPin, Monitor, ArrowRight } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { reviewLeaveRequest } from "@/lib/leaveActions";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format, formatDistanceToNow, subDays } from "date-fns";
import { getAvatarUrl, getLeaveTypeName, getCurrentLeaveYear, toSlug, getInitials } from "@/lib/utils";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { DashboardKpiCards } from "@/components/dashboard/DashboardKpiCards";
import { RecentActivityFeed } from "@/components/dashboard/RecentActivityFeed";
import { AttendanceScoreGauge } from "@/components/dashboard/AttendanceScoreGauge";
import { WorkforceSplitDonut } from "@/components/dashboard/WorkforceSplitDonut";
import { AttendanceTrendChart } from "@/components/dashboard/AttendanceTrendChart";
import { DailyLogsHeatmap } from "@/components/dashboard/DailyLogsHeatmap";
import { EmployeeDashboard } from "@/components/employee/dashboard/EmployeeDashboard";
import { SSADashboard } from "@/components/platform-admin/SSADashboard";

export default function DashboardPage() {
  const { profile, user, isSSA } = useAuth();
  const features = useTenantFeatures();
  const { t } = useTranslation(["dashboard", "common"]);

  if (isSSA) {
    return <Navigate to="/super-admin/dashboard" replace />;
  }
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [requestBannerDismissTick, setRequestBannerDismissTick] = useState(0);
  const [rejectModalReq, setRejectModalReq] = useState<any>(null);
  const [rejectComment, setRejectComment] = useState("");
  const [reviewingLeaveId, setReviewingLeaveId] = useState<string | null>(null);
  const isAdmin = profile?.role === "admin";
  const isClient = profile?.role === "client" || profile?.role === "client member";
  const hasProfile = !!profile?.id;
  const today = getPKTDateString();
  const currentPktYear = Number(today.slice(0, 4));
  const [trendYear, setTrendYear] = useState<string>("This Year");
  const trendYearsList = useMemo(
    () => ["This Year", String(currentPktYear - 1), String(currentPktYear - 2)],
    [currentPktYear]
  );
  const numericTrendYear = trendYear === "This Year" ? currentPktYear : Number(trendYear) || currentPktYear;
  const { annualLeaveEntitlement, shiftStart, shiftEnd, workingDays, graceMinutes } = useWorkSettings();
  
  const dayOfWeek = new Date(today + "T00:00:00").getDay();
  const isWeekendDay = dayOfWeek === 0 || (dayOfWeek === 6 && workingDays === 5);

  // ——— Shared queries ———
  const { data: todayRecords = [] } = useQuery({
    queryKey: ["dashboard-attendance", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("*")
        .eq("user_id", user!.id)
        .eq("date", today)
        .order("clock_in", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    enabled: hasProfile && !!user?.id,
  });

  const todayRecord = useMemo(() => {
    const active = todayRecords.find((r: any) => !!r.clock_in && !r.clock_out);
    return active || todayRecords[todayRecords.length - 1] || null;
  }, [todayRecords]);


  // ——— Admin queries ———
  const { data: stats } = useQuery({
    queryKey: ["dashboard-stats", today],
    queryFn: async () => {
      const yesterdayStr = addDaysToDateStr(today, -1);
      const sevenDaysAgoStr = addDaysToDateStr(today, -7);
      const sevenDaysAgoIso = `${sevenDaysAgoStr}T00:00:00Z`;
      const [
        activeEmployeesResult,
        todayAttendanceResult,
        yesterdayAttendanceResult,
        pendingLeavesResult,
        activeProjectsResult,
      ] = await Promise.all([
        supabase
          .from("users")
          .select("id, role, designation, join_date")
          .eq("status", "active")
          .in("role", [...WORKFORCE_ROLES])
          .lte("join_date", today),
        supabase.from("attendance").select("user_id").eq("date", today).not("clock_in", "is", null),
        supabase.from("attendance").select("user_id").eq("date", yesterdayStr).not("clock_in", "is", null),
        supabase.from("leave_requests").select("id, created_at").eq("status", "pending"),
        supabase.from("projects").select("id, created_at").eq("status", "active"),
      ]);
      const activeWorkforceUsers = (activeEmployeesResult.data || []).filter((u: any) => isWorkforceMember(u));
      const activeWorkforceIds = new Set(activeWorkforceUsers.map((u: any) => u.id));
      const todayClockedIn = new Set(
        (todayAttendanceResult.data || [])
          .map((r: any) => r.user_id)
          .filter((uid: string) => activeWorkforceIds.has(uid))
      ).size;
      const yesterdayClockedIn = new Set(
        (yesterdayAttendanceResult.data || [])
          .map((r: any) => r.user_id)
          .filter((uid: string) => activeWorkforceIds.has(uid))
      ).size;
      const employeesAddedLast7d = activeWorkforceUsers.filter(
        (u: any) => u.join_date && u.join_date > sevenDaysAgoStr
      ).length;
      const projectsList = activeProjectsResult.data || [];
      const projectsAddedLast7d = projectsList.filter(
        (p: any) => p.created_at && p.created_at >= sevenDaysAgoIso
      ).length;
      const pendingList = pendingLeavesResult.data || [];
      const pendingNewLast7d = pendingList.filter(
        (l: any) => l.created_at && l.created_at >= sevenDaysAgoIso
      ).length;

      return {
        activeEmployees: activeWorkforceUsers.length,
        employeesDelta: employeesAddedLast7d,
        todayClockedIn,
        yesterdayClockedIn,
        attendanceDelta: todayClockedIn - yesterdayClockedIn,
        pendingLeaves: pendingList.length,
        pendingNewLast7d,
        activeProjects: projectsList.length,
        projectsDelta: projectsAddedLast7d,
      };
    },
    enabled: isAdmin && hasProfile,
    refetchInterval: 60000,
  });

  const { data: attendanceTrendData } = useQuery({
    queryKey: ["dashboard-attendance-trend", numericTrendYear, today, workingDays, shiftEnd],
    queryFn: async () => {
      const yearStart = `${numericTrendYear}-01-01`;
      const yearEnd = `${numericTrendYear}-12-31`;
      const [usersRes, attRes, logsRes, holidaysRes] = await Promise.all([
        supabase
          .from("users")
          .select("id, role, designation, join_date")
          .eq("status", "active")
          .in("role", [...WORKFORCE_ROLES]),
        supabase
          .from("attendance")
          .select("user_id, date")
          .gte("date", yearStart)
          .lte("date", yearEnd)
          .not("clock_in", "is", null),
        supabase
          .from("daily_logs")
          .select("user_id, log_date, submitted_at")
          .gte("log_date", yearStart)
          .lte("log_date", yearEnd)
          .in("status", ["submitted", "approved"]),
        supabase
          .from("holidays")
          .select("date")
          .gte("date", yearStart)
          .lte("date", yearEnd),
      ]);

      const workforce = (usersRes.data || []).filter((u: any) => isWorkforceMember(u));
      const workforceIds = new Set(workforce.map((u: any) => u.id));
      const holidaySet = new Set((holidaysRes.data || []).map((h: any) => h.date));

      const presentByMonth: Set<string>[] = Array.from({ length: 12 }, () => new Set<string>());
      (attRes.data || []).forEach((r: any) => {
        if (!r.user_id || !r.date || !workforceIds.has(r.user_id)) return;
        const mIdx = Number(String(r.date).slice(5, 7)) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          presentByMonth[mIdx].add(`${r.user_id}:${r.date}`);
        }
      });

      const lateByMonth = Array(12).fill(0);
      (logsRes.data || []).forEach((l: any) => {
        if (!l.user_id || !l.log_date || !workforceIds.has(l.user_id)) return;
        if (l.submitted_at && isLogSubmissionLate(l.submitted_at, shiftEnd, l.log_date)) {
          const mIdx = Number(String(l.log_date).slice(5, 7)) - 1;
          if (mIdx >= 0 && mIdx < 12) lateByMonth[mIdx] += 1;
        }
      });

      const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return MONTH_SHORT.map((name, mIdx) => {
        const monthNum = String(mIdx + 1).padStart(2, "0");
        const daysInMonth = new Date(numericTrendYear, mIdx + 1, 0).getDate();
        const monthStart = `${numericTrendYear}-${monthNum}-01`;
        const monthEnd = `${numericTrendYear}-${monthNum}-${String(daysInMonth).padStart(2, "0")}`;

        // Future month in current year -> 0%
        if (monthStart > today) {
          return { name, attendancePct: 0, late: 0, heightPct: 0 };
        }
        const effectiveEnd = monthEnd > today ? today : monthEnd;

        // Collect all working dates in [monthStart, effectiveEnd]
        const workDates: string[] = [];
        for (let d = 1; d <= daysInMonth; d++) {
          const ds = `${numericTrendYear}-${monthNum}-${String(d).padStart(2, "0")}`;
          if (ds > effectiveEnd) break;
          if (holidaySet.has(ds)) continue;
          const dow = new Date(`${ds}T00:00:00`).getDay();
          const isWknd = dow === 0 || (dow === 6 && workingDays === 5);
          if (!isWknd) workDates.push(ds);
        }

        let expectedStaffDays = 0;
        for (const u of workforce) {
          const joinStr = u.join_date || "1970-01-01";
          if (joinStr > effectiveEnd) continue;
          for (const ds of workDates) {
            if (ds >= joinStr) expectedStaffDays += 1;
          }
        }

        const presentStaffDays = presentByMonth[mIdx].size;
        const pct = expectedStaffDays > 0 ? Math.min(100, Math.round((presentStaffDays / expectedStaffDays) * 100)) : 0;
        return {
          name,
          attendancePct: pct,
          late: lateByMonth[mIdx],
          heightPct: pct,
        };
      });
    },
    enabled: isAdmin && hasProfile,
  });

  const { data: logsHeatmapRows } = useQuery({
    queryKey: ["dashboard-logs-heatmap", today],
    queryFn: async () => {
      // Find Monday of current PKT week (Mon=0..Sun=6)
      const dow = new Date(`${today}T00:00:00`).getDay();
      const offsetToMonday = dow === 0 ? -6 : 1 - dow;
      const thisMonday = addDaysToDateStr(today, offsetToMonday);
      const startMonday = addDaysToDateStr(thisMonday, -21);
      const endSunday = addDaysToDateStr(thisMonday, 6);

      const { data, error } = await supabase
        .from("daily_logs")
        .select("log_date")
        .gte("log_date", startMonday)
        .lte("log_date", endSunday)
        .in("status", ["submitted", "approved"]);
      if (error) throw error;

      const countByDate: Record<string, number> = {};
      (data || []).forEach((row: any) => {
        if (row.log_date) {
          countByDate[row.log_date] = (countByDate[row.log_date] || 0) + 1;
        }
      });

      const weekLabels = ["3 Wks Ago", "2 Wks Ago", "Last Week", "This Week"];
      return weekLabels.map((label, wIdx) => {
        const weekMonday = addDaysToDateStr(startMonday, wIdx * 7);
        const cells = Array.from({ length: 7 }, (_, dIdx) => {
          const dateStr = addDaysToDateStr(weekMonday, dIdx);
          return {
            dateStr,
            count: countByDate[dateStr] || 0,
          };
        });
        return { label, cells };
      });
    },
    enabled: isAdmin && hasProfile && features.logs,
  });

  const { data: lateLogs } = useQuery({
    queryKey: ["dashboard-late-logs", today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("*, users!daily_logs_user_id_fkey(full_name)")
        .eq("log_date", today)
        .in("status", ["submitted", "approved"])
        .limit(50);
      if (error) throw error;
      return (data || []).filter((l: any) => l.submitted_at && isLogSubmissionLate(l.submitted_at, shiftEnd, l.log_date)).slice(0, 10);
    },
    enabled: isAdmin && hasProfile && features.logs,
  });

  const { data: pendingLeaveList } = useQuery({
    queryKey: ["dashboard-pending-leaves"],
    queryFn: async () => {
      const { data, error } = await supabase.from("leave_requests").select("*, users!leave_requests_user_id_fkey(full_name), leave_types(name)").eq("status", "pending").order("created_at", { ascending: false }).limit(3);
      if (error) throw error;
      return data || [];
    },
    enabled: isAdmin && hasProfile && features.leave,
  });

  const { data: recentAudit } = useQuery({
    queryKey: ["dashboard-audit"],
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("*, users:actor_id(full_name)").order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      return data || [];
    },
    enabled: isAdmin && hasProfile && features.audit,
  });

  // ——— Employee queries ———
  const { data: todayLogs } = useQuery({
    queryKey: ["dashboard-my-logs", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("daily_logs").select("*, projects(name)").eq("user_id", user!.id).eq("log_date", today).eq("status", "submitted");
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  // Leave balance uses the hook's annualLeaveEntitlement (live from system_settings)
  const currentLeaveYear = getCurrentLeaveYear();
  const { data: usedLeaveDays = 0 } = useQuery({
    queryKey: ["my-used-leave-days", user?.id, currentLeaveYear.startYear],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("days_count")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .gte("start_date", currentLeaveYear.start)
        .lte("start_date", currentLeaveYear.end);
      return (data || []).reduce((sum, r) => sum + r.days_count, 0);
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const annualRemaining = Math.max(0, annualLeaveEntitlement - usedLeaveDays);

  // Half-day hours used
  const { data: halfDayHours = 0 } = useQuery({
    queryKey: ["my-half-day-hours", user?.id, currentLeaveYear.startYear],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("hours")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .not("hours", "is", null)
        .gte("start_date", currentLeaveYear.start)
        .lte("start_date", currentLeaveYear.end);
      return (data || []).reduce((sum, r) => sum + Number(r.hours), 0) % 8;
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const { data: myProjects } = useQuery({
    queryKey: ["dashboard-my-projects", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("project_members").select("project_id, project_roles(name), projects(id, name, status, clients(name))").eq("user_id", user!.id).is("removed_at", null);
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const { data: recentLogs } = useQuery({
    queryKey: ["dashboard-recent-logs", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("daily_logs").select("*, projects(name)").eq("user_id", user!.id).eq("status", "submitted").order("log_date", { ascending: false }).limit(5);
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const { data: urgentAnnouncements } = useQuery({
    queryKey: ["dashboard-urgent", user?.id],
    queryFn: async () => {
      const { data: announcements, error } = await supabase.from("announcements").select("*, announcement_reads(user_id, dismissed)").eq("priority", "urgent").lte("publish_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(5);
      if (error) throw error;
      return (announcements || []).filter((a) => {
        const reads = a.announcement_reads as any[];
        return !reads?.some((r: any) => r.user_id === user!.id && r.dismissed);
      });
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });
 
  const { data: unnotifiedProjects } = useQuery({
    queryKey: ["dashboard-unnotified-projects", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_members")
        .select("project_id, projects(name)")
        .eq("user_id", user!.id)
        .eq("notified", false)
        .is("removed_at", null);
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const { data: recentLeaves } = useQuery({
    queryKey: ["dashboard-recent-leaves", user?.id],
    queryFn: async () => {
      const thirtyDaysAgo = subDays(new Date(), 30).toISOString();
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, status, start_date, end_date, hours, reviewed_at, admin_comment, leave_types(name)")
        .eq("user_id", user!.id)
        .in("status", ["approved", "rejected"])
        .gte("reviewed_at", thirtyDaysAgo)
        .gte("end_date", getPKTDateString()); // past requests never re-notify
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const { data: recentWfh } = useQuery({
    queryKey: ["dashboard-recent-wfh", user?.id],
    queryFn: async () => {
      const thirtyDaysAgo = subDays(new Date(), 30).toISOString();
      const { data, error } = await supabase
        .from("remote_work_requests")
        .select("id, status, start_date, end_date, reviewed_at")
        .eq("user_id", user!.id)
        .in("status", ["approved", "rejected"])
        .gte("reviewed_at", thirtyDaysAgo)
        .gte("end_date", getPKTDateString()); // past requests never re-notify
      if (error) throw error;
      return data || [];
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });

  const visibleProjectNotifications = useMemo(() => {
    if (!unnotifiedProjects || !user?.id) return [];
    return unnotifiedProjects.filter((p: any) => {
      const key = `project_notified_${user.id}_${p.project_id}`;
      return !localStorage.getItem(key);
    });
  }, [unnotifiedProjects, user?.id]);

  // "Seen" marker lives in the auth user's metadata (no table/schema change) so a dismissed
  // request update stays dismissed on every device/browser.
  const { data: requestsSeenAt } = useQuery({
    queryKey: ["requests-seen-at", user?.id],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      return (data.user?.user_metadata?.requests_seen_at as string | undefined) ?? null;
    },
    enabled: !isAdmin && hasProfile && !!user?.id,
  });
  const isUnseen = (r: any) => !requestsSeenAt || !r.reviewed_at || new Date(r.reviewed_at) > new Date(requestsSeenAt);

  const visibleRequestNotifications = useMemo(() => {
     
    const _tick = requestBannerDismissTick;
    if (!user?.id) return [];
    const notifications: any[] = [];
    
    if (recentLeaves) {
      recentLeaves.forEach((r: any) => {
        const key = `request_notified_${user.id}_leave_${r.id}_${r.status}`;
        if (isUnseen(r) && !localStorage.getItem(key)) {
          notifications.push({ type: "leave", data: r });
        }
      });
    }
    
    if (recentWfh) {
      recentWfh.forEach((r: any) => {
        const key = `request_notified_${user.id}_wfh_${r.id}_${r.status}`;
        if (isUnseen(r) && !localStorage.getItem(key)) {
          notifications.push({ type: "wfh", data: r });
        }
      });
    }
    
    return notifications;
  }, [recentLeaves, recentWfh, user?.id, requestBannerDismissTick, requestsSeenAt]);

  const { data: teamStatus } = useQuery({
    queryKey: ["dashboard-team-today"],
    queryFn: async () => {
      // 1. First try secure, tenant-isolated RPC
      const { data: rpcData, error: rpcError } = await (supabase.rpc as any)("get_dashboard_team_today", { p_date: today });
      if (!rpcError && rpcData) {
        const team = rpcData.map((row: any) => ({
          id: row.id,
          full_name: row.full_name,
          designation: row.designation,
          avatar_url: row.avatar_url,
          role: row.role,
          is_on_leave: row.is_on_leave,
          is_on_leave_from: row.is_on_leave_from,
          is_on_leave_to: row.is_on_leave_to,
          attendance: (row.clock_in || row.work_mode) ? {
            user_id: row.id,
            work_mode: row.work_mode,
            clock_in: row.clock_in,
            clock_out: row.clock_out,
          } : null,
          onLeave: row.on_leave || null,
        }));

        return team.sort((a: any, b: any) => {
          const aClocked = !!a.attendance?.clock_in;
          const bClocked = !!b.attendance?.clock_in;
          const aLeave = !!a.onLeave;
          const bLeave = !!b.onLeave;
          if (aClocked && !bClocked) return -1;
          if (!aClocked && bClocked) return 1;
          if (aLeave && !bLeave) return -1;
          if (!aLeave && bLeave) return 1;
          return a.full_name.localeCompare(b.full_name);
        });
      }

      // 2. Fallback to direct queries
      const minD = addDaysToDateStr(today, -1);
      const maxD = addDaysToDateStr(today, 1);
      const [{ data: users }, { data: attendance }, { data: todayLeaves }] = await Promise.all([
        supabase.from("users").select("id, full_name, designation, avatar_url, role, is_on_leave, is_on_leave_from, is_on_leave_to").in("role", [...WORKFORCE_ROLES]).eq("status", "active"),
        supabase.from("attendance").select("user_id, work_mode, clock_in, clock_out").eq("date", today),
        supabase.from("leave_requests").select("user_id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)").lte("start_date", maxD).gte("end_date", minD).eq("status", "approved")
      ]);
      
      const attendanceMap = (attendance || []).reduce((acc: any, curr) => {
        const existing = acc[curr.user_id];
        if (!existing) {
          acc[curr.user_id] = curr;
        } else {
          const isCurrActive = !curr.clock_out && !!curr.clock_in;
          const isExistActive = !existing.clock_out && !!existing.clock_in;
          if (isCurrActive && !isExistActive) {
            acc[curr.user_id] = curr;
          } else if (isCurrActive === isExistActive) {
            if (new Date(curr.clock_in) > new Date(existing.clock_in)) {
              acc[curr.user_id] = curr;
            }
          }
        }
        return acc;
      }, {});

      const nowMs = Date.now();
      const leaveMap = (todayLeaves || []).reduce((acc: any, curr: any) => {
        if (isFullDayLeave(curr) && curr.start_date <= today && curr.end_date >= today) {
          acc[curr.user_id] = (curr.leave_types as any)?.name || "Leave";
        } else if (!acc[curr.user_id] && isWithinHourlyLeaveWindow(curr, nowMs)) {
          acc[curr.user_id] = `Hourly Leave (${formatHourlyLeaveWindow(curr)})`;
        }
        return acc;
      }, {});

      (users || []).forEach((u: any) => {
        if (!leaveMap[u.id] && u.is_on_leave) {
          const fromOk = !u.is_on_leave_from || u.is_on_leave_from <= today;
          const toOk = !u.is_on_leave_to || u.is_on_leave_to >= today;
          if (fromOk && toOk) {
            leaveMap[u.id] = "On Leave";
          }
        }
      });

      const team = (users || []).map(u => ({
        ...u,
        attendance: attendanceMap[u.id] || null,
        onLeave: leaveMap[u.id] || null
      }));

      return team.sort((a, b) => {
        const aClocked = !!a.attendance?.clock_in;
        const bClocked = !!b.attendance?.clock_in;
        const aLeave = !!a.onLeave;
        const bLeave = !!b.onLeave;
        if (aClocked && !bClocked) return -1;
        if (!aClocked && bClocked) return 1;
        if (aLeave && !bLeave) return -1;
        if (!aLeave && bLeave) return 1;
        return a.full_name.localeCompare(b.full_name);
      });
    },
    enabled: hasProfile,
    refetchInterval: 30000,
  });

  const dismissAnnouncement = async (announcementId: string) => {
    await supabase.from("announcement_reads").upsert({ announcement_id: announcementId, user_id: user!.id, dismissed: true }, { onConflict: "announcement_id,user_id" as any });
    queryClient.invalidateQueries({ queryKey: ["dashboard-urgent"] });
  };
 
  const dismissProjectNotification = async () => {
    if (!visibleProjectNotifications || visibleProjectNotifications.length === 0) return;
    
    // Track in localStorage as requested
    visibleProjectNotifications.forEach((p: any) => {
      const key = `project_notified_${user.id}_${p.project_id}`;
      localStorage.setItem(key, "true");
    });
    
    const projectIds = visibleProjectNotifications.map((p: any) => p.project_id);
    const { error } = await supabase
      .from("project_members")
      .update({ notified: true })
      .in("project_id", projectIds)
      .eq("user_id", user!.id);
    
    if (!error) {
      queryClient.invalidateQueries({ queryKey: ["dashboard-unnotified-projects"] });
      toast.success(t("dashboard:admin.toasts.notificationDismissed"));
    }
  };

  const dismissRequestNotifications = async () => {
    if (!visibleRequestNotifications || visibleRequestNotifications.length === 0) return;
    
    visibleRequestNotifications.forEach((n) => {
      const key = `request_notified_${user!.id}_${n.type}_${n.data.id}_${n.data.status}`;
      localStorage.setItem(key, "true");
    });
    
    setRequestBannerDismissTick(t => t + 1);
    await supabase.auth.updateUser({ data: { requests_seen_at: new Date().toISOString() } });
    queryClient.invalidateQueries({ queryKey: ["requests-seen-at"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-recent-leaves"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-recent-wfh"] });
  };

  const handleLeaveAction = async (requestId: string, action: "approve" | "reject", comment?: string) => {
    if (action === "reject" && !comment?.trim()) {
      toast.error(t("dashboard:admin.rejectDialog.reasonRequired"));
      return;
    }
    setReviewingLeaveId(requestId);
    try {
      await reviewLeaveRequest({
        requestId,
        action,
        adminComment: comment,
      });
      toast.success(action === "approve" ? t("dashboard:admin.toasts.leaveApproved") : t("dashboard:admin.toasts.leaveRejected"));
      if (action === "reject") {
        setRejectModalReq(null);
        setRejectComment("");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard-pending-leaves"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["pending-leave-count"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-leave-requests"] }),
      ]);
    } catch (err: any) {
      toast.error(translateError(err) || t("dashboard:admin.toasts.leaveActionFailed"));
    } finally {
      setReviewingLeaveId(null);
    }
  };

  const isClockedIn = !!todayRecord?.clock_in && !todayRecord?.clock_out;
  const hasClockedOut = !!todayRecord?.clock_in && !!todayRecord?.clock_out;

  const formatDuration = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return `${h}h ${m}m`;
  };

  const todayDurationSeconds = todayRecords.reduce((sum: number, s: any) => {
    if (!s.clock_in || !s.clock_out) return sum;
    return sum + Math.max(0, Math.floor((new Date(s.clock_out).getTime() - new Date(s.clock_in).getTime()) / 1000));
  }, 0);

  const hasSubmittedLog = (todayLogs?.length || 0) > 0;

  // ——— ADMIN DASHBOARD ———
  if (isAdmin) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-1">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#17171A]">{t("dashboard:admin.title")}</h1>
            <p className="text-sm text-[#8B8B92] mt-0.5">
              {t("dashboard:admin.welcome", { name: profile?.full_name ?? t("dashboard:admin.userFallback") })}
            </p>
          </div>
          <div className="text-end hidden sm:block">
            <span className="text-xs font-semibold text-[#8B8B92] block">{formatDate(new Date(today + "T00:00:00"), "EEEE, MMMM d, yyyy")}</span>
            <span className="text-[11.5px] font-medium text-[#1FAA59] inline-flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1FAA59] animate-pulse" />
              {t("dashboard:admin.systemOperational")}
            </span>
          </div>
        </div>

        <DashboardKpiCards stats={stats} onNavigate={navigate} />

        {/* Row 1: Attendance Score Gauge & Attendance Trend Bar Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-1 flex flex-col">
            <AttendanceScoreGauge
              score={
                stats?.activeEmployees
                  ? Math.min(100, Math.max(0, Math.round(((stats.todayClockedIn || 0) / stats.activeEmployees) * 100)))
                  : 0
              }
              isWeekend={isWeekendDay}
            />
          </div>
          <div className="lg:col-span-2 flex flex-col">
            <AttendanceTrendChart
              data={attendanceTrendData}
              selectedYear={trendYear}
              displayYear={numericTrendYear}
              yearsList={trendYearsList}
              onYearChange={setTrendYear}
            />
          </div>
        </div>

        {/* Late Attendance Alert */}
        {features.logs && (lateLogs?.length ?? 0) > 0 && (
          <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-md p-3">
            <AlertTriangle className="h-5 w-5 text-yellow-600 shrink-0" />
            <p className="text-sm text-yellow-800">
              {t(lateLogs!.length > 1 ? "dashboard:admin.lateLogsAlertPlural" : "dashboard:admin.lateLogsAlert", {
                count: toArabicDigits(lateLogs!.length) as any,
              })}
            </p>
            <Button variant="ghost" size="sm" className="ms-auto text-xs" onClick={() => navigate("/logs/all?filter=late")}>
              {t("dashboard:admin.view")}
            </Button>
          </div>
        )}

        {features.leave && (
        <Card className={`p-[22px] rounded-[14px] border-black/[0.08] ${(pendingLeaveList?.length ?? 0) > 0 ? "border-yellow-200 bg-yellow-50/20" : ""}`}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <h3 className="font-medium text-sm">{t("dashboard:admin.pendingLeaveRequests")}</h3>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                onClick={() => navigate("/leave/requests")}
              >
                {t("common:viewAll", { defaultValue: "View All" })}
                <ArrowRight className="h-3 w-3 rtl-flip" />
              </Button>
            </div>
            {(!pendingLeaveList || pendingLeaveList.length === 0) ? (
              <p className="text-sm text-muted-foreground">{t("dashboard:admin.noPendingRequests")}</p>
            ) : (
              <div>
                <TableHeader gridCols="1fr 112px 112px 112px 96px 80px">
                  <span>{t("dashboard:admin.columns.employee")}</span>
                  <span>{t("dashboard:admin.columns.type")}</span>
                  <span>{t("dashboard:admin.columns.from")}</span>
                  <span>{t("dashboard:admin.columns.to")}</span>
                  <span>{t("dashboard:admin.columns.status")}</span>
                  <span className="text-end">{t("dashboard:admin.columns.actions")}</span>
                </TableHeader>
                {pendingLeaveList.map((r) => (
                  <DataRow key={r.id} gridCols="1fr 112px 112px 112px 96px 80px">
                    <div>
                      <RowPrimary>{(r.users as any)?.full_name}</RowPrimary>
                      <RowSecondary>
                        {getLeaveTypeName(r)} ({r.hours ? formatHours(r.hours, 0) : toArabicDigits(`${r.days_count}d`)})
                      </RowSecondary>
                    </div>
                    <RowDataItem label={t("dashboard:admin.columns.type")}>{getLeaveTypeName(r)}</RowDataItem>
                    <RowDataItem label={t("dashboard:admin.columns.from")}>{formatDate(new Date(r.start_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
                    <RowDataItem label={t("dashboard:admin.columns.to")}>{formatDate(new Date(r.end_date + "T00:00:00"), "MMM d, yyyy")}</RowDataItem>
                    <RowDataItem label={t("dashboard:admin.columns.status")}><StatusBadge status={r.status} /></RowDataItem>
                    <RowActions className="justify-self-end">
                      <button
                        onClick={() => handleLeaveAction(r.id, "approve")}
                        disabled={reviewingLeaveId === r.id}
                        className="shrink-0 p-1.5 rounded hover:bg-[#f3f4f6] transition-colors text-green-600 disabled:opacity-50"
                        title={t("dashboard:admin.approve")}
                      >
                        <CheckCircle className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => { setRejectModalReq(r); setRejectComment(""); }}
                        disabled={reviewingLeaveId === r.id}
                        className="shrink-0 p-1.5 rounded hover:bg-[#f3f4f6] transition-colors text-destructive disabled:opacity-50"
                        title={t("dashboard:admin.reject")}
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    </RowActions>
                  </DataRow>
                ))}
              </div>
            )}
          </Card>
        )}

        <div className="flex gap-3 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => navigate("/employees/new")}><Plus className="h-4 w-4 me-1" />{t("dashboard:admin.quickActions.addUsers")}</Button>
          {features.projects && (
            <Button variant="outline" size="sm" onClick={() => navigate("/projects/new")}><Plus className="h-4 w-4 me-1" />{t("dashboard:admin.quickActions.addProject")}</Button>
          )}
          {features.clients && (
            <Button variant="outline" size="sm" onClick={() => navigate("/clients")}><Building2 className="h-4 w-4 me-1" />{t("dashboard:admin.quickActions.addClient")}</Button>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate("/reports")}><BarChart3 className="h-4 w-4 me-1" />{t("dashboard:admin.quickActions.viewReports")}</Button>
        </div>

        {/* Row 2: Daily Logs Activity Heatmap & Workforce Split Donut */}
        <div className={`grid grid-cols-1 ${features.logs ? "lg:grid-cols-3" : "lg:grid-cols-1"} gap-5`}>
          {features.logs && (
            <div className="lg:col-span-2 flex flex-col">
              <DailyLogsHeatmap rows={logsHeatmapRows} />
            </div>
          )}
          <div className="lg:col-span-1 flex flex-col">
            <WorkforceSplitDonut
              totalEmployees={stats?.activeEmployees || 0}
              onsiteCount={(teamStatus || []).filter((m: any) => m.attendance?.work_mode === "onsite" || m.attendance?.work_mode === "office").length}
              remoteCount={(teamStatus || []).filter((m: any) => m.attendance?.work_mode === "remote" || m.attendance?.work_mode === "wfh").length}
              growthPct={stats?.employeesDelta && stats.employeesDelta > 0 ? `↑ ${stats.employeesDelta} this wk` : undefined}
            />
          </div>
        </div>

        {/* Row 3: Recent Activity Stream */}
        {features.audit && (
          <RecentActivityFeed logs={recentAudit} onViewAll={() => navigate("/audit")} />
        )}

        {/* Quick Reject Leave Dialog (requires rejection reason, uses shared review flow) */}
        <Dialog open={!!rejectModalReq} onOpenChange={(o) => { if (!o) { setRejectModalReq(null); setRejectComment(""); } }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("dashboard:admin.rejectDialog.title")}</DialogTitle>
            </DialogHeader>
            {rejectModalReq && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  <strong>{(rejectModalReq.users as any)?.full_name}</strong> — {getLeaveTypeName(rejectModalReq)} ({rejectModalReq.hours ? formatHours(rejectModalReq.hours, 0) : toArabicDigits(`${rejectModalReq.days_count}d`)})
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="dashboard-reject-comment">{t("dashboard:admin.rejectDialog.reasonLabel")}</Label>
                  <Textarea
                    id="dashboard-reject-comment"
                    placeholder={t("dashboard:admin.rejectDialog.reasonPlaceholder")}
                    value={rejectComment}
                    onChange={(e) => setRejectComment(e.target.value)}
                    rows={3}
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => { setRejectModalReq(null); setRejectComment(""); }}>
                {t("dashboard:admin.rejectDialog.cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={!rejectModalReq || !rejectComment.trim() || reviewingLeaveId === rejectModalReq?.id}
                onClick={() => rejectModalReq && handleLeaveAction(rejectModalReq.id, "reject", rejectComment)}
              >
                {reviewingLeaveId === rejectModalReq?.id ? t("dashboard:admin.rejectDialog.rejecting") : t("dashboard:admin.rejectDialog.submit")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ——— CLIENT: always land on My Projects ———
  if (isClient) {
    return <Navigate to="/projects" replace />;
  }

  // ——— EMPLOYEE DASHBOARD ———
  return (
    <div className="space-y-6">
      {features.announcements && urgentAnnouncements && urgentAnnouncements.length > 0 && (
        <div className="space-y-2">
          {urgentAnnouncements.map((a) => (
            <div key={a.id} className="bg-red-50 border border-red-200 rounded-md p-3 flex items-start justify-between">
              <div>
                <p className="text-sm font-medium text-red-800">{a.title}</p>
                <p className="text-xs text-red-600 mt-0.5 line-clamp-1">{a.body.replace(/<[^>]*>/g, "")}</p>
              </div>
              <Button variant="ghost" size="sm" className="text-xs shrink-0" onClick={() => dismissAnnouncement(a.id)}>
                {t("dashboard:employee.dismiss")}
              </Button>
            </div>
          ))}
        </div>
      )}

      {features.projects && visibleProjectNotifications && visibleProjectNotifications.length > 0 && (
        <div className="bg-black border border-black/10 rounded-xl p-5 flex items-center justify-between shadow-xl animate-in fade-in slide-in-from-top duration-500">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-white/10 rounded-full">
              <FolderKanban className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-sm font-bold text-white tracking-tight">{t("dashboard:employee.newProjectAssignment")}</p>
              <p className="text-xs text-white/70 mt-0.5">
                {t("dashboard:employee.addedTo")} <span className="font-bold text-white uppercase tracking-wider">{visibleProjectNotifications.map((p: any) => p.projects?.name).join(", ")}</span>
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="rounded-button bg-white text-black hover:bg-white/90 border-none font-bold px-6 shadow-sm" onClick={dismissProjectNotification}>
            <CheckCircle className="h-4 w-4 me-2" /> {t("dashboard:employee.gotIt")}
          </Button>
        </div>
      )}

      {features.leave && visibleRequestNotifications && visibleRequestNotifications.length > 0 && (
        <div className="bg-black border border-black/10 rounded-xl p-5 flex items-center justify-between shadow-xl animate-in fade-in slide-in-from-top duration-500">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-white/10 rounded-full">
              <Calendar className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-sm font-bold text-white tracking-tight">{t("dashboard:employee.requestUpdate")}</p>
              <div className="text-xs text-white/70 mt-0.5 space-y-0.5">
                {visibleRequestNotifications.map((n, idx) => {
                  if (n.type === "leave") {
                    const l = n.data;
                    const typeName = l.leave_types?.name || t("dashboard:employee.leave");
                    const dates = l.start_date === l.end_date
                      ? formatDate(new Date(l.start_date + "T00:00:00"), "MMM d, yyyy")
                      : `${formatDate(new Date(l.start_date + "T00:00:00"), "MMM d")} - ${formatDate(new Date(l.end_date + "T00:00:00"), "MMM d, yyyy")}`;

                    return (
                      <p key={idx}>
                        <span className={`font-bold uppercase tracking-wider ${l.status === 'approved' ? 'text-green-400' : 'text-red-400'}`}>
                          {t(`common:${l.status}` as any)}
                        </span>
                        : {typeName} {t("dashboard:employee.forDate")} <span className="font-bold text-white tracking-wider">{dates}</span> {l.hours ? `(${toArabicDigits(l.hours)} ${t("dashboard:employee.hrsUnit")})` : ""}
                        {l.admin_comment ? <span className="text-white/90"> — &ldquo;{l.admin_comment}&rdquo;</span> : null}
                      </p>
                    );
                  } else {
                    const w = n.data;
                    const date = w.start_date === w.end_date
                      ? formatDate(new Date(w.start_date + "T00:00:00"), "MMM d, yyyy")
                      : `${formatDate(new Date(w.start_date + "T00:00:00"), "MMM d")} - ${formatDate(new Date(w.end_date + "T00:00:00"), "MMM d, yyyy")}`;
                    return (
                      <p key={idx}>
                        <span className={`font-bold uppercase tracking-wider ${w.status === 'approved' ? 'text-green-400' : 'text-red-400'}`}>
                          {t(`common:${w.status}` as any)}
                        </span>
                        : {t("dashboard:employee.workFromHome")} {t("dashboard:employee.forDate")} <span className="font-bold text-white tracking-wider">{date}</span>
                      </p>
                    );
                  }
                })}
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" className="rounded-button bg-white text-black hover:bg-white/90 border-none font-bold px-6 shadow-sm" onClick={dismissRequestNotifications}>
            <CheckCircle className="h-4 w-4 me-2" /> {t("dashboard:employee.gotIt")}
          </Button>
        </div>
      )}

      {/* Modern Blueprint Employee Dashboard */}
      <EmployeeDashboard teamStatus={teamStatus || []} />
    </div>
  );
}
