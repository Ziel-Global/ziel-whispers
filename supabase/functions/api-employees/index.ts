import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import { createAdminClient, createAnonClient, createCallerClient } from "../_shared/db.ts";

const app = createApiApp("api-employees");

const CLIENT_ROLES = new Set(["client", "client member"]);

const isClientRole = (role?: string | null): boolean =>
  CLIENT_ROLES.has((role || "").toLowerCase().trim());

function addDaysToDateStr(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function normalizeWorkingDaysOfWeek(
  raw: unknown,
  workingDaysCount = 5
): number[] {
  if (Array.isArray(raw) && raw.length > 0) {
    const cleaned = Array.from(
      new Set(
        raw
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    if (cleaned.length > 0) return cleaned;
  }
  if (workingDaysCount === 6) return [1, 2, 3, 4, 5, 6];
  if (workingDaysCount === 7) return [0, 1, 2, 3, 4, 5, 6];
  return [1, 2, 3, 4, 5];
}

function countWorkingDaysInRange(
  startDate: string,
  endDate: string,
  workingDaysOfWeek: number[]
): number {
  const allowed = new Set(workingDaysOfWeek);
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    if (allowed.has(cur.getUTCDay())) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

async function verifyTargetInCallerTenant(
  db: any,
  adminClient: any,
  targetUserId: string
): Promise<{ ok: boolean; tenantId?: string; error?: string }> {
  const { data: callerTenantId } = await db.rpc("user_tenant_id");
  const { data: target } = await adminClient
    .from("users")
    .select("tenant_id")
    .eq("id", targetUserId)
    .maybeSingle();

  if (!callerTenantId || !target || target.tenant_id !== callerTenantId) {
    return { ok: false, error: "User not found in your workspace" };
  }
  return { ok: true, tenantId: callerTenantId };
}

function buildClientWelcomeEmailHtml(
  fullName: string,
  email: string,
  userPassword: string,
  loginLink: string
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>You've been invited to Ziel Logs</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#000000;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
          <tr>
            <td style="padding:28px 40px;background:#1c1c1f;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">Ziel Logs</h1>
                    <p style="margin:4px 0 0;font-size:12px;color:#a0a0a0;font-weight:500;letter-spacing:0.5px;text-transform:uppercase;">Client Portal Access</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background:#d0ff71;"></td>
          </tr>
          <tr>
            <td style="padding:36px 40px;">
              <h2 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#000000;">Welcome, ${fullName}!</h2>
              <p style="margin:0 0 20px;font-size:14px;color:#737373;line-height:1.6;">
                You have been invited to the <strong style="color:#000000;">Ziel Logs</strong> client portal.<br/>
                You can now view your projects and track progress in real time.
              </p>
              <table cellpadding="0" cellspacing="0" style="background:#f5f5f5;border-radius:8px;border:1px solid #e5e5e5;width:100%;margin-bottom:16px;">
                <tr>
                  <td style="padding:16px 20px;border-bottom:1px solid #e5e5e5;">
                    <p style="margin:0 0 4px;font-size:12px;color:#737373;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Account email</p>
                    <p style="margin:0;font-size:15px;color:#000000;font-weight:500;">${email}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 20px;">
                    <p style="margin:0 0 4px;font-size:12px;color:#737373;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">One-time password</p>
                    <p style="margin:0;font-size:15px;color:#000000;font-weight:500;font-family:monospace;letter-spacing:1px;">${userPassword}</p>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 4px;font-size:14px;color:#737373;line-height:1.6;">
                This is a <strong style="color:#000000;">one-time password</strong>. Please sign in using the credentials above and create a new password of your choice when prompted.
              </p>
              <table cellpadding="0" cellspacing="0" style="margin-top:24px;">
                <tr>
                  <td style="border-radius:8px;background:#d0ff71;">
                    <a href="${loginLink}" target="_blank" style="display:inline-block;padding:14px 36px;font-size:15px;font-weight:700;color:#000000;text-decoration:none;letter-spacing:-0.2px;border-radius:8px;">
                      Sign In to Your Account →
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 40px;border-top:1px solid #e5e5e5;background:#fafafa;">
              <p style="margin:0;font-size:12px;color:#a3a3a3;">
                This invitation was sent by <strong style="color:#737373;">Ziel Admin</strong>. If you did not expect this email, you can safely ignore it.
              </p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:11px;color:#a3a3a3;">© Ziel Logs · Client Portal</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

app.use("*", requireAuth, async (c, next) => {
  const auth = c.get("auth");
  c.set("db", createCallerClient(auth.accessToken));
  await next();
});

// ---------------------------------------------------------------------------
// Directory & Reference Lists
// ---------------------------------------------------------------------------

app.get("/directory", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const [usersRes, membershipsRes, platformRes] = await Promise.all([
    db.from("users").select("*").order("full_name", { ascending: true }),
    db.from("project_members").select("user_id, projects(clients(*))").is("removed_at", null),
    auth.isSSA
      ? db.from("platform_roles").select("user_id")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load employees");
  if (membershipsRes.error) {
    return handleDbError(c, membershipsRes.error, "Failed to load client member mappings");
  }

  const clientsOf: Record<string, any[]> = {};
  (membershipsRes.data || []).forEach((row: any) => {
    const client = row.projects?.clients;
    if (!client) return;
    if (!clientsOf[row.user_id]) clientsOf[row.user_id] = [];
    if (!clientsOf[row.user_id].some((x) => x.id === client.id)) {
      clientsOf[row.user_id].push(client);
    }
  });

  const platformAdminIds = (platformRes.data || []).map((r: any) => r.user_id as string);

  return ok(c, {
    employees: usersRes.data || [],
    platformAdminIds,
    clientsOf,
  });
});

app.get("/client-assignable-projects", async (c) => {
  const db = c.get("db");
  const { data, error } = await db
    .from("projects")
    .select("id, name")
    .in("status", ["active", "on_hold"])
    .order("name");
  if (error) return handleDbError(c, error, "Failed to load projects");
  return ok(c, { projects: data || [] });
});

app.get("/log-eligible", requireRoles(["admin", "project_manager", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const { data, error } = await db
    .from("users")
    .select("id, full_name, role, overtime_enabled, working_days, working_days_of_week")
    .eq("status", "active")
    .neq("role", "admin")
    .order("full_name");
  if (error) return handleDbError(c, error, "Failed to load log-eligible employees");

  const employees = (data || []).filter((u: any) => !isClientRole(u.role));
  return ok(c, { employees });
});

// ---------------------------------------------------------------------------
// Self-Service Profile (/me)
// ---------------------------------------------------------------------------

app.get("/me", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const { data, error } = await db.from("users").select("*").eq("id", auth.userId).single();
  if (error) return handleDbError(c, error, "Failed to load profile");
  return ok(c, { employee: data });
});

app.patch("/me", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid profile payload", "INVALID_INPUT");
  }

  const updates: Record<string, unknown> = {};
  if ("phone" in body) updates.phone = body.phone || null;
  if ("avatar_url" in body && body.avatar_url) updates.avatar_url = body.avatar_url;

  const { error } = await db.from("users").update(updates).eq("id", auth.userId);
  if (error) return handleDbError(c, error, "Failed to update profile");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.profile_updated",
    target_entity: "users",
    target_id: auth.userId,
  });

  return ok(c, { updated: true });
});

app.post("/me/change-password", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  const currentPassword = String(body?.current_password || "");
  const newPassword = String(body?.new_password || "");
  if (!currentPassword || !newPassword) {
    return fail(c, 400, "Current and new password are required", "INVALID_INPUT");
  }
  if (newPassword.length < 8 || !/[0-9]/.test(newPassword) || !/[^a-zA-Z0-9]/.test(newPassword)) {
    return fail(
      c,
      400,
      "Password must be at least 8 characters and include a number and special character",
      "INVALID_PASSWORD"
    );
  }

  const { data: userRow, error: userErr } = await db
    .from("users")
    .select("email")
    .eq("id", auth.userId)
    .single();
  if (userErr || !userRow?.email) {
    return handleDbError(c, userErr, "Unable to verify current account");
  }

  const anonClient = createAnonClient();
  const { error: signInErr } = await anonClient.auth.signInWithPassword({
    email: userRow.email,
    password: currentPassword,
  });
  if (signInErr) {
    return fail(c, 400, "Current password is incorrect", "INVALID_CURRENT_PASSWORD");
  }

  const adminClient = createAdminClient();
  const { error: updateErr } = await adminClient.auth.admin.updateUserById(auth.userId, {
    password: newPassword,
  });
  if (updateErr) {
    return fail(c, 400, updateErr.message || "Failed to update password", "PASSWORD_UPDATE_FAILED");
  }

  await db.from("users").update({ must_change_password: false }).eq("id", auth.userId);
  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.password_changed",
    target_entity: "users",
    target_id: auth.userId,
  });

  return ok(c, { updated: true });
});

