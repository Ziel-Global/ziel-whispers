import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-comms");

app.use("*", requireAuth);

// ---------------------------------------------------------------------------
// Notifications (Replaces direct table queries + Realtime subscription)
// ---------------------------------------------------------------------------

app.get("/notifications", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const { data, error } = await db
    .from("notifications")
    .select("id, user_id, type, channel, status, retry_count, triggered_at, sent_at, metadata, read")
    .eq("user_id", auth.userId)
    .eq("channel", "in_app")
    .order("triggered_at", { ascending: false })
    .limit(200);

  if (error) return handleDbError(c, error, "Failed to load notifications");

  const notifications = data ?? [];
  const unreadCount = notifications.filter((n) => !n.read).length;

  return ok(c, { notifications, unreadCount });
});

app.patch("/notifications/:id/read", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const read = body?.read !== undefined ? Boolean(body.read) : true;

  const { error } = await db
    .from("notifications")
    .update({ read })
    .eq("id", id)
    .eq("user_id", auth.userId);

  if (error) return handleDbError(c, error, "Failed to update notification");
  return ok(c, { id, read });
});

app.post("/notifications/mark-all-read", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const { error } = await db
    .from("notifications")
    .update({ read: true })
    .eq("user_id", auth.userId)
    .eq("read", false);

  if (error) return handleDbError(c, error, "Failed to mark notifications as read");
  return ok(c, { updated: true });
});

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

app.get("/announcements", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const isAdmin = auth.role === "admin" || auth.role === "hr_manager";

  const [annRes, usersRes] = await Promise.all([
    db
      .from("announcements")
      .select(
        "id, title, body, priority, audience, publish_at, created_by, created_at, translations, announcement_reads(read_at, dismissed, user_id)"
      )
      .order("created_at", { ascending: false }),
    isAdmin
      ? db.from("users").select("id, department").eq("status", "active").neq("role", "admin")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (annRes.error) return handleDbError(c, annRes.error, "Failed to load announcements");

  return ok(c, {
    announcements: annRes.data ?? [],
    activeUsers: usersRes.data ?? [],
  });
});

app.post("/announcements", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const content = typeof body?.body === "string" ? body.body : "";
  const priority = typeof body?.priority === "string" ? body.priority : "normal";
  const audience = typeof body?.audience === "string" ? body.audience : "all";
  const publishAt =
    typeof body?.publish_at === "string" && body.publish_at.trim()
      ? body.publish_at
      : new Date().toISOString();
  const translations = body?.translations ?? {};

  if (!title || !content) {
    return fail(c, 400, "Title and message body are required.", "INVALID_INPUT");
  }

  const { data: inserted, error } = await db
    .from("announcements")
    .insert({
      title,
      body: content,
      priority,
      audience,
      publish_at: publishAt,
      translations,
      created_by: auth.userId,
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to publish announcement");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "announcement.created",
    target_entity: "announcements",
    target_id: inserted.id,
  });

  return ok(c, { id: inserted.id }, 201);
});

app.patch("/announcements/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);

  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const content = typeof body?.body === "string" ? body.body : "";
  const priority = typeof body?.priority === "string" ? body.priority : "normal";
  const audience = typeof body?.audience === "string" ? body.audience : "all";
  const publishAt =
    typeof body?.publish_at === "string" && body.publish_at.trim()
      ? body.publish_at
      : new Date().toISOString();
  const translations = body?.translations ?? {};

  if (!title || !content) {
    return fail(c, 400, "Title and message body are required.", "INVALID_INPUT");
  }

  const { error } = await db
    .from("announcements")
    .update({
      title,
      body: content,
      priority,
      audience,
      publish_at: publishAt,
      translations,
    })
    .eq("id", id);

  if (error) return handleDbError(c, error, "Failed to update announcement");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "announcement.updated",
    target_entity: "announcements",
    target_id: id,
  });

  return ok(c, { id });
});

app.delete("/announcements/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db.from("announcements").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete announcement");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "announcement.deleted",
    target_entity: "announcements",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

