import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const app = createApiApp("api-leaves");

app.use("*", requireAuth);

const CAPACITY_KEYS = [
  "leave_capacity_enabled",
  "leave_capacity_max",
  "remote_capacity_enabled",
  "remote_capacity_max",
];

function triggerRequestEmail(
  accessToken: string,
  payload: Record<string, unknown>
) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!supabaseUrl || !anonKey) return;

  fetch(`${supabaseUrl}/functions/v1/send-request-notification`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
    },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

async function getLeaveAdminRecipients(db: SupabaseClient, excludeUserId: string): Promise<string[]> {
  const [adminRes, hrRes] = await Promise.all([
    db.rpc("get_admin_manager_ids"),
    db.rpc("get_hr_admin_ids"),
  ]);
  const ids = new Set<string>();
  for (const row of (adminRes.data ?? []) as any[]) {
    const id = typeof row === "string" ? row : row?.id || row?.user_id;
    if (id && id !== excludeUserId) ids.add(id);
  }
  for (const row of (hrRes.data ?? []) as any[]) {
    const id = typeof row === "string" ? row : row?.id || row?.user_id;
    if (id && id !== excludeUserId) ids.add(id);
  }
  return Array.from(ids);
}

// ---------------------------------------------------------------------------
// Employee Self-Service Leaves & WFH
// ---------------------------------------------------------------------------

app.get("/me/overview", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const yearStart = c.req.query("yearStart");
  const yearEnd = c.req.query("yearEnd");

  const [reqRes, wfhRes, settingRes, approvedRes] = await Promise.all([
    db
      .from("leave_requests")
      .select("*, leave_types(name), users!leave_requests_reviewed_by_fkey(full_name)")
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: false }),
    db
      .from("remote_work_requests")
      .select("*, users!remote_work_requests_reviewed_by_fkey(full_name)")
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: false }),
    db
      .from("system_settings")
      .select("value")
      .eq("key", "annual_leave_entitlement")
      .maybeSingle(),
    yearStart && yearEnd
      ? db
          .from("leave_requests")
          .select("days_count, hours")
          .eq("user_id", auth.userId)
          .eq("status", "approved")
          .gte("start_date", yearStart)
          .lte("start_date", yearEnd)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (reqRes.error) return handleDbError(c, reqRes.error, "Failed to load leave requests");

  return ok(c, {
    requests: reqRes.data ?? [],
    wfhRequests: wfhRes.data ?? [],
    annualEntitlement: settingRes.data ? Number(settingRes.data.value) : 12,
    approvedInYear: approvedRes.data ?? [],
  });
});

app.get("/me/overlap-check", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const minDate = c.req.query("minDate");
  const maxDate = c.req.query("maxDate");
  if (!minDate || !maxDate) return fail(c, 400, "minDate and maxDate are required", "INVALID_INPUT");

  const [leavesRes, timeRes] = await Promise.all([
    db
      .from("leave_requests")
      .select("id, status, start_date, end_date, days_count, hours, start_time, end_time")
      .eq("user_id", auth.userId)
      .in("status", ["pending", "approved"])
      .lte("start_date", maxDate)
      .gte("end_date", minDate),
    db.rpc("get_server_time_pkt"),
  ]);

  if (leavesRes.error) return handleDbError(c, leavesRes.error, "Failed to check existing leaves");
  const serverRow = Array.isArray(timeRes.data) ? timeRes.data[0] : timeRes.data;

  return ok(c, {
    existingLeaves: leavesRes.data ?? [],
    serverNow: serverRow?.server_now ?? new Date().toISOString(),
  });
});

