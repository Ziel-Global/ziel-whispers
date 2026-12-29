import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, extractBearerToken, type PlatformRole } from "../_shared/auth.ts";
import { createAdminClient, createAnonClient, createCallerClient } from "../_shared/db.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const app = createApiApp("api-auth");

async function loadTenantSetting(
  client: SupabaseClient,
  tenantId: string,
  key: string
): Promise<string | null> {
  const { data } = await client
    .from("system_settings")
    .select("value")
    .eq("tenant_id", tenantId)
    .eq("key", key)
    .maybeSingle();
  return data?.value ?? null;
}

async function resolveTenantByEmail(
  adminClient: SupabaseClient,
  normalizedEmail: string
): Promise<string | null> {
  const { data } = await adminClient
    .from("users")
    .select("tenant_id")
    .ilike("email", normalizedEmail)
    .limit(1)
    .maybeSingle();
  return data?.tenant_id ?? null;
}

async function checkLoginLockout(adminClient: SupabaseClient, normalizedEmail: string) {
  const tenantId = await resolveTenantByEmail(adminClient, normalizedEmail);
  const lockoutMinutesStr = tenantId
    ? await loadTenantSetting(adminClient, tenantId, "lockout_window_minutes")
    : null;
  const maxAttemptsStr = tenantId
    ? await loadTenantSetting(adminClient, tenantId, "max_failed_login_attempts")
    : null;
  const lockoutMinutes = Number(lockoutMinutesStr) || 15;
  const maxAttempts = Number(maxAttemptsStr) || 5;

  const windowAgo = new Date(Date.now() - lockoutMinutes * 60 * 1000).toISOString();
  const { data } = await adminClient
    .from("login_attempts")
    .select("id")
    .eq("email", normalizedEmail)
    .eq("success", false)
    .gte("attempted_at", windowAgo);

  return {
    tenantId,
    locked: (data?.length ?? 0) >= maxAttempts,
  };
}

async function recordLoginAttempt(
  adminClient: SupabaseClient,
  req: Request,
  normalizedEmail: string,
  success: boolean,
  tenantId: string | null
) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    null;
  const row: Record<string, unknown> = {
    email: normalizedEmail,
    success,
    ip_address: ip,
  };
  if (tenantId) row.tenant_id = tenantId;
  await adminClient.from("login_attempts").insert(row);
}

async function loadBootstrapPayload(db: SupabaseClient, userId: string) {
  const [{ data: ssaData }, profileRes, timeoutRes] = await Promise.all([
    db.from("platform_roles").select("role").eq("user_id", userId).maybeSingle(),
    db
      .from("users")
      .select(
        "id, tenant_id, full_name, email, role, department, designation, avatar_url, status, must_change_password, join_date, created_at, working_days, working_days_of_week, overtime_enabled, remote_access, remote_access_from, remote_access_to, restrict_logs, task_timer_enabled"
      )
      .eq("id", userId)
      .maybeSingle(),
    db
      .from("system_settings")
      .select("value")
      .eq("key", "session_timeout_hours")
      .maybeSingle(),
  ]);

  let profile = profileRes.data;
  if (profileRes.error && /task_timer_enabled/i.test(profileRes.error.message || "")) {
    const fallback = await db
      .from("users")
      .select(
        "id, tenant_id, full_name, email, role, department, designation, avatar_url, status, must_change_password, join_date, created_at, working_days, working_days_of_week, overtime_enabled, remote_access, remote_access_from, remote_access_to, restrict_logs"
      )
      .eq("id", userId)
      .maybeSingle();
    profile = fallback.data;
  }

  const platformRole = (ssaData?.role as PlatformRole) ?? null;

  let tenant: Record<string, unknown> | null = null;
  let branding: Record<string, unknown> | null = null;

  if (profile?.tenant_id) {
    const [tenantRes, brandRes] = await Promise.all([
      db
        .from("tenants")
        .select("id, name, slug, status, feature_mode, arabic_enabled, french_enabled")
        .eq("id", profile.tenant_id)
        .maybeSingle(),
      db
        .from("tenant_branding")
        .select("app_name, logo_url, favicon_url, primary_color, secondary_color")
        .eq("tenant_id", profile.tenant_id)
        .maybeSingle(),
    ]);

    if (tenantRes.data) {
      tenant = {
        ...tenantRes.data,
        feature_mode: tenantRes.data.feature_mode || "all",
        arabic_enabled: Boolean(tenantRes.data.arabic_enabled),
        french_enabled: Boolean(tenantRes.data.french_enabled),
      };
    }

    if (brandRes.data) {
      branding = {
        appName: brandRes.data.app_name || "Ziel Whispers",
        logoUrl: brandRes.data.logo_url,
        faviconUrl: brandRes.data.favicon_url,
        primaryColor: brandRes.data.primary_color || "17 84% 52%",
        secondaryColor: brandRes.data.secondary_color || "40 8% 96%",
      };
    }
  }

  const timeoutHours = Number(timeoutRes.data?.value);
  const sessionTimeoutHours =
    timeoutHours && !Number.isNaN(timeoutHours) && timeoutHours > 0 ? timeoutHours : 12;

  return {
    profile,
    tenant,
    branding,
    platform_role: platformRole,
    session_timeout_hours: sessionTimeoutHours,
  };
}