app.post("/announcements/mark-read", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.announcement_ids)
    ? body.announcement_ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];

  if (ids.length === 0) return ok(c, { marked: 0 });

  const { error } = await db
    .from("announcement_reads")
    .insert(ids.map((announcement_id) => ({ announcement_id, user_id: auth.userId })));

  // Ignore duplicate-key conflict if already marked read concurrently
  if (error && error.code !== "23505") {
    return handleDbError(c, error, "Failed to mark announcements as read");
  }

  return ok(c, { marked: ids.length });
});

// ---------------------------------------------------------------------------
// Notification Dispatch, Recipient Resolution & Task Assignment Alerts
// ---------------------------------------------------------------------------

function isClientMemberUser(
  user: { role?: string | null; designation?: string | null } | null | undefined
): boolean {
  if (!user) return false;
  const role = (user.role || "").toLowerCase().trim();
  const designation = (user.designation || "").toLowerCase().trim();
  return (
    role === "client" ||
    role === "client member" ||
    designation === "client" ||
    designation === "client member"
  );
}

async function resolveProjectMemberIds(db: any, projectId: string): Promise<string[]> {
  const { data } = await db
    .from("project_members")
    .select("user_id")
    .eq("project_id", projectId)
    .is("removed_at", null);
  return (data || []).map((m: any) => m.user_id).filter(Boolean);
}

async function resolveClientMemberIds(db: any, projectId: string): Promise<string[]> {
  const { data } = await db
    .from("project_members")
    .select("user_id, users!inner(role)")
    .eq("project_id", projectId)
    .is("removed_at", null)
    .in("users.role", ["client", "client member"]);
  return (data || []).map((m: any) => m.user_id).filter(Boolean);
}

async function resolveAdminIdsByScope(
  db: any,
  scope: "admin" | "leave" | "project",
  projectId?: string | null,
  excludeUserId?: string | null
): Promise<string[]> {
  if (scope === "project" && projectId) {
    const { data, error } = await db.rpc("get_project_notification_admin_ids", {
      p_project_id: projectId,
    });
    if (!error && Array.isArray(data)) {
      return data
        .map((r: any) => r.id)
        .filter((id: string) => id && id !== excludeUserId);
    }
  }

  if (scope === "leave") {
    const { data, error } = await db.rpc("get_hr_admin_ids");
    if (!error && Array.isArray(data)) {
      return data
        .map((r: any) => r.id)
        .filter((id: string) => id && id !== excludeUserId);
    }
  }

  const { data: rawRpcData } = await db.rpc("get_admin_manager_ids");
  const rawIds: string[] = (rawRpcData || [])
    .map((r: any) => r.id)
    .filter((id: string) => id && id !== excludeUserId);
  if (rawIds.length === 0) return [];

  const { data: usersData } = await db.from("users").select("id, role").in("id", rawIds);
  if (!usersData || usersData.length === 0) return rawIds;

  const roleMap = new Map<string, string>(usersData.map((u: any) => [u.id, u.role]));
  if (scope === "admin") {
    return rawIds.filter((id) => {
      const role = roleMap.get(id);
      return !role || role === "admin";
    });
  }
  if (scope === "leave") {
    return rawIds.filter((id) => {
      const role = roleMap.get(id);
      return !role || role === "admin" || role === "hr_manager";
    });
  }

  const memberIds = projectId ? await resolveProjectMemberIds(db, projectId) : [];
  const memberSet = new Set(memberIds);
  return rawIds.filter((id) => {
    const role = roleMap.get(id);
    if (!role) return true;
    if (role === "admin") return true;
    if (role === "project_manager") return memberSet.has(id);
    return false;
  });
}

app.post("/notifications", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.user_id || !body?.type || !body?.title || !body?.message) {
    return fail(c, 400, "user_id, type, title, and message are required", "INVALID_INPUT");
  }

  const { error } = await db.from("notifications").insert({
    user_id: body.user_id,
    type: body.type,
    channel: "in_app",
    metadata: {
      title: body.title,
      message: body.message,
      project_id: body.project_id ?? undefined,
    },
    read: false,
  });

  if (error) return handleDbError(c, error, "Failed to create notification");
  return ok(c, { created: true }, 201);
});

