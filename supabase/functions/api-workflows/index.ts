import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const app = createApiApp("api-workflows");

app.use("*", requireAuth);

const ESTIMATE_REQUIRED_MESSAGE =
  "Set estimated hours on this task before moving it to In Progress.";

async function reorderTemplateStatuses(
  db: SupabaseClient,
  templateId: string,
  ids: string[]
) {
  if (!ids.length) return null;

  const { data: existing } = await db
    .from("workflow_statuses")
    .select("id, sort_order")
    .eq("workflow_template_id", templateId);

  const maxOrder = (existing ?? []).reduce(
    (max, s: any) => Math.max(max, Number(s.sort_order ?? 0)),
    0
  );
  const parkBase = maxOrder + ids.length + 100;

  for (let i = 0; i < ids.length; i++) {
    const { error } = await db
      .from("workflow_statuses")
      .update({ sort_order: parkBase + i })
      .eq("id", ids[i])
      .eq("workflow_template_id", templateId);
    if (error) return error;
  }

  for (let i = 0; i < ids.length; i++) {
    const { error } = await db
      .from("workflow_statuses")
      .update({ sort_order: i })
      .eq("id", ids[i])
      .eq("workflow_template_id", templateId);
    if (error) return error;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Templates, Statuses & Transitions
// ---------------------------------------------------------------------------

app.get("/overview", async (c) => {
  const db = c.get("db");

  const [tplRes, stRes, trRes] = await Promise.all([
    db.from("workflow_templates").select("*").order("name"),
    db.from("workflow_statuses").select("*").order("sort_order"),
    db.from("workflow_transitions").select("*"),
  ]);

  if (tplRes.error) return handleDbError(c, tplRes.error, "Failed to load workflow templates");
  if (stRes.error) return handleDbError(c, stRes.error, "Failed to load workflow statuses");
  if (trRes.error) return handleDbError(c, trRes.error, "Failed to load workflow transitions");

  const statusesMap: Record<string, any[]> = {};
  for (const s of stRes.data ?? []) {
    if (!statusesMap[s.workflow_template_id]) statusesMap[s.workflow_template_id] = [];
    statusesMap[s.workflow_template_id].push(s);
  }

  const transitionsMap: Record<string, any[]> = {};
  for (const tr of trRes.data ?? []) {
    if (!transitionsMap[tr.workflow_template_id]) transitionsMap[tr.workflow_template_id] = [];
    transitionsMap[tr.workflow_template_id].push(tr);
  }

  return ok(c, {
    templates: tplRes.data ?? [],
    statusesMap,
    transitionsMap,
  });
});

app.get("/project/:projectId", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data: project, error: projErr } = await db
    .from("projects")
    .select("workflow_template_id")
    .eq("id", projectId)
    .maybeSingle();
  if (projErr) return handleDbError(c, projErr, "Failed to load project workflow");

  if (!project?.workflow_template_id) {
    return ok(c, { template: null, statuses: [], transitions: [] });
  }

  const [tplRes, stRes, trRes] = await Promise.all([
    db
      .from("workflow_templates")
      .select("id, name, description")
      .eq("id", project.workflow_template_id)
      .maybeSingle(),
    db
      .from("workflow_statuses")
      .select("*")
      .eq("workflow_template_id", project.workflow_template_id)
      .order("sort_order", { ascending: true }),
    db
      .from("workflow_transitions")
      .select("*")
      .eq("workflow_template_id", project.workflow_template_id),
  ]);

  if (tplRes.error) return handleDbError(c, tplRes.error, "Failed to load workflow template");

  return ok(c, {
    template: tplRes.data ?? null,
    statuses: stRes.data ?? [],
    transitions: trRes.data ?? [],
  });
});

app.post("/templates", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return fail(c, 400, "Template name is required", "INVALID_INPUT");

  const { data: created, error } = await db
    .from("workflow_templates")
    .insert({
      name,
      description: typeof body?.description === "string" && body.description.trim() ? body.description.trim() : null,
      created_by: auth.userId,
      translations: body?.translations ?? {},
    })
    .select("id")
    .single();
  if (error) return handleDbError(c, error, "Failed to create workflow template");

  // Seed default initial Backlog stage
  if (created?.id) {
    await db.from("workflow_statuses").insert({
      workflow_template_id: created.id,
      name: "Backlog",
      category: "todo",
      color: "bg-gray-100 text-gray-800",
      sort_order: 0,
      is_initial: true,
    });
  }

  return ok(c, { id: created.id }, 201);
});

