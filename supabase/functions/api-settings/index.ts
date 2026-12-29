import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-settings");

app.use("*", requireAuth);

const ALLOWED_SYSTEM_SETTING_KEYS = new Set([
  "app_name",
  "onsite_latitude",
  "onsite_longitude",
  "onsite_radius_meters",
  "geofence_enabled",
  "onsite_ip",
  "onsite_ip_enabled",
  "session_timeout_hours",
  "lockout_window_minutes",
  "max_failed_login_attempts",
  "default_shift_start",
  "default_shift_end",
  "annual_leave_entitlement",
  "timezone",
  "late_grace_minutes",
  "default_break_minutes",
  "expected_daily_hours",
  "auto_clockout_time",
  "log_submission_deadline",
  "admin_email",
]);

const WORK_SETTING_KEYS = [
  "default_shift_start",
  "default_shift_end",
  "annual_leave_entitlement",
  "timezone",
  "late_grace_minutes",
  "default_break_minutes",
  "expected_daily_hours",
  "onsite_latitude",
  "onsite_longitude",
  "onsite_radius_meters",
  "geofence_enabled",
  "onsite_ip",
  "onsite_ip_enabled",
];

// ---------------------------------------------------------------------------
// System Settings & Work Context
// ---------------------------------------------------------------------------

app.get("/system", async (c) => {
  const db = c.get("db");
  const keysParam = c.req.query("keys");

  let query = db.from("system_settings").select("key, value");
  if (keysParam) {
    const keys = keysParam
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    if (keys.length > 0) {
      query = query.in("key", keys);
    }
  }

  const { data, error } = await query;
  if (error) return handleDbError(c, error, "Failed to load settings");

  const settings: Record<string, string> = {};
  for (const row of data ?? []) {
    settings[row.key] = row.value;
  }

  return ok(c, { settings });
});

app.put("/system", requireRoles(["admin"], { allowSSA: true }), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const incoming = body?.settings;

  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    return fail(c, 400, "Invalid settings payload", "INVALID_INPUT");
  }

  const tenantId = auth.tenantId || "00000000-0000-0000-0000-000000000001";
  const entries = Object.entries(incoming as Record<string, unknown>).filter(([key]) =>
    ALLOWED_SYSTEM_SETTING_KEYS.has(key)
  );

  if (entries.length === 0) {
    return fail(c, 400, "No valid settings keys provided", "INVALID_INPUT");
  }

  const rows = entries.map(([key, value]) => ({
    tenant_id: tenantId,
    key,
    value: String(value ?? ""),
    updated_by: auth.userId,
  }));

  const { error } = await db
    .from("system_settings")
    .upsert(rows, { onConflict: "tenant_id,key" });

  if (error) return handleDbError(c, error, "Failed to save settings");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "settings.updated",
    target_entity: "system_settings",
    metadata: { keys: entries.map(([k]) => k) },
  });

  return ok(c, { updated_keys: entries.map(([k]) => k) });
});

app.get("/work-context", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const [settingsRes, userShiftRes] = await Promise.all([
    db.from("system_settings").select("key, value").in("key", WORK_SETTING_KEYS),
    db
      .from("users")
      .select("shift_start, shift_end, has_custom_shift, working_days, working_days_of_week")
      .eq("id", auth.userId)
      .maybeSingle(),
  ]);

  if (settingsRes.error) return handleDbError(c, settingsRes.error, "Failed to load work settings");

  const globalSettings: Record<string, string> = {};
  for (const row of settingsRes.data ?? []) {
    globalSettings[row.key] = row.value;
  }

  return ok(c, {
    globalSettings,
    userShift: userShiftRes.data ?? null,
  });
});

// ---------------------------------------------------------------------------
// Tenant Branding
// ---------------------------------------------------------------------------

app.get("/branding", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  if (!auth.tenantId) return ok(c, { branding: null });

  const { data, error } = await db
    .from("tenant_branding")
    .select("app_name, logo_url, favicon_url, primary_color, secondary_color")
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();

  if (error) return handleDbError(c, error, "Failed to load branding");
  return ok(c, { branding: data ?? null });
});

app.put("/branding", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  if (!auth.tenantId) {
    return fail(c, 400, "Workspace context required", "INVALID_INPUT");
  }

  const body = await c.req.json().catch(() => null);
  const appName = typeof body?.app_name === "string" ? body.app_name.trim() : "";
  const logoUrl = typeof body?.logo_url === "string" && body.logo_url.trim() ? body.logo_url.trim() : null;
  const faviconUrl =
    typeof body?.favicon_url === "string" && body.favicon_url.trim() ? body.favicon_url.trim() : null;
  const primaryColor = typeof body?.primary_color === "string" ? body.primary_color.trim() : "17 84% 52%";
  const secondaryColor =
    typeof body?.secondary_color === "string" ? body.secondary_color.trim() : "40 8% 96%";

  const { error } = await db.from("tenant_branding").upsert(
    {
      tenant_id: auth.tenantId,
      app_name: appName || "Ziel Whispers",
      logo_url: logoUrl,
      favicon_url: faviconUrl,
      primary_color: primaryColor,
      secondary_color: secondaryColor,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id" }
  );

  if (error) return handleDbError(c, error, "Failed to save branding");
  return ok(c, { saved: true });
});

