import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth } from "../_shared/auth.ts";
import { createAdminClient, createCallerClient } from "../_shared/db.ts";

const app = createApiApp("api-platform");

app.use("*", requireAuth, async (c, next) => {
  const auth = c.get("auth");
  c.set("db", createCallerClient(auth.accessToken));
  await next();
});

// ---------------------------------------------------------------------------
// Tenants Overview, Provisioning & Configuration
// ---------------------------------------------------------------------------

app.get("/tenants", async (c) => {
  const db = c.get("db");
  const { data, error } = await db.rpc("get_tenants_overview");
  if (error) return handleDbError(c, error, "Failed to load tenant workspaces");
  return ok(c, { tenants: data || [] });
});

app.post("/tenants/provision", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid provisioning payload", "INVALID_INPUT");
  }

  const { data: platformRole } = await db.rpc("platform_role");
  if (platformRole !== "Master_SSA" && platformRole !== "Provisioning_SSA") {
    return fail(
      c,
      403,
      "Only platform provisioning admins can provision tenant workspaces",
      "FORBIDDEN"
    );
  }

  const tenantName = String(body.tenant_name || "").trim();
  const rawSlug = String(body.tenant_slug || "").trim().toLowerCase();
  const cleanSlug = rawSlug.replace(/[^a-z0-9-]/g, "-");
  const adminFullName = String(body.admin_full_name || "").trim();
  const adminEmail = String(body.admin_email || "").trim().toLowerCase();
  const adminPassword = String(body.admin_password || "");
  const primaryColor = String(body.primary_color || "17 84% 52%");
  const secondaryColor = String(body.secondary_color || "40 8% 96%");
  const logoUrl = body.logo_url ?? null;

  if (!tenantName || !cleanSlug) {
    return fail(c, 400, "Workspace name and unique slug are required", "INVALID_INPUT");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || !adminFullName) {
    return fail(c, 400, "Administrator name and valid email are required", "INVALID_INPUT");
  }
  if (adminPassword.length < 8) {
    return fail(c, 400, "Password must be at least 8 characters long", "INVALID_PASSWORD");
  }

  // Check slug availability
  const { data: existingTenant } = await db
    .from("tenants")
    .select("id")
    .eq("slug", cleanSlug)
    .maybeSingle();

  if (existingTenant) {
    return fail(c, 409, `Tenant with slug "${cleanSlug}" already exists.`, "SLUG_EXISTS");
  }

  // 1. Create confirmed auth user for tenant admin
  const adminClient = createAdminClient();
  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email: adminEmail,
    password: adminPassword,
    email_confirm: true,
    user_metadata: { full_name: adminFullName, user_type: "tenant_admin" },
  });

  if (createError || !created?.user?.id) {
    return fail(
      c,
      400,
      createError?.message || "Failed to create administrator account",
      "AUTH_CREATE_FAILED"
    );
  }

  const adminUserId = created.user.id;

  // 2. Call Atomic Provisioning RPC
  const { data: newTenantId, error: rpcError } = await db.rpc("provision_tenant_workspace", {
    p_tenant_name: tenantName,
    p_tenant_slug: rawSlug,
    p_admin_user_id: adminUserId,
    p_admin_email: adminEmail,
    p_admin_full_name: adminFullName,
    p_primary_color: primaryColor,
    p_secondary_color: secondaryColor,
    p_logo_url: logoUrl,
  });

  if (rpcError) {
    // Clean up orphaned auth account on DB provisioning failure
    await adminClient.auth.admin.deleteUser(adminUserId).catch(() => {});
    return handleDbError(c, rpcError, "Failed to provision workspace database");
  }

  return ok(c, { tenantId: newTenantId, adminUserId }, 201);
});

app.patch("/tenants/:tenantId/status", async (c) => {
  const db = c.get("db");
  const tenantId = c.req.param("tenantId");
  const body = await c.req.json().catch(() => null);
  if (!body?.status) return fail(c, 400, "status is required", "INVALID_INPUT");

  const { error } = await db.rpc("set_tenant_status", {
    p_tenant_id: tenantId,
    p_status: body.status,
  });
  if (error) return handleDbError(c, error, "Failed to update workspace status");
  return ok(c, { updated: true });
});

app.patch("/tenants/:tenantId/feature-mode", async (c) => {
  const db = c.get("db");
  const tenantId = c.req.param("tenantId");
  const body = await c.req.json().catch(() => null);
  if (!body?.feature_mode) return fail(c, 400, "feature_mode is required", "INVALID_INPUT");

  const { error } = await db.rpc("set_tenant_feature_mode", {
    p_tenant_id: tenantId,
    p_feature_mode: body.feature_mode,
  });
  if (error) return handleDbError(c, error, "Failed to update tenant feature mode");
  return ok(c, { updated: true });
});