// ---------------------------------------------------------------------------
// Invite User (Staff, Client Member, CSV Bulk Import)
// ---------------------------------------------------------------------------

app.post("/invite", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid invite payload", "INVALID_INPUT");
  }

  const {
    email,
    full_name,
    department,
    designation,
    employment_type,
    join_date,
    role,
    phone,
    shift_start,
    shift_end,
    reminder_offset_minutes,
    password,
    app_url,
    working_days,
    working_days_of_week,
    translations,
    project_ids,
  } = body;

  const resolvedWorkingDays =
    working_days !== undefined && working_days !== null && working_days !== ""
      ? Number(working_days)
      : 5;
  if (!Number.isInteger(resolvedWorkingDays) || resolvedWorkingDays < 1 || resolvedWorkingDays > 7) {
    return fail(c, 400, "working_days must be a whole number between 1 and 7", "INVALID_INPUT");
  }

  let resolvedWorkingDaysOfWeek: number[];
  if (Array.isArray(working_days_of_week) && working_days_of_week.length > 0) {
    const cleaned = Array.from(
      new Set(
        working_days_of_week
          .map((d: unknown) => Number(d))
          .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    if (cleaned.length !== resolvedWorkingDays) {
      return fail(
        c,
        400,
        `Selected working days count (${cleaned.length}) must match working_days (${resolvedWorkingDays})`,
        "INVALID_INPUT"
      );
    }
    resolvedWorkingDaysOfWeek = cleaned;
  } else if (resolvedWorkingDays === 5) {
    resolvedWorkingDaysOfWeek = [1, 2, 3, 4, 5];
  } else if (resolvedWorkingDays === 6) {
    resolvedWorkingDaysOfWeek = [1, 2, 3, 4, 5, 6];
  } else if (resolvedWorkingDays === 7) {
    resolvedWorkingDaysOfWeek = [0, 1, 2, 3, 4, 5, 6];
  } else {
    return fail(
      c,
      400,
      "Please specify working_days_of_week matching the selected number of working days",
      "INVALID_INPUT"
    );
  }

  if (!email || !full_name || !department || !designation || !employment_type || !join_date) {
    return fail(
      c,
      400,
      "Missing required fields: email, full_name, department, designation, employment_type, join_date",
      "INVALID_INPUT"
    );
  }

  const userPassword =
    password && String(password).length >= 8
      ? String(password)
      : crypto.randomUUID().slice(0, 12) + "A1!";

  const { data: callerTenantId } = await db.rpc("user_tenant_id");
  if (!callerTenantId) {
    return fail(c, 400, "Could not resolve your workspace (tenant)", "TENANT_REQUIRED");
  }

  const adminClient = createAdminClient();
  const { data: settingsRows } = await adminClient
    .from("system_settings")
    .select("key, value")
    .eq("tenant_id", callerTenantId)
    .in("key", ["default_shift_start", "default_shift_end", "reminder_offset_minutes"]);

  const settingsMap: Record<string, string> = {};
  (settingsRows || []).forEach((s: any) => {
    settingsMap[s.key] = s.value;
  });

  const fallbackShiftStart = settingsMap["default_shift_start"] || null;
  const fallbackShiftEnd = settingsMap["default_shift_end"] || null;
  const fallbackReminder = Number(settingsMap["reminder_offset_minutes"]) || null;

  if (
    (!shift_start && !fallbackShiftStart) ||
    (!shift_end && !fallbackShiftEnd) ||
    (!reminder_offset_minutes && !fallbackReminder)
  ) {
    return fail(
      c,
      400,
      "Default shift/reminder settings are not configured. Please configure them in Settings before inviting users.",
      "MISSING_SETTINGS"
    );
  }

  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password: userPassword,
    email_confirm: true,
  });

  if (authError || !authData?.user?.id) {
    return fail(c, 400, authError?.message || "Failed to create auth account", "AUTH_CREATE_FAILED");
  }

  const userId = authData.user.id;
  const profileData: Record<string, unknown> = {
    id: userId,
    tenant_id: callerTenantId,
    email,
    full_name,
    department,
    designation,
    employment_type,
    join_date,
    role: role || "employee",
    phone: phone || null,
    shift_start: shift_start || fallbackShiftStart,
    shift_end: shift_end || fallbackShiftEnd,
    reminder_offset_minutes: reminder_offset_minutes || fallbackReminder,
    working_days: resolvedWorkingDays,
    working_days_of_week: resolvedWorkingDaysOfWeek,
    must_change_password: true,
    status: "active",
    created_by: auth.userId,
  };
  if (translations && typeof translations === "object" && Object.keys(translations).length > 0) {
    profileData.translations = translations;
  }

  const { error: upsertError } = await adminClient
    .from("users")
    .upsert(profileData, { onConflict: "id" });

  if (upsertError) {
    await adminClient.auth.admin.deleteUser(userId);
    return handleDbError(c, upsertError, "Failed to save user profile");
  }

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.created",
    target_entity: "users",
    target_id: userId,
    metadata: { email, full_name, role: role || "employee" },
  });

  // Assign client member to selected projects if provided
  const selectedProjectIds: string[] = Array.isArray(project_ids) ? project_ids : [];
  if (selectedProjectIds.length > 0) {
    for (const projectId of selectedProjectIds) {
      let roleId: string | null = null;
      const { data: existingRole } = await db
        .from("project_roles")
        .select("id")
        .eq("project_id", projectId)
        .eq("name", "Client")
        .maybeSingle();

      if (existingRole?.id) {
        roleId = existingRole.id;
      } else {
        const { data: newRole } = await db
          .from("project_roles")
          .insert({ project_id: projectId, name: "Client" })
          .select("id")
          .single();
        roleId = newRole?.id || null;
      }

      await db.from("project_members").insert({
        project_id: projectId,
        user_id: userId,
        project_role_id: roleId,
      });

      await db.from("audit_logs").insert({
        actor_id: auth.userId,
        action: "project.member_added",
        target_entity: "project_members",
        target_id: projectId,
        metadata: { user_id: userId, via: "client_member_creation" },
      });
    }
  }

  // Send branded welcome email for Client / Client Member
  if (designation === "Client" || designation === "Client Member") {
    const loginLink = `${app_url || "http://localhost:8080"}/login`;
    const emailHtml = buildClientWelcomeEmailHtml(full_name, email, userPassword, loginLink);
    try {
      await adminClient.functions.invoke("send-email", {
        body: {
          to: email,
          subject: "You've been invited to Ziel Logs — Sign in with your one-time password",
          html: emailHtml,
          fromName: "Ziel Admin",
        },
      });
    } catch (emailErr) {
      console.error("Failed to send client welcome email:", emailErr);
    }
  }

  return ok(c, { user_id: userId, email }, 201);
});

