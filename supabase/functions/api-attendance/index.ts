import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";

const app = createApiApp("api-attendance");

app.use("*", requireAuth);

const ALLOWED_ATTENDANCE_ROLES = ["employee", "hr_manager", "project_manager"];

function addDaysToDateStr(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Employee Self-Service Attendance
// ---------------------------------------------------------------------------

app.get("/state", async (c) => {
  const db = c.get("db");
  const { data, error } = await db.rpc("get_canonical_work_state");
  if (error) return handleDbError(c, error, "Failed to load canonical work session state");
  return ok(c, { state: data });
});

app.get("/me/today", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const today = c.req.query("today");
  if (!today) return fail(c, 400, "today is required", "INVALID_INPUT");

  const minD = addDaysToDateStr(today, -1);
  const maxD = addDaysToDateStr(today, 1);

  const [openRes, todayRes, holidayRes, leavesRes, wfhRes] = await Promise.all([
    db
      .from("attendance")
      .select("*")
      .eq("user_id", auth.userId)
      .is("clock_out", null)
      .not("clock_in", "is", null)
      .order("clock_in", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("attendance")
      .select("*")
      .eq("user_id", auth.userId)
      .eq("date", today)
      .order("clock_in", { ascending: true }),
    db.from("holidays").select("id").eq("date", today).limit(1),
    db
      .from("leave_requests")
      .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", maxD)
      .gte("end_date", minD),
    db
      .from("remote_work_requests")
      .select("id")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", today)
      .maybeSingle(),
  ]);

  if (openRes.error) return handleDbError(c, openRes.error, "Failed to load attendance status");

  return ok(c, {
    openSession: openRes.data ?? null,
    todayRecords: todayRes.data ?? [],
    isTodayHoliday: (holidayRes.data?.length ?? 0) > 0,
    todayApprovedLeaves: leavesRes.data ?? [],
    hasApprovedWfh: Boolean(wfhRes.data),
  });
});

app.get("/me/month", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const monthStart = c.req.query("monthStart");
  const monthEnd = c.req.query("monthEnd");
  const includeLogs = c.req.query("includeLogs") !== "false";

  if (!monthStart || !monthEnd) {
    return fail(c, 400, "monthStart and monthEnd are required", "INVALID_INPUT");
  }

  const [attRes, logsRes, leavesRes, wfhRes] = await Promise.all([
    db
      .from("attendance")
      .select("*")
      .eq("user_id", auth.userId)
      .gte("date", monthStart)
      .lte("date", monthEnd),
    includeLogs
      ? db
          .from("daily_logs")
          .select("log_date, is_late, hours, submitted_at")
          .eq("user_id", auth.userId)
          .eq("status", "submitted")
          .gte("log_date", monthStart)
          .lte("log_date", monthEnd)
      : Promise.resolve({ data: [], error: null }),
    db
      .from("leave_requests")
      .select("*, leave_types(name)")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .or(`start_date.lte.${monthEnd},end_date.gte.${monthStart}`),
    db
      .from("remote_work_requests")
      .select("*")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart),
  ]);

  if (attRes.error) return handleDbError(c, attRes.error, "Failed to load monthly attendance");

  return ok(c, {
    monthRecords: attRes.data ?? [],
    monthLogs: logsRes.data ?? [],
    monthLeaves: leavesRes.data ?? [],
    monthWfh: wfhRes.data ?? [],
  });
});

app.get("/me/day-logs", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const date = c.req.query("date");
  if (!date) return fail(c, 400, "date is required", "INVALID_INPUT");

  const { data, error } = await db
    .from("daily_logs")
    .select("*, projects(name)")
    .eq("user_id", auth.userId)
    .eq("log_date", date)
    .eq("status", "submitted");

  if (error) return handleDbError(c, error, "Failed to load day logs");
  return ok(c, { logs: data ?? [] });
});

app.post("/clock-in", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);

  if (!body?.date || !body?.clock_in || !body?.work_mode) {
    return fail(c, 400, "date, clock_in, and work_mode are required", "INVALID_INPUT");
  }

  const { error } = await db.from("attendance").insert({
    user_id: auth.userId,
    date: body.date,
    clock_in: body.clock_in,
    work_mode: body.work_mode,
    notes: body.notes || null,
    translations: body.translations ?? {},
    log_reminder_time: body.log_reminder_time ?? null,
  });

  if (error) return handleDbError(c, error, "Failed to clock in");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "attendance.clocked_in",
    target_entity: "attendance",
    metadata: {
      clock_in: body.clock_in,
      work_mode: body.work_mode,
      notes: body.notes || null,
      date: body.date,
      ...(body.ip_address ? { ip_address: body.ip_address } : {}),
    },
  });

  return ok(c, { clockedIn: true }, 201);
});