// ---------------------------------------------------------------------------
// Dynamic Tenant Departments
// ---------------------------------------------------------------------------

app.get("/departments", async (c) => {
  const db = c.get("db");
  const includeUserCounts = c.req.query("includeUserCounts") === "true";
  const includeLegacyNames = c.req.query("includeLegacyNames") === "true";

  const { data: departments, error } = await db
    .from("departments")
    .select("id, name, tenant_id, created_by, created_at, updated_at, translations")
    .order("name", { ascending: true });

  if (error) return handleDbError(c, error, "Failed to load departments");

  let userCounts: Record<string, number> | undefined;
  let legacyDepartments: string[] | undefined;

  if (includeUserCounts || includeLegacyNames) {
    const { data: userRows, error: userErr } = await db.from("users").select("department");
    if (userErr) return handleDbError(c, userErr, "Failed to load department usage");

    if (includeUserCounts) {
      userCounts = {};
      for (const row of userRows ?? []) {
        const dept = row.department?.trim();
        if (dept) userCounts[dept] = (userCounts[dept] || 0) + 1;
      }
    }
    if (includeLegacyNames) {
      legacyDepartments = (userRows ?? [])
        .map((r) => r.department)
        .filter((d): d is string => Boolean(d && d.trim()));
    }
  }

  return ok(c, {
    departments: departments ?? [],
    ...(userCounts !== undefined ? { userCounts } : {}),
    ...(legacyDepartments !== undefined ? { legacyDepartments } : {}),
  });
});

app.post("/departments", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const translations = body?.translations ?? {};

  if (!name || name.length > 100) {
    return fail(c, 400, "Department name must be between 1 and 100 characters.", "INVALID_INPUT");
  }

  const { data, error } = await db
    .from("departments")
    .insert({
      name,
      created_by: auth.userId,
      translations,
    })
    .select("id, name, tenant_id, created_by, created_at, updated_at, translations")
    .single();

  if (error) return handleDbError(c, error, "Failed to add department");
  return ok(c, { department: data }, 201);
});

app.patch("/departments/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const newName = typeof body?.name === "string" ? body.name.trim() : "";
  const renameName = Boolean(body?.rename_name);
  const translations = body?.translations;

  if (renameName && (!newName || newName.length > 100)) {
    return fail(c, 400, "Department name must be between 1 and 100 characters.", "INVALID_INPUT");
  }

  let updatedUsersCount = 0;
  if (renameName) {
    const { data, error } = await db.rpc("rename_department", {
      p_department_id: id,
      p_new_name: newName,
    });
    if (error) return handleDbError(c, error, "Failed to rename department");
    updatedUsersCount = data?.[0]?.updated_users_count ?? 0;
  }

  if (translations !== undefined) {
    const { error: transErr } = await db
      .from("departments")
      .update({ translations })
      .eq("id", id);
    if (transErr) return handleDbError(c, transErr, "Failed to update department translations");
  }

  return ok(c, { updated_users_count: updatedUsersCount });
});

app.delete("/departments/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");

  const { error } = await db.rpc("delete_department", {
    p_department_id: id,
  });

  if (error) return handleDbError(c, error, "Failed to delete department");
  return ok(c, { deleted: true });
});

// ---------------------------------------------------------------------------
// Audit Logs
// ---------------------------------------------------------------------------

app.get("/audit-logs", requireRoles(["admin", "hr_manager"], { allowSSA: true }), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const tenantIdFilter = c.req.query("tenantId");
  const limitParam = Math.min(Math.max(Number(c.req.query("limit") || 500), 1), 500);

  let logsQuery = db
    .from("audit_logs")
    .select(
      "id, actor_id, action, target_entity, target_id, metadata, created_at, tenant_id, users:actor_id(full_name, avatar_url, designation, department, role)"
    )
    .order("created_at", { ascending: false })
    .limit(limitParam);

  if (auth.isSSA && tenantIdFilter && tenantIdFilter !== "all") {
    logsQuery = logsQuery.eq("tenant_id", tenantIdFilter);
  }

  const [logsRes, usersRes, tenantsRes] = await Promise.all([
    logsQuery,
    db.from("users").select("id, full_name"),
    auth.isSSA
      ? db.from("tenants").select("id, name, slug").order("name")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load audit logs");

  const userNamesMap: Record<string, string> = {};
  for (const u of usersRes.data ?? []) {
    userNamesMap[u.id] = u.full_name;
  }

  return ok(c, {
    logs: logsRes.data ?? [],
    userNamesMap,
    tenants: tenantsRes.data ?? [],
  });
});

Deno.serve(app.fetch);
