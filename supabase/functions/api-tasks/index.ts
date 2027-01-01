import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import { createCallerClient } from "../_shared/db.ts";

const app = createApiApp("api-tasks");

const isPlatformDesignation = (des?: string | null): boolean => {
  if (!des) return false;
  const lower = des.toLowerCase();
  return (
    lower.includes("ssa") ||
    lower.includes("platform master") ||
    lower.includes("super admin")
  );
};

async function recomputeParentEstimatedHours(db: any, parentId: string) {
  const { data: children, error } = await db
    .from("tasks")
    .select("estimated_hours")
    .eq("parent_id", parentId);
  if (error) throw error;
  const sum = (children || []).reduce(
    (acc: number, c: any) => acc + (Number(c.estimated_hours) || 0),
    0
  );
  const { error: updErr } = await db
    .from("tasks")
    .update({ estimated_hours: sum > 0 ? sum : null })
    .eq("id", parentId);
  if (updErr) throw updErr;
}

app.use("*", requireAuth, async (c, next) => {
  const auth = c.get("auth");
  c.set("db", createCallerClient(auth.accessToken));
  await next();
});

// ---------------------------------------------------------------------------
// Task Types
// ---------------------------------------------------------------------------

app.get("/types", async (c) => {
  const db = c.get("db");
  const projectId = c.req.query("projectId") || null;

  let query = db.from("task_types").select("*");
  if (projectId) {
    query = query.or(`project_id.eq.${projectId},project_id.is.null`);
  } else {
    query = query.is("project_id", null);
  }

  const { data, error } = await query;
  if (error) return handleDbError(c, error, "Failed to load task types");

  const taskTypes = (data || []).map((row: any) => ({
    id: row.id,
    project_id: row.project_id,
    name: row.name,
    description: row.description,
    color: row.color || "bg-gray-100 text-gray-800",
    created_at: row.created_at,
  }));

  return ok(c, { taskTypes });
});

app.post("/types", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.name?.trim()) return fail(c, 400, "Task type name is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("task_types")
    .insert({
      project_id: body.project_id || null,
      name: String(body.name).trim(),
      description: body.description || null,
      color: body.color || "bg-gray-100 text-gray-800",
    })
    .select()
    .single();

  if (error) return handleDbError(c, error, `Failed to create task type "${body.name}"`);

  return ok(
    c,
    {
      taskType: {
        id: data.id,
        project_id: data.project_id,
        name: data.name,
        description: data.description,
        color: data.color,
        created_at: data.created_at,
      },
    },
    201
  );
});

// ---------------------------------------------------------------------------
// Employee Project Tasks (for LogSubmit / Task Timer)
// ---------------------------------------------------------------------------

