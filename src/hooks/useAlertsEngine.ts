import { useState, useMemo, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import {
  ALERT_RULES_REGISTRY,
  SystemAlertItem,
  evaluateOverutilizationRule,
  evaluateUnderutilizationRule,
  evaluateMissingLogsRule,
  evaluateRepeatedLatenessRule,
  evaluateBudgetBurnRule,
  evaluateScheduleSlipRule,
  evaluateBlockerAgingRule,
  evaluateTaskIdleRule,
  evaluateApprovalAgingRule,
  evaluateClientInputOverdueRule,
  evaluateCapacityCrunchRule,
  evaluateSecuritySignalRule,
} from "@/lib/alerts/alertEngine";
import { createNotification } from "@/lib/notification-helpers";
import { format, subDays, addDays } from "date-fns";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";

const SNOOZE_STORAGE_KEY = "ziel_alerts_snoozed_map_v1";
const DISMISSED_STORAGE_KEY = "ziel_alerts_dismissed_ids_v1";

export function useAlertsEngine() {
  const { t, i18n } = useTranslation("analytics");
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { shiftHours } = useWorkSettings();

  const todayStr = getPKTDateString();
  const fourteenDaysAgoStr = format(subDays(new Date(), 14), "yyyy-MM-dd");
  const thirtyDaysAgoStr = format(subDays(new Date(), 30), "yyyy-MM-dd");

  // Filter states
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");

  // Snoozed & Dismissed state stored in localStorage
  const [snoozeMap, setSnoozeMap] = useState<Record<string, string>>(() => {
    try {
      const stored = localStorage.getItem(SNOOZE_STORAGE_KEY);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const [dismissedSet, setDismissedSet] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem(DISMISSED_STORAGE_KEY);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Persist snooze changes
  const saveSnooze = useCallback((map: Record<string, string>) => {
    setSnoozeMap(map);
    try {
      localStorage.setItem(SNOOZE_STORAGE_KEY, JSON.stringify(map));
    } catch (e) {
      console.error(e);
    }
  }, []);

  // Persist dismissal changes
  const saveDismissed = useCallback((set: Set<string>) => {
    setDismissedSet(set);
    try {
      localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(set)));
    } catch (e) {
      console.error(e);
    }
  }, []);

  // 1. Fetch Active Workforce Users (exclude admins, platform admins, and clients)
  const { data: users = [], isLoading: isLoadingUsers } = useQuery({
    queryKey: ["alerts-engine-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, role, department, designation, status")
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES]);
      if (error) throw error;
      return (data || []).filter((u) => isWorkforceMember(u));
    },
  });

  // 2. Fetch Projects
  const { data: projects = [], isLoading: isLoadingProjects } = useQuery({
    queryKey: ["alerts-engine-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, status, budget_hours, baseline_end_date, is_billable");
      if (error) throw error;
      return data || [];
    },
  });

  // 3. Fetch Daily Logs (cumulative for project budget burn + recent for utilization/missing/idle)
  const { data: dailyLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["alerts-engine-logs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, task_id, log_date, hours, status, is_late")
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
  });

  // 4. Fetch 30-day Attendance
  const { data: attendanceRecords = [], isLoading: isLoadingAttendance } = useQuery({
    queryKey: ["alerts-engine-attendance", thirtyDaysAgoStr],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("id, user_id, date, minutes_late")
        .gte("date", thirtyDaysAgoStr);
      if (error) throw error;
      return data || [];
    },
  });

  // 5. Fetch Active / Flagged Tasks (for Blocker Aging + Task Idle)
  const { data: tasks = [], isLoading: isLoadingTasks } = useQuery({
    queryKey: ["alerts-engine-tasks"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, assigned_to, status, priority, is_flagged, created_at, started_at, completed_at, projects (name)")
        .or("is_flagged.eq.true,status.eq.in_progress");
      if (error) throw error;
      return data || [];
    },
  });

  // 5b. Fetch recent task status history (for Task Idle rule)
  const { data: recentTaskHistory = [] } = useQuery({
    queryKey: ["alerts-engine-task-history", fourteenDaysAgoStr],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_status_history")
        .select("task_id, changed_at")
        .gte("changed_at", fourteenDaysAgoStr);
      if (error) return [];
      return data || [];
    },
  });

  // 6. Fetch Pending Leaves (no ambiguous users embed — resolve name from users map)
  const { data: pendingLeaves = [], isLoading: isLoadingLeaves } = useQuery({
    queryKey: ["alerts-engine-leaves"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, user_id, created_at, status, hours")
        .eq("status", "pending");
      if (error) throw error;
      return data || [];
    },
  });

  // 6b. Fetch Approved Leaves in last 14 days (for RULE_02 Underutilization & RULE_03 Missing Logs)
  const { data: approvedLeaves14d = [] } = useQuery({
    queryKey: ["alerts-engine-approved-leaves", fourteenDaysAgoStr, todayStr],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("id, user_id, start_date, end_date, days_count, hours, status")
        .eq("status", "approved")
        .lte("start_date", todayStr)
        .gte("end_date", fourteenDaysAgoStr);
      if (error) return [];
      return data || [];
    },
  });

  // 7. Fetch Project Allocations
  const { data: projectMembers = [] } = useQuery({
    queryKey: ["alerts-engine-memberships"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_members")
        .select("id, user_id, project_id, allocation_percentage")
        .is("removed_at", null);
      if (error) throw error;
      return data || [];
    },
  });

  // 8. Fetch Pending Client Action Items (RULE_10)
  const { data: clientActionItems = [] } = useQuery({
    queryKey: ["alerts-engine-client-actions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_action_items")
        .select("id, title, status, due_date, projects (name)")
        .eq("status", "pending");
      if (error) return [];
      return data || [];
    },
  });

  // 9. Fetch Recent Failed Login Attempts (RULE_12)
  const { data: recentLogins = [] } = useQuery({
    queryKey: ["alerts-engine-logins"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("login_attempts")
        .select("id, email, success, attempted_at, ip_address")
        .eq("success", false)
        .order("attempted_at", { ascending: false })
        .limit(100);
      if (error) return [];
      return data || [];
    },
  });

  // Run Alert Rule Evaluations (All 12 Blueprint Rules)
  const allGeneratedAlerts = useMemo(() => {
    const list: SystemAlertItem[] = [];
    const now = new Date();
    const userNameMap = new Map(users.map((u) => [u.id, u.full_name]));

    // Map: User 14-day utilization & real approved leave hours
    const util14Map = new Map<string, number>();
    const leave14Map = new Map<string, number>();
    const expected14h = 10 * shiftHours; // ~10 working days in 14 calendar days

    approvedLeaves14d.forEach((lr: any) => {
      if (!lr.user_id) return;
      const hrs = Number(lr.hours) || (Number(lr.days_count) || 1) * shiftHours;
      leave14Map.set(lr.user_id, (leave14Map.get(lr.user_id) || 0) + hrs);
    });

    users.forEach((u) => {
      const userLogs = dailyLogs.filter((l) => l.user_id === u.id && l.log_date >= fourteenDaysAgoStr);
      const totalLogged = userLogs.reduce((acc, l) => acc + (Number(l.hours) || 0), 0);
      const leaveHrs = leave14Map.get(u.id) || 0;
      const netExpected = Math.max(0, expected14h - leaveHrs);
      const util = netExpected > 0 ? Math.round((totalLogged / netExpected) * 100) : 0;
      util14Map.set(u.id, util);
    });

    // Rule 1: Overutilization
    list.push(...evaluateOverutilizationRule(users, util14Map));

    // Rule 2: Underutilization (with real leave hours)
    list.push(...evaluateUnderutilizationRule(users, util14Map, leave14Map));

    // Rule 3: Missing Logs (last working day, excluding staff on approved leave that day)
    let lastWorkDate = subDays(new Date(), 1);
    while (lastWorkDate.getDay() === 0 || lastWorkDate.getDay() === 6) {
      lastWorkDate = subDays(lastWorkDate, 1);
    }
    const lastWorkDateStr = format(lastWorkDate, "yyyy-MM-dd");
    const lastWorkSubmitters = new Set<string>();
    dailyLogs.forEach((l) => {
      if (l.log_date === lastWorkDateStr) {
        lastWorkSubmitters.add(l.user_id);
      }
    });
    const onLeaveLastWorkDay = new Set<string>();
    approvedLeaves14d.forEach((lr: any) => {
      if (lr.user_id && lr.start_date <= lastWorkDateStr && lr.end_date >= lastWorkDateStr) {
        onLeaveLastWorkDay.add(lr.user_id);
      }
    });
    const usersExpectedToLog = users.filter((u) => !onLeaveLastWorkDay.has(u.id));
    list.push(...evaluateMissingLogsRule(usersExpectedToLog, lastWorkSubmitters, lastWorkDateStr));

    // Rule 4: Repeated Lateness (>= 3 in 30 days)
    const lateCountMap = new Map<string, number>();
    attendanceRecords.forEach((a) => {
      if ((a.minutes_late || 0) > 0) {
        lateCountMap.set(a.user_id, (lateCountMap.get(a.user_id) || 0) + 1);
      }
    });
    list.push(...evaluateRepeatedLatenessRule(users, lateCountMap));

    // Rule 5: Project Budget Burn (cumulative all-time project logs vs budget_hours)
    const projectLoggedHoursMap = new Map<string, number>();
    dailyLogs.forEach((l) => {
      if (l.project_id) {
        projectLoggedHoursMap.set(
          l.project_id,
          (projectLoggedHoursMap.get(l.project_id) || 0) + (Number(l.hours) || 0)
        );
      }
    });
    list.push(...evaluateBudgetBurnRule(projects, projectLoggedHoursMap));

    // Rule 6: Project Schedule Slippage
    list.push(...evaluateScheduleSlipRule(projects, todayStr));

    // Rule 7: Blocker Aging (>3 days)
    list.push(...evaluateBlockerAgingRule(tasks, now));

    // Rule 8: Stale In-Progress Task (>= 3 days with no status change or work log)
    const latestTaskActivity = new Map<string, string>();
    recentTaskHistory.forEach((h: any) => {
      if (h.task_id && h.changed_at) {
        const prev = latestTaskActivity.get(h.task_id);
        if (!prev || h.changed_at > prev) latestTaskActivity.set(h.task_id, h.changed_at);
      }
    });
    dailyLogs.forEach((l: any) => {
      if (l.task_id && l.log_date) {
        const iso = `${l.log_date}T23:59:59Z`;
        const prev = latestTaskActivity.get(l.task_id);
        if (!prev || iso > prev) latestTaskActivity.set(l.task_id, iso);
      }
    });
    list.push(...evaluateTaskIdleRule(tasks as any, latestTaskActivity, now));

    // Rule 9: Approval Aging (>48h) — enriched with employee full_name from users map
    const enrichedPendingLeaves = pendingLeaves.map((l: any) => ({
      ...l,
      users: { full_name: userNameMap.get(l.user_id) || "Employee" },
    }));
    list.push(...evaluateApprovalAgingRule(enrichedPendingLeaves, now));

    // Rule 10: Client Feedback / Action Item Overdue
    list.push(...evaluateClientInputOverdueRule(clientActionItems as any, todayStr));

    // Rule 11: Department Capacity Crunch
    const deptMemberCountMap = new Map<string, number>();
    const deptAllocMap = new Map<string, number>();

    users.forEach((u) => {
      const dept = u.department || "General";
      deptMemberCountMap.set(dept, (deptMemberCountMap.get(dept) || 0) + 1);
    });

    projectMembers.forEach((pm) => {
      const u = users.find((user) => user.id === pm.user_id);
      if (u) {
        const dept = u.department || "General";
        deptAllocMap.set(dept, (deptAllocMap.get(dept) || 0) + (Number(pm.allocation_percentage) || 0));
      }
    });

    const deptCrunchInput = Array.from(deptMemberCountMap.entries()).map(([name, count]) => ({
      name,
      memberCount: count,
      totalAllocationPct: deptAllocMap.get(name) || 0,
    }));
    list.push(...evaluateCapacityCrunchRule(deptCrunchInput));

    // Rule 12: Security & System Access Anomaly (5+ failed logins for one email in 15m)
    list.push(...evaluateSecuritySignalRule(recentLogins as any));

    // Attach snooze status
    const nowIso = now.toISOString();
    return list.map((item) => {
      const snoozedUntil = snoozeMap[item.id];
      const isSnoozed = snoozedUntil ? snoozedUntil > nowIso : false;
      return {
        ...item,
        isSnoozed,
        snoozedUntil: isSnoozed ? snoozedUntil : null,
      };
    });
  }, [
    users,
    projects,
    dailyLogs,
    attendanceRecords,
    tasks,
    recentTaskHistory,
    pendingLeaves,
    approvedLeaves14d,
    projectMembers,
    clientActionItems,
    recentLogins,
    fourteenDaysAgoStr,
    shiftHours,
    todayStr,
    snoozeMap,
    i18n.language,
  ]);

  // Filter by user role, severity, category, and search
  const visibleAlerts = useMemo(() => {
    const userRole = profile?.role || "admin";

    return allGeneratedAlerts.filter((alert) => {
      // 1. Exclude dismissed
      if (dismissedSet.has(alert.id)) return false;

      // 2. Role visibility (admins see everything; managers see manager+project alerts)
      if (userRole !== "admin") {
        if (!alert.recipientRoles.includes(userRole)) return false;
      }

      // 3. Severity filter
      if (severityFilter !== "all" && alert.severity !== severityFilter) return false;

      // 4. Category filter
      if (categoryFilter !== "all" && alert.category !== categoryFilter) return false;

      // 5. Search
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matchesTitle = alert.title.toLowerCase().includes(term);
        const matchesDesc = alert.description.toLowerCase().includes(term);
        const matchesEntity = alert.entityName.toLowerCase().includes(term);
        if (!matchesTitle && !matchesDesc && !matchesEntity) return false;
      }

      return true;
    });
  }, [allGeneratedAlerts, dismissedSet, profile?.role, severityFilter, categoryFilter, searchTerm]);

  // Summary counts
  const summary = useMemo(() => {
    const active = visibleAlerts.filter((a) => !a.isSnoozed);
    const critical = active.filter((a) => a.severity === "critical").length;
    const warning = active.filter((a) => a.severity === "warning").length;
    const info = active.filter((a) => a.severity === "info").length;
    const snoozed = visibleAlerts.filter((a) => a.isSnoozed).length;

    return {
      totalActive: active.length,
      critical,
      warning,
      info,
      snoozed,
    };
  }, [visibleAlerts]);

  // Actions
  const snoozeAlert = (alertId: string, durationDays: number) => {
    const until = addDays(new Date(), durationDays).toISOString();
    const updated = { ...snoozeMap, [alertId]: until };
    saveSnooze(updated);
    toast.success(
      t(durationDays === 1 ? "alertsCenter.toasts.snoozedSingle" : "alertsCenter.toasts.snoozedPlural", {
        count: formatNumber(durationDays),
      })
    );
  };

  const unsnoozeAlert = (alertId: string) => {
    const updated = { ...snoozeMap };
    delete updated[alertId];
    saveSnooze(updated);
    toast.success(t("alertsCenter.toasts.restored"));
  };

  const dismissAlert = (alertId: string) => {
    const updated = new Set(dismissedSet);
    updated.add(alertId);
    saveDismissed(updated);
    toast.info(t("alertsCenter.toasts.dismissed"));
  };

  const clearAllDismissed = () => {
    saveDismissed(new Set());
    toast.success(t("alertsCenter.toasts.clearedDismissed"));
  };

  // Dispatch In-App Notification trigger
  const dispatchAlertToInApp = async (alert: SystemAlertItem) => {
    try {
      if (profile?.id) {
        await createNotification({
          userId: profile.id,
          type: "project_update",
          title: `[${alert.severity.toUpperCase()}] ${alert.title}`,
          message: alert.description,
        });
        toast.success(t("alertsCenter.toasts.inAppCreated", { title: alert.title }));
      }
    } catch (err: any) {
      toast.error(t("alertsCenter.toasts.dispatchFailed", { error: translateError(err) }));
    }
  };

  // Simulate Slack Webhook dispatch
  const dispatchToSlack = (alert: SystemAlertItem) => {
    toast.success(t("alertsCenter.toasts.slackDispatched"), {
      description: `${alert.title} — ${alert.suggestedAction}`,
    });
  };

  const isLoading =
    isLoadingUsers ||
    isLoadingProjects ||
    isLoadingLogs ||
    isLoadingAttendance ||
    isLoadingTasks ||
    isLoadingLeaves;

  return {
    rulesRegistry: ALERT_RULES_REGISTRY,
    alerts: visibleAlerts,
    summary,
    isLoading,
    severityFilter,
    setSeverityFilter,
    categoryFilter,
    setCategoryFilter,
    searchTerm,
    setSearchTerm,
    snoozeAlert,
    unsnoozeAlert,
    dismissAlert,
    clearAllDismissed,
    dispatchAlertToInApp,
    dispatchToSlack,
  };
}