app.patch("/templates/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return fail(c, 400, "Template name is required", "INVALID_INPUT");

  const { error } = await db
    .from("workflow_templates")
    .update({
      name,
      description: typeof body?.description === "string" && body.description.trim() ? body.description.trim() : null,
      translations: body?.translations ?? {},
    })
    .eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update workflow template");
  return ok(c, { id });
});

app.delete("/templates/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db.from("workflow_templates").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete workflow template");
  return ok(c, { deleted: true });
});

app.post(
  "/templates/:templateId/statuses",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const templateId = c.req.param("templateId");
    const body = await c.req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) return fail(c, 400, "Stage name is required", "INVALID_INPUT");

    const { data: existingStatuses } = await db
      .from("workflow_statuses")
      .select("id, sort_order")
      .eq("workflow_template_id", templateId)
      .order("sort_order", { ascending: true });

    const currentIds = (existingStatuses ?? []).map((s: any) => s.id as string);
    const maxOrder = (existingStatuses ?? []).reduce(
      (max, s: any) => Math.max(max, Number(s.sort_order ?? 0)),
      0
    );

    const { data: created, error: insertErr } = await db
      .from("workflow_statuses")
      .insert({
        workflow_template_id: templateId,
        name,
        category: body?.category || "in_progress",
        color: body?.color || "bg-orange-100 text-orange-800",
        sort_order: maxOrder + 100,
        is_initial: Boolean(body?.is_initial),
        retired: false,
        translations: body?.translations ?? {},
      })
      .select("id")
      .single();

    if (insertErr || !created?.id) {
      return handleDbError(c, insertErr, "Failed to create workflow stage");
    }

    const desiredPos = Math.min(
      currentIds.length + 1,
      Math.max(1, Number(body?.order_position || currentIds.length + 1))
    );
    const orderedIds = [...currentIds];
    orderedIds.splice(desiredPos - 1, 0, created.id);

    const reorderErr = await reorderTemplateStatuses(db, templateId, orderedIds);
    if (reorderErr) return handleDbError(c, reorderErr, "Failed to order workflow stages");

    // Auto-seed sequential neighbor transitions
    const { data: existingTransitions } = await db
      .from("workflow_transitions")
      .select("from_status_id, to_status_id")
      .eq("workflow_template_id", templateId);

    const trList = existingTransitions ?? [];
    const newTransitions: Array<{
      workflow_template_id: string;
      from_status_id: string;
      to_status_id: string;
      allowed_role_ids: null;
    }> = [];

    const prevId = desiredPos - 2 >= 0 ? orderedIds[desiredPos - 2] : null;
    const nextId = desiredPos < orderedIds.length ? orderedIds[desiredPos] : null;

    if (prevId && !trList.some((tr: any) => tr.from_status_id === prevId && tr.to_status_id === created.id)) {
      newTransitions.push({
        workflow_template_id: templateId,
        from_status_id: prevId,
        to_status_id: created.id,
        allowed_role_ids: null,
      });
    }
    if (nextId && !trList.some((tr: any) => tr.from_status_id === created.id && tr.to_status_id === nextId)) {
      newTransitions.push({
        workflow_template_id: templateId,
        from_status_id: created.id,
        to_status_id: nextId,
        allowed_role_ids: null,
      });
    }
    if (newTransitions.length > 0) {
      await db.from("workflow_transitions").insert(newTransitions);
    }

    return ok(c, { id: created.id }, 201);
  }
);

app.patch("/statuses/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return fail(c, 400, "Stage name is required", "INVALID_INPUT");

  const { error } = await db
    .from("workflow_statuses")
    .update({
      name,
      category: body?.category,
      color: body?.color,
      is_initial: Boolean(body?.is_initial),
      retired: Boolean(body?.retired),
      translations: body?.translations ?? {},
    })
    .eq("id", id);

  if (error) return handleDbError(c, error, "Failed to update workflow stage");

  if (body?.template_id && Array.isArray(body?.ordered_ids) && body.ordered_ids.length > 0) {
    const reorderErr = await reorderTemplateStatuses(db, body.template_id, body.ordered_ids);
    if (reorderErr) return handleDbError(c, reorderErr, "Failed to reorder workflow stages");
  }

  return ok(c, { id });
});

