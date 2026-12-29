import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-logs");

app.use("*", requireAuth);

const CLIENT_ROLES = new Set(["client", "client member"]);
const LOG_RULE_KEYS = new Set([
  "log_edit_window_days",
  "auto_clockout_time",
  "auto_clockout_display_time",
  "expected_daily_hours",
  "utilization_low",
  "utilization_high",
]);

function addDaysToDateStr(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Task Timers
// ---------------------------------------------------------------------------

app.get("/timers/mine", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const selectCols =
    "*, tasks(id, title, translations, status_id, estimated_hours, workflow_statuses(category, name)), projects(id, name, translations)";

  let timerRes = await db
    .from("task_timer_sessions")
    .select(selectCols)
    .eq("user_id", auth.userId)
    .or("status.in.(running,paused,completed),and(status.eq.logged,is_resumable.eq.true)")
    .order("updated_at", { ascending: false });

  if (timerRes.error && /is_resumable/i.test(timerRes.error.message || "")) {
    timerRes = await db
      .from("task_timer_sessions")
      .select(selectCols)
      .eq("user_id", auth.userId)
      .in("status", ["running", "paused", "completed"])
      .order("updated_at", { ascending: false });
  }

  const [collabRes, attRes, loggedTimersRes] = await Promise.all([
    db.from("task_collaborators").select("task_id").eq("user_id", auth.userId),
    db
      .from("attendance")
      .select("id")
      .eq("user_id", auth.userId)
      .not("clock_in", "is", null)
      .is("clock_out", null)
      .limit(1),
    db
      .from("task_timer_sessions")
      .select("task_id, accumulated_seconds")
      .eq("user_id", auth.userId)
      .eq("status", "logged"),
  ]);

  if (timerRes.error && !/task_timer_sessions/i.test(timerRes.error.message || "")) {
    return handleDbError(c, timerRes.error, "Failed to load task timers");
  }

  const sessions = timerRes.data ?? [];

  const priorLoggedSecondsByTask: Record<string, number> = {};
  for (const row of loggedTimersRes.data ?? []) {
    if (!row?.task_id) continue;
    const secs = Math.max(0, Number(row.accumulated_seconds || 0));
    priorLoggedSecondsByTask[row.task_id] =
      (priorLoggedSecondsByTask[row.task_id] || 0) + secs;
  }

  const relevantTaskIds = Array.from(
    new Set([
      ...sessions.map((s: any) => s.task_id).filter(Boolean),
      ...Object.keys(priorLoggedSecondsByTask),
    ])
  );
  const taskLoggedHoursByTask: Record<string, number> = {};
  if (relevantTaskIds.length > 0) {
    const { data: taskLogs } = await db
      .from("daily_logs")
      .select("task_id, hours")
      .in("task_id", relevantTaskIds);
    for (const l of taskLogs ?? []) {
      if (!l?.task_id) continue;
      taskLoggedHoursByTask[l.task_id] =
        (taskLoggedHoursByTask[l.task_id] || 0) + Math.max(0, Number(l.hours || 0));
    }
  }

  return ok(c, {
    sessions,
    collaboratorTaskIds: (collabRes.data ?? []).map((r: { task_id: string }) => r.task_id),
    isClockedIn: (attRes.data ?? []).length > 0,
    priorLoggedSecondsByTask,
    taskLoggedHoursByTask,
  });
});

app.get("/timers/pending", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const sessionId = c.req.query("sessionId");

  let query = db
    .from("task_timer_sessions")
    .select("*, tasks(id, title, translations, estimated_hours), projects(id, name, translations)")
    .eq("user_id", auth.userId)
    .in("status", ["paused", "completed"]);

  if (sessionId) {
    query = query.eq("id", sessionId);
  } else {
    query = query.order("updated_at", { ascending: false }).limit(1);
  }

  const { data, error } = await query.maybeSingle();
  if (error) return ok(c, { session: null });
  return ok(c, { session: data ?? null });
});

app.post("/timers/start", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const taskId = typeof body?.task_id === "string" ? body.task_id : "";
  if (!taskId) return fail(c, 400, "Task ID is required", "INVALID_INPUT");

  const { data, error } = await db.rpc("start_task_timer", { p_task_id: taskId });
  if (error) return handleDbError(c, error, "Failed to start task timer");
  return ok(c, { session: data });
});