app.get("/employee-project", async (c) => {
  const db = c.get("db");
  const projectId = c.req.query("projectId");
  const employeeId = c.req.query("employeeId");
  if (!projectId) return fail(c, 400, "projectId is required", "INVALID_INPUT");

  const { data: proj, error: projErr } = await db
    .from("projects")
    .select("workflow_template_id")
    .eq("id", projectId)
    .maybeSingle();
  if (projErr) return handleDbError(c, projErr, "Failed to load project workflow");

  let workflowStatuses: any[] = [];
  let workflowTransitions: any[] = [];

  if (proj?.workflow_template_id) {
    const [statusesRes, transitionsRes] = await Promise.all([
      db
        .from("workflow_statuses")
        .select("*")
        .eq("workflow_template_id", proj.workflow_template_id),
      db
        .from("workflow_transitions")
        .select("*")
        .eq("workflow_template_id", proj.workflow_template_id),
    ]);
    workflowStatuses = statusesRes.data || [];
    workflowTransitions = transitionsRes.data || [];
  }

  if (!employeeId) {
    return ok(c, { workflowStatuses, workflowTransitions, tasks: [] });
  }

  const doneStatusIds = workflowStatuses
    .filter((s: any) => s.category === "done")
    .map((s: any) => s.id);

  let taskQuery = db
    .from("tasks")
    .select("id, title, priority, estimated_hours, status, status_id, is_flagged, parent_id, sprint_id")
    .eq("project_id", projectId)
    .eq("assigned_to", employeeId)
    .order("title");

  if (doneStatusIds.length > 0) {
    taskQuery = taskQuery.not("status_id", "in", `(${doneStatusIds.join(",")})`);
  }

  const { data: tasks, error: tasksErr } = await taskQuery;
  if (tasksErr) return handleDbError(c, tasksErr, "Failed to load employee tasks");

  const taskRows = tasks || [];
  const parentIds = Array.from(new Set(taskRows.map((t: any) => t.parent_id).filter(Boolean))) as string[];
  const taskIds = taskRows.map((t: any) => t.id);

  const [parentsRes, logsRes] = await Promise.all([
    parentIds.length > 0
      ? db.from("tasks").select("id, title").in("id", parentIds)
      : Promise.resolve({ data: [] }),
    taskIds.length > 0
      ? db.from("daily_logs").select("task_id, hours").in("task_id", taskIds)
      : Promise.resolve({ data: [] }),
  ]);

  const parentTitleMap: Record<string, string> = Object.fromEntries(
    (parentsRes.data || []).map((p: any) => [p.id, p.title])
  );
  const loggedByTask: Record<string, number> = {};
  (logsRes.data || []).forEach((l: any) => {
    if (l.task_id) {
      loggedByTask[l.task_id] = (loggedByTask[l.task_id] || 0) + Number(l.hours || 0);
    }
  });

  const enriched = taskRows.map((t: any) => {
    const logged = loggedByTask[t.id] || 0;
    const remaining =
      t.estimated_hours != null
        ? Math.max(0, Math.round((Number(t.estimated_hours) - logged) * 100) / 100)
        : null;
    return {
      ...t,
      parent: t.parent_id && parentTitleMap[t.parent_id] ? { title: parentTitleMap[t.parent_id] } : null,
      remaining_hours: remaining,
    };
  });

  return ok(c, {
    workflowStatuses,
    workflowTransitions,
    tasks: enriched,
  });
});

// ---------------------------------------------------------------------------
// Admin Assignees (Active employees + active project memberships map)
// ---------------------------------------------------------------------------

app.get("/admin-assignees", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");

  const [usersRes, membershipsRes] = await Promise.all([
    db
      .from("users")
      .select("id, full_name, designation")
      .eq("status", "active")
      .neq("role", "admin")
      .order("full_name"),
    db
      .from("project_members")
      .select("user_id, projects(name)")
      .is("removed_at", null),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load employees");
  if (membershipsRes.error) {
    return handleDbError(c, membershipsRes.error, "Failed to load employee projects");
  }

  const allEmployees = (usersRes.data || []).filter(
    (u: any) => !isPlatformDesignation(u.designation)
  );
  const employeeProjects: Record<string, string[]> = {};
  (membershipsRes.data || []).forEach((m: any) => {
    if (!m.user_id) return;
    if (!employeeProjects[m.user_id]) employeeProjects[m.user_id] = [];
    if (m.projects?.name) employeeProjects[m.user_id].push(m.projects.name);
  });

  return ok(c, { allEmployees, employeeProjects });
});

// ---------------------------------------------------------------------------
// Bulk & Parent/Subtask Creation and Bulk Delete
// ---------------------------------------------------------------------------

app.post("/parent-with-subtasks", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const projectId = body?.project_id;
  const subtasks = Array.isArray(body?.subtasks) ? body.subtasks : [];
  if (!projectId || subtasks.length === 0) {
    return fail(c, 400, "project_id and at least one subtask are required", "INVALID_INPUT");
  }

  let parentId: string | null = body?.existing_parent_id || null;
  let parentClientVisible = body?.default_client_visible !== false;

  if (!parentId) {
    const p = body?.parent;
    if (!p?.title?.trim()) {
      return fail(c, 400, "Parent task title is required", "INVALID_INPUT");
    }
    const { data: parent, error: parentErr } = await db
      .from("tasks")
      .insert({
        project_id: projectId,
        title: String(p.title).trim(),
        description: p.description ?? null,
        priority: p.priority || "medium",
        estimated_hours: p.estimated_hours ?? null,
        due_date: p.due_date || null,
        client_visible: p.client_visible !== false,
        assigned_to: null,
        sprint_id: null,
        status_id: p.status_id || null,
        created_by: p.created_by || auth.userId,
        parent_id: null,
        require_subtasks_done: !!p.require_subtasks_done,
        translations: p.translations ?? {},
      })
      .select("id, client_visible")
      .single();

    if (parentErr) return handleDbError(c, parentErr, "Failed to create parent task");
    parentId = parent.id;
    parentClientVisible = parent.client_visible !== false;
  }

  const inserts = subtasks.map((r: any) => ({
    project_id: projectId,
    parent_id: parentId!,
    title: r.title,
    description: r.description ?? null,
    priority: r.priority || "medium",
    estimated_hours: r.estimated_hours ?? null,
    due_date: r.due_date || null,
    client_visible:
      typeof r.client_visible === "boolean" ? r.client_visible : parentClientVisible,
    assigned_to: r.assigned_to || null,
    sprint_id: null,
    status_id: r.status_id || null,
    created_by: r.created_by || auth.userId,
    require_subtasks_done: false,
  }));

  const { error: subErr } = await db.from("tasks").insert(inserts);
  if (subErr) return handleDbError(c, subErr, "Failed to create subtasks");

  try {
    await recomputeParentEstimatedHours(db, parentId!);
  } catch (recompErr) {
    return handleDbError(c, recompErr, "Subtasks added but failed to update parent estimate");
  }

  return ok(c, { parentId, insertedCount: inserts.length }, 201);
});