app.post("/requests", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.start_date || !body?.end_date) {
    return fail(c, 400, "start_date and end_date are required", "INVALID_INPUT");
  }

  let leaveTypeId: string | null = body.leave_type_id ?? null;
  if (!leaveTypeId && typeof body.category_label === "string" && body.category_label.trim()) {
    const { data: types } = await db
      .from("leave_types")
      .select("id")
      .ilike("name", `%${body.category_label.trim()}%`)
      .limit(1);
    leaveTypeId = types?.[0]?.id ?? null;
  }

  const { data: newReq, error } = await db
    .from("leave_requests")
    .insert({
      user_id: auth.userId,
      leave_type_id: leaveTypeId,
      start_date: body.start_date,
      end_date: body.end_date,
      days_count: Number(body.days_count ?? 0),
      hours: body.hours ?? null,
      start_time: body.start_time ?? null,
      end_time: body.end_time ?? null,
      reason: body.reason || null,
      translations: body.translations ?? {},
      status: "pending",
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to submit leave request");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "leave.requested",
    target_entity: "leave_requests",
    target_id: newReq.id,
  });

  const adminIds = await getLeaveAdminRecipients(db, auth.userId);
  if (adminIds.length > 0) {
    await db.from("notifications").insert(
      adminIds.map((adminId) => ({
        user_id: adminId,
        type: "leave_request",
        channel: "in_app",
        metadata: {
          title: "New Leave Request",
          message: `${auth.email} submitted a leave request from ${body.start_date} to ${body.end_date}`,
        },
        read: false,
      }))
    );
  }

  triggerRequestEmail(auth.accessToken, {
    type: "leave",
    action: "new",
    request_id: newReq.id,
    app_url: body.app_url,
  });

  return ok(c, { id: newReq.id }, 201);
});

app.post("/wfh", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.start_date || !body?.end_date || !body?.reason) {
    return fail(c, 400, "start_date, end_date, and reason are required", "INVALID_INPUT");
  }

  const { data: newReq, error } = await db
    .from("remote_work_requests")
    .insert({
      user_id: auth.userId,
      start_date: body.start_date,
      end_date: body.end_date,
      days_count: Number(body.days_count ?? 1),
      reason: String(body.reason).trim(),
      translations: body.translations ?? {},
      status: "pending",
    })
    .select("id")
    .single();

  if (error) return handleDbError(c, error, "Failed to submit remote work request");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "wfh.requested",
    target_entity: "remote_work_requests",
    target_id: newReq.id,
  });

  const adminIds = await getLeaveAdminRecipients(db, auth.userId);
  if (adminIds.length > 0) {
    await db.from("notifications").insert(
      adminIds.map((adminId) => ({
        user_id: adminId,
        type: "remote_work_request",
        channel: "in_app",
        metadata: {
          title: "New Remote Work Request",
          message: `${auth.email} submitted a remote work request from ${body.start_date} to ${body.end_date}`,
        },
        read: false,
      }))
    );
  }

  triggerRequestEmail(auth.accessToken, {
    type: "wfh",
    action: "new",
    request_id: newReq.id,
    app_url: body.app_url,
  });

  return ok(c, { id: newReq.id }, 201);
});

// ---------------------------------------------------------------------------
// Shared Review / Delete / Capacity
// ---------------------------------------------------------------------------

app.post("/requests/:id/review", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);

  const action = body?.action;
  const adminComment = typeof body?.admin_comment === "string" ? body.admin_comment.trim() : "";

  if (action !== "approve" && action !== "reject") {
    return fail(c, 400, "Action must be 'approve' or 'reject'", "INVALID_INPUT");
  }
  if (action === "reject" && !adminComment) {
    return fail(c, 400, "Rejection reason is required", "INVALID_INPUT");
  }

  const { data, error } = await db.rpc("review_leave_request", {
    p_request_id: id,
    p_action: action,
    p_admin_comment: adminComment || null,
  });

  if (error) return handleDbError(c, error, `Failed to ${action} leave request`);

  if (body?.translations !== undefined) {
    await db.from("leave_requests").update({ translations: body.translations }).eq("id", id);
  }

  const newStatus = action === "approve" ? "approved" : "rejected";
  triggerRequestEmail(auth.accessToken, {
    type: "leave",
    action: newStatus,
    request_id: id,
    admin_comment: adminComment || undefined,
    app_url: body?.app_url,
  });

  return ok(c, { result: data });
});

app.delete("/requests/:id", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");

  const { data, error } = await db.rpc("delete_leave_request", {
    p_request_id: id,
  });
  if (error) return handleDbError(c, error, "Failed to delete leave request");
  return ok(c, { result: data });
});