app.put(
  "/templates/:templateId/statuses/reorder",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const templateId = c.req.param("templateId");
    const body = await c.req.json().catch(() => null);
    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
      : [];
    if (!ids.length) return fail(c, 400, "ids array is required", "INVALID_INPUT");

    const err = await reorderTemplateStatuses(db, templateId, ids);
    if (err) return handleDbError(c, err, "Failed to reorder stages");
    return ok(c, { reordered: true });
  }
);

app.delete("/statuses/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const templateId = c.req.query("templateId");

  const { data: deletedRows, error } = await db
    .from("workflow_statuses")
    .delete()
    .eq("id", id)
    .select("id, workflow_template_id");

  if (error) return handleDbError(c, error, "Failed to delete workflow stage");
  if (!deletedRows || deletedRows.length === 0) {
    return fail(c, 403, "You do not have permission to delete this stage.", "FORBIDDEN");
  }

  const resolvedTemplateId = templateId || deletedRows[0]?.workflow_template_id;
  if (resolvedTemplateId) {
    const { data: remaining } = await db
      .from("workflow_statuses")
      .select("id, sort_order")
      .eq("workflow_template_id", resolvedTemplateId)
      .order("sort_order", { ascending: true });

    for (let i = 0; i < (remaining ?? []).length; i++) {
      if (remaining![i].sort_order !== i) {
        await db.from("workflow_statuses").update({ sort_order: i }).eq("id", remaining![i].id);
      }
    }
  }

  return ok(c, { deleted: true });
});

app.post(
  "/templates/:templateId/transitions/toggle",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const templateId = c.req.param("templateId");
    const body = await c.req.json().catch(() => null);
    const fromId = body?.from_status_id;
    const toId = body?.to_status_id;
    if (!fromId || !toId) return fail(c, 400, "from_status_id and to_status_id are required", "INVALID_INPUT");

    const { data: existing } = await db
      .from("workflow_transitions")
      .select("id")
      .eq("workflow_template_id", templateId)
      .eq("from_status_id", fromId)
      .eq("to_status_id", toId)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await db.from("workflow_transitions").delete().eq("id", existing.id);
      if (error) return handleDbError(c, error, "Failed to remove transition");
      return ok(c, { enabled: false });
    } else {
      const { error } = await db.from("workflow_transitions").insert({
        workflow_template_id: templateId,
        from_status_id: fromId,
        to_status_id: toId,
        allowed_role_ids: null,
      });
      if (error) return handleDbError(c, error, "Failed to add transition");
      return ok(c, { enabled: true });
    }
  }
);

app.post(
  "/templates/:templateId/transitions/seed-sequential",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const templateId = c.req.param("templateId");

    const [stRes, trRes] = await Promise.all([
      db
        .from("workflow_statuses")
        .select("id, retired, sort_order")
        .eq("workflow_template_id", templateId)
        .order("sort_order", { ascending: true }),
      db
        .from("workflow_transitions")
        .select("from_status_id, to_status_id")
        .eq("workflow_template_id", templateId),
    ]);

    const active = (stRes.data ?? []).filter((s: any) => !s.retired);
    const existing = trRes.data ?? [];
    const toInsert: any[] = [];

    for (let i = 0; i < active.length - 1; i++) {
      const fromId = active[i].id;
      const toId = active[i + 1].id;
      if (!existing.some((tr: any) => tr.from_status_id === fromId && tr.to_status_id === toId)) {
        toInsert.push({
          workflow_template_id: templateId,
          from_status_id: fromId,
          to_status_id: toId,
          allowed_role_ids: null,
        });
      }
    }

    if (toInsert.length > 0) {
      const { error } = await db.from("workflow_transitions").insert(toInsert);
      if (error) return handleDbError(c, error, "Failed to connect sequential transitions");
    }

    return ok(c, { added: toInsert.length });
  }
);