app.post("/bulk", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const rawTasks = Array.isArray(body?.tasks) ? body.tasks : [];
  if (rawTasks.length === 0) {
    return fail(c, 400, "No tasks provided", "INVALID_INPUT");
  }

  const inserts = rawTasks.map((t: any) => ({
    ...t,
    created_by: t.created_by || auth.userId,
  }));

  const { error } = await db.from("tasks").insert(inserts);
  if (error) return handleDbError(c, error, "Failed to bulk create tasks");
  return ok(c, { insertedCount: inserts.length }, 201);
});

app.post("/bulk-delete", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids: string[] = Array.isArray(body?.ids)
    ? body.ids.filter((x: unknown): x is string => typeof x === "string" && x.length > 0)
    : [];
  if (ids.length === 0) return fail(c, 400, "No task IDs provided", "INVALID_INPUT");

  const { error } = await db.from("tasks").delete().in("id", ids);
  if (error) return handleDbError(c, error, "Failed to delete tasks");
  return ok(c, { deletedCount: ids.length });
});

// ---------------------------------------------------------------------------
// Blocker Resolution, Dependency Deletion, Sprint & Automation Rule Mutations
// ---------------------------------------------------------------------------

app.post("/blockers/:blockerId/resolve", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const blockerId = c.req.param("blockerId");

  const { data: linkedItems } = await db
    .from("client_action_items")
    .select("assigned_to, requested_by")
    .eq("blocker_id", blockerId);

  const { error: rpcErr } = await db.rpc("resolve_blocker_cascade", {
    p_blocker_id: blockerId,
    p_resolved_by: auth.userId,
  });

  if (rpcErr) {
    const { error: updErr } = await db
      .from("task_blockers")
      .update({
        status: "resolved",
        resolved_at: new Date().toISOString(),
        resolved_by: auth.userId,
      })
      .eq("id", blockerId);
    if (updErr) return handleDbError(c, updErr, "Failed to resolve blocker");
  }

  const linkedUsers = (linkedItems || []).flatMap((item: any) =>
    [item.assigned_to, item.requested_by].filter(Boolean)
  );

  return ok(c, { resolved: true, linkedUsers });
});

app.delete("/dependencies/:depId", async (c) => {
  const db = c.get("db");
  const depId = c.req.param("depId");

  const { error } = await db.from("task_dependencies").delete().eq("id", depId);
  if (error) return handleDbError(c, error, "Failed to delete dependency");
  return ok(c, { deleted: true });
});

