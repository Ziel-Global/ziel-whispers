import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-projects");

app.use("*", requireAuth);

function toSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

function resolveNestedPermission(permissions: Record<string, any>, keyPath: string): boolean {
  const parts = keyPath.split(".");
  let current: any = permissions;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") {
      return false;
    }
    current = current[part];
  }
  return Boolean(current);
}

// ---------------------------------------------------------------------------
// Projects Overview, Options, Slug Resolution & CRUD
// ---------------------------------------------------------------------------

app.get("/overview", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const isAdmin = auth.role === "admin" || auth.role === "project_manager";

  const [projectsRes, clientsRes, templatesRes, membershipsRes, membersRes, logsRes] =
    await Promise.all([
      db.from("projects").select("*, clients(name, translations)").order("name", { ascending: true }),
      isAdmin
        ? db.from("clients").select("id, name, translations").eq("status", "active").order("name")
        : Promise.resolve({ data: [], error: null }),
      isAdmin
        ? db.from("workflow_templates").select("id, name, translations").order("name")
        : Promise.resolve({ data: [], error: null }),
      !isAdmin
        ? db
            .from("project_members")
            .select("project_id, project_role_id, project_roles(name)")
            .eq("user_id", auth.userId)
            .is("removed_at", null)
        : Promise.resolve({ data: [], error: null }),
      db.from("project_members").select("project_id").is("removed_at", null),
      isAdmin
        ? db.from("daily_logs").select("project_id, hours").in("status", ["submitted", "approved"])
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load projects");

  const projects = projectsRes.data ?? [];
  const teamSize: Record<string, number> = {};
  for (const m of membersRes.data ?? []) {
    if (m.project_id) teamSize[m.project_id] = (teamSize[m.project_id] || 0) + 1;
  }

  const totalHours: Record<string, number> = {};
  for (const l of logsRes.data ?? []) {
    if (l.project_id) totalHours[l.project_id] = (totalHours[l.project_id] || 0) + Number(l.hours || 0);
  }

  let taskProgress: Record<string, number> = {};
  if (!isAdmin && projects.length > 0) {
    const projectIds = projects.map((p: any) => p.id);
    const [tasksRes, statusesRes] = await Promise.all([
      db.from("tasks").select("id, project_id, status_id, completed_at").in("project_id", projectIds),
      db.from("workflow_statuses").select("id, category"),
    ]);
    const doneIds = new Set(
      (statusesRes.data ?? []).filter((s: any) => s.category === "done").map((s: any) => s.id)
    );
    const byProject: Record<string, { total: number; done: number }> = {};
    for (const id of projectIds) byProject[id] = { total: 0, done: 0 };
    for (const t of tasksRes.data ?? []) {
      if (!t.project_id || !byProject[t.project_id]) continue;
      byProject[t.project_id].total += 1;
      if ((t.status_id && doneIds.has(t.status_id)) || t.completed_at) {
        byProject[t.project_id].done += 1;
      }
    }
    taskProgress = Object.fromEntries(
      Object.entries(byProject).map(([id, { total, done }]) => [
        id,
        total === 0 ? 0 : Math.round((done / total) * 100),
      ])
    );
  }

  return ok(c, {
    projects,
    clients: clientsRes.data ?? [],
    templates: templatesRes.data ?? [],
    myMemberships: membershipsRes.data ?? [],
    projectStats: { teamSize, totalHours },
    taskProgress,
  });
});

app.get("/create-options", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const [clientsRes, templatesRes] = await Promise.all([
    db.from("clients").select("id, name, translations").eq("status", "active").order("name"),
    db.from("workflow_templates").select("id, name, translations").order("name"),
  ]);
  if (clientsRes.error) return handleDbError(c, clientsRes.error, "Failed to load clients");
  if (templatesRes.error) return handleDbError(c, templatesRes.error, "Failed to load templates");
  return ok(c, {
    clients: clientsRes.data ?? [],
    templates: templatesRes.data ?? [],
  });
});

app.get("/resolve-slug/:slug", async (c) => {
  const db = c.get("db");
  const slug = c.req.param("slug");
  const { data, error } = await db.from("projects").select("id, name");
  if (error) return handleDbError(c, error, "Failed to resolve project");
  const match = (data ?? []).find((p: any) => toSlug(p.name) === slug);
  return ok(c, { project: match ?? null });
});

app.post("/", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return fail(c, 400, "Project name is required", "INVALID_INPUT");

  const insertRow: Record<string, unknown> = {
    name,
    description: body?.description ?? null,
    start_date: body?.start_date ?? null,
    end_date: body?.end_date ?? null,
    created_by: auth.userId,
  };
  const optionalFields = [
    "client_id",
    "baseline_end_date",
    "budget_hours",
    "billing_type",
    "is_billable",
    "document_link",
    "workflow_template_id",
    "status",
    "translations",
  ];
  for (const field of optionalFields) {
    if (field in body && body[field] !== undefined) {
      insertRow[field] = body[field];
    }
  }

  const { data: project, error } = await db
    .from("projects")
    .insert(insertRow)
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to create project");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: body?.via_csv ? "project.created_via_csv" : "project.created",
    target_entity: "projects",
    target_id: project.id,
  });

  return ok(c, { id: project.id }, 201);
});