// ---------------------------------------------------------------------------
// Work Log Deletion (from Employee Profile Work Logs tab)
// ---------------------------------------------------------------------------

app.delete("/work-logs/:logId", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const logId = c.req.param("logId");

  const { error } = await db.from("daily_logs").delete().eq("id", logId);
  if (error) return handleDbError(c, error, "Failed to delete log entry");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "log.deleted",
    target_entity: "daily_logs",
    target_id: logId,
  });

  return ok(c, { deleted: true });
});

app.post("/work-logs/bulk-delete", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const ids: string[] = Array.isArray(body?.ids)
    ? body.ids.filter((x: unknown): x is string => typeof x === "string" && x.length > 0)
    : [];
  if (ids.length === 0) return fail(c, 400, "No log IDs provided", "INVALID_INPUT");

  const { error } = await db.from("daily_logs").delete().in("id", ids);
  if (error) return handleDbError(c, error, "Failed to delete logs");

  await db.from("audit_logs").insert(
    ids.map((logId) => ({
      actor_id: auth.userId,
      action: "log.deleted",
      target_entity: "daily_logs",
      target_id: logId,
    }))
  );

  return ok(c, { deletedCount: ids.length });
});

// ---------------------------------------------------------------------------
// Employee Detail, Profile Edits & Admin Actions (/:id)
// ---------------------------------------------------------------------------