app.get("/capacity/full-dates", async (c) => {
  const db = c.get("db");
  const kind = c.req.query("kind");
  const from = c.req.query("from");
  const to = c.req.query("to");
  const userId = c.req.query("userId") || null;

  if (!kind || !from || !to) return ok(c, { dates: [] });

  const { data, error } = await db.rpc("get_capacity_full_dates", {
    p_kind: kind,
    p_from: from,
    p_to: to,
    p_user_id: userId,
  });
  if (error) return ok(c, { dates: [] });
  return ok(c, { dates: ((data ?? []) as string[]).map((d) => String(d).slice(0, 10)) });
});

app.get("/capacity/settings", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const { data, error } = await db
    .from("system_settings")
    .select("key, value")
    .in("key", CAPACITY_KEYS);
  if (error) return handleDbError(c, error, "Failed to load capacity settings");

  const settings = Object.fromEntries((data ?? []).map((s: any) => [s.key, s.value]));
  return ok(c, { settings });
});

app.put("/capacity/settings", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const rules = body?.rules;
  if (!rules || typeof rules !== "object") {
    return fail(c, 400, "Invalid capacity rules", "INVALID_INPUT");
  }

  const tenantId = auth.tenantId || "00000000-0000-0000-0000-000000000001";
  const rows = [
    {
      tenant_id: tenantId,
      key: "leave_capacity_enabled",
      value: String(Boolean(rules.leave?.enabled)),
      updated_by: auth.userId,
    },
    {
      tenant_id: tenantId,
      key: "leave_capacity_max",
      value: String(Math.max(1, Number(rules.leave?.max) || 1)),
      updated_by: auth.userId,
    },
    {
      tenant_id: tenantId,
      key: "remote_capacity_enabled",
      value: String(Boolean(rules.remote?.enabled)),
      updated_by: auth.userId,
    },
    {
      tenant_id: tenantId,
      key: "remote_capacity_max",
      value: String(Math.max(1, Number(rules.remote?.max) || 1)),
      updated_by: auth.userId,
    },
  ];

  const { error } = await db
    .from("system_settings")
    .upsert(rows, { onConflict: "tenant_id,key" });
  if (error) return handleDbError(c, error, "Failed to save capacity limits");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "settings.capacity_limits_updated",
    target_entity: "system_settings",
    metadata: rules,
  });

  return ok(c, { saved: true });
});

// ---------------------------------------------------------------------------
// Leave Admin Overview, Entitlement, WFH & Bulk Remote Access
// ---------------------------------------------------------------------------

app.get("/admin/overview", requireRoles(["admin", "hr_manager", "project_manager"]), async (c) => {
  const db = c.get("db");
  const yearStart = c.req.query("yearStart");
  const yearEnd = c.req.query("yearEnd");

  const [reqRes, wfhRes, typesRes, empsRes, approvedRes] = await Promise.all([
    db
      .from("leave_requests")
      .select("*, leave_types(name), users!leave_requests_user_id_fkey(full_name, department, email, is_oversight)")
      .order("created_at", { ascending: false }),
    db
      .from("remote_work_requests")
      .select(
        "*, users!remote_work_requests_user_id_fkey(full_name, designation, is_oversight), reviewer:users!remote_work_requests_reviewed_by_fkey(full_name)"
      )
      .order("created_at", { ascending: false }),
    db.from("leave_types").select("*").order("name"),
    db
      .from("users")
      .select("id, full_name")
      .eq("status", "active")
      .neq("role", "admin")
      .order("full_name"),
    yearStart && yearEnd
      ? db
          .from("leave_requests")
          .select("user_id, days_count, hours")
          .eq("status", "approved")
          .gte("start_date", yearStart)
          .lte("start_date", yearEnd)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (reqRes.error) return handleDbError(c, reqRes.error, "Failed to load leave requests");

  return ok(c, {
    requests: reqRes.data ?? [],
    wfhRequests: wfhRes.data ?? [],
    leaveTypes: typesRes.data ?? [],
    allEmployees: empsRes.data ?? [],
    approvedInYear: approvedRes.data ?? [],
  });
});

app.put("/admin/entitlement", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const val = String(body?.annual_leave_entitlement ?? "").trim();
  if (!val || Number.isNaN(Number(val)) || Number(val) < 0) {
    return fail(c, 400, "Valid annual leave entitlement is required", "INVALID_INPUT");
  }

  const tenantId = auth.tenantId || "00000000-0000-0000-0000-000000000001";
  const { error } = await db.from("system_settings").upsert(
    { tenant_id: tenantId, key: "annual_leave_entitlement", value: val, updated_by: auth.userId },
    { onConflict: "tenant_id,key" }
  );
  if (error) return handleDbError(c, error, "Failed to update annual leave entitlement");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "settings.leave_entitlement_updated",
    target_entity: "system_settings",
    metadata: { annual_leave_entitlement: val },
  });

  return ok(c, { saved: true });
});