app.post("/notifications/project-fanout", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.project_id || !body?.type || !body?.title || !body?.message) {
    return fail(c, 400, "project_id, type, title, and message are required", "INVALID_INPUT");
  }

  const createdByUserId = body.created_by_user_id || auth.userId;
  const projectId = String(body.project_id);
  const recipientUserIds: Array<string | null | undefined> = Array.isArray(body.recipient_user_ids)
    ? body.recipient_user_ids
    : [];

  const adminAndProjectPmIds = await resolveAdminIdsByScope(
    db,
    "project",
    projectId,
    createdByUserId
  );
  const targetUserIds = new Set<string>(adminAndProjectPmIds);

  for (const uid of recipientUserIds) {
    if (uid) targetUserIds.add(uid);
  }

  if (body.include_all_project_members) {
    const [projectMemberIds, clientMemberIds] = await Promise.all([
      resolveProjectMemberIds(db, projectId),
      resolveClientMemberIds(db, projectId).catch(() => [] as string[]),
    ]);
    const clientSet = new Set(clientMemberIds);
    for (const uid of projectMemberIds) {
      if (!clientSet.has(uid) || body.requires_client_action) {
        targetUserIds.add(uid);
      }
    }
    if (body.requires_client_action) {
      for (const uid of clientMemberIds) targetUserIds.add(uid);
    }
  }

  targetUserIds.delete(createdByUserId);

  if (targetUserIds.size === 0) return ok(c, { sentCount: 0 });

  const notificationsToInsert = Array.from(targetUserIds).map((userId) => ({
    user_id: userId,
    type: body.type,
    channel: "in_app",
    metadata: {
      title: body.title,
      message: body.message,
      project_id: projectId,
      created_by: createdByUserId,
    },
    read: false,
  }));

  const { error } = await db.from("notifications").insert(notificationsToInsert);
  if (error) return handleDbError(c, error, "Failed to send project notifications");
  return ok(c, { sentCount: notificationsToInsert.length }, 201);
});

app.post("/notifications/task-assigned", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const assigneeUserId = body?.assignee_user_id;
  if (!assigneeUserId || !body?.task_title || !body?.project_id || !body?.project_name) {
    return fail(c, 400, "Missing required task assignment fields", "INVALID_INPUT");
  }

  const assignedByUserId = body.assigned_by_user_id || auth.userId;
  const event = body.event === "updated" ? "updated" : "assigned";

  if (event === "assigned" && assigneeUserId !== assignedByUserId) {
    await db.from("notifications").insert({
      user_id: assigneeUserId,
      type: "task_assigned",
      channel: "in_app",
      metadata: {
        title: "Task Assigned",
        message: `You have been assigned to task "${body.task_title}" in project "${body.project_name}"`,
        project_id: body.project_id,
      },
      read: false,
    });
  }

  const { data: assignee } = await db
    .from("users")
    .select("id, email, role, designation")
    .eq("id", assigneeUserId)
    .maybeSingle();

  if (isClientMemberUser(assignee) && assignee?.email) {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey =
      Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (supabaseUrl && anonKey) {
      fetch(`${supabaseUrl}/functions/v1/send-task-assignment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.accessToken}`,
          apikey: anonKey,
        },
        body: JSON.stringify({
          assignee_user_id: assigneeUserId,
          task_title: body.task_title,
          project_name: body.project_name,
          project_id: body.project_id,
          assigned_by_name: body.assigned_by_name || "an administrator",
          due_date: body.due_date || null,
          priority: body.priority || null,
          app_url: body.app_url || null,
          event,
        }),
      }).catch(() => {});
    }
  }

  return ok(c, { notified: true });
});

app.get("/recipients/project-members/:projectId", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const [memberIds, clientMemberIds] = await Promise.all([
    resolveProjectMemberIds(db, projectId),
    resolveClientMemberIds(db, projectId).catch(() => [] as string[]),
  ]);
  return ok(c, { memberIds, clientMemberIds });
});

app.get("/recipients/admins", async (c) => {
  const db = c.get("db");
  const scopeRaw = c.req.query("scope") || "admin";
  const scope: "admin" | "leave" | "project" =
    scopeRaw === "leave" ? "leave" : scopeRaw === "project" ? "project" : "admin";
  const projectId = c.req.query("projectId") || null;
  const excludeUserId = c.req.query("excludeUserId") || null;
  const userIds = await resolveAdminIdsByScope(db, scope, projectId, excludeUserId);
  return ok(c, { userIds });
});