app.patch("/sprints/:sprintId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const sprintId = c.req.param("sprintId");
  const body = await c.req.json().catch(() => null);
  if (!body) return fail(c, 400, "Invalid request body", "INVALID_INPUT");

  const updates: Record<string, unknown> = {};
  if ("name" in body) updates.name = String(body.name || "").trim();
  if ("start_date" in body) updates.start_date = body.start_date;
  if ("end_date" in body) updates.end_date = body.end_date;
  if ("phase_id" in body) updates.phase_id = body.phase_id || null;
  if ("status" in body && body.status) updates.status = body.status;
  if ("translations" in body) updates.translations = body.translations;

  const { error } = await db.from("sprints").update(updates).eq("id", sprintId);
  if (error) return handleDbError(c, error, "Failed to update sprint");

  const unassignIds: string[] = Array.isArray(body.unassign_task_ids)
    ? body.unassign_task_ids
    : [];
  const assignIds: string[] = Array.isArray(body.assign_task_ids)
    ? body.assign_task_ids
    : [];

  if (unassignIds.length > 0) {
    const { error: unassignErr } = await db
      .from("tasks")
      .update({ sprint_id: null })
      .in("id", unassignIds);
    if (unassignErr) return handleDbError(c, unassignErr, "Failed to unassign sprint tasks");
  }

  if (assignIds.length > 0) {
    const { error: assignErr } = await db
      .from("tasks")
      .update({ sprint_id: sprintId })
      .in("id", assignIds);
    if (assignErr) return handleDbError(c, assignErr, "Failed to assign sprint tasks");
  }

  return ok(c, { id: sprintId });
});

app.patch("/automation-rules/:ruleId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const ruleId = c.req.param("ruleId");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid request body", "INVALID_INPUT");
  }

  const { error } = await db.from("automation_rules").update(body).eq("id", ruleId);
  if (error) return handleDbError(c, error, "Failed to update automation rule");
  return ok(c, { id: ruleId });
});

app.delete("/automation-rules/:ruleId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const ruleId = c.req.param("ruleId");

  const { error } = await db.from("automation_rules").delete().eq("id", ruleId);
  if (error) return handleDbError(c, error, "Failed to delete automation rule");
  return ok(c, { deleted: true });
});

// ---------------------------------------------------------------------------
// Project-Scoped Reads & Auxiliary Mutations (ProjectDetail Hub)
// ---------------------------------------------------------------------------

app.get("/projects/:projectId/detail", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("projects")
    .select("*, clients(id, name)")
    .eq("id", projectId)
    .single();
  if (error) return handleDbError(c, error, "Failed to load project");
  return ok(c, { project: data });
});

app.post("/projects/:projectId/status", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.status) return fail(c, 400, "status is required", "INVALID_INPUT");

  const { error } = await db
    .from("projects")
    .update({ status: body.status, status_note: body.status_note || null })
    .eq("id", projectId);
  if (error) return handleDbError(c, error, "Failed to update project status");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "project.status_changed",
    target_entity: "projects",
    target_id: projectId,
    metadata: { new_status: body.status },
  });

  return ok(c, { updated: true });
});

app.get("/projects/:projectId/members", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const [membersRes, logsRes, myRoleRes] = await Promise.all([
    db.rpc("get_project_members", { p_project_id: projectId }),
    db
      .from("daily_logs")
      .select("user_id, hours")
      .eq("project_id", projectId)
      .in("status", ["submitted", "approved"]),
    db
      .from("project_members")
      .select("project_role_id")
      .eq("project_id", projectId)
      .eq("user_id", auth.userId)
      .is("removed_at", null)
      .maybeSingle(),
  ]);

  if (membersRes.error) return handleDbError(c, membersRes.error, "Failed to load project members");

  const hoursByUser: Record<string, number> = {};
  (logsRes.data || []).forEach((l: any) => {
    hoursByUser[l.user_id] = (hoursByUser[l.user_id] || 0) + Number(l.hours || 0);
  });

  const members = (membersRes.data || []).map((m: any) => ({
    id: m.id,
    project_id: m.project_id,
    user_id: m.user_id,
    project_role_id: m.project_role_id,
    allocation_percentage: m.allocation_percentage,
    assigned_at: m.assigned_at,
    removed_at: m.removed_at,
    notified: m.notified,
    users: m.user_id
      ? {
          id: m.user_id,
          full_name: m.full_name,
          designation: m.designation,
          avatar_url: m.avatar_url,
          role: m.user_role,
        }
      : null,
    project_roles: m.project_role_name ? { name: m.project_role_name } : null,
    _hoursSpent: hoursByUser[m.user_id] || 0,
  }));

  return ok(c, {
    members,
    currentUserProjectRoleId: myRoleRes.data?.project_role_id ?? null,
  });
});