app.post("/timers/:id/pause", async (c) => {
  const db = c.get("db");
  const sessionId = c.req.param("id");
  const { data, error } = await db.rpc("pause_task_timer", { p_session_id: sessionId });
  if (error) return handleDbError(c, error, "Failed to pause task timer");
  return ok(c, { session: data });
});

app.post("/timers/:id/resume", async (c) => {
  const db = c.get("db");
  const sessionId = c.req.param("id");
  const { data, error } = await db.rpc("resume_task_timer", { p_session_id: sessionId });
  if (error) return handleDbError(c, error, "Failed to resume task timer");
  return ok(c, { session: data });
});

app.post("/timers/:id/complete", async (c) => {
  const db = c.get("db");
  const sessionId = c.req.param("id");
  const { data, error } = await db.rpc("complete_task_timer", { p_session_id: sessionId });
  if (error) return handleDbError(c, error, "Failed to finish task timer");
  return ok(c, { session: data });
});

app.post("/timers/finish-paused", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const taskId = typeof body?.task_id === "string" ? body.task_id : "";
  if (!taskId) return fail(c, 400, "Task ID is required", "INVALID_INPUT");

  const { data, error } = await db.rpc("finish_paused_task_timer", { p_task_id: taskId });
  if (error) return handleDbError(c, error, "Failed to finish paused task");
  return ok(c, { finished: Boolean(data) });
});

app.post("/timers/:id/mark-logged", async (c) => {
  const db = c.get("db");
  const sessionId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const dailyLogId = typeof body?.daily_log_id === "string" ? body.daily_log_id : "";
  const loggedHours = Number(body?.logged_hours);
  if (!dailyLogId || !Number.isFinite(loggedHours)) {
    return fail(c, 400, "Invalid timer log linkage payload", "INVALID_INPUT");
  }

  const { data, error } = await db.rpc("mark_task_timer_session_logged", {
    p_session_id: sessionId,
    p_daily_log_id: dailyLogId,
    p_logged_hours: loggedHours,
  });
  if (error) return handleDbError(c, error, "Failed to link timer session");
  return ok(c, { session: data });
});

// ---------------------------------------------------------------------------
// My Logs History & Missing Log Check
// ---------------------------------------------------------------------------