app.post("/admin/bulk-remote/enable", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const from = typeof body?.from === "string" ? body.from : "";
  const to = typeof body?.to === "string" && body.to ? body.to : from;
  if (!from) return fail(c, 400, "From date is required", "INVALID_INPUT");

  const { error } = await db
    .from("users")
    .update({
      remote_access: true,
      remote_access_from: from,
      remote_access_to: to,
      remote_access_bulk: true,
    })
    .neq("role", "admin")
    .not("remote_access", "is", true);
  if (error) return handleDbError(c, error, "Failed to enable bulk remote access");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "remote_access.bulk_enabled",
    target_entity: "users",
    metadata: { from, to },
  });

  return ok(c, { enabled: true });
});

app.post("/admin/bulk-remote/disable", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const { error } = await db
    .from("users")
    .update({
      remote_access: false,
      remote_access_from: null,
      remote_access_to: null,
      remote_access_bulk: null,
    })
    .neq("role", "admin")
    .eq("remote_access_bulk", true);
  if (error) return handleDbError(c, error, "Failed to disable bulk remote access");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "remote_access.bulk_disabled",
    target_entity: "users",
  });

  return ok(c, { disabled: true });
});

app.post("/admin/wfh/:id/review", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const action = body?.action;
  const employeeUserId = body?.user_id;

  if ((action !== "approve" && action !== "reject") || !employeeUserId) {
    return fail(c, 400, "Invalid review payload", "INVALID_INPUT");
  }

  const newStatus = action === "approve" ? "approved" : "rejected";
  const { error } = await db
    .from("remote_work_requests")
    .update({
      status: newStatus,
      reviewed_by: auth.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return handleDbError(c, error, "Failed to review remote work request");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: action === "approve" ? "wfh.approved" : "wfh.rejected",
    target_entity: "remote_work_requests",
    target_id: id,
    metadata: { employee_id: employeeUserId, action: newStatus },
  });

  await db.from("notifications").insert({
    user_id: employeeUserId,
    type: `remote_work.${newStatus}`,
    channel: "in_app",
    metadata: {
      title: "Remote Work Request Updated",
      message: `Your remote work request was ${newStatus}`,
    },
    read: false,
  });

  // Notify other admin managers
  const { data: adminRows } = await db.rpc("get_admin_manager_ids");
  const otherAdminIds = ((adminRows ?? []) as any[])
    .map((r) => (typeof r === "string" ? r : r?.id || r?.user_id))
    .filter((aid: string | undefined): aid is string => Boolean(aid && aid !== auth.userId && aid !== employeeUserId));

  if (otherAdminIds.length > 0) {
    const reviewerLabel = typeof body?.reviewer_name === "string" && body.reviewer_name ? body.reviewer_name : "HR/Admin";
    await db.from("notifications").insert(
      otherAdminIds.map((aid) => ({
        user_id: aid,
        type: `remote_work.${newStatus}`,
        channel: "in_app",
        metadata: {
          title: `Remote Work Request ${newStatus === "approved" ? "Approved" : "Rejected"}`,
          message: `${reviewerLabel} ${newStatus} a remote work request`,
        },
        read: false,
      }))
    );
  }

  triggerRequestEmail(auth.accessToken, {
    type: "wfh",
    action: newStatus,
    request_id: id,
    app_url: body?.app_url,
  });

  return ok(c, { status: newStatus });
});

