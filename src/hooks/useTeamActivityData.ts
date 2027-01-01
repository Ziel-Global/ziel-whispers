import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { logsApi } from "@/lib/api/logs";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { getLocalizedText } from "@/lib/localizedContent";
import { normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { toSlug } from "@/lib/utils";
import type {
  ActivityProject,
  ActivitySession,
  ActivityTask,
  ActivityUser,
  EmployeeActivityGroup,
  ExceptionKey,
  ProjectActivityGroup,
  TaskFlags,
  TeamActivityComputed,
  TeamActivityFilters,
} from "@/components/team-activity/types";
import {
  addDays,
  countWeekdaysInclusive,
  EXCEPTION_META,
  getLatestSession,
  getPeriodRange,
  splitSessionAcrossPKTDays,
  toDateStringInZone,
} from "@/components/team-activity/utils";

const INTERNAL_EXCLUDED_ROLES = new Set(["client", "client member"]);

function isTaskActive(t: ActivityTask): boolean {
  return t.statusCategory === "in_progress";
}

function makeShortCode(projectName: string, taskId: string): string {
  const words = projectName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const prefix =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : projectName.slice(0, 2).toUpperCase() || "TS";
  const suffix = taskId.replace(/-/g, "").slice(0, 4).toUpperCase();
  return `${prefix}-${suffix}`;
}

export function useTeamActivityData(filters: TeamActivityFilters) {
  const { user, tenant } = useAuth();
  const { language } = useLanguage();
  const workSettings = useWorkSettings();
  const policyTimezone =
    workSettings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Karachi";
  const todayPKT = toDateStringInZone(Date.now(), policyTimezone) || getPKTDateString();

  // Fetch all team activity datasets in a single aggregated API call
  const activityQuery = useQuery({
    queryKey: ["team-activity-all", tenant?.id, todayPKT],
    queryFn: async () => logsApi.getTeamActivity(todayPKT),
    enabled: !!user?.id,
    staleTime: 10000,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  // Tick every 1s while any timer is actively running so live timers stay synced across all users;
  // fall back to a lightweight 30s tick when no timer is running.
  const hasRunningTimer = useMemo(
    () => (activityQuery.data?.timers ?? []).some((t: any) => t.status === "running"),
    [activityQuery.data?.timers]
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), hasRunningTimer ? 1000 : 30000);
    return () => window.clearInterval(id);
  }, [hasRunningTimer]);

  const range = useMemo(
    () => getPeriodRange(filters.period, todayPKT, filters.from, filters.to),
    [filters.period, todayPKT, filters.from, filters.to]
  );

  // Normalize users, projects, tasks, and combined deduplicated sessions
  const normalized = useMemo(() => {
    const rawUsers = activityQuery.data?.users ?? [];
    const rawProjects = activityQuery.data?.projects ?? [];
    const rawTasks = activityQuery.data?.tasks ?? [];
    const rawLogs = activityQuery.data?.logs ?? [];
    const rawTimers = activityQuery.data?.timers ?? [];
    const rawAttendance = activityQuery.data?.attendance ?? [];
    const rawBreaks = activityQuery.data?.openBreaks ?? [];
    const rawObligations = activityQuery.data?.obligations ?? [];

    const openBreakUsers = new Set<string>(
      rawBreaks.map((b: any) => b.user_id).filter(Boolean)
    );
    const pendingByUser = new Map<string, number>();
    const missedByUser = new Map<string, number>();
    rawObligations.forEach((ob: any) => {
      if (!ob?.user_id) return;
      if (ob.status === "PENDING_LOG") {
        pendingByUser.set(ob.user_id, (pendingByUser.get(ob.user_id) ?? 0) + 1);
      } else if (ob.status === "MISSED_LOG") {
        missedByUser.set(ob.user_id, (missedByUser.get(ob.user_id) ?? 0) + 1);
      }
    });

    const attendanceByUser = new Map<string, string>();
    const sessionStateByUser = new Map<string, ActivityUser["sessionState"]>();
    const confirmedEndByUser = new Map<string, string>();
    const tzByUser = new Map<string, string>();
    const cutoffByUserMs = new Map<string, number>();

    rawAttendance.forEach((a: any) => {
      const uid = a.user_id;
      if (!uid) return;
      if (a.iana_timezone) tzByUser.set(uid, a.iana_timezone);

      const isOpen =
        a.status === "ACTIVE" ||
        a.status === "CLOSING" ||
        (!a.clock_out && a.status !== "CLOSED");
      const currentState = sessionStateByUser.get(uid);

      if (a.status === "CLOSING") {
        attendanceByUser.set(uid, "Wrap-up window");
        sessionStateByUser.set(uid, "CLOSING");
      } else if (isOpen && openBreakUsers.has(uid)) {
        attendanceByUser.set(uid, "On break");
        sessionStateByUser.set(uid, "ON_BREAK");
      } else if (isOpen) {
        attendanceByUser.set(uid, a.work_mode === "remote" ? "Remote · In" : "Clocked in");
        sessionStateByUser.set(uid, "ACTIVE");
      } else if (!currentState) {
        attendanceByUser.set(uid, "Clocked out");
        sessionStateByUser.set(uid, "CLOSED");
      }

      if (isOpen) {
        if (a.confirmed_end_at) confirmedEndByUser.set(uid, a.confirmed_end_at);
        const cutoffIso = a.effective_end_at || a.confirmed_end_at || a.max_end_at;
        if (cutoffIso) {
          const ms = Date.parse(cutoffIso);
          if (Number.isFinite(ms)) cutoffByUserMs.set(uid, ms);
        }
      }
    });

    const userNameById = new Map<string, string>();
    rawUsers.forEach((u: any) => {
      userNameById.set(
        u.id,
        getLocalizedText(u.full_name, u.translations, "full_name", language)
      );
    });

    const internalUsers: ActivityUser[] = rawUsers
      .filter((u: any) => !INTERNAL_EXCLUDED_ROLES.has(u.role))
      .map((u: any) => ({
        id: u.id,
        full_name: getLocalizedText(u.full_name, u.translations, "full_name", language),
        department: u.department || "Unassigned",
        designation: getLocalizedText(
          u.designation || u.role,
          u.translations,
          "designation",
          language
        ),
        role: u.role,
        status: u.status,
        reports_to: u.reports_to ?? null,
        managerName: u.reports_to ? userNameById.get(u.reports_to) ?? null : null,
        avatar_url: u.avatar_url ?? null,
        working_days_of_week: normalizeWorkingDaysOfWeek(
          u.working_days_of_week,
          Number(u.working_days || 5)
        ),
        translations: u.translations,
        attendanceStatus: attendanceByUser.get(u.id) ?? "Not clocked in",
        sessionState: sessionStateByUser.get(u.id) ?? "NONE",
        confirmedEndAt: confirmedEndByUser.get(u.id) ?? null,
        ianaTimezone: tzByUser.get(u.id) ?? policyTimezone,
        pendingLogsCount: pendingByUser.get(u.id) ?? 0,
        missedLogsCount: missedByUser.get(u.id) ?? 0,
      }));

    const userMap = new Map(internalUsers.map((u) => [u.id, u]));

    const projects: ActivityProject[] = rawProjects.map((p: any) => {
      const name = getLocalizedText(p.name, p.translations, "name", language);
      return {
        id: p.id,
        name,
        slug: toSlug(p.name || name),
        client_id: p.client_id ?? null,
        clientName: p.clients?.name ?? "Internal",
        status: p.status,
        translations: p.translations,
      };
    });
    const projectMap = new Map(projects.map((p) => [p.id, p]));

    const tasks: ActivityTask[] = rawTasks.map((t: any) => {
      const proj = projectMap.get(t.project_id);
      const projName = proj?.name ?? "General";
      const title = getLocalizedText(t.title, t.translations, "title", language);
      const ws = t.workflow_statuses;
      const blockers = Array.isArray(t.task_blockers) ? t.task_blockers : [];
      const hasOpenBlocker =
        Boolean(t.is_flagged) || blockers.some((b: any) => b.status === "open");

      return {
        id: t.id,
        shortCode: makeShortCode(projName, t.id),
        title,
        project_id: t.project_id,
        projectName: projName,
        projectSlug: proj?.slug ?? "",
        clientName: proj?.clientName ?? "Internal",
        assigned_to: t.assigned_to ?? null,
        assigneeName: t.assigned_to
          ? userMap.get(t.assigned_to)?.full_name ?? "Unassigned"
          : "Unassigned",
        status_id: t.status_id,
        statusName: ws?.name ?? "Unknown",
        statusCategory: ws?.category ?? "todo",
        estimated_hours: t.estimated_hours != null ? Number(t.estimated_hours) : null,
        due_date: t.due_date ?? null,
        started_at: t.started_at ?? null,
        created_at: t.created_at,
        is_flagged: Boolean(t.is_flagged),
        hasOpenBlocker,
        translations: t.translations,
      };
    });
    const taskMap = new Map(tasks.map((t) => [t.id, t]));

    // Index linked timer sessions by daily_log_id so we deduplicate cleanly
    const timerByLogId = new Map<string, any>();
    rawTimers.forEach((ts: any) => {
      if (ts.daily_log_id) {
        timerByLogId.set(ts.daily_log_id, ts);
      }
    });

    const allSessions: ActivitySession[] = [];

    // 1. Add submitted daily logs (enriched with timer start/end when linked)
    rawLogs.forEach((log: any) => {
      const u = userMap.get(log.user_id);
      if (!u) return;
      const task = log.task_id ? taskMap.get(log.task_id) ?? null : null;
      const proj = log.project_id ? projectMap.get(log.project_id) ?? null : null;
      const durationMinutes = Math.max(0, Math.round(Number(log.hours || 0) * 60));
      if (durationMinutes <= 0) return;

      const linkedTimer = timerByLogId.get(log.id);
      const durationSeconds =
        linkedTimer && Number(linkedTimer.accumulated_seconds || 0) > 0
          ? Math.max(0, Math.floor(Number(linkedTimer.accumulated_seconds)))
          : Math.max(0, Math.round(Number(log.hours || 0) * 3600));
      let startAt: number | null = null;
      let endAt: number | null = null;
      let source: ActivitySession["source"] = "log";

      if (linkedTimer) {
        source = "timer_log";
        startAt = linkedTimer.started_at ? Date.parse(linkedTimer.started_at) : null;
        endAt = linkedTimer.ended_at
          ? Date.parse(linkedTimer.ended_at)
          : linkedTimer.logged_at
          ? Date.parse(linkedTimer.logged_at)
          : startAt != null
          ? startAt + durationMinutes * 60000
          : null;
      } else if (log.submitted_at) {
        const subMs = Date.parse(log.submitted_at);
        if (Number.isFinite(subMs) && toDateStringInZone(subMs, u.ianaTimezone || policyTimezone) === log.log_date) {
          endAt = subMs;
          startAt = subMs - durationMinutes * 60000;
        }
      }

      const desc = getLocalizedText(
        log.description || "",
        log.translations,
        "description",
        language
      );

      const session: ActivitySession = {
        id: `log-${log.id}`,
        source,
        userId: u.id,
        userName: u.full_name,
        projectId: proj?.id ?? task?.project_id ?? null,
        projectName: proj?.name ?? task?.projectName ?? "General",
        taskId: task?.id ?? null,
        task,
        date: log.log_date,
        ianaTimezone: u.ianaTimezone || policyTimezone,
        startAt,
        endAt,
        durationMinutes,
        durationSeconds,
        running: false,
        isDraft: false,
        statusLabel: "Logged",
        description: desc,
      };

      allSessions.push(...splitSessionAcrossPKTDays(session, nowMs, u.ianaTimezone || policyTimezone));
    });

    // 2. Add unlogged and draft-logged timer sessions (running, paused, completed, or linked to an unsubmitted draft)
    const submittedLogIds = new Set(rawLogs.map((l: any) => l.id));
    rawTimers.forEach((ts: any) => {
      if (ts.daily_log_id && submittedLogIds.has(ts.daily_log_id)) return;
      if (ts.status === "logged" && !ts.daily_log_id) return;

      const u = userMap.get(ts.user_id);
      if (!u) return;
      const task = ts.task_id ? taskMap.get(ts.task_id) ?? null : null;
      const proj = ts.project_id ? projectMap.get(ts.project_id) ?? null : null;

      const isRunning = ts.status === "running";
      const isDraftLogged = ts.status === "logged" && Boolean(ts.daily_log_id);
      const startMs = ts.started_at ? Date.parse(ts.started_at) : null;
      const resumedMs = ts.last_resumed_at ? Date.parse(ts.last_resumed_at) : startMs;
      // Clamp live elapsed duration to the employee's attendance cutoff so live supervision never over-counts
      const userCutoffMs = cutoffByUserMs.get(ts.user_id);
      const clampedNowMs = userCutoffMs ? Math.min(nowMs, userCutoffMs) : nowMs;
      const liveDeltaSec =
        isRunning && resumedMs != null ? Math.max(0, Math.floor((clampedNowMs - resumedMs) / 1000)) : 0;
      const totalSec = Math.max(0, Math.floor(Number(ts.accumulated_seconds || 0) + liveDeltaSec));
      const durationSeconds = isRunning
        ? totalSec
        : totalSec > 0
        ? totalSec
        : isDraftLogged && ts.logged_hours != null
        ? Math.max(60, Math.round(Number(ts.logged_hours) * 3600))
        : 0;
      const durationMinutes = isRunning
        ? Math.max(0, Math.floor(totalSec / 60))
        : isDraftLogged && ts.logged_hours != null
        ? Math.max(1, Math.round(Number(ts.logged_hours) * 60))
        : Math.max(1, Math.round(totalSec / 60));

      const endMs = isRunning
        ? nowMs
        : ts.ended_at
        ? Date.parse(ts.ended_at)
        : ts.logged_at
        ? Date.parse(ts.logged_at)
        : startMs != null
        ? startMs + totalSec * 1000
        : null;

      const statusLabel =
        ts.status === "running"
          ? "Running"
          : ts.status === "paused"
          ? "Paused"
          : ts.status === "completed"
          ? "Completed (unlogged)"
          : isDraftLogged
          ? "Draft logged"
          : "Logged";

      const session: ActivitySession = {
        id: `timer-${ts.id}`,
        source: "timer",
        userId: u.id,
        userName: u.full_name,
        projectId: proj?.id ?? task?.project_id ?? null,
        projectName: proj?.name ?? task?.projectName ?? "General",
        taskId: task?.id ?? null,
        task,
        date: ts.work_date || (startMs != null ? toDateStringInZone(startMs, u.ianaTimezone || policyTimezone) : todayPKT),
        ianaTimezone: u.ianaTimezone || policyTimezone,
        startAt: startMs,
        endAt: endMs,
        durationMinutes,
        durationSeconds,
        running: isRunning,
        isDraft: isDraftLogged,
        statusLabel,
        description: isRunning
          ? "Live running task session"
          : isDraftLogged
          ? "Task timer session (draft log pending submission)"
          : `Task timer session (${statusLabel.toLowerCase()})`,
      };

      allSessions.push(...splitSessionAcrossPKTDays(session, nowMs));
    });

    // Dropdown filter options
    const clients = Array.from(new Set(projects.map((p) => p.clientName))).sort();
    const statuses = Array.from(new Set(tasks.map((t) => t.statusName))).sort();
    const managers = Array.from(
      new Set(internalUsers.map((u) => u.managerName).filter((m): m is string => Boolean(m)))
    ).sort();

    return {
      users: internalUsers,
      projects,
      tasks,
      allSessions,
      filterOptions: {
        clients,
        statuses,
        managers,
      },
    };
  }, [
    activityQuery.data,
    language,
    nowMs,
    todayPKT,
    policyTimezone,
  ]);

  // Compute filtered view, KPIs, groups, exceptions
  const computed: TeamActivityComputed = useMemo(() => {
    const [rangeFrom, rangeTo] = range;
    const withinRange = (rs: ActivitySession[]) =>
      rs.filter((r) => r.date >= rangeFrom && r.date <= rangeTo);

    // Build per-task lifetime records & totals
    const taskRecordsMap = new Map<string, ActivitySession[]>();
    const taskTotalMinutes = new Map<string, number>();
    const taskTotalSeconds = new Map<string, number>();
    normalized.allSessions.forEach((s) => {
      if (!s.taskId) return;
      const list = taskRecordsMap.get(s.taskId) ?? [];
      list.push(s);
      taskRecordsMap.set(s.taskId, list);
      taskTotalMinutes.set(s.taskId, (taskTotalMinutes.get(s.taskId) ?? 0) + s.durationMinutes);
      taskTotalSeconds.set(s.taskId, (taskTotalSeconds.get(s.taskId) ?? 0) + (s.durationSeconds ?? s.durationMinutes * 60));
    });

    // Build per-task flags & age
    const taskFlagsMap = new Map<string, TaskFlags>();
    const taskAgeDaysMap = new Map<string, number>();
    normalized.tasks.forEach((t) => {
      const rs = taskRecordsMap.get(t.id) ?? [];
      const lifetimeMins = taskTotalMinutes.get(t.id) ?? 0;
      const lastDate = rs.reduce((acc, r) => (r.date > acc ? r.date : acc), "");
      const startDate = t.started_at
        ? toDateStringInZone(Date.parse(t.started_at), policyTimezone)
        : toDateStringInZone(Date.parse(t.created_at), policyTimezone);
      const age = countWeekdaysInclusive(startDate, todayPKT);
      taskAgeDaysMap.set(t.id, age);

      const estMins = t.estimated_hours != null ? Math.round(t.estimated_hours * 60) : 0;
      const active = isTaskActive(t);
      taskFlagsMap.set(t.id, {
        over: estMins > 0 && lifetimeMins > estMins,
        overdue: t.statusCategory !== "done" && Boolean(t.due_date && t.due_date < todayPKT),
        long: active && age > 5,
        stale: active && age > 3 && (!lastDate || countWeekdaysInclusive(lastDate, todayPKT) > 3),
        estimate: !t.estimated_hours || t.estimated_hours <= 0,
        blocked: t.hasOpenBlocker,
      });
    });

    const q = filters.q.trim().toLowerCase();
    const matchesQuery = (...vals: (string | null | undefined)[]) =>
      !q || vals.some((v) => String(v ?? "").toLowerCase().includes(q));

    // Filter employees
    const filteredUsers = normalized.users.filter(
      (u) =>
        (filters.dept === "All departments" || u.department === filters.dept) &&
        (filters.employee === "All employees" || u.id === filters.employee) &&
        (filters.manager === "All managers" || u.managerName === filters.manager)
    );

    // Filter tasks by project/client/status
    const filteredTasksPool = normalized.tasks.filter(
      (t) =>
        (filters.project === "All projects" || t.project_id === filters.project) &&
        (filters.client === "All clients" || t.clientName === filters.client) &&
        (filters.status === "All statuses" || t.statusName === filters.status)
    );

    const sessionsByUser = new Map<string, ActivitySession[]>();
    normalized.allSessions.forEach((s) => {
      const list = sessionsByUser.get(s.userId) ?? [];
      list.push(s);
      sessionsByUser.set(s.userId, list);
    });

    // Group per employee
    let groups: EmployeeActivityGroup[] = filteredUsers
      .map((u) => {
        const userAllSessions = sessionsByUser.get(u.id) ?? [];
        const userTasks = filteredTasksPool.filter((t) => {
          const userTaskSessions = userAllSessions.filter((s) => s.taskId === t.id);
          const hasPeriodSession = withinRange(userTaskSessions).length > 0;
          const isAssignedOpen = t.assigned_to === u.id && t.statusCategory !== "done";
          if (!isAssignedOpen && !hasPeriodSession) return false;
          return (
            matchesQuery(u.full_name, u.department, u.designation) ||
            matchesQuery(t.title, t.shortCode, t.projectName, t.clientName)
          );
        });

        const userTaskIdSet = new Set(userTasks.map((t) => t.id));
        const allRecords = userAllSessions.filter(
          (s) =>
            (s.taskId && userTaskIdSet.has(s.taskId)) ||
            (!s.taskId &&
              filters.status === "All statuses" &&
              (filters.project === "All projects" || s.projectId === filters.project) &&
              (filters.client === "All clients" ||
                normalized.projects.find((p) => p.id === s.projectId)?.clientName ===
                  filters.client) &&
              matchesQuery(u.full_name, u.department, u.designation, s.projectName, s.description))
        );
        const periodRecords = withinRange(allRecords);
        const periodMinutes = periodRecords.reduce((sum, r) => sum + r.durationMinutes, 0);
        const lastDate = allRecords.reduce((acc, r) => (r.date > acc ? r.date : acc), "");
        const lastEndAt = allRecords.reduce(
          (acc, r) => Math.max(acc, r.endAt ?? r.startAt ?? 0),
          0
        );
        const noLog =
          userTasks.some((t) => isTaskActive(t) && t.assigned_to === u.id) &&
          periodRecords.length === 0;

        return {
          user: u,
          tasks: userTasks,
          allRecords,
          periodRecords,
          periodMinutes,
          lastDate,
          lastEndAt,
          noLog,
          isRunning: periodRecords.some((r) => r.running),
        };
      })
      .filter(
        (g) =>
          g.tasks.length > 0 ||
          g.periodRecords.length > 0 ||
          (filters.project === "All projects" &&
            filters.client === "All clients" &&
            filters.status === "All statuses" &&
            matchesQuery(g.user.full_name, g.user.department, g.user.designation))
      );

    // Baseline exception counts before applying selected exception flag
    const baseTasks = Array.from(
      new Map(groups.flatMap((g) => g.tasks).map((t) => [t.id, t])).values()
    );
    const counts = {} as Record<ExceptionKey, number>;
    EXCEPTION_META.forEach(({ key }) => {
      if (key === "noLog") {
        counts[key] = groups.filter((g) => g.noLog).length;
      } else {
        counts[key] = baseTasks.filter((t) => taskFlagsMap.get(t.id)?.[key]).length;
      }
    });

    const exceptionsCount = baseTasks.filter((t) => {
      const f = taskFlagsMap.get(t.id);
      return f ? Object.values(f).some(Boolean) : false;
    }).length;

    // Apply active exception filter if selected
    if (filters.flag === "noLog") {
      groups = groups.filter((g) => g.noLog);
    } else if (filters.flag) {
      const activeFlag = filters.flag;
      groups = groups
        .map((g) => {
          const gt = g.tasks.filter((t) => taskFlagsMap.get(t.id)?.[activeFlag]);
          const gtIds = new Set(gt.map((t) => t.id));
          const allRecords = g.allRecords.filter((r) => r.taskId && gtIds.has(r.taskId));
          const periodRecords = withinRange(allRecords);
          const periodMinutes = periodRecords.reduce((sum, r) => sum + r.durationMinutes, 0);
          const lastDate = allRecords.reduce((acc, r) => (r.date > acc ? r.date : acc), "");
          const lastEndAt = allRecords.reduce(
            (acc, r) => Math.max(acc, r.endAt ?? r.startAt ?? 0),
            0
          );
          return {
            ...g,
            tasks: gt,
            allRecords,
            periodRecords,
            periodMinutes,
            lastDate,
            lastEndAt,
            isRunning: periodRecords.some((r) => r.running),
          };
        })
        .filter((g) => g.tasks.length > 0);
    }

    // Sort groups
    groups.sort((a, b) => {
      if (filters.sort === "Name") return a.user.full_name.localeCompare(b.user.full_name);
      if (filters.sort === "Most hours") return b.periodMinutes - a.periodMinutes;
      return (
        Number(b.isRunning) - Number(a.isRunning) ||
        Number(b.periodRecords.length > 0) - Number(a.periodRecords.length > 0) ||
        b.lastEndAt - a.lastEndAt ||
        b.lastDate.localeCompare(a.lastDate) ||
        b.periodMinutes - a.periodMinutes
      );
    });

    const records = groups.flatMap((g) => g.periodRecords);
    const filteredTasks = Array.from(
      new Map(groups.flatMap((g) => g.tasks).map((t) => [t.id, t])).values()
    );

    const taskPeriodRecordsMap = new Map<string, ActivitySession[]>();
    records.forEach((r) => {
      if (!r.taskId) return;
      const list = taskPeriodRecordsMap.get(r.taskId) ?? [];
      list.push(r);
      taskPeriodRecordsMap.set(r.taskId, list);
    });

    // Project groups
    const projectGroups: ProjectActivityGroup[] = normalized.projects
      .map((p) => {
        const pRecords = records.filter((r) => r.projectId === p.id);
        const pTasks = filteredTasks.filter((t) => t.project_id === p.id);
        const periodMinutes = pRecords.reduce((sum, r) => sum + r.durationMinutes, 0);
        const peopleCount = new Set(pRecords.map((r) => r.userId)).size;
        const lastDate = pRecords.reduce((acc, r) => (r.date > acc ? r.date : acc), "");
        return {
          project: p,
          tasks: pTasks,
          periodRecords: pRecords,
          periodMinutes,
          peopleCount,
          lastDate,
          isRunning: pRecords.some((r) => r.running),
        };
      })
      .filter((pg) => pg.tasks.length > 0 || pg.periodRecords.length > 0)
      .sort((a, b) => b.periodMinutes - a.periodMinutes);

    const totalMinutes = records.reduce((sum, r) => sum + r.durationMinutes, 0);
    const periodWeekdays = countWeekdaysInclusive(rangeFrom, rangeTo);
    const nominalDailyHours = workSettings.expectedDailyHours || 8;
    const capacityMinutes = groups.length * periodWeekdays * nominalDailyHours * 60;

    // Separate confirmed submitted/approved seconds from unverified live/paused/draft seconds
    const confirmedSeconds = records
      .filter((r) => (r.source === "log" || r.source === "timer_log") && !r.isDraft && !r.running)
      .reduce((sum, r) => sum + (r.durationSeconds ?? r.durationMinutes * 60), 0);
    const unverifiedSeconds = records
      .filter((r) => r.source === "timer" || r.isDraft || r.running)
      .reduce((sum, r) => sum + (r.durationSeconds ?? r.durationMinutes * 60), 0);

    // All currently running sessions across the filtered scope (or workspace)
    const runningSessions = normalized.allSessions
      .filter((s) => s.running)
      .sort((a, b) => (a.startAt ?? 0) - (b.startAt ?? 0));

    // Live operational summary across filtered team members
    const liveStats = {
      activeCount: groups.filter((g) => g.user.sessionState === "ACTIVE").length,
      onBreakCount: groups.filter((g) => g.user.sessionState === "ON_BREAK").length,
      closingCount: groups.filter((g) => g.user.sessionState === "CLOSING").length,
      runningTimersCount: records.filter((r) => r.running).length,
      pendingObligationsCount: groups.reduce((s, g) => s + (g.user.pendingLogsCount ?? 0), 0),
      missedObligationsCount: groups.reduce((s, g) => s + (g.user.missedLogsCount ?? 0), 0),
    };

    return {
      range,
      todayPKT,
      policyTimezone,
      liveStats,
      groups,
      records,
      tasks: filteredTasks,
      projects: projectGroups,
      counts,
      exceptionsCount,
      capacityMinutes,
      totalMinutes,
      confirmedSeconds,
      unverifiedSeconds,
      runningSessions,
      taskTotalMinutes,
      taskTotalSeconds,
      taskRecordsMap,
      taskPeriodRecordsMap,
      taskFlagsMap,
      taskAgeDaysMap,
    };
  }, [normalized, range, filters, todayPKT, policyTimezone, workSettings.expectedDailyHours]);

  // Helper for drawer lookups
  const getUserSessions = (userId: string) =>
    normalized.allSessions.filter((s) => s.userId === userId);

  const getUserById = (userId: string) =>
    normalized.users.find((u) => u.id === userId) ?? null;

  const getTaskById = (taskId: string) =>
    normalized.tasks.find((t) => t.id === taskId) ?? null;

  const getProjectById = (projectId: string) =>
    normalized.projects.find((p) => p.id === projectId) ?? null;

  const isLoading = activityQuery.isLoading;
  const lastSyncedAt = activityQuery.dataUpdatedAt || null;

  return {
    computed,
    users: normalized.users,
    projects: normalized.projects,
    tasks: normalized.tasks,
    filterOptions: normalized.filterOptions,
    isLoading,
    lastSyncedAt,
    getUserSessions,
    getUserById,
    getTaskById,
    getProjectById,
    latestFor: getLatestSession,
    addDays,
  };
}