// ---------------------------------------------------------------------------
// App Sidebar & Admin Shell Badges / Client Nav Counts
// ---------------------------------------------------------------------------

app.get("/sidebar/badges", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const includeAnnouncements = c.req.query("includeAnnouncements") === "true";
  const includePendingLeave = c.req.query("includePendingLeave") === "true";
  const includeEmployeeUnseen = c.req.query("includeEmployeeUnseen") === "true";
  const lastSeen = c.req.query("lastSeen") || "2000-01-01T00:00:00Z";

  const [annPair, pendingPair, unseenPair] = await Promise.all([
    includeAnnouncements
      ? Promise.all([
          db.from("announcements").select("id").lte("publish_at", new Date().toISOString()),
          db.from("announcement_reads").select("announcement_id").eq("user_id", auth.userId),
        ])
      : Promise.resolve(null),
    includePendingLeave
      ? Promise.all([
          db.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
          db
            .from("remote_work_requests")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending"),
        ])
      : Promise.resolve(null),
    includeEmployeeUnseen
      ? Promise.all([
          db
            .from("leave_requests")
            .select("id")
            .eq("user_id", auth.userId)
            .in("status", ["approved", "rejected"])
            .gt("reviewed_at", lastSeen),
          db
            .from("remote_work_requests")
            .select("id")
            .eq("user_id", auth.userId)
            .in("status", ["approved", "rejected"])
            .gt("reviewed_at", lastSeen),
        ])
      : Promise.resolve(null),
  ]);

  let unreadAnnouncements = 0;
  if (annPair) {
    const [allRes, readRes] = annPair;
    const readIds = new Set((readRes.data || []).map((r: any) => r.announcement_id));
    unreadAnnouncements = (allRes.data || []).filter((a: any) => !readIds.has(a.id)).length;
  }

  let pendingLeaveCount = 0;
  if (pendingPair) {
    const [leaveRes, wfhRes] = pendingPair;
    pendingLeaveCount = (leaveRes.count || 0) + (wfhRes.count || 0);
  }

  let employeeUnseenCount = 0;
  if (unseenPair) {
    const [leavesRes, wfhRes] = unseenPair;
    employeeUnseenCount = (leavesRes.data?.length || 0) + (wfhRes.data?.length || 0);
  }

  return ok(c, {
    unreadAnnouncements,
    pendingLeaveCount,
    employeeUnseenCount,
  });
});

app.get("/sidebar/client-projects", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const [projectsRes, membershipsRes] = await Promise.all([
    db.from("projects").select("*, clients(name)").order("name", { ascending: true }),
    db
      .from("project_members")
      .select("project_id, project_role_id, project_roles(name)")
      .eq("user_id", auth.userId)
      .is("removed_at", null),
  ]);

  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load client projects");
  return ok(c, {
    projects: projectsRes.data || [],
    myMemberships: membershipsRes.data || [],
  });
});

app.get("/sidebar/client-nav-counts/:projectId", async (c) => {
  const db = c.get("db");
  const pid = c.req.param("projectId");

  const [tasksRes, blockersRes, actionRes, membersRes] = await Promise.all([
    db.from("tasks").select("id", { count: "exact", head: true }).eq("project_id", pid),
    db.from("task_blockers").select("id", { count: "exact", head: true }).eq("project_id", pid),
    db
      .from("client_action_items")
      .select("id", { count: "exact", head: true })
      .eq("project_id", pid),
    db
      .from("project_members")
      .select("id, users(designation)")
      .eq("project_id", pid)
      .is("removed_at", null),
  ]);

  const resources = (membersRes.data || []).filter(
    (m: any) => !["Client", "Client Member"].includes(m.users?.designation)
  ).length;

  return ok(c, {
    tasks: tasksRes.count ?? 0,
    blockers: blockersRes.count ?? 0,
    actionItems: actionRes.count ?? 0,
    resources,
  });
});

Deno.serve(app.fetch);