app.delete("/admin/wfh/:id", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db.from("remote_work_requests").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete remote work request");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "wfh.deleted",
    target_entity: "remote_work_requests",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

app.post("/admin/wfh/bulk-delete", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
    : [];
  if (ids.length === 0) return fail(c, 400, "No IDs provided", "INVALID_INPUT");

  const { error } = await db.from("remote_work_requests").delete().in("id", ids);
  if (error) return handleDbError(c, error, "Failed to delete remote work requests");

  await db.from("audit_logs").insert(
    ids.map((id: string) => ({
      actor_id: auth.userId,
      action: "wfh.deleted",
      target_entity: "remote_work_requests",
      target_id: id,
    }))
  );

  return ok(c, { deletedCount: ids.length });
});

app.post("/admin/create-on-behalf", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.user_id || !body?.start_date || !body?.end_date || !body?.kind) {
    return fail(c, 400, "Missing required fields", "INVALID_INPUT");
  }

  const isRemote = body.kind === "remote";
  const table = isRemote ? "remote_work_requests" : "leave_requests";

  const { data: userRow, error: userErr } = await db
    .from("users")
    .select("working_days, working_days_of_week")
    .eq("id", body.user_id)
    .single();
  if (userErr) return handleDbError(c, userErr, "Employee not found");

  if (isRemote) {
    const { data: overlap, error: overlapErr } = await db
      .from("remote_work_requests")
      .select("id")
      .eq("user_id", body.user_id)
      .in("status", ["pending", "approved"])
      .lte("start_date", body.end_date)
      .gte("end_date", body.start_date)
      .limit(1);
    if (overlapErr) return handleDbError(c, overlapErr, "Failed to check overlap");
    if (overlap && overlap.length > 0) {
      return fail(c, 409, "This employee already has a remote request for these dates.", "CONFLICT");
    }
  }

  const insertRow: Record<string, unknown> = {
    user_id: body.user_id,
    start_date: body.start_date,
    end_date: body.end_date,
    days_count: Number(body.days_count ?? 1),
    status: "pending",
    reason: body.reason || null,
    translations: body.translations ?? {},
  };

  if (!isRemote && typeof body.category_label === "string" && body.category_label.trim()) {
    const { data: types } = await db
      .from("leave_types")
      .select("id")
      .ilike("name", `%${body.category_label.trim()}%`)
      .limit(1);
    insertRow.leave_type_id = types?.[0]?.id ?? null;
  }

  const { data: made, error } = await db.from(table).insert(insertRow).select("id").single();
  if (error) return handleDbError(c, error, "Failed to create request");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: isRemote ? "wfh.requested" : "leave.requested",
    target_entity: table,
    target_id: made.id,
    metadata: { employee_id: body.user_id },
  });

  return ok(c, { id: made.id, userSchedule: userRow }, 201);
});

app.get("/admin/user-schedule/:userId", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const userId = c.req.param("userId");
  const { data, error } = await db
    .from("users")
    .select("working_days, working_days_of_week")
    .eq("id", userId)
    .single();
  if (error) return handleDbError(c, error, "Failed to load employee schedule");
  return ok(c, { schedule: data });
});

app.get("/admin/late-counts", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const from = c.req.query("from");
  const to = c.req.query("to");
  if (!from || !to) return ok(c, { counts: {} });

  const counts: Record<string, number> = {};
  const PAGE = 1000;
  let offset = 0;
  while (true) {
    const { data, error } = await db
      .from("attendance")
      .select("id, user_id")
      .eq("is_late", true)
      .gte("date", from)
      .lte("date", to)
      .range(offset, offset + PAGE - 1);
    if (error) return handleDbError(c, error, "Failed to count late arrivals");
    for (const r of data ?? []) {
      counts[r.user_id] = (counts[r.user_id] || 0) + 1;
    }
    if (!data || data.length < PAGE) break;
    offset += PAGE;
  }

  return ok(c, { counts });
});