app.get("/mine", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const date = c.req.query("date") || "";
  const projectId = c.req.query("projectId") || "all";
  const page = Math.max(0, Number(c.req.query("page") || 0));
  const pageSize = Math.min(Math.max(1, Number(c.req.query("pageSize") || 20)), 100);
  const includeProjects = c.req.query("includeProjects") === "true";

  let listQuery = db
    .from("daily_logs")
    .select("*, projects(name, translations)", { count: "exact" })
    .eq("user_id", auth.userId)
    .eq("status", "submitted")
    .order("log_date", { ascending: false });

  if (date) listQuery = listQuery.eq("log_date", date);
  if (projectId === "__misc__") listQuery = listQuery.is("project_id", null);
  else if (projectId !== "all") listQuery = listQuery.eq("project_id", projectId);

  listQuery = listQuery.range(page * pageSize, (page + 1) * pageSize - 1);

  const [listRes, projectsRes] = await Promise.all([
    listQuery,
    includeProjects
      ? db
          .from("daily_logs")
          .select("project_id, projects(id, name, translations)")
          .eq("user_id", auth.userId)
          .eq("status", "submitted")
          .not("project_id", "is", null)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (listRes.error) return handleDbError(c, listRes.error, "Failed to load logs");

  let projects: any[] | undefined;
  if (includeProjects && projectsRes.data) {
    const seen = new Map<string, any>();
    for (const row of projectsRes.data as any[]) {
      if (row.project_id && row.projects && !seen.has(row.project_id)) {
        seen.set(row.project_id, row.projects);
      }
    }
    projects = Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  return ok(c, {
    logs: listRes.data ?? [],
    totalCount: listRes.count ?? 0,
    ...(projects !== undefined ? { projects } : {}),
  });
});

app.get("/missing-check", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const targetDate = c.req.query("targetDate");
  if (!targetDate) return fail(c, 400, "targetDate is required", "INVALID_INPUT");

  const minD = addDaysToDateStr(targetDate, -1);
  const maxD = addDaysToDateStr(targetDate, 1);

  const [leavesRes, logsRes] = await Promise.all([
    db
      .from("leave_requests")
      .select("id, start_date, end_date, days_count, hours, start_time, end_time, status")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", maxD)
      .gte("end_date", minD),
    db
      .from("daily_logs")
      .select("hours")
      .eq("user_id", auth.userId)
      .eq("log_date", targetDate)
      .eq("status", "submitted"),
  ]);

  if (leavesRes.error) return handleDbError(c, leavesRes.error, "Failed to check leaves");
  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to check logs");

  const totalLogged = (logsRes.data ?? []).reduce((sum, row) => sum + Number(row.hours || 0), 0);

  return ok(c, {
    leaves: leavesRes.data ?? [],
    totalLogged,
  });
});

// ---------------------------------------------------------------------------
// Log Submit Context, Drafts & Bulk Submission
// ---------------------------------------------------------------------------

app.get("/submit-context", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const minDate = c.req.query("minDate");
  const today = c.req.query("today");
  if (!minDate || !today) return fail(c, 400, "minDate and today are required", "INVALID_INPUT");

  const maxLeaveDate = addDaysToDateStr(today, 1);

  const [draftsRes, userRes, leavesRes, totalsRes, membershipsRes] = await Promise.all([
    db
      .from("daily_logs")
      .select("*, projects(name), tasks(title)")
      .eq("user_id", auth.userId)
      .eq("status", "draft")
      .order("created_at", { ascending: true }),
    db.from("users").select("log_edit_days").eq("id", auth.userId).maybeSingle(),
    db
      .from("leave_requests")
      .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .gte("end_date", minDate)
      .lte("start_date", maxLeaveDate),
    db
      .from("daily_logs")
      .select("log_date, hours")
      .eq("user_id", auth.userId)
      .eq("status", "submitted")
      .gte("log_date", minDate),
    db
      .from("project_members")
      .select("project_id, projects(id, name, status)")
      .eq("user_id", auth.userId)
      .is("removed_at", null),
  ]);

  if (draftsRes.error) return handleDbError(c, draftsRes.error, "Failed to load drafts");

  const drafts = (draftsRes.data ?? []) as any[];
  let enrichedDrafts = drafts;
  if (drafts.length > 0) {
    const draftIds = drafts.map((d) => d.id);
    const { data: linkedTimers } = await db
      .from("task_timer_sessions")
      .select("id, daily_log_id, project_id, task_id, accumulated_seconds, logged_hours")
      .eq("user_id", auth.userId)
      .in("daily_log_id", draftIds);
    const timerByDraftId: Record<string, any> = {};
    for (const ts of linkedTimers ?? []) {
      if (ts.daily_log_id) timerByDraftId[ts.daily_log_id] = ts;
    }
    enrichedDrafts = drafts.map((d) => ({
      ...d,
      _timer_session: timerByDraftId[d.id] || null,
    }));
  }

  const logsTotals: Record<string, number> = {};
  for (const row of totalsRes.data ?? []) {
    logsTotals[row.log_date] = (logsTotals[row.log_date] || 0) + Number(row.hours || 0);
  }

  const projects = (membershipsRes.data ?? [])
    .map((m: any) => m.projects)
    .filter((p: any) => p && p.status === "active")
    .sort((a: any, b: any) => a.name.localeCompare(b.name));

  return ok(c, {
    drafts: enrichedDrafts,
    perEmployeeLogEditDays: userRes.data?.log_edit_days ?? null,
    approvedLeaves: leavesRes.data ?? [],
    logsTotals,
    projects,
  });
});