app.post("/clock-out/:id", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const clockOut = typeof body?.clock_out === "string" ? body.clock_out : new Date().toISOString();

  const { error } = await db
    .from("attendance")
    .update({ clock_out: clockOut })
    .eq("id", id)
    .eq("user_id", auth.userId);

  if (error) return handleDbError(c, error, "Failed to clock out");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "attendance.clocked_out",
    target_entity: "attendance",
    target_id: id,
    metadata: {
      clock_out: clockOut,
      date: body?.date || null,
    },
  });

  return ok(c, { clockedOut: true });
});

// ---------------------------------------------------------------------------
// Auto-Clockout Alerts
// ---------------------------------------------------------------------------

app.get("/auto-clockouts/unacked", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");

  const [labelRes, autoRes, acksRes] = await Promise.all([
    db.from("system_settings").select("value").eq("key", "auto_clockout_display_time").maybeSingle(),
    db
      .from("attendance")
      .select("id, date, clock_in")
      .eq("user_id", auth.userId)
      .eq("auto_clocked_out", true)
      .order("date", { ascending: false }),
    db.from("auto_clockout_acks").select("attendance_id").eq("user_id", auth.userId),
  ]);

  const ackedIds = new Set((acksRes.data ?? []).map((a: any) => a.attendance_id));
  const unackedRecords = (autoRes.data ?? []).filter((r: any) => !ackedIds.has(r.id));

  return ok(c, {
    displayLabel: (labelRes.data?.value as string) || "12:00 AM",
    unackedRecords,
  });
});

app.post("/auto-clockouts/:attendanceId/ack", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const attendanceId = c.req.param("attendanceId");

  const { error } = await db.from("auto_clockout_acks").upsert(
    {
      user_id: auth.userId,
      attendance_id: attendanceId,
      tenant_id: auth.tenantId,
    },
    { onConflict: "user_id,attendance_id", ignoreDuplicates: true }
  );

  if (error) return handleDbError(c, error, "Failed to acknowledge auto clock-out");
  return ok(c, { acknowledged: true });
});

// ---------------------------------------------------------------------------
// Attendance Admin
// ---------------------------------------------------------------------------

app.get(
  "/admin/day",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const date = c.req.query("date");
    if (!date) return fail(c, 400, "date is required", "INVALID_INPUT");

    const isPrivileged = auth.role === "admin" || auth.role === "hr_manager";

    const [recordsRes, openRes, usersRes, waiversRes, fullLeavesRes] = await Promise.all([
      db
        .from("attendance")
        .select(
          "*, users!attendance_user_id_fkey(full_name, department, email, role, is_oversight, shift_start, has_custom_shift)"
        )
        .eq("date", date)
        .order("clock_in", { ascending: true }),
      db
        .from("attendance")
        .select("*, users!attendance_user_id_fkey(full_name, department, role, is_oversight)")
        .is("clock_out", null)
        .not("clock_in", "is", null)
        .order("clock_in", { ascending: true }),
      db
        .from("users")
        .select("id, full_name, department, role, is_oversight, shift_start, has_custom_shift")
        .eq("status", "active")
        .in("role", ALLOWED_ATTENDANCE_ROLES)
        .lte("join_date", date),
      isPrivileged
        ? (() => {
            let q = db
              .from("late_waivers")
              .select("attendance_id, reason, note, waived_at, waiver:users!late_waivers_waived_by_fkey(full_name)")
              .eq("attendance_date", date)
              .is("unwaived_at", null);
            if (auth.tenantId) q = q.eq("tenant_id", auth.tenantId);
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      db
        .from("leave_requests")
        .select("user_id")
        .eq("status", "approved")
        .is("hours", null)
        .lte("start_date", date)
        .gte("end_date", date),
    ]);

    if (recordsRes.error) return handleDbError(c, recordsRes.error, "Failed to load attendance records");

    const records = (recordsRes.data ?? []).filter((r: any) =>
      ALLOWED_ATTENDANCE_ROLES.includes(r.users?.role)
    );
    const openSessions = (openRes.data ?? []).filter((s: any) =>
      ALLOWED_ATTENDANCE_ROLES.includes(s.users?.role)
    );
    const waivers = waiversRes.error
      ? {}
      : Object.fromEntries((waiversRes.data ?? []).map((w: any) => [w.attendance_id, w]));

    return ok(c, {
      records,
      openSessions,
      activeUsers: usersRes.data ?? [],
      waivers,
      fullDayLeaveUserIds: (fullLeavesRes.data ?? []).map((l: any) => l.user_id),
    });
  }
);

app.get(
  "/admin/latest-modes",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const { data, error } = await db
      .from("attendance")
      .select("user_id, work_mode")
      .not("work_mode", "is", null)
      .order("date", { ascending: false })
      .limit(1000);
    if (error) return handleDbError(c, error, "Failed to load latest work modes");

    const modes = Object.fromEntries(
      (data ?? []).reverse().map((a: any) => [a.user_id, a.work_mode])
    );
    return ok(c, { modes });
  }
);