// ---------------------------------------------------------------------------
// Public Auth Routes
// ---------------------------------------------------------------------------

app.get("/health", async (c) => {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("system_settings").select("key").limit(1);
    if (error) {
      return fail(c, 500, "Service temporarily unavailable", "SERVICE_UNAVAILABLE");
    }
    return ok(c, { status: "connected", server_time: new Date().toISOString() });
  } catch {
    return fail(c, 500, "Service temporarily unavailable", "SERVICE_UNAVAILABLE");
  }
});

app.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || !password) {
    return fail(c, 400, "Please enter your email address and password.", "INVALID_INPUT");
  }

  const admin = createAdminClient();
  const { tenantId, locked } = await checkLoginLockout(admin, email);
  if (locked) {
    return fail(
      c,
      429,
      "Your account has been locked due to too many failed attempts. Please try again in 15 minutes.",
      "ACCOUNT_LOCKED"
    );
  }

  const anon = createAnonClient();
  const { data, error } = await anon.auth.signInWithPassword({ email, password });

  if (error || !data?.session || !data?.user) {
    await recordLoginAttempt(admin, c.req.raw, email, false, tenantId);
    return fail(c, 401, error?.message || "Invalid login credentials", "INVALID_CREDENTIALS");
  }

  const callerDb = createCallerClient(data.session.access_token);

  // Platform Super Admins must sign in exclusively at /super-admin/login.
  const { data: ssaRow } = await callerDb
    .from("platform_roles")
    .select("role")
    .eq("user_id", data.user.id)
    .maybeSingle();

  if (ssaRow?.role) {
    await callerDb.auth.signOut();
    await recordLoginAttempt(admin, c.req.raw, email, false, tenantId);
    return fail(c, 401, "Invalid login credentials", "INVALID_CREDENTIALS");
  }

  const bootstrap = await loadBootstrapPayload(callerDb, data.user.id);
  if (bootstrap.profile?.status === "inactive") {
    await callerDb.auth.signOut();
    return fail(
      c,
      403,
      "Your account has been deactivated. Please contact your administrator.",
      "ACCOUNT_INACTIVE"
    );
  }

  await Promise.all([
    recordLoginAttempt(admin, c.req.raw, email, true, tenantId),
    callerDb.from("audit_logs").insert({
      actor_id: data.user.id,
      action: "session.login",
      target_entity: "users",
      target_id: data.user.id,
    }),
  ]);

  return ok(c, {
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
    user: { id: data.user.id, email: data.user.email },
    ...bootstrap,
  });
});