app.get("/submit-date", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const date = c.req.query("date");
  if (!date) return fail(c, 400, "date is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("daily_logs")
    .select("*, projects(name)")
    .eq("user_id", auth.userId)
    .eq("log_date", date)
    .eq("status", "submitted")
    .order("created_at", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load date logs");
  return ok(c, { logs: data ?? [] });
});

app.get("/submit-project-context", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.query("projectId");
  const editingTaskId = c.req.query("editingTaskId") || null;
  if (!projectId) return fail(c, 400, "projectId is required", "INVALID_INPUT");

  const [projRes, roleRes, sprintsRes] = await Promise.all([
    db.from("projects").select("workflow_template_id").eq("id", projectId).maybeSingle(),
    db
      .from("project_members")
      .select("project_role_id")
      .eq("project_id", projectId)
      .eq("user_id", auth.userId)
      .is("removed_at", null)
      .maybeSingle(),
    db.from("sprints").select("id, status").eq("project_id", projectId),
  ]);

  let workflowStatuses: any[] | null = null;
  let transitions: any[] = [];
  if (projRes.data?.workflow_template_id) {
    const [stRes, trRes] = await Promise.all([
      db
        .from("workflow_statuses")
        .select("*")
        .eq("workflow_template_id", projRes.data.workflow_template_id),
      db
        .from("workflow_transitions")
        .select("*")
        .eq("workflow_template_id", projRes.data.workflow_template_id),
    ]);
    workflowStatuses = stRes.data ?? [];
    transitions = trRes.data ?? [];
  }

  const doneStatusIds = (workflowStatuses ?? [])
    .filter((s: any) => s.category === "done")
    .map((s: any) => s.id);
  const inProgressStatusIds = new Set(
    (workflowStatuses ?? [])
      .filter((s: any) => s.category === "in_progress")
      .map((s: any) => s.id)
  );
  const activeSprintIds = new Set(
    (sprintsRes.data ?? []).filter((s: any) => s.status === "active").map((s: any) => s.id)
  );
  const hasActiveSprint = activeSprintIds.size > 0;

  let tasksQuery = db
    .from("tasks")
    .select("id, title, priority, estimated_hours, status, status_id, is_flagged, parent_id, sprint_id")
    .eq("project_id", projectId)
    .eq("assigned_to", auth.userId)
    .order("title");

  if (doneStatusIds.length > 0 && !editingTaskId) {
    tasksQuery = tasksQuery.not("status_id", "in", `(${doneStatusIds.join(",")})`);
  }

  const { data: tasksData, error: tasksErr } = await tasksQuery;
  if (tasksErr) return handleDbError(c, tasksErr, "Failed to load tasks");

  const filteredTasks = (tasksData ?? []).filter((t: any) => {
    const isEditingThisTask = Boolean(editingTaskId && t.id === editingTaskId);
    if (!isEditingThisTask) {
      if (t.status_id && doneStatusIds.includes(t.status_id)) return false;
      if (t.status && ["completed", "done"].includes(String(t.status).toLowerCase())) return false;
    }
    if (hasActiveSprint) {
      const inActiveSprint = t.sprint_id && activeSprintIds.has(t.sprint_id);
      const inProgress =
        (t.status_id && inProgressStatusIds.has(t.status_id)) ||
        String(t.status || "").toLowerCase() === "in_progress";
      return inActiveSprint || inProgress || isEditingThisTask;
    }
    return true;
  });

  let availableTasks: any[] = [];
  if (filteredTasks.length > 0) {
    const parentIds = [
      ...new Set(
        filteredTasks.map((t: any) => t.parent_id).filter((id: string | null): id is string => Boolean(id))
      ),
    ];
    const taskIds = filteredTasks.map((t: any) => t.id);

    const [parentsRes, taskLogsRes] = await Promise.all([
      parentIds.length > 0
        ? db.from("tasks").select("id, title").in("id", parentIds)
        : Promise.resolve({ data: [] as any[] }),
      db.from("daily_logs").select("task_id, hours").in("task_id", taskIds).neq("status", "draft"),
    ]);

    const parentTitleById: Record<string, string> = {};
    for (const p of parentsRes.data ?? []) {
      parentTitleById[p.id] = p.title;
    }
    const loggedMap: Record<string, number> = {};
    for (const l of taskLogsRes.data ?? []) {
      loggedMap[l.task_id] = (loggedMap[l.task_id] || 0) + Number(l.hours || 0);
    }

    availableTasks = filteredTasks.map((t: any) => ({
      ...t,
      parent: t.parent_id && parentTitleById[t.parent_id] ? { title: parentTitleById[t.parent_id] } : null,
      logged_hours: loggedMap[t.id] || 0,
    }));
  }

  return ok(c, {
    workflowStatuses,
    transitions,
    userProjectRoleId: roleRes.data?.project_role_id ?? null,
    availableTasks,
  });
});

app.post("/declared-moves", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const taskIds = Array.isArray(body?.task_ids)
    ? body.task_ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];
  const targetByTask: Record<string, string> =
    body?.target_by_task && typeof body.target_by_task === "object" ? body.target_by_task : {};

  if (taskIds.length === 0) return ok(c, { moves: [] });

  const { data: tasks, error } = await db
    .from("tasks")
    .select("id, title, status_id, projects(workflow_template_id)")
    .in("id", taskIds);
  if (error) return handleDbError(c, error, "Failed to load task moves");

  const templateIds = [
    ...new Set((tasks ?? []).map((t: any) => t.projects?.workflow_template_id).filter(Boolean)),
  ] as string[];
  const { data: statuses } =
    templateIds.length > 0
      ? await db.from("workflow_statuses").select("id, name, color").in("workflow_template_id", templateIds)
      : { data: [] as any[] };

  const moves = (tasks ?? []).map((t: any) => ({
    taskId: t.id,
    title: t.title,
    fromStatusId: t.status_id,
    toStatusId: targetByTask[t.id] || "",
    statuses: statuses ?? [],
  }));

  return ok(c, { moves });
});