// ---------------------------------------------------------------------------
// Task Stage Transitions, Dependencies, Quick Create & Optimistic Version Check
// ---------------------------------------------------------------------------

app.post("/tasks/:taskId/change-status", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  const newStatusId = body?.new_status_id;
  const changedByType = body?.changed_by_type || "system";

  if (!newStatusId) return fail(c, 400, "new_status_id is required", "INVALID_INPUT");

  const { error } = await db.rpc("change_task_status", {
    p_task_id: taskId,
    p_new_status_id: newStatusId,
    p_changed_by_type: changedByType,
  });
  if (error) return handleDbError(c, error, "Failed to change task status");
  return ok(c, { updated: true });
});

app.post("/tasks/:taskId/declare-outcome", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  const toStatusId = body?.to_status_id;
  const changedByType = body?.changed_by_type || "admin";

  if (!toStatusId) return fail(c, 400, "to_status_id is required", "INVALID_INPUT");

  const [{ data: task }, { data: status }] = await Promise.all([
    db.from("tasks").select("estimated_hours").eq("id", taskId).maybeSingle(),
    db.from("workflow_statuses").select("category").eq("id", toStatusId).maybeSingle(),
  ]);

  if (status?.category === "in_progress" && task && !(Number(task.estimated_hours) > 0)) {
    return fail(c, 400, ESTIMATE_REQUIRED_MESSAGE, "ESTIMATE_REQUIRED");
  }

  const { error } = await db.rpc("declare_stage_outcome", {
    p_task_id: taskId,
    p_to_status_id: toStatusId,
    p_changed_by_type: changedByType,
  });

  if (error) return handleDbError(c, error, "Failed to declare stage outcome");
  return ok(c, { updated: true });
});

app.get("/tasks/:taskId/dependencies", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");

  const { data, error } = await db
    .from("task_dependencies")
    .select("*, depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, status_id)")
    .eq("task_id", taskId)
    .eq("dependency_type", "finish_to_start");

  if (error) return handleDbError(c, error, "Failed to load task dependencies");
  return ok(c, { dependencies: data ?? [] });
});

app.post("/tasks", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.project_id || !body?.title) {
    return fail(c, 400, "project_id and title are required", "INVALID_INPUT");
  }

  const { data, error } = await db
    .from("tasks")
    .insert({
      project_id: body.project_id,
      title: body.title,
      description: body.description ?? null,
      priority: body.priority ?? "medium",
      estimated_hours: body.estimated_hours ?? null,
      due_date: body.due_date ?? null,
      client_visible: Boolean(body.client_visible),
      assigned_to: body.assigned_to ?? null,
      sprint_id: body.sprint_id ?? null,
      status_id: body.status_id ?? null,
      ...(body.phase_id !== undefined ? { phase_id: body.phase_id } : {}),
      ...(body.start_date !== undefined ? { start_date: body.start_date } : {}),
      ...(body.parent_id !== undefined ? { parent_id: body.parent_id } : {}),
      translations: body.translations ?? {},
      created_by: auth.userId,
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to create task");
  return ok(c, { id: data.id }, 201);
});

app.patch("/tasks/:taskId/versioned", async (c) => {
  const db = c.get("db");
  const taskId = c.req.param("taskId");
  const body = await c.req.json().catch(() => null);
  const expectedVersion = Number(body?.expected_version);
  const updates = body?.updates;

  if (!Number.isFinite(expectedVersion) || !updates || typeof updates !== "object") {
    return fail(c, 400, "expected_version and updates are required", "INVALID_INPUT");
  }

  const { data, error } = await db
    .from("tasks")
    .update({
      ...updates,
      version: expectedVersion + 1,
    })
    .eq("id", taskId)
    .eq("version", expectedVersion)
    .select();

  if (error) return handleDbError(c, error, "Failed to update task");

  if (!data || data.length === 0) {
    return fail(
      c,
      409,
      "Concurrency Conflict: This task was modified by another process or team member while you were editing. Please refresh to view the latest status.",
      "VERSION_CONFLICT"
    );
  }

  return ok(c, { task: data[0] });
});

Deno.serve(app.fetch);