app.patch("/admin/:id", requireRoles(["admin", "hr_manager"]), async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail(c, 400, "Invalid payload", "INVALID_INPUT");

  const { error } = await db
    .from("attendance")
    .update({
      clock_in: body.clock_in,
      clock_out: body.clock_out ?? null,
      work_mode: body.work_mode,
      notes: body.notes || null,
      translations: body.translations ?? {},
      edited_by: auth.userId,
    })
    .eq("id", id);

  if (error) return handleDbError(c, error, "Failed to update attendance record");

  await db.from("audit_logs").insert({
    actor_id: auth.userId,
    action: "attendance.edited",
    target_entity: "attendance",
    target_id: id,
    metadata: {
      employee: body.employee_label || null,
      date: body.date || null,
      new_clock_in: body.clock_in,
      new_clock_out: body.clock_out ?? null,
      work_mode: body.work_mode,
      notes: body.notes || null,
    },
  });

  return ok(c, { id });
});

// ---------------------------------------------------------------------------
// Late Arrival Deductions & Waivers (RPC wrappers + period/day lookups)
// ---------------------------------------------------------------------------

app.get("/late-deductions/settings", async (c) => {
  const db = c.get("db");
  const { data, error } = await db.rpc("get_late_deduction_settings");
  if (error) return handleDbError(c, error, "Failed to load late deduction settings");
  return ok(c, { settings: data });
});

app.put("/late-deductions/settings", requireRoles(["admin"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const { data, error } = await db.rpc("set_late_deduction_enabled", {
    p_enabled: Boolean(body?.enabled),
  });
  if (error) return handleDbError(c, error, "Failed to update late deduction settings");
  return ok(c, { settings: data });
});

app.get("/late-deductions/summary", async (c) => {
  const db = c.get("db");
  const userId = c.req.query("userId") || null;
  const yearStr = c.req.query("year");
  const year = yearStr ? Number(yearStr) : null;

  const { data, error } = await db.rpc("get_late_deduction_summary", {
    p_user_id: userId,
    p_year: year,
  });
  if (error) return handleDbError(c, error, "Failed to load late deduction summary");
  return ok(c, { summary: data });
});

app.get("/late-deductions/report", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const year = Number(c.req.query("year"));
  const from = c.req.query("from") || null;
  const to = c.req.query("to") || null;
  const department = c.req.query("department");

  const { data, error } = await db.rpc("get_late_deduction_report", {
    p_year: year,
    p_from: from,
    p_to: to,
    p_department: department && department !== "all" ? department : null,
  });
  if (error) return handleDbError(c, error, "Failed to load late deduction report");
  return ok(c, { rows: data ?? [] });
});

app.post("/late-deductions/waive", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const { data, error } = await db.rpc("waive_late_attendance", {
    p_attendance_id: body?.attendance_id,
    p_reason: body?.reason,
    p_note: typeof body?.note === "string" && body.note.trim() ? body.note.trim() : null,
  });
  if (error) return handleDbError(c, error, "Failed to waive late arrival");
  return ok(c, { result: data });
});

app.post("/late-deductions/unwaive", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const { error } = await db.rpc("unwaive_late_attendance", {
    p_attendance_id: body?.attendance_id,
    p_reason: typeof body?.reason === "string" ? body.reason.trim() : "",
  });
  if (error) return handleDbError(c, error, "Failed to remove late waiver");
  return ok(c, { unwaived: true });
});

app.post("/late-deductions/reverse", requireRoles(["admin", "hr_manager"]), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const { error } = await db.rpc("reverse_late_deduction", {
    p_deduction_id: body?.deduction_id,
    p_reason: typeof body?.reason === "string" ? body.reason.trim() : "",
  });
  if (error) return handleDbError(c, error, "Failed to reverse late deduction");
  return ok(c, { reversed: true });
});

app.get("/late-deductions/days", async (c) => {
  const db = c.get("db");
  const leaveYear = Number(c.req.query("leaveYear"));
  const userId = c.req.query("userId");

  let q = db
    .from("late_deductions")
    .select("user_id")
    .eq("leave_year", leaveYear)
    .eq("status", "active")
    .eq("is_uncovered", false);
  if (userId) q = q.eq("user_id", userId);

  const { data, error } = await q;
  if (error) return ok(c, { daysByUser: {} });

  const daysByUser: Record<string, number> = {};
  for (const r of data ?? []) {
    daysByUser[r.user_id] = (daysByUser[r.user_id] || 0) + 1;
  }
  return ok(c, { daysByUser });
});

app.get("/late-deductions/periods", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  let q = db.from("late_deduction_periods").select("enabled_on, disabled_on");
  if (auth.tenantId) q = q.eq("tenant_id", auth.tenantId);

  const { data, error } = await q;
  if (error) return ok(c, { periods: [] });
  return ok(c, { periods: data ?? [] });
});

Deno.serve(app.fetch);