app.post("/drafts", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.project_id || !body?.category || !body?.log_date) {
    return fail(c, 400, "Missing required log fields", "INVALID_INPUT");
  }

  const insertRow: Record<string, unknown> = {
    user_id: auth.userId,
    project_id: body.project_id,
    category: body.category,
    hours: Number(body.hours),
    description: body.description ?? "",
    log_date: body.log_date,
    status: "draft",
    is_late: false,
    is_overtime: Boolean(body.is_overtime),
    task_id: body.task_id ?? null,
    hours_status_id: body.hours_status_id ?? null,
    declared_transition_to: body.declared_transition_to ?? null,
    declared_outcome_status_id: body.declared_outcome_status_id ?? null,
  };
  if (body.translations !== undefined) {
    insertRow.translations = body.translations;
  }

  const { data: inserted, error } = await db
    .from("daily_logs")
    .insert(insertRow)
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to add draft log");

  // Atomically link & archive active Task Timer session if provided
  if (typeof body.timer_session_id === "string" && body.timer_session_id && inserted?.id) {
    const { error: timerErr } = await db.rpc("mark_task_timer_session_logged", {
      p_session_id: body.timer_session_id,
      p_daily_log_id: inserted.id,
      p_logged_hours: Number(body.hours),
    });
    if (timerErr) {
      // Roll back the orphaned draft
      await db.from("daily_logs").delete().eq("id", inserted.id).eq("status", "draft");
      return handleDbError(c, timerErr, "Failed to link task timer session");
    }
  }

  return ok(c, { id: inserted.id }, 201);
});

app.patch("/drafts/:id", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail(c, 400, "Invalid payload", "INVALID_INPUT");

  const updateRow: Record<string, unknown> = {};
  const allowedFields = [
    "project_id",
    "category",
    "hours",
    "description",
    "log_date",
    "task_id",
    "hours_status_id",
    "declared_transition_to",
    "declared_outcome_status_id",
    "translations",
  ];
  for (const field of allowedFields) {
    if (field in body) updateRow[field] = body[field];
  }

  const { error } = await db
    .from("daily_logs")
    .update(updateRow)
    .eq("id", id)
    .eq("user_id", auth.userId)
    .eq("status", "draft");
  if (error) return handleDbError(c, error, "Failed to update draft log");

  return ok(c, { id });
});

app.delete("/drafts/:id", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db
    .from("daily_logs")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.userId)
    .eq("status", "draft");
  if (error) return handleDbError(c, error, "Failed to delete draft log");

  return ok(c, { deleted: true });
});

app.post("/drafts/bulk-delete", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];
  if (ids.length === 0) return fail(c, 400, "No draft IDs provided", "INVALID_INPUT");

  const { error } = await db
    .from("daily_logs")
    .delete()
    .in("id", ids)
    .eq("user_id", auth.userId)
    .eq("status", "draft");
  if (error) return handleDbError(c, error, "Failed to delete draft logs");

  return ok(c, { deletedCount: ids.length });
});