app.get("/projects/:projectId/logs", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("daily_logs")
    .select("*, users:users!daily_logs_user_id_fkey(full_name), tasks(title)")
    .eq("project_id", projectId)
    .in("status", ["submitted", "approved"])
    .is("voided_at", null)
    .or("approval_status.is.null,approval_status.neq.REJECTED")
    .order("log_date", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load project logs");
  return ok(c, { logs: data || [] });
});

app.get("/projects/:projectId/tasks", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data: rawTasks, error } = await db
    .from("tasks")
    .select("*, users:assigned_to(full_name), blockers:task_blockers(id, status)")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load project tasks");

  const tasks = (rawTasks || []).map((t: any) => {
    const hasOpenBlocker = (t.blockers || []).some((b: any) => b.status === "open");
    return {
      ...t,
      is_flagged: t.is_flagged || hasOpenBlocker,
    };
  });

  const taskIds = tasks.map((t: any) => t.id);
  let scheduleSnapshots: Array<{ task_id: string; is_critical: boolean }> = [];
  if (taskIds.length > 0) {
    const { data: snaps } = await db
      .from("task_schedule_snapshots")
      .select("task_id, is_critical")
      .in("task_id", taskIds)
      .order("snapshot_date", { ascending: false });
    scheduleSnapshots = snaps || [];
  }

  return ok(c, { tasks, scheduleSnapshots });
});

app.get("/projects/:projectId/phases", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("project_phases")
    .select("*")
    .eq("project_id", projectId)
    .order("sort_order", { ascending: true });
  if (error) return handleDbError(c, error, "Failed to load phases");
  return ok(c, { phases: data || [] });
});

app.post("/projects/:projectId/phases", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.title?.trim()) return fail(c, 400, "Phase title is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("project_phases")
    .insert({
      project_id: projectId,
      title: String(body.title).trim(),
      due_date: body.due_date || null,
      translations: body.translations ?? {},
    })
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to create phase");
  return ok(c, { id: data.id }, 201);
});

app.get("/projects/:projectId/sprints", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("sprints")
    .select("*")
    .eq("project_id", projectId)
    .order("start_date", { ascending: false });
  if (error) return handleDbError(c, error, "Failed to load sprints");
  return ok(c, { sprints: data || [] });
});

app.post("/projects/:projectId/sprints", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.name?.trim() || !body?.start_date || !body?.end_date) {
    return fail(c, 400, "Sprint name, start_date, and end_date are required", "INVALID_INPUT");
  }

  const { data: newSprint, error } = await db
    .from("sprints")
    .insert({
      project_id: projectId,
      phase_id: body.phase_id || null,
      name: String(body.name).trim(),
      start_date: body.start_date,
      end_date: body.end_date,
      translations: body.translations ?? {},
    })
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to create sprint");

  const taskIds: string[] = Array.isArray(body.task_ids) ? body.task_ids : [];
  if (taskIds.length > 0 && newSprint?.id) {
    await db.from("tasks").update({ sprint_id: newSprint.id }).in("id", taskIds);
  }

  return ok(c, { id: newSprint.id }, 201);
});

app.get("/projects/:projectId/workflow", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data: proj, error: projErr } = await db
    .from("projects")
    .select("workflow_template_id")
    .eq("id", projectId)
    .maybeSingle();
  if (projErr) return handleDbError(c, projErr, "Failed to load project workflow");

  if (!proj?.workflow_template_id) {
    return ok(c, {
      workflowTemplate: null,
      workflowStatuses: [],
      workflowTransitions: [],
    });
  }

  const templateId = proj.workflow_template_id;
  const [tplRes, statusesRes, transitionsRes] = await Promise.all([
    db.from("workflow_templates").select("id, name").eq("id", templateId).maybeSingle(),
    db
      .from("workflow_statuses")
      .select("*")
      .eq("workflow_template_id", templateId)
      .order("sort_order", { ascending: true }),
    db.from("workflow_transitions").select("*").eq("workflow_template_id", templateId),
  ]);

  return ok(c, {
    workflowTemplate: tplRes.data ?? null,
    workflowStatuses: statusesRes.data || [],
    workflowTransitions: transitionsRes.data || [],
  });
});