app.get("/:id", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");

  const { data: employee, error } = await db.from("users").select("*").eq("id", id).single();
  if (error) return handleDbError(c, error, "Failed to load employee");

  let clientProjectIds: string[] = [];
  if (isClientRole(employee?.role)) {
    const { data: memberships } = await db
      .from("project_members")
      .select("project_id")
      .eq("user_id", id)
      .is("removed_at", null);
    clientProjectIds = (memberships || []).map((m: any) => m.project_id as string);
  }

  return ok(c, { employee, clientProjectIds });
});

app.patch("/:id", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid update payload", "INVALID_INPUT");
  }

  const { sync_client_projects, project_ids, ...userUpdates } = body as Record<string, any>;

  const { error } = await db.from("users").update(userUpdates).eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update employee profile");

  if (sync_client_projects && Array.isArray(project_ids)) {
    const { data: currentMemberships } = await db
      .from("project_members")
      .select("project_id")
      .eq("user_id", id)
      .is("removed_at", null);

    const currentIds = (currentMemberships || []).map((m: any) => m.project_id as string);
    const newIds: string[] = project_ids;

    const toRemove = currentIds.filter((pId) => !newIds.includes(pId));
    const toAdd = newIds.filter((pId) => !currentIds.includes(pId));

    if (toRemove.length > 0) {
      const { error: removeErr } = await db
        .from("project_members")
        .update({ removed_at: new Date().toISOString() })
        .eq("user_id", id)
        .in("project_id", toRemove)
        .is("removed_at", null);
      if (removeErr) return handleDbError(c, removeErr, "Failed to remove client project memberships");
    }

    for (const newProjectId of toAdd) {
      let roleId: string | null = null;
      const { data: existingRole } = await db
        .from("project_roles")
        .select("id")
        .eq("project_id", newProjectId)
        .eq("name", "Client")
        .maybeSingle();

      if (existingRole?.id) {
        roleId = existingRole.id;
      } else {
        const { data: newRole } = await db
          .from("project_roles")
          .insert({ project_id: newProjectId, name: "Client" })
          .select("id")
          .single();
        roleId = newRole?.id || null;
      }

      const { data: existingMember, error: lookupErr } = await db
        .from("project_members")
        .select("id, removed_at")
        .eq("project_id", newProjectId)
        .eq("user_id", id)
        .maybeSingle();
      if (lookupErr) return handleDbError(c, lookupErr, "Failed to check project membership");

      if (existingMember) {
        if (existingMember.removed_at) {
          const { error: reactErr } = await db
            .from("project_members")
            .update({ removed_at: null, project_role_id: roleId })
            .eq("id", existingMember.id);
          if (reactErr) return handleDbError(c, reactErr, "Failed to reactivate project membership");
        }
      } else {
        const { error: insErr } = await db.from("project_members").insert({
          project_id: newProjectId,
          user_id: id,
          project_role_id: roleId,
        });
        if (insErr) return handleDbError(c, insErr, "Failed to assign client to project");
      }
    }
  }

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.updated",
    target_entity: "users",
    target_id: id,
  });

  return ok(c, { id });
});