app.post("/submit", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  const items = Array.isArray(body?.items) ? body.items : [];
  const submittedAt = typeof body?.submitted_at === "string" ? body.submitted_at : new Date().toISOString();
  const todayStr = typeof body?.today_str === "string" ? body.today_str : "";

  if (items.length === 0) return fail(c, 400, "No logs to submit", "INVALID_INPUT");

  const draftIds = items.map((i: any) => i.id).filter(Boolean);
  const { data: pendingLogs, error: fetchErr } = await db
    .from("daily_logs")
    .select("*")
    .in("id", draftIds)
    .eq("user_id", auth.userId)
    .eq("status", "draft");
  if (fetchErr) return handleDbError(c, fetchErr, "Failed to load drafts for submission");
  if (!pendingLogs || pendingLogs.length === 0) {
    return fail(c, 404, "No pending drafts found to submit", "NOT_FOUND");
  }

  const itemById = new Map<string, any>(items.map((i: any) => [i.id, i]));

  // 1. Auto-create tasks for "Other" project logs if allowed
  const createdOtherTasks: Record<string, { taskId: string; statusId: string | null }> = {};
  const otherProjectLogs = pendingLogs.filter(
    (l: any) => l.project_id && !l.task_id && (l.declared_outcome_status_id || l.declared_transition_to)
  );

  for (const log of otherProjectLogs) {
    const targetStatusId =
      log.declared_outcome_status_id || log.declared_transition_to || log.hours_status_id || null;
    let rpcRes = await db.rpc("create_task_for_other_log", {
      p_project_id: log.project_id,
      p_description: log.description || "",
      p_status_id: targetStatusId,
    });
    if (rpcRes.error && (rpcRes.error.code === "PGRST202" || rpcRes.error.message?.includes("schema cache"))) {
      rpcRes = await db.rpc("create_task_for_other_log", {
        p_project_id: log.project_id,
        p_description: log.description || "",
      });
    }
    if (rpcRes.error) return handleDbError(c, rpcRes.error, "Failed to create task for log");
    const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
    if (row?.task_id) {
      createdOtherTasks[log.id] = { taskId: row.task_id, statusId: row.status_id || null };
    }
  }

  // 2. Snapshot current task statuses
  const touchedTaskIds = [
    ...new Set(pendingLogs.filter((l: any) => l.task_id).map((l: any) => l.task_id)),
  ] as string[];
  const taskStatusMap: Record<string, string | null> = {};
  if (touchedTaskIds.length > 0) {
    const { data: taskStatuses } = await db
      .from("tasks")
      .select("id, status_id")
      .in("id", touchedTaskIds);
    for (const t of taskStatuses ?? []) {
      taskStatusMap[t.id] = t.status_id;
    }
  }

  // 3. Submit each draft log
  for (const log of pendingLogs) {
    const meta = itemById.get(log.id) || {};
    const createdTask = createdOtherTasks[log.id];
    const resolvedTaskId = createdTask ? createdTask.taskId : log.task_id || null;
    const activeStatusId = createdTask
      ? createdTask.statusId
      : log.task_id
        ? taskStatusMap[log.task_id] || null
        : null;
    const transitionTarget = log.declared_transition_to || log.declared_outcome_status_id || null;

    const { error: updErr } = await db
      .from("daily_logs")
      .update({
        status: "submitted",
        is_late: Boolean(meta.is_late),
        is_overtime: Boolean(meta.is_overtime),
        submitted_at: submittedAt,
        task_id: resolvedTaskId,
        status_id: activeStatusId,
        hours_status_id: log.hours_status_id || activeStatusId,
        declared_transition_to: transitionTarget,
      })
      .eq("id", log.id)
      .eq("status", "draft");
    if (updErr) return handleDbError(c, updErr, "Failed to submit daily log");
  }

  // 4. Advance declared task stages via validated RPC
  const outcomeErrors: string[] = [];
  const declaredByTask: Record<string, string> = {};
  for (const log of pendingLogs) {
    if (log.declared_outcome_status_id && log.task_id && !declaredByTask[log.task_id]) {
      declaredByTask[log.task_id] = log.declared_outcome_status_id;
    }
  }
  for (const [taskId, toStatusId] of Object.entries(declaredByTask)) {
    const { error } = await db.rpc("declare_stage_outcome", {
      p_task_id: taskId,
      p_to_status_id: toStatusId,
      p_trigger_source: "admin",
    });
    if (error) outcomeErrors.push(error.message);
  }

  // 5. Auto clock-out if submitting today's logs with an open attendance session
  const hasTodayLogs = Boolean(todayStr) && pendingLogs.some((l: any) => l.log_date === todayStr);
  let clockedOut = false;
  if (hasTodayLogs) {
    const { data: openSession } = await db
      .from("attendance")
      .select("id, date")
      .eq("user_id", auth.userId)
      .is("clock_out", null)
      .not("clock_in", "is", null)
      .order("clock_in", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (openSession && openSession.date === todayStr) {
      const { error: clockOutErr } = await db
        .from("attendance")
        .update({ clock_out: submittedAt })
        .eq("id", openSession.id);
      if (clockOutErr) return handleDbError(c, clockOutErr, "Failed to auto clock-out");

      await db.from("audit_logs").insert({
        actor_id: auth.userId,
        action: "attendance.clocked_out",
        target_entity: "attendance",
        target_id: openSession.id,
        metadata: {
          clock_out: submittedAt,
          date: openSession.date,
          trigger: "log_submission",
        },
      });
      clockedOut = true;
    }
  }

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "log.bulk_submitted",
    target_entity: "daily_logs",
    metadata: { count: pendingLogs.length },
  });

  return ok(c, {
    submittedCount: pendingLogs.length,
    clockedOut,
    outcomeErrors,
  });
});