app.post("/sso/send-code", async (c) => {
  const body = await c.req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email) {
    return fail(c, 400, "Please enter your email address.", "INVALID_INPUT");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const res = await fetch(`${supabaseUrl}/functions/v1/sso-send-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const payload = await res.json().catch(() => ({ ok: false, error: "Could not send code" }));

  if (!payload?.ok) {
    return fail(c, 400, payload?.error || "Could not send the code. Please try again.", "SSO_SEND_FAILED");
  }
  return ok(c, {
    already_sent: Boolean(payload.already_sent),
    retry_in: payload.retry_in ?? 60,
  });
});

app.post("/sso/verify", async (c) => {
  const body = await c.req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (!email || !/^\d{6}$/.test(code)) {
    return fail(c, 400, "Please enter a valid 6-digit code.", "INVALID_INPUT");
  }

  const anon = createAnonClient();
  const { data, error } = await anon.auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });

  if (error || !data?.session || !data?.user) {
    return fail(
      c,
      401,
      "Invalid or expired code. Please try again or request a new code.",
      "INVALID_OTP"
    );
  }

  const callerDb = createCallerClient(data.session.access_token);
  await callerDb.from("audit_logs").insert({
    actor_id: data.user.id,
    action: "session.login",
    target_entity: "users",
    target_id: data.user.id,
    metadata: { method: "sso_email_code" },
  });

  const bootstrap = await loadBootstrapPayload(callerDb, data.user.id);
  return ok(c, {
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
    user: { id: data.user.id, email: data.user.email },
    ...bootstrap,
  });
});

app.post("/ssa/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || !password) {
    return fail(c, 400, "Please enter your email and password.", "INVALID_INPUT");
  }

  const admin = createAdminClient();
  const { tenantId, locked } = await checkLoginLockout(admin, email);
  if (locked) {
    return fail(
      c,
      429,
      "Your account has been locked due to too many failed attempts. Please try again in 15 minutes.",
      "ACCOUNT_LOCKED"
    );
  }

  const anon = createAnonClient();
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error || !data?.session || !data?.user) {
    await recordLoginAttempt(admin, c.req.raw, email, false, tenantId);
    return fail(c, 401, error?.message || "Authentication failed", "INVALID_CREDENTIALS");
  }

  const callerDb = createCallerClient(data.session.access_token);
  const { data: ssaData, error: ssaErr } = await callerDb
    .from("platform_roles")
    .select("role")
    .eq("user_id", data.user.id)
    .maybeSingle();

  if (ssaErr || !ssaData?.role) {
    await recordLoginAttempt(admin, c.req.raw, email, false, tenantId);
    await callerDb.auth.signOut();
    return fail(
      c,
      403,
      "Access Denied: This account is not a registered Platform Super Admin.",
      "FORBIDDEN"
    );
  }

  // Trigger server-side OTP email using caller JWT
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const otpRes = await fetch(`${supabaseUrl}/functions/v1/ssa-send-code`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
      apikey: anonKey,
    },
    body: JSON.stringify({}),
  });
  const otpPayload = await otpRes.json().catch(() => ({ ok: false }));

  if (!otpPayload?.ok) {
    await callerDb.auth.signOut();
    return fail(
      c,
      500,
      otpPayload?.error || "Could not send the verification code. Please try again.",
      "OTP_SEND_FAILED"
    );
  }

  return ok(c, {
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
    user: { id: data.user.id, email: data.user.email },
    platform_role: ssaData.role,
  });
});

app.post("/ssa/resend-otp", requireAuth, async (c) => {
  const auth = c.get("auth");
  if (!auth.isSSA) {
    return fail(c, 403, "Platform Super Admin access required.", "FORBIDDEN");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const otpRes = await fetch(`${supabaseUrl}/functions/v1/ssa-send-code`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${auth.accessToken}`,
      apikey: anonKey,
    },
    body: JSON.stringify({}),
  });
  const otpPayload = await otpRes.json().catch(() => ({ ok: false }));

  if (!otpPayload?.ok) {
    return fail(
      c,
      500,
      otpPayload?.error || "Could not send the verification code. Please try again.",
      "OTP_SEND_FAILED"
    );
  }
  return ok(c, { sent: true });
});