app.patch("/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail(c, 400, "Invalid payload", "INVALID_INPUT");

  const allowed = [
    "name",
    "description",
    "client_id",
    "start_date",
    "end_date",
    "baseline_end_date",
    "budget_hours",
    "billing_type",
    "is_billable",
    "document_link",
    "workflow_template_id",
    "status",
    "client_visible",
    "translations",
  ];
  const updateRow: Record<string, unknown> = {};
  for (const field of allowed) {
    if (field in body) updateRow[field] = body[field];
  }

  const { error } = await db.from("projects").update(updateRow).eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update project");

  const auditAction =
    typeof body.audit_action === "string" ? body.audit_action : "project.updated";
  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: auditAction,
    target_entity: "projects",
    target_id: id,
  });

  return ok(c, { id });
});

app.delete("/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const [logsRes, membersRes, rolesRes] = await Promise.all([
    db.from("daily_logs").select("id").eq("project_id", id).limit(1),
    db.from("project_members").select("id").eq("project_id", id).limit(1),
    db.from("project_roles").select("id").eq("project_id", id).limit(1),
  ]);

  const linkedReasons: string[] = [];
  if (logsRes.data && logsRes.data.length > 0) linkedReasons.push("logs");
  if (membersRes.data && membersRes.data.length > 0) linkedReasons.push("members");
  if (rolesRes.data && rolesRes.data.length > 0) linkedReasons.push("roles");

  if (linkedReasons.length > 0) {
    return c.json(
      {
        ok: false,
        error: {
          code: "PROJECT_HAS_LINKS",
          message: `Cannot delete project linked to ${linkedReasons.join(", ")}.`,
        },
        linkedReasons,
      },
      409
    );
  }

  const { error } = await db.from("projects").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete project");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "project.deleted",
    target_entity: "projects",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

// ---------------------------------------------------------------------------
// Phases & Sprints
// ---------------------------------------------------------------------------

app.get("/phases/:phaseId", async (c) => {
  const db = c.get("db");
  const phaseId = c.req.param("phaseId");

  const [phaseRes, sprintsRes] = await Promise.all([
    db.from("project_phases").select("*").eq("id", phaseId).maybeSingle(),
    db
      .from("sprints")
      .select("*")
      .eq("phase_id", phaseId)
      .order("start_date", { ascending: false }),
  ]);

  if (phaseRes.error) return handleDbError(c, phaseRes.error, "Failed to load phase");
  return ok(c, {
    phase: phaseRes.data ?? null,
    sprints: sprintsRes.data ?? [],
  });
});

app.patch("/phases/:phaseId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const phaseId = c.req.param("phaseId");
  const body = await c.req.json().catch(() => null);
  if (!body?.title) return fail(c, 400, "Phase title is required", "INVALID_INPUT");

  const { error } = await db
    .from("project_phases")
    .update({
      title: String(body.title).trim(),
      due_date: body.due_date || null,
      translations: body.translations ?? {},
    })
    .eq("id", phaseId);
  if (error) return handleDbError(c, error, "Failed to update phase");
  return ok(c, { id: phaseId });
});

app.delete("/phases/:phaseId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const phaseId = c.req.param("phaseId");
  const { error } = await db.from("project_phases").delete().eq("id", phaseId);
  if (error) return handleDbError(c, error, "Failed to delete phase");
  return ok(c, { deleted: true });
});

app.post("/:projectId/sprints", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.name || !body?.start_date || !body?.end_date) {
    return fail(c, 400, "Sprint name, start_date, and end_date are required", "INVALID_INPUT");
  }

  const { data, error } = await db
    .from("sprints")
    .insert({
      project_id: projectId,
      phase_id: body.phase_id ?? null,
      name: String(body.name).trim(),
      start_date: body.start_date,
      end_date: body.end_date,
      status: body.status || "planned",
      translations: body.translations ?? {},
    })
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to create sprint");
  return ok(c, { id: data.id }, 201);
});

app.delete("/sprints/:sprintId", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const sprintId = c.req.param("sprintId");
  const { error } = await db.from("sprints").delete().eq("id", sprintId);
  if (error) return handleDbError(c, error, "Failed to delete sprint");
  return ok(c, { deleted: true });
});