// ---------------------------------------------------------------------------
// Logs Admin
// ---------------------------------------------------------------------------

app.get(
  "/admin/day",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const date = c.req.query("date");
    if (!date) return fail(c, 400, "date is required", "INVALID_INPUT");

    const [logsRes, employeesRes, projectsRes, attRes, standupsRes, leavesRes] = await Promise.all([
      db
        .from("daily_logs")
        .select(
          "*, users!daily_logs_user_id_fkey(full_name, email, shift_start, shift_end, has_custom_shift, overtime_enabled), projects(name, translations)"
        )
        .eq("log_date", date)
        .eq("status", "submitted")
        .order("submitted_at", { ascending: false }),
      db
        .from("users")
        .select(
          "id, full_name, role, shift_start, shift_end, has_custom_shift, created_at, overtime_enabled, is_oversight, working_days, working_days_of_week"
        )
        .eq("status", "active")
        .neq("role", "admin")
        .order("full_name"),
      db.from("projects").select("id, name, translations").order("name"),
      db.from("attendance").select("user_id, clock_in, clock_out, is_late").eq("date", date),
      db.from("daily_standups").select("*").eq("date", date),
      db
        .from("leave_requests")
        .select("*, leave_types(name)")
        .eq("status", "approved")
        .lte("start_date", date)
        .gte("end_date", date),
    ]);

    if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load admin logs");

    const employees = (employeesRes.data ?? []).filter((u: any) => !CLIENT_ROLES.has(u.role));

    return ok(c, {
      logs: logsRes.data ?? [],
      employees,
      projects: projectsRes.data ?? [],
      attendanceRecords: attRes.data ?? [],
      standupRecords: standupsRes.data ?? [],
      dayLeaves: leavesRes.data ?? [],
    });
  }
);

app.get(
  "/admin/user-projects/:userId",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const userId = c.req.param("userId");

    const { data, error } = await db
      .from("project_members")
      .select("project_id, projects(id, name, status)")
      .eq("user_id", userId)
      .is("removed_at", null);

    if (error) return handleDbError(c, error, "Failed to load user projects");

    const projects = (data ?? [])
      .map((m: any) => m.projects)
      .filter((p: any) => p && p.status === "active")
      .sort((a: any, b: any) => a.name.localeCompare(b.name));

    return ok(c, { projects });
  }
);

app.post(
  "/admin",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const body = await c.req.json().catch(() => null);

    if (!body?.user_id || !body?.project_id || !body?.category || !body?.log_date) {
      return fail(c, 400, "Missing required fields", "INVALID_INPUT");
    }

    let isOvertime = false;
    if (body.overtime_enabled) {
      const { data: existingLogs } = await db
        .from("daily_logs")
        .select("hours")
        .eq("user_id", body.user_id)
        .eq("log_date", body.log_date);
      const existingTotal = (existingLogs ?? []).reduce((sum, l) => sum + Number(l.hours || 0), 0);
      if (existingTotal + Number(body.hours) > 8) {
        isOvertime = true;
      }
    }

    const finalTaskId = body.task_id || null;
    const activeStatusId = body.status_id || null;
    const declaredTarget = body.declared_outcome_status_id || null;

    const { error } = await db.from("daily_logs").insert({
      user_id: body.user_id,
      project_id: body.project_id,
      task_id: finalTaskId,
      status_id: activeStatusId,
      hours_status_id: activeStatusId,
      declared_transition_to: declaredTarget,
      declared_outcome_status_id: declaredTarget,
      category: body.category,
      hours: Number(body.hours),
      description: body.description || "",
      log_date: body.log_date,
      status: "submitted",
      is_late: false,
      is_overtime: isOvertime,
    });
    if (error) return handleDbError(c, error, "Failed to add work log");

    let outcomeError: string | null = null;
    if (declaredTarget && finalTaskId) {
      const res = await db.rpc("declare_stage_outcome", {
        p_task_id: finalTaskId,
        p_to_status_id: declaredTarget,
        p_trigger_source: "admin",
      });
      if (res.error) outcomeError = res.error.message;
    }

    await db.from("audit_logs").insert({
      actor_id: auth.userId,
      action: "log.admin_added",
      target_entity: "daily_logs",
      target_id: body.user_id,
      metadata: {
        log_date: body.log_date,
        hours: Number(body.hours),
        added_for_user: body.user_id,
        task_id: finalTaskId,
        declared_outcome_status_id: declaredTarget,
      },
    });

    return ok(c, { created: true, outcomeError }, 201);
  }
);