app.post("/ssa/verify-otp", requireAuth, async (c) => {
  const auth = c.get("auth");
  if (!auth.isSSA) {
    return fail(c, 403, "Platform Super Admin access required.", "FORBIDDEN");
  }

  const body = await c.req.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    return fail(c, 400, "Please enter the 6-digit verification code", "INVALID_INPUT");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const verifyRes = await fetch(`${supabaseUrl}/functions/v1/ssa-verify-code`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${auth.accessToken}`,
      apikey: anonKey,
    },
    body: JSON.stringify({ code }),
  });
  const verifyPayload = await verifyRes.json().catch(() => ({ ok: false }));

  if (!verifyPayload?.ok) {
    return c.json(
      {
        ok: false,
        error: {
          code: verifyPayload?.restart ? "OTP_RESTART_REQUIRED" : "INVALID_OTP",
          message: verifyPayload?.error || "Could not verify the code. Please try again.",
        },
        restart: Boolean(verifyPayload?.restart),
      },
      400
    );
  }

  const admin = createAdminClient();
  const db = c.get("db");
  await Promise.all([
    recordLoginAttempt(admin, c.req.raw, auth.email.toLowerCase(), true, null),
    db.from("audit_logs").insert({
      actor_id: auth.userId,
      action: "session.login",
      target_entity: "users",
      target_id: auth.userId,
      metadata: {
        portal: "super-admin",
        role: auth.platformRole,
        mfa: "email_otp",
        verified: true,
      },
    }),
  ]);

  return ok(c, { verified: true });
});

app.post("/refresh", async (c) => {
  const body = await c.req.json().catch(() => null);
  const refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : "";
  if (!refreshToken) {
    return fail(c, 400, "Missing refresh token", "INVALID_INPUT");
  }

  const anon = createAnonClient();
  const { data, error } = await anon.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data?.session) {
    return fail(c, 401, "Session expired. Please sign in again.", "SESSION_EXPIRED");
  }

  return ok(c, {
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
  });
});

// ---------------------------------------------------------------------------
// Protected Session Routes
// ---------------------------------------------------------------------------

app.get("/me", requireAuth, async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const bootstrap = await loadBootstrapPayload(db, auth.userId);
  return ok(c, {
    user: { id: auth.userId, email: auth.email },
    ...bootstrap,
  });
});

app.get("/heartbeat", requireAuth, async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const { data: userData } = await db
    .from("users")
    .select("status, tenant_id")
    .eq("id", auth.userId)
    .maybeSingle();

  let tenantStatus: string | null = null;
  const tenantId = userData?.tenant_id ?? auth.tenantId;
  if (tenantId) {
    const { data: tData } = await db
      .from("tenants")
      .select("status")
      .eq("id", tenantId)
      .maybeSingle();
    tenantStatus = tData?.status ?? null;
  }

  return ok(c, {
    user_status: userData?.status ?? null,
    tenant_status: tenantStatus,
  });
});

app.post("/set-password", requireAuth, async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : "";

  if (password.length < 8) {
    return fail(c, 400, "Password must be at least 8 characters.", "WEAK_PASSWORD");
  }
  if (!/[0-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
    return fail(
      c,
      400,
      "Password must include at least one number and one special character.",
      "WEAK_PASSWORD"
    );
  }

  const admin = createAdminClient();
  const { error: authErr } = await admin.auth.admin.updateUserById(auth.userId, { password });
  if (authErr) {
    return handleDbError(c, authErr, "Failed to update password");
  }

  const { error: profileErr } = await db
    .from("users")
    .update({ must_change_password: false })
    .eq("id", auth.userId);
  if (profileErr) {
    return handleDbError(c, profileErr, "Failed to update account password flag");
  }

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.password_set",
    target_entity: "users",
    target_id: auth.userId,
  });

  return ok(c, { updated: true });
});

app.post("/logout", async (c) => {
  const token = extractBearerToken(c.req.raw);
  if (token) {
    const db = createCallerClient(token);
    const { data } = await db.auth.getUser(token);
    if (data?.user?.id) {
      await db.from("audit_logs").insert({
        actor_id: data.user.id,
        action: "session.logout",
        target_entity: "users",
        target_id: data.user.id,
      });
    }
    await db.auth.signOut().catch(() => {});
  }
  return ok(c, { signed_out: true });
});

Deno.serve(app.fetch);