app.get("/projects/:projectId/health", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("project_health_snapshots")
    .select("*")
    .eq("project_id", projectId)
    .order("snapshot_date", { ascending: true });
  if (error) return handleDbError(c, error, "Failed to load project health");

  const trend = data || [];
  const latestHealth = trend.length > 0 ? trend[trend.length - 1] : null;
  return ok(c, { latestHealth, healthTrend: trend });
});

app.get("/projects/:projectId/settings", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("project_settings")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) return handleDbError(c, error, "Failed to load project settings");
  return ok(c, { settings: data ?? null });
});

app.patch("/projects/:projectId/settings", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid settings payload", "INVALID_INPUT");
  }

  const { error } = await db
    .from("project_settings")
    .update(body)
    .eq("project_id", projectId);
  if (error) return handleDbError(c, error, "Failed to save project settings");
  return ok(c, { saved: true });
});

app.get("/projects/:projectId/status-updates", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("project_status_updates")
    .select("*, author:users!project_status_updates_author_id_fkey(full_name)")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) return handleDbError(c, error, "Failed to load status updates");
  return ok(c, { statusUpdates: data || [] });
});

app.post("/projects/:projectId/status-updates", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.summary?.trim()) return fail(c, 400, "Summary is required", "INVALID_INPUT");

  const { error } = await db.from("project_status_updates").insert({
    project_id: projectId,
    author_id: auth.userId,
    author_type: "human",
    summary: String(body.summary).trim(),
    translations: body.translations ?? {},
    visible_to_client: !!body.visible_to_client,
  });
  if (error) return handleDbError(c, error, "Failed to post status update");
  return ok(c, { created: true }, 201);
});

app.get("/projects/:projectId/blockers", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("task_blockers")
    .select(
      "*, raiser:users!task_blockers_raised_by_fkey(full_name), linked_action_items:client_action_items(id, title, status)"
    )
    .eq("project_id", projectId)
    .order("raised_at", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load project blockers");

  const projectBlockers = data || [];
  const eligibleBlockers = projectBlockers
    .filter((b: any) => b.status === "open" && b.client_visible)
    .map((b: any) => ({ id: b.id, description: b.description }));

  return ok(c, { projectBlockers, eligibleBlockers });
});

app.get("/projects/:projectId/automations", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data: rules, error } = await db
    .from("automation_rules")
    .select("*")
    .eq("project_id", projectId)
    .order("priority", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load automation rules");

  const automationRules = rules || [];
  let automationRuleRuns: any[] = [];
  const isAdmin = ["admin", "project_manager"].includes(auth.role);
  if (isAdmin && automationRules.length > 0) {
    const ruleIds = automationRules.map((r: any) => r.id);
    const { data: runs } = await db
      .from("automation_rule_runs")
      .select("id, result, triggered_at, error_message, automation_rule_id, automation_rules(name)")
      .in("automation_rule_id", ruleIds)
      .order("triggered_at", { ascending: false })
      .limit(100);
    automationRuleRuns = runs || [];
  }

  return ok(c, { automationRules, automationRuleRuns });
});

app.post(
  "/projects/:projectId/automation-rules",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const projectId = c.req.param("projectId");
    const body = await c.req.json().catch(() => null);
    if (!body?.name?.trim() || !body?.description?.trim()) {
      return fail(c, 400, "Rule name and description are required", "INVALID_INPUT");
    }

    const { error } = await db.from("automation_rules").insert({
      ...body,
      name: String(body.name).trim(),
      description: String(body.description).trim(),
      project_id: projectId,
      created_by: auth.userId,
    });
    if (error) return handleDbError(c, error, "Failed to create automation rule");
    return ok(c, { created: true }, 201);
  }
);

// ---------------------------------------------------------------------------
// Single Task & Task Sub-Resources (Comments, Blockers, Deps, History, Collab)
// ---------------------------------------------------------------------------

app.get("/:taskId", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db.from("tasks").select("*").eq("id", taskId).single();
  if (error) return handleDbError(c, error, "Failed to load task");
  return ok(c, { task: data });
});