app.patch("/tenants/:tenantId/arabic", async (c) => {
  const db = c.get("db");
  const tenantId = c.req.param("tenantId");
  const body = await c.req.json().catch(() => null);

  const { error } = await db.rpc("set_tenant_arabic_enabled", {
    p_tenant_id: tenantId,
    p_enabled: Boolean(body?.enabled),
  });
  if (error) return handleDbError(c, error, "Failed to update Arabic language setting");
  return ok(c, { updated: true });
});

app.patch("/tenants/:tenantId/french", async (c) => {
  const db = c.get("db");
  const tenantId = c.req.param("tenantId");
  const body = await c.req.json().catch(() => null);

  const { error } = await db.rpc("set_tenant_french_enabled", {
    p_tenant_id: tenantId,
    p_enabled: Boolean(body?.enabled),
  });
  if (error) return handleDbError(c, error, "Failed to update French language setting");
  return ok(c, { updated: true });
});

app.get("/tenants/:tenantId/audit-logs", async (c) => {
  const db = c.get("db");
  const tenantId = c.req.param("tenantId");

  const [adminsRes, ssaRes] = await Promise.all([
    db.from("users").select("id").eq("tenant_id", tenantId).eq("role", "admin"),
    db.from("platform_roles").select("user_id"),
  ]);

  if (adminsRes.error) return handleDbError(c, adminsRes.error, "Failed to load tenant admins");

  const ssaIds = new Set((ssaRes.data || []).map((r: any) => r.user_id));
  const tenantAdminIds = (adminsRes.data || [])
    .map((u: any) => u.id)
    .filter((id: string) => !ssaIds.has(id));

  if (tenantAdminIds.length === 0) {
    return ok(c, { logs: [] });
  }

  const { data, error } = await db
    .from("audit_logs")
    .select("*, users:actor_id(full_name, email, avatar_url, role, tenant_id)")
    .eq("tenant_id", tenantId)
    .in("actor_id", tenantAdminIds)
    .order("created_at", { ascending: false })
    .limit(300);

  if (error) return handleDbError(c, error, "Failed to load tenant audit logs");

  const logs = (data || []).filter(
    (row: any) =>
      row.users?.role === "admin" &&
      row.users?.tenant_id === tenantId &&
      !ssaIds.has(row.actor_id)
  );

  return ok(c, { logs });
});

// ---------------------------------------------------------------------------
// Platform Roles (SSA Sub-Admins) & Bootstrap
// ---------------------------------------------------------------------------

app.get("/admins", async (c) => {
  const db = c.get("db");
  const { data: rolesData, error: rolesErr } = await db
    .from("platform_roles")
    .select("id, user_id, role, created_at, granted_by");

  if (rolesErr) return handleDbError(c, rolesErr, "Failed to load platform admins");
  if (!rolesData || rolesData.length === 0) return ok(c, { admins: [] });

  const userIds = rolesData.map((r: any) => r.user_id);
  const { data: usersData } = await db
    .from("users")
    .select("id, email, full_name")
    .in("id", userIds);

  const userMap = new Map((usersData || []).map((u: any) => [u.id, u]));
  const admins = rolesData.map((r: any) => ({
    ...r,
    user: userMap.get(r.user_id),
  }));

  return ok(c, { admins });
});

app.post("/admins/assign", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const rawTarget = String(body?.target_user || "").trim();
  const role = body?.role;

  if (!rawTarget || !role) {
    return fail(c, 400, "target_user and role are required", "INVALID_INPUT");
  }

  let resolvedUserId = rawTarget;
  if (resolvedUserId.includes("@")) {
    const { data: userLookup, error: lookupErr } = await db
      .from("users")
      .select("id")
      .eq("email", resolvedUserId.toLowerCase())
      .maybeSingle();

    if (lookupErr || !userLookup?.id) {
      return fail(c, 404, "No user registered with that email address", "USER_NOT_FOUND");
    }
    resolvedUserId = userLookup.id;
  }

  const { error: assignErr } = await db.rpc("assign_platform_role", {
    p_user_id: resolvedUserId,
    p_role: role,
  });
  if (assignErr) return handleDbError(c, assignErr, "Failed to assign platform role");

  return ok(c, { assigned: true, user_id: resolvedUserId, role }, 201);
});

app.delete("/admins/:userId", async (c) => {
  const db = c.get("db");
  const userId = c.req.param("userId");

  const { error } = await db.rpc("revoke_platform_role", { p_user_id: userId });
  if (error) return handleDbError(c, error, "Failed to revoke platform role");
  return ok(c, { revoked: true });
});

app.post("/bootstrap-master", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const { error } = await db.rpc("bootstrap_first_master_ssa", {
    p_user_id: auth.userId,
  });
  if (error) return handleDbError(c, error, "Failed to bootstrap Master SSA");
  return ok(c, { bootstrapped: true });
});

Deno.serve(app.fetch);