app.post("/sprints/bulk-delete", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];
  if (!ids.length) return fail(c, 400, "No sprint IDs provided", "INVALID_INPUT");

  const { error } = await db.from("sprints").delete().in("id", ids);
  if (error) return handleDbError(c, error, "Failed to delete sprints");
  return ok(c, { deletedCount: ids.length });
});

// ---------------------------------------------------------------------------
// Project Members, Roles & KV Settings
// ---------------------------------------------------------------------------

app.post("/:projectId/members", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  const members = Array.isArray(body?.members) ? body.members : [];
  if (!members.length) return fail(c, 400, "No members provided", "INVALID_INPUT");

  for (const item of members) {
    const uid = item?.user_id;
    if (!uid) continue;
    const roleName = item?.role_name || "Member";
    const allocation = Math.max(5, Math.min(100, Number(item?.allocation_percentage ?? 100)));

    let roleId: string | null = null;
    const { data: existingRole } = await db
      .from("project_roles")
      .select("id")
      .eq("project_id", projectId)
      .eq("name", roleName)
      .maybeSingle();

    if (existingRole?.id) {
      roleId = existingRole.id;
    } else {
      const { data: newRole } = await db
        .from("project_roles")
        .insert({ project_id: projectId, name: roleName })
        .select("id")
        .single();
      roleId = newRole?.id ?? null;
    }

    const { data: existingMember, error: lookupErr } = await db
      .from("project_members")
      .select("id, removed_at")
      .eq("project_id", projectId)
      .eq("user_id", uid)
      .maybeSingle();
    if (lookupErr) return handleDbError(c, lookupErr, "Failed to check project membership");

    if (existingMember) {
      if (existingMember.removed_at) {
        const { error: reactErr } = await db
          .from("project_members")
          .update({
            removed_at: null,
            project_role_id: roleId,
            allocation_percentage: allocation,
          })
          .eq("id", existingMember.id);
        if (reactErr) return handleDbError(c, reactErr, "Failed to reactivate member");
      }
    } else {
      const { error: insErr } = await db.from("project_members").insert({
        project_id: projectId,
        user_id: uid,
        project_role_id: roleId,
        allocation_percentage: allocation,
      });
      if (insErr) return handleDbError(c, insErr, "Failed to add member");
    }

    await db.from("audit_logs").insert({
      actor_id: auth.userId,
      action: "project.member_added",
      target_entity: "project_members",
      target_id: projectId,
      metadata: { user_id: uid, allocation_percentage: allocation },
    });
  }

  return ok(c, { addedCount: members.length }, 201);
});

app.delete(
  "/:projectId/members/:memberId",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const projectId = c.req.param("projectId");
    const memberId = c.req.param("memberId");
    const userId = c.req.query("userId") || null;

    const { error } = await db
      .from("project_members")
      .update({ removed_at: new Date().toISOString() })
      .eq("id", memberId);
    if (error) return handleDbError(c, error, "Failed to remove member");

    await db.from("audit_logs").insert({
      actor_id: auth.userId,
      action: "project.member_removed",
      target_entity: "project_members",
      target_id: projectId,
      metadata: { user_id: userId },
    });

    return ok(c, { removed: true });
  }
);

app.get("/:projectId/roles", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("project_roles")
    .select("*")
    .or(`project_id.eq.${projectId},project_id.is.null`);
  if (error) return handleDbError(c, error, "Failed to load project roles");

  const roles = (data ?? []).map((row: any) => ({
    id: row.id,
    project_id: row.project_id,
    name: row.name,
    permissions: typeof row.permissions === "object" && row.permissions !== null ? row.permissions : {},
    created_at: row.created_at,
  }));
  return ok(c, { roles });
});

app.patch(
  "/roles/:roleId/permissions",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const roleId = c.req.param("roleId");
    const body = await c.req.json().catch(() => null);
    if (!body?.permissions || typeof body.permissions !== "object") {
      return fail(c, 400, "permissions object is required", "INVALID_INPUT");
    }

    const { error } = await db
      .from("project_roles")
      .update({ permissions: body.permissions })
      .eq("id", roleId);
    if (error) return handleDbError(c, error, "Failed to update role permissions");
    return ok(c, { updated: true });
  }
);

app.get("/:projectId/permission-check", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const userId = c.req.query("userId") || auth.userId;
  const permissionKey = c.req.query("key") || "";

  if (!permissionKey) return ok(c, { allowed: false });

  const { data: userData } = await db.from("users").select("role").eq("id", userId).maybeSingle();
  if (userData?.role === "admin" || userData?.role === "project_manager") {
    return ok(c, { allowed: true });
  }

  const { data: memberData } = await db
    .from("project_members")
    .select("project_role_id, project_roles(permissions)")
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .is("removed_at", null)
    .maybeSingle();

  if (!memberData || !(memberData as any).project_roles) {
    return ok(c, { allowed: false });
  }

  const perms = (memberData as any).project_roles.permissions || {};
  return ok(c, { allowed: resolveNestedPermission(perms, permissionKey) });
});

