import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import {
  calculateProjectBurnPercentage,
  calculateScheduleVariance,
  calculateCycleTimeHours,
  calculateLeadTimeHours,
  calculateEstimateAccuracy,
  calculateOnTimeDeliveryRate,
} from "@/lib/metrics";
import {
  differenceInDays,
  parseISO,
  format,
  startOfWeek,
  eachWeekOfInterval,
} from "date-fns";
import { toSlug } from "@/lib/utils";

export interface ProjectPortfolioItem {
  id: string;
  slug: string;
  name: string;
  code: string;
  clientName: string;
  pmName: string;
  status: string;
  startDate: string;
  endDate: string | null;
  baselineEndDate: string | null;
  budgetHours: number;
  loggedHours: number;
  burnPercentage: number;
  progressPercentage: number;
  scheduleVarianceDays: number;
  scheduleHealth: "healthy" | "at_risk" | "delayed";
  budgetHealth: "under_budget" | "on_budget" | "over_budget";
  openBlockersCount: number;
  overdueTasksCount: number;
  totalTasksCount: number;
  completedTasksCount: number;
  allocatedFTE: number;
  loggedFTE: number;
}

export function useProjectAndDeliveryData() {
  const { filters, resolvedRange } = useAnalyticsFilters();
  const today = getPKTDateString();
  const { startDate, endDate } = resolvedRange;

  // 1. Fetch Projects & Client Info
  const { data: projects = [], isLoading: isLoadingProjects } = useQuery({
    queryKey: ["module5-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select(`
          id, name, status, start_date, end_date, baseline_end_date, budget_hours,
          client_id, is_billable, billing_type, created_by,
          clients (id, name),
          creator:created_by (id, full_name)
        `)
        .order("name");
      if (error) throw error;
      return data || [];
    },
  });

  // 2. Fetch Project Members & Allocations
  const { data: projectMembers = [] } = useQuery({
    queryKey: ["module5-project-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_members")
        .select("id, project_id, user_id, allocation_percentage, users (full_name)");
      if (error) throw error;
      return data || [];
    },
  });

  // 3. Fetch Tasks
  const { data: tasks = [], isLoading: isLoadingTasks } = useQuery({
    queryKey: ["module5-tasks"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select(`
          id, project_id, title, status, status_id, priority, due_date,
          created_at, started_at, completed_at, estimated_hours,
          is_flagged, sprint_id, assigned_to,
          sprints (id, name, status, start_date, end_date)
        `);
      if (error) throw error;
      return data || [];
    },
  });

  // 4. Fetch Daily Logs for Logged Hours (fetch user_id + department for scoping)
  const { data: dailyLogs = [], isLoading: isLoadingLogs } = useQuery({
    queryKey: ["module5-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("id, user_id, project_id, hours, log_date, category, status, users(department)")
        .in("status", ["submitted", "approved"]);
      if (error) throw error;
      return data || [];
    },
  });

  // 5. Fetch Workflow Statuses for Status History & CFD
  const { data: workflowStatuses = [] } = useQuery({
    queryKey: ["module5-statuses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workflow_statuses")
        .select("id, name, category, color, sort_order");
      if (error) throw error;
      return data || [];
    },
  });

  // 6. Fetch Task Status History (for bug rework & cycle calculations)
  const { data: statusHistory = [] } = useQuery({
    queryKey: ["module5-status-history"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_status_history")
        .select("id, task_id, from_status_id, to_status_id, changed_at, changed_by")
        .order("changed_at", { ascending: true })
        .limit(2000);
      if (error) throw error;
      return data || [];
    },
  });

  // 7. Fetch Project Status Updates (Live Feed)
  const { data: projectStatusUpdates = [] } = useQuery({
    queryKey: ["module5-status-updates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_status_updates")
        .select("id, project_id, summary, created_at, author_id, users:author_id (full_name), projects (name)")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data || [];
    },
  });

  // 8. Fetch Goals (OKRs)
  const { data: goals = [] } = useQuery({
    queryKey: ["module5-goals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("goals")
        .select("id, project_id, title, status, due_date");
      if (error) return [];
      return data || [];
    },
  });

  // 9. Fetch Task Dependencies
  const { data: taskDependencies = [] } = useQuery({
    queryKey: ["module5-task-dependencies"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_dependencies")
        .select("id, task_id, depends_on_task_id, dependency_type");
      if (error) throw error;
      return data || [];
    },
  });

  // Scoped projects & tasks respecting Global Filter Bar
  const scopedProjects = useMemo(() => {
    return projects.filter((p) => {
      if (filters.clientId && p.client_id !== filters.clientId) return false;
      if (filters.projectId && p.id !== filters.projectId) return false;
      if (filters.billableOnly && p.is_billable === false) return false;
      return true;
    });
  }, [projects, filters.clientId, filters.projectId, filters.billableOnly]);

  const scopedProjectIds = useMemo(() => new Set(scopedProjects.map((p) => p.id)), [scopedProjects]);

  const scopedTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (!scopedProjectIds.has(t.project_id)) return false;
      if (filters.sprintId && t.sprint_id !== filters.sprintId) return false;
      if (filters.userId && t.assigned_to !== filters.userId) return false;
      return true;
    });
  }, [tasks, scopedProjectIds, filters.sprintId, filters.userId]);

  const scopedTaskIds = useMemo(() => new Set(scopedTasks.map((t) => t.id)), [scopedTasks]);

  const scopedStatusHistory = useMemo(() => {
    return statusHistory.filter((h) => {
      if (!scopedTaskIds.has(h.task_id)) return false;
      if (h.changed_at) {
        const changedDate = h.changed_at.slice(0, 10);
        if (changedDate < startDate || changedDate > endDate) return false;
      }
      return true;
    });
  }, [statusHistory, scopedTaskIds, startDate, endDate]);

  // Build Project Portfolio Master Table & Aggregate Items
  const portfolioItems = useMemo<ProjectPortfolioItem[]>(() => {
    // Cumulative logged hours per project (for budget burn vs total budget_hours)
    const projectCumulativeHoursMap = new Map<string, number>();
    // Period logged hours per project (scoped to selected date range & user/department filters)
    const projectPeriodHoursMap = new Map<string, number>();
    for (const log of dailyLogs) {
      if (!log.project_id || !scopedProjectIds.has(log.project_id)) continue;
      if (filters.userId && (log as any).user_id !== filters.userId) continue;
      if (filters.department && (log as any).users?.department !== filters.department) continue;

      const hrs = Number(log.hours) || 0;
      projectCumulativeHoursMap.set(
        log.project_id,
        (projectCumulativeHoursMap.get(log.project_id) || 0) + hrs
      );
      if (log.log_date >= startDate && log.log_date <= endDate) {
        projectPeriodHoursMap.set(
          log.project_id,
          (projectPeriodHoursMap.get(log.project_id) || 0) + hrs
        );
      }
    }

    // Map project tasks (from scopedTasks)
    const projectTasksMap = new Map<string, typeof scopedTasks>();
    for (const task of scopedTasks) {
      const list = projectTasksMap.get(task.project_id) || [];
      list.push(task);
      projectTasksMap.set(task.project_id, list);
    }

    // Map allocations
    const projectAllocationsMap = new Map<string, number>();
    for (const m of projectMembers) {
      if (filters.userId && m.user_id !== filters.userId) continue;
      projectAllocationsMap.set(
        m.project_id,
        (projectAllocationsMap.get(m.project_id) || 0) + (Number(m.allocation_percentage) || 100)
      );
    }

    const periodDays = Math.max(1, differenceInDays(parseISO(endDate), parseISO(startDate)) + 1);
    const periodFteHours = Math.max(8, Math.round((periodDays / 7) * 40));

    return scopedProjects.map((p) => {
      const cumulativeLogged = Math.round((projectCumulativeHoursMap.get(p.id) || 0) * 10) / 10;
      const periodLogged = Math.round((projectPeriodHoursMap.get(p.id) || 0) * 10) / 10;
      const loggedHours = cumulativeLogged;
      const budgetHours = Number(p.budget_hours) || 0;
      const burnPct = calculateProjectBurnPercentage(loggedHours, budgetHours) ?? 0;

      const pTasks = projectTasksMap.get(p.id) || [];
      const totalTasks = pTasks.length;
      const completedTasks = pTasks.filter((t) => !!t.completed_at).length;
      const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      // Overdue tasks
      const overdueTasks = pTasks.filter(
        (t) => !t.completed_at && t.due_date && t.due_date < today
      ).length;

      // Blockers
      const blockers = pTasks.filter((t) => t.is_flagged).length;

      // Schedule Variance (Blueprint 1.4: Burn % minus Planned progress %; positive = burning faster than calendar)
      const targetEndDate = p.baseline_end_date || p.end_date;
      const scheduleVariance =
        budgetHours > 0 && p.start_date && targetEndDate
          ? calculateScheduleVariance(burnPct, p.start_date, targetEndDate, today)
          : 0;

      // Schedule Health (Blueprint 5.2: past baseline end date or schedule variance > 15 pts = delayed)
      const isPastBaseline =
        p.status === "active" && !!p.baseline_end_date && p.baseline_end_date < today;
      let scheduleHealth: "healthy" | "at_risk" | "delayed" = "healthy";
      if (isPastBaseline || scheduleVariance > 15) {
        scheduleHealth = "delayed";
      } else if (scheduleVariance > 5 || overdueTasks > 2) {
        scheduleHealth = "at_risk";
      }

      // Budget Health
      let budgetHealth: "under_budget" | "on_budget" | "over_budget" = "on_budget";
      if (budgetHours > 0) {
        if (burnPct > 100) budgetHealth = "over_budget";
        else if (burnPct > 85 && progressPct < 70) budgetHealth = "over_budget";
        else if (burnPct < 80) budgetHealth = "under_budget";
      }

      const allocatedTotalPct = projectAllocationsMap.get(p.id) || 0;
      const allocatedFTE = Math.round((allocatedTotalPct / 100) * 10) / 10;
      const loggedFTE = Math.round((periodLogged / periodFteHours) * 10) / 10;

      return {
        id: p.id,
        slug: toSlug(p.name),
        name: p.name,
        code: p.name.replace(/^\[SEED\]\s*/i, "").substring(0, 4).toUpperCase(),
        clientName: (p.clients as any)?.name || "Direct / Internal",
        pmName: (p.creator as any)?.full_name || "Unassigned",
        status: p.status,
        startDate: p.start_date,
        endDate: p.end_date,
        baselineEndDate: p.baseline_end_date,
        budgetHours,
        loggedHours,
        burnPercentage: burnPct,
        progressPercentage: progressPct,
        scheduleVarianceDays: scheduleVariance,
        scheduleHealth,
        budgetHealth,
        openBlockersCount: blockers,
        overdueTasksCount: overdueTasks,
        totalTasksCount: totalTasks,
        completedTasksCount: completedTasks,
        allocatedFTE,
        loggedFTE,
      };
    });
  }, [scopedProjects, scopedProjectIds, dailyLogs, scopedTasks, projectMembers, today, startDate, endDate, filters.userId, filters.department]);

  // Delivery & Quality Metrics (respects Global Filter Bar: projects, sprint, user, and date range for completed tasks)
  const deliveryMetrics = useMemo(() => {
    // 1. Throughput & Cycle/Lead time by continuous week buckets across [startDate, endDate]
    const startObj = parseISO(startDate);
    const endObj = parseISO(endDate);
    const weekStarts = eachWeekOfInterval(
      { start: startObj, end: endObj },
      { weekStartsOn: 1 }
    ).slice(-8);

    const weeklyBuckets = new Map<
      string,
      {
        week: string;
        shortLabel: string;
        features: number;
        bugs: number;
        chores: number;
        other: number;
        completed: number;
        cycleHoursList: number[];
        leadHoursList: number[];
      }
    >();

    weekStarts.forEach((ws) => {
      const key = format(ws, "yyyy-MM-dd");
      const isoW = format(ws, "I");
      weeklyBuckets.set(key, {
        week: `W ${isoW}`,
        shortLabel: isoW,
        features: 0,
        bugs: 0,
        chores: 0,
        other: 0,
        completed: 0,
        cycleHoursList: [],
        leadHoursList: [],
      });
    });

    const cycleTimes: number[] = [];
    const leadTimes: number[] = [];
    let completedOnTime = 0;
    let completedTotal = 0;

    for (const t of scopedTasks) {
      if (t.completed_at) {
        const compDate = t.completed_at.slice(0, 10);
        if (compDate < startDate || compDate > endDate) continue;

        completedTotal++;
        const ws = startOfWeek(parseISO(t.completed_at), { weekStartsOn: 1 });
        const key = format(ws, "yyyy-MM-dd");
        const isoW = format(ws, "I");
        const entry = weeklyBuckets.get(key) || {
          week: `W ${isoW}`,
          shortLabel: isoW,
          features: 0,
          bugs: 0,
          chores: 0,
          other: 0,
          completed: 0,
          cycleHoursList: [],
          leadHoursList: [],
        };

        entry.completed++;
        const titleLower = t.title.toLowerCase();
        if (titleLower.includes("bug") || titleLower.includes("fix")) entry.bugs++;
        else if (titleLower.includes("chore") || titleLower.includes("refactor")) entry.chores++;
        else if (titleLower.includes("feat") || titleLower.includes("add") || titleLower.includes("implement")) entry.features++;
        else entry.other++;

        // Cycle time & Lead time
        const cycle = calculateCycleTimeHours(t.started_at, t.completed_at);
        if (cycle !== null && cycle >= 0) {
          cycleTimes.push(cycle);
          entry.cycleHoursList.push(cycle);
        }

        const rawLead = calculateLeadTimeHours(t.created_at, t.completed_at);
        if (rawLead !== null && rawLead >= 0) {
          const leadVal = cycle !== null ? Math.max(rawLead, cycle) : rawLead;
          leadTimes.push(leadVal);
          entry.leadHoursList.push(leadVal);
        }

        weeklyBuckets.set(key, entry);

        if (t.due_date) {
          if (compDate <= t.due_date) completedOnTime++;
        } else {
          completedOnTime++;
        }
      }
    }

    const sortedWeeklyEntries = Array.from(weeklyBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, v]) => v);

    const weeklyCycleLeadTrend = sortedWeeklyEntries.map((entry) => {
      const avgCycleHrs =
        entry.cycleHoursList.length > 0
          ? entry.cycleHoursList.reduce((s, h) => s + h, 0) / entry.cycleHoursList.length
          : 0;
      const avgLeadHrs =
        entry.leadHoursList.length > 0
          ? entry.leadHoursList.reduce((s, h) => s + h, 0) / entry.leadHoursList.length
          : 0;
      return {
        week: entry.week,
        shortLabel: entry.shortLabel,
        completed: entry.completed,
        cycleDays: Math.round((avgCycleHrs / 24) * 10) / 10,
        leadDays: Math.round((avgLeadHrs / 24) * 10) / 10,
      };
    });

    // Median cycle time
    cycleTimes.sort((a, b) => a - b);
    leadTimes.sort((a, b) => a - b);
    const medianCycleHours = cycleTimes.length > 0 ? cycleTimes[Math.floor(cycleTimes.length / 2)] : 0;
    const medianLeadHours = leadTimes.length > 0 ? leadTimes[Math.floor(leadTimes.length / 2)] : 0;

    const onTimeDeliveryRate = completedTotal > 0 ? Math.round((completedOnTime / completedTotal) * 100) : 100;

    // 2. Work in Progress (WIP) by Status Name & Category
    const statusInfoMap = new Map<string, { name: string; category: string }>();
    for (const s of workflowStatuses) {
      statusInfoMap.set(s.id, {
        name: (s.name || "").toLowerCase(),
        category: (s.category || "").toLowerCase(),
      });
    }

    const wipByStatus = [
      { status: "Backlog", count: 0, limit: 50 },
      { status: "In Progress", count: 0, limit: 25 },
      { status: "In Review / QA", count: 0, limit: 15 },
      { status: "Completed", count: 0, limit: 100 },
    ];

    for (const t of scopedTasks) {
      const info = t.status_id ? statusInfoMap.get(t.status_id) : undefined;
      const statusLabel = `${info?.name || ""} ${info?.category || ""} ${(t.status || "").toLowerCase()}`;
      if (t.completed_at || info?.category === "done" || statusLabel.includes("done") || statusLabel.includes("complete")) {
        wipByStatus[3].count++;
      } else if (statusLabel.includes("review") || statusLabel.includes("qa") || statusLabel.includes("test")) {
        wipByStatus[2].count++;
      } else if (info?.category === "in_progress" || statusLabel.includes("progress") || statusLabel.includes("doing") || statusLabel.includes("active")) {
        wipByStatus[1].count++;
      } else {
        wipByStatus[0].count++;
      }
    }

    // 3. Rework / Reopen Rate (backward transitions in scopedStatusHistory)
    let totalTransitions = 0;
    let reworkTransitions = 0;
    for (const h of scopedStatusHistory) {
      if (!h.from_status_id || !h.to_status_id || h.from_status_id === h.to_status_id) continue;
      totalTransitions++;
      const fromInfo = statusInfoMap.get(h.from_status_id);
      const toInfo = statusInfoMap.get(h.to_status_id);
      const fromText = `${fromInfo?.name || ""} ${fromInfo?.category || ""}`;
      const toText = `${toInfo?.name || ""} ${toInfo?.category || ""}`;
      const isFromReviewOrDone =
        fromInfo?.category === "done" ||
        fromText.includes("review") ||
        fromText.includes("qa") ||
        fromText.includes("done") ||
        fromText.includes("complete");
      const isToEarlierStage =
        !toText.includes("review") &&
        !toText.includes("qa") &&
        (toInfo?.category === "todo" ||
          toText.includes("progress") ||
          toText.includes("todo") ||
          toText.includes("backlog") ||
          toText.includes("reopen"));
      if (isFromReviewOrDone && isToEarlierStage) {
        reworkTransitions++;
      }
    }
    const reworkRate = totalTransitions > 0 ? Math.round((reworkTransitions / totalTransitions) * 100) : 0;

    // 4. Goals / OKRs Progress (scoped to projects)
    const scopedGoals = goals.filter((g: any) => !g.project_id || scopedProjectIds.has(g.project_id));
    const totalGoals = scopedGoals.length;
    const completedGoals = scopedGoals.filter((g: any) => g.status === "completed" || g.status === "achieved" || g.status === "complete").length;
    const goalsProgressPct = totalGoals > 0 ? Math.round((completedGoals / totalGoals) * 100) : null;

    return {
      weeklyThroughput: sortedWeeklyEntries.map(({ week, features, bugs, chores, other, completed }) => ({
        week,
        features,
        bugs,
        chores,
        other,
        completed,
      })),
      weeklyCycleLeadTrend,
      inProgressWipCount: wipByStatus[1].count,
      medianCycleHours,
      medianLeadHours,
      cycleSampleCount: cycleTimes.length,
      leadSampleCount: leadTimes.length,
      onTimeDeliveryRate,
      wipByStatus,
      reworkRate,
      reworkTransitions,
      totalTransitions,
      goalsProgressPct,
      totalGoals,
      completedGoals,
    };
  }, [scopedTasks, scopedProjectIds, workflowStatuses, scopedStatusHistory, goals, startDate, endDate]);

  return {
    isLoading: isLoadingProjects || isLoadingTasks || isLoadingLogs,
    portfolioItems,
    deliveryMetrics,
    projectStatusUpdates,
    goals,
    taskDependencies,
  };
}