app.post("/:id/status", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const action = body?.action;
  if (action !== "deactivate" && action !== "reactivate") {
    return fail(c, 400, "action must be 'deactivate' or 'reactivate'", "INVALID_INPUT");
  }

  const adminClient = createAdminClient();
  const scope = await verifyTargetInCallerTenant(db, adminClient, id);
  if (!scope.ok) return fail(c, 404, scope.error!, "NOT_FOUND");

  const nextStatus = action === "deactivate" ? "inactive" : "active";
  const banDuration = action === "deactivate" ? "876600h" : "none";

  const { error: updErr } = await adminClient
    .from("users")
    .update({ status: nextStatus })
    .eq("id", id);
  if (updErr) return handleDbError(c, updErr, "Failed to update user status");

  await adminClient.auth.admin.updateUserById(id, { ban_duration: banDuration });

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: action === "deactivate" ? "user.deactivated" : "user.reactivated",
    target_entity: "users",
    target_id: id,
  });

  return ok(c, { updated: true, status: nextStatus });
});

app.post("/:id/oversight", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const enabled = Boolean(body?.enabled);

  const adminClient = createAdminClient();
  const scope = await verifyTargetInCallerTenant(db, adminClient, id);
  if (!scope.ok) return fail(c, 404, scope.error!, "NOT_FOUND");

  const { error } = await adminClient
    .from("users")
    .update({ is_oversight: enabled })
    .eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update oversight status");

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: enabled ? "user.oversight_on" : "user.oversight_off",
    target_entity: "users",
    target_id: id,
  });

  return ok(c, { updated: true, is_oversight: enabled });
});

app.post("/:id/email", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const newEmail = String(body?.new_email || "").trim();
  if (!newEmail) return fail(c, 400, "Missing new_email", "INVALID_INPUT");

  const adminClient = createAdminClient();
  const scope = await verifyTargetInCallerTenant(db, adminClient, id);
  if (!scope.ok) return fail(c, 404, scope.error!, "NOT_FOUND");

  const { error: authErr } = await adminClient.auth.admin.updateUserById(id, {
    email: newEmail,
  });
  if (authErr) return fail(c, 400, authErr.message || "Failed to update auth email", "EMAIL_UPDATE_FAILED");

  const { error: dbErr } = await adminClient
    .from("users")
    .update({ email: newEmail })
    .eq("id", id);
  if (dbErr) return handleDbError(c, dbErr, "Failed to update user email");

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.email_changed",
    target_entity: "users",
    target_id: id,
    metadata: { new_email: newEmail },
  });

  return ok(c, { updated: true, email: newEmail });
});