app.get("/settings-kv", async (c) => {
  const db = c.get("db");
  const projectId = c.req.query("projectId") || null;
  const key = c.req.query("key") || "";
  if (!key) return fail(c, 400, "key is required", "INVALID_INPUT");

  const { data: rpcValue, error: rpcError } = await db.rpc("get_project_setting", {
    p_project_id: projectId,
    p_key: key,
    p_default: null,
  });
  if (!rpcError && rpcValue !== null && rpcValue !== undefined) {
    return ok(c, { found: true, value: rpcValue });
  }

  if (projectId) {
    const { data: projRow } = await db
      .from("project_settings_kv")
      .select("value")
      .eq("project_id", projectId)
      .eq("key", key)
      .maybeSingle();
    if (projRow?.value !== undefined && projRow?.value !== null) {
      return ok(c, { found: true, value: projRow.value });
    }
  }

  const { data: orgRow } = await db
    .from("project_settings_kv")
    .select("value")
    .is("project_id", null)
    .eq("key", key)
    .maybeSingle();
  if (orgRow?.value !== undefined && orgRow?.value !== null) {
    return ok(c, { found: true, value: orgRow.value });
  }

  return ok(c, { found: false, value: null });
});

app.put("/settings-kv", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  if (!key) return fail(c, 400, "key is required", "INVALID_INPUT");

  const { error } = await db.from("project_settings_kv").upsert(
    {
      project_id: body?.project_id ?? null,
      key,
      value: body?.value,
      updated_at: new Date().toISOString(),
    },
    {
      onConflict: "COALESCE(project_id, '00000000-0000-0000-0000-000000000000'), key",
    }
  );
  if (error) return handleDbError(c, error, "Failed to save project setting");
  return ok(c, { saved: true });
});

// ---------------------------------------------------------------------------
// Schedule, Timeline & Comment Counts
// ---------------------------------------------------------------------------

app.get("/:projectId/schedule-events", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("audit_logs")
    .select("id, target_id, metadata, created_at")
    .eq("action", "task.schedule_updated")
    .eq("metadata->>project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return handleDbError(c, error, "Failed to load schedule events");

  const events = (data ?? []).map((e: any) => ({
    id: e.id,
    taskId: e.target_id,
    text: e.metadata?.text || "Schedule updated",
    at: e.created_at,
  }));
  return ok(c, { events });
});

app.post("/:projectId/schedule-data", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => ({}));
  const taskIds = Array.isArray(body?.task_ids) ? body.task_ids : [];
  const assigneeIds = Array.isArray(body?.assignee_ids) ? body.assignee_ids : [];

  // 1. Fetch paginated status history
  const history: Array<{ task_id: string; to_status_id: string | null; changed_at: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("task_status_history")
      .select("task_id, to_status_id, changed_at, tasks!inner(project_id)")
      .eq("tasks.project_id", projectId)
      .order("changed_at", { ascending: true })
      .range(from, from + 999);
    if (error) return handleDbError(c, error, "Failed to load status history");
    for (const r of data ?? []) {
      history.push({ task_id: r.task_id, to_status_id: r.to_status_id, changed_at: r.changed_at });
    }
    if (!data || data.length < 1000) break;
  }

  const firstChange = history[0]?.changed_at?.slice(0, 10) || null;

  const [depsRes, holidaysRes, leavesRes] = await Promise.all([
    taskIds.length > 0
      ? db
          .from("task_dependencies")
          .select("task_id, depends_on_task_id")
          .in("task_id", taskIds)
          .eq("dependency_type", "finish_to_start")
      : Promise.resolve({ data: [] as any[], error: null }),
    firstChange
      ? db.from("holidays").select("date").gte("date", firstChange)
      : Promise.resolve({ data: [] as any[], error: null }),
    firstChange && assigneeIds.length > 0
      ? db
          .from("leave_requests")
          .select("user_id, start_date, end_date, days_count, hours, start_time, end_time")
          .in("user_id", assigneeIds)
          .eq("status", "approved")
          .gte("end_date", firstChange)
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);

  return ok(c, {
    history,
    deps: depsRes.data ?? [],
    holidays: (holidaysRes.data ?? []).map((h: any) => h.date as string),
    leaves: leavesRes.data ?? [],
  });
});

app.get("/:projectId/comment-counts", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("tasks")
    .select("id, task_comments(count)")
    .eq("project_id", projectId);
  if (error) return handleDbError(c, error, "Failed to load comment counts");

  const counts: Record<string, number> = {};
  for (const t of (data ?? []) as any[]) {
    counts[t.id] = t.task_comments?.[0]?.count || 0;
  }
  return ok(c, { counts });
});

Deno.serve(app.fetch);
