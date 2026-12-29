import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-clients");

app.use("*", requireAuth);

// ---------------------------------------------------------------------------
// Clients Directory
// ---------------------------------------------------------------------------

app.get("/", async (c) => {
  const db = c.get("db");
  const includeProjectCounts = c.req.query("includeProjectCounts") === "true";

  const [clientsRes, projectsRes] = await Promise.all([
    db.from("clients").select("*").order("name", { ascending: true }),
    includeProjectCounts
      ? db.from("projects").select("client_id")
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (clientsRes.error) return handleDbError(c, clientsRes.error, "Failed to load clients");

  let projectCounts: Record<string, number> | undefined;
  if (includeProjectCounts && projectsRes.data) {
    projectCounts = {};
    for (const p of projectsRes.data as any[]) {
      if (p.client_id) {
        projectCounts[p.client_id] = (projectCounts[p.client_id] || 0) + 1;
      }
    }
  }

  return ok(c, {
    clients: clientsRes.data ?? [],
    ...(projectCounts !== undefined ? { projectCounts } : {}),
  });
});

app.post("/", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return fail(c, 400, "Client name is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("clients")
    .insert({
      name,
      industry: body?.industry ?? null,
      contact_name: body?.contact_name ?? null,
      contact_email: body?.contact_email ?? null,
      contact_phone: body?.contact_phone ?? null,
      notes: body?.notes ?? null,
      translations: body?.translations ?? {},
      ...(body?.status ? { status: body.status } : {}),
      created_by: auth.userId,
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to create client");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "client.created",
    target_entity: "clients",
    target_id: data.id,
  });

  return ok(c, { id: data.id }, 201);
});

app.patch("/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail(c, 400, "Invalid payload", "INVALID_INPUT");

  const allowed = [
    "name",
    "industry",
    "contact_name",
    "contact_email",
    "contact_phone",
    "notes",
    "translations",
    "status",
  ];
  const updateRow: Record<string, unknown> = {};
  for (const field of allowed) {
    if (field in body) updateRow[field] = body[field];
  }

  const { error } = await db.from("clients").update(updateRow).eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update client");
  return ok(c, { id });
});

app.delete("/:id", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const { data: relatedProjects } = await db
    .from("projects")
    .select("id")
    .eq("client_id", id);

  if (relatedProjects && relatedProjects.length > 0) {
    return c.json(
      {
        ok: false,
        error: {
          code: "CLIENT_HAS_PROJECTS",
          message: `Cannot delete client linked to ${relatedProjects.length} project(s).`,
        },
        linkedCount: relatedProjects.length,
      },
      409
    );
  }

  const { error } = await db.from("clients").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete client");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "client.deleted",
    target_entity: "clients",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

app.post("/bulk-delete", requireRoles(["admin", "project_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];

  if (!ids.length) return fail(c, 400, "No client IDs provided", "INVALID_INPUT");

  let deleted = 0;
  let skipped = 0;

  for (const id of ids) {
    const { data: related } = await db.from("projects").select("id").eq("client_id", id);
    if (related && related.length > 0) {
      skipped++;
      continue;
    }
    const { error } = await db.from("clients").delete().eq("id", id);
    if (!error) {
      await db.from("audit_logs").insert({
        actor_id: auth.userId,
        action: "client.deleted",
        target_entity: "clients",
        target_id: id,
      });
      deleted++;
    }
  }

  return ok(c, { deleted, skipped });
});

// ---------------------------------------------------------------------------
// Project Client Action Items & Portal Messages
// ---------------------------------------------------------------------------

app.get("/projects/:projectId/action-items", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("client_action_items")
    .select(
      "id, title, description, translations, status, priority, assigned_to, blocker_id, project_id, requested_by, visible_to_client, due_date, completed_at, created_at, resolved_by, blockers:task_blockers(id, status, description, translations, task_id), requested_by_user:users!client_action_items_requested_by_fkey(full_name), assigned_to_user:users!client_action_items_assigned_to_fkey(full_name), resolver:users!client_action_items_resolved_by_fkey(full_name)"
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load action items");
  return ok(c, { actionItems: data ?? [] });
});

app.post(
  "/projects/:projectId/action-items",
  requireRoles(["admin", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const projectId = c.req.param("projectId");
    const body = await c.req.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) return fail(c, 400, "Action item title is required", "INVALID_INPUT");

    const { data, error } = await db
      .from("client_action_items")
      .insert({
        project_id: projectId,
        title,
        description: body?.description ?? null,
        translations: body?.translations ?? {},
        status: body?.status || "pending",
        priority: body?.priority || "medium",
        due_date: body?.due_date ?? null,
        assigned_to: body?.assigned_to ?? null,
        blocker_id: body?.blocker_id ?? null,
        requested_by: auth.userId,
        visible_to_client: body?.visible_to_client !== false,
      })
      .select("id")
      .single();

    if (error) return handleDbError(c, error, "Failed to create action item");
    return ok(c, { id: data.id }, 201);
  }
);

app.post("/projects/:projectId/action-items/:itemId/complete", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const itemId = c.req.param("itemId");

  const { data: completedItem } = await db
    .from("client_action_items")
    .select("title, translations, blocker_id, requested_by, assigned_to")
    .eq("id", itemId)
    .maybeSingle();

  const { error } = await db
    .from("client_action_items")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
      resolved_by: auth.userId,
    })
    .eq("id", itemId)
    .eq("project_id", projectId);

  if (error) return handleDbError(c, error, "Failed to complete action item");

  let blockerRow: any = null;
  if (completedItem?.blocker_id) {
    const { data: bRow } = await db
      .from("task_blockers")
      .select("id, description, translations, raised_by, task_id")
      .eq("id", completedItem.blocker_id)
      .maybeSingle();
    blockerRow = bRow ?? null;

    const { error: rpcErr } = await db.rpc("resolve_blocker_cascade", {
      p_blocker_id: completedItem.blocker_id,
      p_resolved_by: auth.userId,
    });

    if (rpcErr) {
      await db
        .from("task_blockers")
        .update({
          status: "resolved",
          resolved_at: new Date().toISOString(),
          resolved_by: auth.userId,
        })
        .eq("id", completedItem.blocker_id);
    }
  }

  return ok(c, {
    completed: true,
    completedItem: completedItem ?? null,
    blockerRow,
  });
});

app.get("/action-items/:actionItemId/messages", async (c) => {
  const db = c.get("db");
  const actionItemId = c.req.param("actionItemId");

  const { data, error } = await db
    .from("client_action_item_messages")
    .select("*, sender:users(full_name, role)")
    .eq("action_item_id", actionItemId)
    .order("created_at", { ascending: true });

  if (error) return handleDbError(c, error, "Failed to load action item messages");
  return ok(c, { messages: data ?? [] });
});

app.post("/action-items/:actionItemId/messages", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const actionItemId = c.req.param("actionItemId");
  const body = await c.req.json().catch(() => null);
  const content = typeof body?.content === "string" ? body.content.trim() : "";
  if (!content) return fail(c, 400, "Message content is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("client_action_item_messages")
    .insert({
      action_item_id: actionItemId,
      sender_id: auth.userId,
      content,
      translations: body?.translations ?? {},
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to send message");
  return ok(c, { id: data.id }, 201);
});

app.get("/projects/:projectId/portal-messages", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");

  const { data, error } = await db
    .from("client_portal_messages")
    .select("*")
    .eq("project_id", projectId)
    .eq("active", true)
    .order("created_at", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load portal messages");
  return ok(c, { messages: data ?? [] });
});

Deno.serve(app.fetch);