app.patch("/:taskId", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid update payload", "INVALID_INPUT");
  }

  const { recompute_parent_id, ...updates } = body as Record<string, any>;

  const { error } = await db.from("tasks").update(updates).eq("id", taskId);
  if (error) return handleDbError(c, error, "Failed to update task");

  if (recompute_parent_id) {
    try {
      await recomputeParentEstimatedHours(db, String(recompute_parent_id));
    } catch (recompErr) {
      return handleDbError(c, recompErr, "Task updated but failed to update parent estimate");
    }
  }

  return ok(c, { id: taskId });
});

app.post("/:taskId/complete", async (c) => {
  const db = c.get("db");
  const { data, error } = await db.rpc("complete_project_task", {
    p_task_id: c.req.param("taskId"),
    p_idempotency_key: c.req.header("Idempotency-Key")?.slice(0, 200) || null,
  });
  if (error) return handleDbError(c, error, "Failed to complete task");
  return ok(c, data);
});

app.delete("/:taskId", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data: delTask, error: readErr } = await db
    .from("tasks")
    .select("status_id, title, parent_id, assigned_to")
    .eq("id", taskId)
    .maybeSingle();
  if (readErr) return handleDbError(c, readErr, "Failed to read task before delete");

  const { error } = await db.from("tasks").delete().eq("id", taskId);
  if (error) return handleDbError(c, error, "Failed to delete task");

  if (delTask?.parent_id) {
    try {
      await recomputeParentEstimatedHours(db, delTask.parent_id);
    } catch {
      // Non-fatal: task is already deleted
    }
  }

  return ok(c, { deleted: true, deletedTask: delTask ?? null });
});

app.get("/:taskId/comments", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db
    .from("task_comments")
    .select("*, author:users!task_comments_author_id_fkey(full_name)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });
  if (error) return handleDbError(c, error, "Failed to load task comments");
  return ok(c, { comments: data || [] });
});

app.post("/:taskId/comments", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  if (!body?.body) return fail(c, 400, "Comment body is required", "INVALID_INPUT");

  const { error } = await db.from("task_comments").insert({
    task_id: taskId,
    author_id: body.author_id || auth.userId,
    author_type: body.author_type || "human",
    body: body.body,
    translations: body.translations ?? {},
  });
  if (error) return handleDbError(c, error, "Failed to add comment");
  return ok(c, { created: true }, 201);
});

app.get("/:taskId/blockers", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db
    .from("task_blockers")
    .select(
      "*, raiser:users!task_blockers_raised_by_fkey(full_name), resolver:users!task_blockers_resolved_by_fkey(full_name)"
    )
    .eq("task_id", taskId)
    .order("raised_at", { ascending: false });
  if (error) return handleDbError(c, error, "Failed to load task blockers");
  return ok(c, { blockers: data || [] });
});

app.get("/:taskId/open-blockers", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const [taskRes, blockersRes] = await Promise.all([
    db.from("tasks").select("is_flagged, title, translations").eq("id", taskId).maybeSingle(),
    db
      .from("task_blockers")
      .select("id, description, translations, created_at, raised_by, status, client_visible")
      .eq("task_id", taskId)
      .eq("status", "open"),
  ]);

  if (taskRes.error) return handleDbError(c, taskRes.error, "Failed to check task status");
  if (blockersRes.error) return handleDbError(c, blockersRes.error, "Failed to check blockers");

  const openBlockers = blockersRes.data || [];
  const raiserIds = Array.from(
    new Set(openBlockers.map((b: any) => b.raised_by).filter(Boolean))
  ) as string[];
  const userNameMap: Record<string, string> = {};
  if (raiserIds.length > 0) {
    const { data: usersData } = await db
      .from("users")
      .select("id, full_name")
      .in("id", raiserIds);
    (usersData || []).forEach((u: any) => {
      userNameMap[u.id] = u.full_name;
    });
  }

  return ok(c, {
    task: taskRes.data ?? null,
    isFlagged: taskRes.data?.is_flagged === true,
    openBlockers: openBlockers.map((b: any) => ({
      ...b,
      raised_by_name: userNameMap[b.raised_by] || null,
    })),
  });
});