app.patch(
  "/admin/:id",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return fail(c, 400, "Invalid update payload", "INVALID_INPUT");

    const allowedFields = [
      "project_id",
      "category",
      "description",
      "admin_comment",
      "translations",
      "admin_flagged",
      "is_locked",
    ];
    const updateRow: Record<string, unknown> = {};
    for (const f of allowedFields) {
      if (f in body) updateRow[f] = body[f];
    }

    const { error } = await db.from("daily_logs").update(updateRow).eq("id", id);
    if (error) return handleDbError(c, error, "Failed to update log");
    return ok(c, { id });
  }
);

app.delete("/admin/:id", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db.from("daily_logs").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete log");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "log.deleted",
    target_entity: "daily_logs",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

app.post("/admin/bulk-delete", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];
  if (ids.length === 0) return fail(c, 400, "No log IDs provided", "INVALID_INPUT");

  const { error } = await db.from("daily_logs").delete().in("id", ids);
  if (error) return handleDbError(c, error, "Failed to delete logs");

  await db.from("audit_logs").insert(
    ids.map((id: string) => ({
      actor_id: auth.userId,
      action: "log.deleted",
      target_entity: "daily_logs",
      target_id: id,
    }))
  );

  return ok(c, { deletedCount: ids.length });
});

app.put("/admin/rules", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const incoming = body?.settings;
  if (!incoming || typeof incoming !== "object") {
    return fail(c, 400, "Invalid rules payload", "INVALID_INPUT");
  }

  const tenantId = auth.tenantId || "00000000-0000-0000-0000-000000000001";
  const rows = Object.entries(incoming as Record<string, unknown>)
    .filter(([k]) => LOG_RULE_KEYS.has(k))
    .map(([key, value]) => ({
      tenant_id: tenantId,
      key,
      value: String(value ?? ""),
      updated_by: auth.userId,
    }));

  if (rows.length === 0) return fail(c, 400, "No valid rule keys provided", "INVALID_INPUT");

  const { error } = await db
    .from("system_settings")
    .upsert(rows, { onConflict: "tenant_id,key" });
  if (error) return handleDbError(c, error, "Failed to save log rules");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "settings.log_rules_updated",
    target_entity: "system_settings",
  });

  return ok(c, { saved: true });
});

// ---------------------------------------------------------------------------
// Team Activity Monitoring
// ---------------------------------------------------------------------------

app.get(
  "/team-activity",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const today = c.req.query("today");
    if (!today) return fail(c, 400, "today parameter is required", "INVALID_INPUT");

    const [usersRes, projectsRes, tasksRes, logsRes, timersRes, attRes] = await Promise.all([
      db
        .from("users")
        .select(
          "id, full_name, department, designation, role, status, reports_to, avatar_url, working_days, working_days_of_week, translations"
        )
        .eq("status", "active")
        .order("full_name", { ascending: true }),
      db
        .from("projects")
        .select("id, name, client_id, status, translations, clients(id, name)")
        .order("name", { ascending: true }),
      db
        .from("tasks")
        .select(
          "id, title, project_id, assigned_to, status_id, estimated_hours, due_date, started_at, created_at, is_flagged, translations, workflow_statuses(id, name, category, color), task_blockers(id, status)"
        ),
      db
        .from("daily_logs")
        .select(
          "id, user_id, project_id, task_id, hours, log_date, status, description, submitted_at, created_at, translations"
        )
        .eq("status", "submitted")
        .order("log_date", { ascending: false }),
      db
        .from("task_timer_sessions")
        .select(
          "id, user_id, project_id, task_id, work_date, status, started_at, last_resumed_at, ended_at, accumulated_seconds, daily_log_id, logged_hours, logged_at, pause_reason"
        )
        .order("started_at", { ascending: false }),
      db
        .from("attendance")
        .select("user_id, clock_in, clock_out, work_mode, is_late")
        .eq("date", today),
    ]);

    if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load team activity");

    return ok(c, {
      users: usersRes.data ?? [],
      projects: projectsRes.data ?? [],
      tasks: tasksRes.data ?? [],
      logs: logsRes.data ?? [],
      timers: timersRes.data ?? [],
      attendance: attRes.data ?? [],
    });
  }
);

Deno.serve(app.fetch);