// ---------------------------------------------------------------------------
// Company Holidays
// ---------------------------------------------------------------------------

app.get("/holidays", async (c) => {
  const db = c.get("db");
  const { data, error } = await db
    .from("holidays")
    .select("id, date, name, region, translations")
    .order("date", { ascending: true });
  if (error) return handleDbError(c, error, "Failed to load holidays");
  return ok(c, { holidays: data ?? [] });
});

app.post("/holidays", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!date || !name) return fail(c, 400, "Date and holiday name are required", "INVALID_INPUT");

  const { data, error } = await db
    .from("holidays")
    .insert({ date, name, translations: body?.translations ?? {} })
    .select("id, date, name, region, translations")
    .single();
  if (error) return handleDbError(c, error, "Failed to add holiday");
  return ok(c, { holiday: data }, 201);
});

app.delete("/holidays/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const { error } = await db.from("holidays").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete holiday");
  return ok(c, { deleted: true });
});

// ---------------------------------------------------------------------------
// Employee Leave Balances
// ---------------------------------------------------------------------------

app.get("/balances/:employeeId", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const employeeId = c.req.param("employeeId");
  const year = Number(c.req.query("year"));
  const yearStart = c.req.query("yearStart") || "";
  const yearEnd = c.req.query("yearEnd") || "";

  const [balRes, typesRes, empRes, usedRes] = await Promise.all([
    db
      .from("leave_balances")
      .select("*, leave_types(name)")
      .eq("user_id", employeeId)
      .in("year", [year, year + 1]),
    db.from("leave_types").select("*").order("name"),
    db.from("users").select("full_name").eq("id", employeeId).maybeSingle(),
    yearStart && yearEnd
      ? db
          .from("leave_requests")
          .select("leave_type_id, days_count, hours")
          .eq("user_id", employeeId)
          .eq("status", "approved")
          .gte("start_date", yearStart)
          .lte("start_date", yearEnd)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (balRes.error) return handleDbError(c, balRes.error, "Failed to load leave balances");

  const rawBalances = balRes.data ?? [];
  const maxYear = rawBalances.length > 0 ? Math.max(...rawBalances.map((b: any) => b.year)) : year;
  const balances = rawBalances.filter((b: any) => b.year === maxYear);

  const usedDaysByType: Record<string, number> = {};
  let halfDayHourSum = 0;
  for (const r of (usedRes.data ?? []) as any[]) {
    if (r.leave_type_id) {
      usedDaysByType[r.leave_type_id] = (usedDaysByType[r.leave_type_id] || 0) + Number(r.days_count || 0);
    }
    if (r.hours != null) {
      halfDayHourSum += Number(r.hours || 0);
    }
  }

  return ok(c, {
    balances,
    leaveTypes: typesRes.data ?? [],
    employeeName: empRes.data?.full_name ?? "Unknown",
    usedDaysByType,
    usedHalfDayHours: halfDayHourSum % 8,
  });
});

app.post("/balances", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.user_id || !body?.leave_type_id || !body?.year) {
    return fail(c, 400, "Missing required balance fields", "INVALID_INPUT");
  }

  const { error } = await db.from("leave_balances").insert({
    user_id: body.user_id,
    leave_type_id: body.leave_type_id,
    year: Number(body.year),
    total_days: Number(body.total_days || 0),
    used_days: 0,
  });
  if (error) return handleDbError(c, error, "Failed to add leave balance");
  return ok(c, { created: true }, 201);
});

app.patch("/balances/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const { error } = await db
    .from("leave_balances")
    .update({ total_days: Number(body?.total_days ?? 0) })
    .eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update leave balance");
  return ok(c, { id });
});

app.delete("/balances/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);

  const { error } = await db.from("leave_balances").delete().eq("id", id);
  if (error) return handleDbError(c, error, "Failed to delete leave balance");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "leave_balance.deleted",
    target_entity: "leave_balances",
    target_id: id,
    metadata: {
      employee_name: body?.employee_name || "Unknown",
      leave_type: body?.leave_type || "Unknown",
    },
  });

  return ok(c, { deleted: true });
});

Deno.serve(app.fetch);