app.post("/:taskId/blockers", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  if (!body?.project_id || !body?.description?.trim()) {
    return fail(c, 400, "project_id and description are required", "INVALID_INPUT");
  }

  const { data: blocker, error } = await db
    .from("task_blockers")
    .insert({
      project_id: body.project_id,
      task_id: taskId,
      description: String(body.description).trim(),
      raised_by: auth.userId,
      client_visible: body.client_visible !== false,
      translations: body.translations ?? {},
    })
    .select("*, raiser:users!task_blockers_raised_by_fkey(full_name)")
    .single();

  if (error || !blocker) {
    return handleDbError(c, error, "Failed to report blocker");
  }

  let actionItemError: string | null = null;
  if (body.action_item && body.action_item.assigned_to) {
    const ai = body.action_item;
    const { error: aiErr } = await db.from("client_action_items").insert({
      project_id: body.project_id,
      title: ai.title,
      description: ai.description,
      status: "pending",
      priority: "medium",
      requested_by: auth.userId,
      assigned_to: ai.assigned_to,
      blocker_id: blocker.id,
      visible_to_client: body.client_visible !== false,
      due_date: ai.due_date || null,
      translations: ai.translations ?? {},
    });
    if (aiErr) actionItemError = aiErr.message;
  }

  return ok(c, { blocker, actionItemError }, 201);
});

app.get("/:taskId/dependencies", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db
    .from("task_dependencies")
    .select(
      "*, depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, translations, status_id, completed_at)"
    )
    .eq("task_id", taskId);
  if (error) return handleDbError(c, error, "Failed to load task dependencies");
  return ok(c, { dependencies: data || [] });
});

app.post("/:taskId/dependencies", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  if (!body?.depends_on_task_id) {
    return fail(c, 400, "depends_on_task_id is required", "INVALID_INPUT");
  }

  const { data: inserted, error } = await db
    .from("task_dependencies")
    .insert({
      task_id: taskId,
      depends_on_task_id: body.depends_on_task_id,
      dependency_type: body.dependency_type || "finish_to_start",
      created_by: auth.userId,
    })
    .select("*, depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, translations)")
    .single();
  if (error || !inserted) return handleDbError(c, error, "Failed to add dependency");
  return ok(c, { dependency: inserted }, 201);
});

app.get("/:taskId/history", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const createdBy = c.req.query("createdBy") || null;

  const [historyRes, creatorRes] = await Promise.all([
    db
      .from("task_status_history")
      .select(
        "id, from_status_id, to_status_id, changed_at, changed_by_type, users:users!task_status_history_changed_by_fkey(full_name)"
      )
      .eq("task_id", taskId)
      .order("changed_at", { ascending: false }),
    createdBy
      ? db.from("users").select("full_name").eq("id", createdBy).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (historyRes.error) return handleDbError(c, historyRes.error, "Failed to load task history");

  return ok(c, {
    history: historyRes.data || [],
    creatorName: (creatorRes.data as any)?.full_name ?? null,
  });
});

app.get("/:taskId/collaborators", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db
    .from("task_collaborators")
    .select(
      "id, task_id, user_id, added_at, user:users!task_collaborators_user_id_fkey(id, full_name, email, avatar_url)"
    )
    .eq("task_id", taskId);
  if (error) return handleDbError(c, error, "Failed to load task collaborators");
  return ok(c, { collaborators: data || [] });
});

app.post("/:taskId/collaborators", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  if (!body?.user_id) return fail(c, 400, "user_id is required", "INVALID_INPUT");

  const { error } = await db.from("task_collaborators").insert({
    task_id: taskId,
    user_id: body.user_id,
  });

  if (error) {
    if (error.code === "23505") {
      return ok(c, { added: false, duplicate: true });
    }
    return handleDbError(c, error, "Failed to add collaborator");
  }

  return ok(c, { added: true, duplicate: false }, 201);
});

app.delete("/:taskId/collaborators/:userId", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const userId = c.req.param("userId");

  const { error } = await db
    .from("task_collaborators")
    .delete()
    .eq("task_id", taskId)
    .eq("user_id", userId);
  if (error) return handleDbError(c, error, "Failed to remove collaborator");
  return ok(c, { removed: true });
});

Deno.serve(app.fetch);