app.post("/:id/password", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const newPassword = String(body?.new_password || "");

  if (newPassword.length < 8) {
    return fail(c, 400, "Password must be at least 8 characters", "INVALID_PASSWORD");
  }
  if (!/[0-9]/.test(newPassword) || !/[^a-zA-Z0-9]/.test(newPassword)) {
    return fail(c, 400, "Password must contain a number and a special character", "INVALID_PASSWORD");
  }

  const adminClient = createAdminClient();
  const scope = await verifyTargetInCallerTenant(db, adminClient, id);
  if (!scope.ok) return fail(c, 404, scope.error!, "NOT_FOUND");

  const { error: authErr } = await adminClient.auth.admin.updateUserById(id, {
    password: newPassword,
  });
  if (authErr) return fail(c, 400, authErr.message || "Failed to set password", "PASSWORD_SET_FAILED");

  await adminClient.from("users").update({ must_change_password: false }).eq("id", id);

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.password_set_by_admin",
    target_entity: "users",
    target_id: id,
  });

  return ok(c, { updated: true });
});

app.delete("/:id", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");

  if (id === auth.userId) {
    return fail(c, 400, "You cannot delete your own account", "CANNOT_DELETE_SELF");
  }

  const adminClient = createAdminClient();
  const scope = await verifyTargetInCallerTenant(db, adminClient, id);
  if (!scope.ok) return fail(c, 404, scope.error!, "NOT_FOUND");

  // 1. Try fast PostgreSQL RPC first
  const { error: rpcErr } = await db.rpc("delete_user_complete", { target_user_id: id });
  if (!rpcErr) {
    return ok(c, { deleted: true });
  }

  // 2. Fallback to full cascading admin delete
  const relatedDeletes = [
    { table: "project_members", col: "user_id" },
    { table: "auto_clockout_acks", col: "user_id" },
    { table: "audit_logs", col: "actor_id" },
    { table: "audit_logs", col: "target_id" },
    { table: "attendance", col: "user_id" },
    { table: "daily_logs", col: "user_id" },
    { table: "leave_requests", col: "user_id" },
    { table: "notifications", col: "user_id" },
    { table: "leave_balances", col: "user_id" },
    { table: "announcement_reads", col: "user_id" },
    { table: "announcements", col: "created_by" },
    { table: "time_entries", col: "user_id" },
    { table: "missed_logs", col: "user_id" },
    { table: "remote_work_requests", col: "user_id" },
  ];

  await Promise.all(
    relatedDeletes.map(async (d) => {
      const { error: relErr } = await adminClient.from(d.table).delete().eq(d.col, id);
      if (relErr) console.warn(`api-employees delete: failed ${d.table}:`, relErr.message);
    })
  );

  const nullifyRefs = [
    { table: "attendance", col: "edited_by" },
    { table: "leave_requests", col: "reviewed_by" },
    { table: "remote_work_requests", col: "reviewed_by" },
    { table: "clients", col: "created_by" },
    { table: "projects", col: "created_by" },
    { table: "users", col: "created_by" },
    { table: "system_settings", col: "updated_by" },
    { table: "tasks", col: "assigned_to" },
    { table: "tasks", col: "created_by" },
    { table: "task_comments", col: "author_id" },
    { table: "task_blockers", col: "raised_by" },
    { table: "task_blockers", col: "resolved_by" },
    { table: "task_status_history", col: "changed_by" },
    { table: "task_dependencies", col: "created_by" },
    { table: "project_status_updates", col: "author_id" },
    { table: "goals", col: "created_by" },
    { table: "goal_resources", col: "user_id" },
    { table: "workflow_templates", col: "created_by" },
  ];

  await Promise.all(
    nullifyRefs.map(async (r) => {
      const { error: refErr } = await adminClient
        .from(r.table)
        .update({ [r.col]: null })
        .eq(r.col, id);
      if (refErr) console.warn(`api-employees delete: failed nullify ${r.table}.${r.col}:`, refErr.message);
    })
  );

  const { error: dbErr } = await adminClient.from("users").delete().eq("id", id).maybeSingle();
  if (dbErr) return handleDbError(c, dbErr, "Failed to delete user record");

  const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(id);
  if (delAuthErr) {
    return fail(c, 500, delAuthErr.message || "Failed to delete auth account", "AUTH_DELETE_FAILED");
  }

  await adminClient.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "user.deleted",
    target_entity: "users",
    target_id: id,
  });

  return ok(c, { deleted: true });
});

