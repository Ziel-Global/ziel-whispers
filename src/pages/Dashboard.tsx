import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api/analytics";
import { useWorkSettings, formatShiftTime, formatLateness, getPKTDateString, isAttendanceLate } from "@/hooks/useWorkSettings";
import { addDaysToDateStr, isFullDayLeave, isWithinHourlyLeaveWindow, formatHourlyLeaveWindow } from "@/lib/hourlyLeave";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RowDataGrid } from "@/components/ui/data-row";
import { Navigate } from "react-router-dom";
import { Clock, Users, FileText, Calendar, FolderKanban, CheckCircle, MapPin, Monitor } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format, formatDistanceToNow, subDays } from "date-fns";
import { getAvatarUrl, getCurrentLeaveYear, toSlug, getInitials } from "@/lib/utils";
import { WORKFORCE_ROLES } from "@/lib/constants";
import { EmployeeDashboard } from "@/components/employee/dashboard/EmployeeDashboard";
import { DashboardView } from "@/components/admin/DashboardView";
import { useAdminUi } from "@/components/admin/kit";

export default function DashboardPage() {
  const { isSSA } = useAuth();
  const adminUi = useAdminUi();
  if (isSSA) return <Navigate to="/super-admin/dashboard" replace />;
  return adminUi ? <DashboardView /> : <TeamDashboard />;
}

/** Dashboard of everyone but company admins. */
function TeamDashboard() {
  const { profile, user } = useAuth();
  const features = useTenantFeatures();
  const { t } = useTranslation(["dashboard", "common"]);
  const queryClient = useQueryClient();
  const [requestBannerDismissTick, setRequestBannerDismissTick] = useState(0);
  const isClient = profile?.role === "client" || profile?.role === "client member";
  const hasProfile = !!profile?.id;
  const today = getPKTDateString();
  const { annualLeaveEntitlement, shiftStart, graceMinutes } = useWorkSettings();
  

  // ——— Aggregated home dashboard bundle ———
  const currentLeaveYear = getCurrentLeaveYear();
  const { data: teamHome } = useQuery({
    queryKey: ["dashboard-team-home", user?.id, today, currentLeaveYear.startYear],
    queryFn: async () =>
      analyticsApi.getTeamDashboardHome({
        today,
        leaveYearStart: currentLeaveYear.start,
        leaveYearEnd: currentLeaveYear.end,
      }),
    enabled: hasProfile && !!user?.id,
  });

  const todayRecords = teamHome?.todayRecords || [];
  const todayRecord = useMemo(() => {
    const active = todayRecords.find((r: any) => !!r.clock_in && !r.clock_out);
    return active || todayRecords[todayRecords.length - 1] || null;
  }, [todayRecords]);

  const todayLogs = teamHome?.todayLogs;
  const usedLeaveDays = teamHome?.usedLeaveDays ?? 0;
  const annualRemaining = Math.max(0, annualLeaveEntitlement - usedLeaveDays);
  const halfDayHours = teamHome?.halfDayHours ?? 0;
  const myProjects = teamHome?.myProjects;
  const recentLogs = teamHome?.recentLogs;
  const urgentAnnouncements = teamHome?.urgentAnnouncements;
  const unnotifiedProjects = teamHome?.unnotifiedProjects;
  const recentLeaves = teamHome?.recentLeaves;
  const recentWfh = teamHome?.recentWfh;
  const requestsSeenAt = teamHome?.requestsSeenAt ?? null;

  const visibleProjectNotifications = useMemo(() => {
    if (!unnotifiedProjects || !user?.id) return [];
    return unnotifiedProjects.filter((p: any) => {
      const key = `project_notified_${user.id}_${p.project_id}`;
      return !localStorage.getItem(key);
    });
  }, [unnotifiedProjects, user?.id]);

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
    queryKey: ["dashboard-team-today", today],
    queryFn: async () => {
      const res = await analyticsApi.getTeamTodayStatus(today);
      if (res.usedRpc && res.rpcData) {
        const team = res.rpcData.map((row: any) => ({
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

      const users = res.users || [];
      const attendance = res.attendance || [];
      const todayLeaves = res.todayLeaves || [];

      const attendanceMap = attendance.reduce((acc: any, curr: any) => {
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
      const leaveMap = todayLeaves.reduce((acc: any, curr: any) => {
        if (isFullDayLeave(curr) && curr.start_date <= today && curr.end_date >= today) {
          acc[curr.user_id] = (curr.leave_types as any)?.name || "Leave";
        } else if (!acc[curr.user_id] && isWithinHourlyLeaveWindow(curr, nowMs)) {
          acc[curr.user_id] = `Hourly Leave (${formatHourlyLeaveWindow(curr)})`;
        }
        return acc;
      }, {});

      users.forEach((u: any) => {
        if (!leaveMap[u.id] && u.is_on_leave) {
          const fromOk = !u.is_on_leave_from || u.is_on_leave_from <= today;
          const toOk = !u.is_on_leave_to || u.is_on_leave_to >= today;
          if (fromOk && toOk) {
            leaveMap[u.id] = "On Leave";
          }
        }
      });

      const team = users.map((u: any) => ({
        ...u,
        attendance: attendanceMap[u.id] || null,
        onLeave: leaveMap[u.id] || null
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
    },
    enabled: hasProfile,
    refetchInterval: 30000,
  });

  const dismissAnnouncement = async (announcementId: string) => {
    await analyticsApi.dismissAnnouncement(announcementId);
    queryClient.invalidateQueries({ queryKey: ["dashboard-team-home"] });
  };
 
  const dismissProjectNotification = async () => {
    if (!visibleProjectNotifications || visibleProjectNotifications.length === 0) return;
    
    visibleProjectNotifications.forEach((p: any) => {
      const key = `project_notified_${user!.id}_${p.project_id}`;
      localStorage.setItem(key, "true");
    });
    
    const projectIds = visibleProjectNotifications.map((p: any) => p.project_id);
    try {
      await analyticsApi.dismissProjectNotifications(projectIds);
      queryClient.invalidateQueries({ queryKey: ["dashboard-team-home"] });
      toast.success(t("dashboard:admin.toasts.notificationDismissed"));
    } catch {
      // Non-fatal
    }
  };

  const dismissRequestNotifications = async () => {
    if (!visibleRequestNotifications || visibleRequestNotifications.length === 0) return;
    
    visibleRequestNotifications.forEach((n) => {
      const key = `request_notified_${user!.id}_${n.type}_${n.data.id}_${n.data.status}`;
      localStorage.setItem(key, "true");
    });
    
    setRequestBannerDismissTick(t => t + 1);
    await analyticsApi.markRequestsSeen();
    queryClient.invalidateQueries({ queryKey: ["dashboard-team-home"] });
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