app.patch("/:id/log-edit-days", requireRoles(["admin"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const val = body?.log_edit_days === null || body?.log_edit_days === undefined || body?.log_edit_days === ""
    ? null
    : Number(body.log_edit_days);

  const { error } = await db.from("users").update({ log_edit_days: val }).eq("id", id);
  if (error) return handleDbError(c, error, "Failed to update log edit days");
  return ok(c, { updated: true });
});

app.patch("/:id/access-controls", requireRoles(["admin"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return fail(c, 400, "Invalid access controls payload", "INVALID_INPUT");
  }

  const { data: employee, error: empErr } = await db
    .from("users")
    .select("id, role, task_timer_enabled, working_days, working_days_of_week")
    .eq("id", id)
    .single();
  if (empErr || !employee) return handleDbError(c, empErr, "Employee not found");

  const remoteAccess = Boolean(body.remote_access);
  const remoteAccessFrom = remoteAccess ? body.remote_access_from || null : null;
  const remoteAccessTo = remoteAccess ? body.remote_access_to || null : null;
  const isOnLeave = Boolean(body.is_on_leave);
  const isOnLeaveFrom = isOnLeave ? body.is_on_leave_from || null : null;
  const isOnLeaveTo = isOnLeave ? body.is_on_leave_to || null : null;

  const isTimerEligible = ["employee", "project_manager", "hr_manager"].includes(employee.role);
  const prevTaskTimerEnabled = employee.task_timer_enabled ?? true;
  const nextTaskTimerEnabled = Boolean(body.task_timer_enabled ?? true);

  const updates: Record<string, unknown> = {
    remote_access: remoteAccess,
    remote_access_from: remoteAccessFrom,
    remote_access_to: remoteAccessTo,
    remote_access_bulk: null,
    is_on_leave: isOnLeave,
    is_on_leave_from: isOnLeaveFrom,
    is_on_leave_to: isOnLeaveTo,
  };

  if (["employee", "project_manager", "hr_manager", "manager"].includes(employee.role)) {
    updates.restrict_logs = Boolean(body.restrict_logs ?? true);
  }
  if (isTimerEligible) {
    updates.task_timer_enabled = nextTaskTimerEnabled;
  }

  const { error: updErr } = await db.from("users").update(updates).eq("id", id);
  if (updErr) return handleDbError(c, updErr, "Failed to save access controls");

  if (isTimerEligible && prevTaskTimerEnabled !== nextTaskTimerEnabled) {
    await db.from("audit_logs").insert({
      actor_id: auth.userId,
      action: "user.task_timer_enabled_changed",
      target_entity: "users",
      target_id: id,
      metadata: {
        previous_task_timer_enabled: prevTaskTimerEnabled,
        new_task_timer_enabled: nextTaskTimerEnabled,
        previous_logging_mode: prevTaskTimerEnabled ? "task_based" : "manual",
        new_logging_mode: nextTaskTimerEnabled ? "task_based" : "manual",
      },
    });
  }

  if (isOnLeave && isOnLeaveFrom && isOnLeaveTo) {
    const empDaysOfWeek = normalizeWorkingDaysOfWeek(
      employee.working_days_of_week,
      employee.working_days || 5
    );
    const daysCount = Math.max(
      1,
      countWorkingDaysInRange(isOnLeaveFrom, isOnLeaveTo, empDaysOfWeek)
    );

    const [defaultTypeRes, existingReqRes] = await Promise.all([
      db.from("leave_types").select("id").limit(1).maybeSingle(),
      db
        .from("leave_requests")
        .select("id")
        .eq("user_id", id)
        .eq("reason", "Admin Granted Leave (Access Controls)")
        .maybeSingle(),
    ]);

    if (existingReqRes.data?.id) {
      await db
        .from("leave_requests")
        .update({
          start_date: isOnLeaveFrom,
          end_date: isOnLeaveTo,
          days_count: daysCount,
          status: "approved",
          reviewed_by: auth.userId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", existingReqRes.data.id);
    } else {
      await db.from("leave_requests").insert({
        user_id: id,
        leave_type_id: defaultTypeRes.data?.id || null,
        start_date: isOnLeaveFrom,
        end_date: isOnLeaveTo,
        days_count: daysCount,
        status: "approved",
        reason: "Admin Granted Leave (Access Controls)",
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString(),
      });
    }
  } else {
    await db
      .from("leave_requests")
      .delete()
      .eq("user_id", id)
      .eq("reason", "Admin Granted Leave (Access Controls)");
  }

  return ok(c, { updated: true });
});

// ---------------------------------------------------------------------------
// Employee Profile Tabs (Work Logs, Projects, Monthly Summary, Today Leave, Cards)
// ---------------------------------------------------------------------------

app.get("/:id/work-logs", requireRoles(["admin"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const date = c.req.query("date") || "";
  const projectId = c.req.query("projectId") || "all";
  const activity = c.req.query("activity") || "all";

  let query = db
    .from("daily_logs")
    .select("*, projects(name), tasks(title)")
    .eq("user_id", id)
    .eq("status", "submitted")
    .order("log_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (date) query = query.eq("log_date", date);
  if (projectId === "__misc__") {
    query = query.is("project_id", null);
  } else if (projectId !== "all") {
    query = query.eq("project_id", projectId);
  }
  if (activity !== "all") {
    query = query.eq("category", activity);
  }

  const { data, error } = await query;
  if (error) return handleDbError(c, error, "Failed to load work logs");
  return ok(c, { logs: data || [] });
});

app.get("/:id/projects", requireRoles(["admin"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");

  const { data, error } = await db
    .from("project_members")
    .select("assigned_at, projects(id, name, status, clients(name)), project_roles(name)")
    .eq("user_id", id)
    .is("removed_at", null);
  if (error) return handleDbError(c, error, "Failed to load employee projects");

  const mapped = (data || [])
    .map((m: any) => ({
      ...m.projects,
      client_name: m.projects?.clients?.name || null,
      project_role: m.project_roles?.name,
      assigned_at: m.assigned_at,
      logged_hours: 0,
    }))
    .filter((p: any) => p.id);

  if (mapped.length === 0) return ok(c, { projects: [] });

  const projectIds = mapped.map((p: any) => p.id);
  const { data: logs } = await db
    .from("daily_logs")
    .select("project_id, hours")
    .eq("user_id", id)
    .in("project_id", projectIds);

  const hoursByProject: Record<string, number> = {};
  (logs || []).forEach((l: any) => {
    hoursByProject[l.project_id] = (hoursByProject[l.project_id] || 0) + Number(l.hours || 0);
  });

  const projects = mapped.map((p: any) => ({
    ...p,
    logged_hours: Math.round((hoursByProject[p.id] || 0) * 10) / 10,
  }));

  return ok(c, { projects });
});

app.get("/:id/monthly-summary", requireRoles(["admin"]), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const monthStart = c.req.query("monthStart");
  const monthEnd = c.req.query("monthEnd");
  if (!monthStart || !monthEnd) {
    return fail(c, 400, "monthStart and monthEnd are required", "INVALID_INPUT");
  }

  const [logsRes, leavesRes, attRes] = await Promise.all([
    db
      .from("daily_logs")
      .select("hours, is_overtime, log_date")
      .eq("user_id", id)
      .eq("status", "submitted")
      .gte("log_date", monthStart)
      .lte("log_date", monthEnd),
    db
      .from("leave_requests")
      .select("start_date, end_date")
      .eq("user_id", id)
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart),
    db
      .from("attendance")
      .select("date, clock_in, clock_out")
      .eq("user_id", id)
      .gte("date", monthStart)
      .lte("date", monthEnd)
      .order("clock_in", { ascending: true }),
  ]);

  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load monthly logs");
  if (leavesRes.error) return handleDbError(c, leavesRes.error, "Failed to load monthly leaves");
  if (attRes.error) return handleDbError(c, attRes.error, "Failed to load monthly attendance");

  return ok(c, {
    monthlyLogs: logsRes.data || [],
    monthlyLeaves: leavesRes.data || [],
    monthlyAttendance: attRes.data || [],
  });
});

app.get("/:id/today-leave", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const today = c.req.query("today");
  if (!today) return fail(c, 400, "today is required", "INVALID_INPUT");

  const minD = addDaysToDateStr(today, -1);
  const maxD = addDaysToDateStr(today, 1);

  const { data, error } = await db
    .from("leave_requests")
    .select("id, start_date, end_date, days_count, hours, start_time, end_time, status")
    .eq("user_id", id)
    .eq("status", "approved")
    .lte("start_date", maxD)
    .gte("end_date", minD);

  if (error) return handleDbError(c, error, "Failed to load today's leave status");
  return ok(c, { leaves: data || [] });
});

app.get("/:id/profile-cards", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const monthStart = c.req.query("monthStart");
  if (!monthStart) return fail(c, 400, "monthStart is required", "INVALID_INPUT");

  const [attRes, logsRes, lastRes] = await Promise.all([
    db
      .from("attendance")
      .select("date, work_mode")
      .eq("user_id", id)
      .gte("date", monthStart)
      .not("clock_in", "is", null),
    db
      .from("daily_logs")
      .select("log_date, hours")
      .eq("user_id", id)
      .gte("log_date", monthStart)
      .in("status", ["submitted", "approved"]),
    db
      .from("daily_logs")
      .select("log_date, hours")
      .eq("user_id", id)
      .in("status", ["submitted", "approved"])
      .order("log_date", { ascending: false })
      .limit(1),
  ]);

  for (const r of [attRes, logsRes, lastRes]) {
    if (r.error) return handleDbError(c, r.error, "Failed to load profile summary cards");
  }

  return ok(c, {
    att: attRes.data || [],
    logs: logsRes.data || [],
    last: lastRes.data?.[0] ?? null,
  });
});

Deno.serve(app.fetch);
