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
      .or("status.in.(ACTIVE,CLOSING),and(status.is.null,clock_out.is.null)")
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

  const sessionIds = Array.from(
    new Set([
      ...(todayRes.data ?? []).map((r: any) => r.id),
      ...(openRes.data?.id ? [openRes.data.id] : []),
    ])
  );

  let extensions: any[] = [];
  let obligations: any[] = [];
  let breaks: any[] = [];

  if (sessionIds.length > 0) {
    const [extRes, obRes, brkRes] = await Promise.all([
      db
        .from("attendance_extensions")
        .select("id, attendance_id, old_confirmed_end_at, new_confirmed_end_at, reason, created_at")
        .in("attendance_id", sessionIds)
        .order("created_at", { ascending: true }),
      db
        .from("logging_obligations")
        .select("id, attendance_id, status, captured_seconds, deadline_at")
        .in("attendance_id", sessionIds),
      db
        .from("attendance_breaks")
        .select("id, attendance_id, start_at, end_at, closure_reason")
        .in("attendance_id", sessionIds)
        .order("start_at", { ascending: true }),
    ]);
    extensions = extRes.data ?? [];
    obligations = obRes.data ?? [];
    breaks = brkRes.data ?? [];
  }

  return ok(c, {
    openSession: openRes.data ?? null,
    todayRecords: todayRes.data ?? [],
    extensions,
    obligations,
    breaks,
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
      .lte("date", monthEnd)
      .order("clock_in", { ascending: true }),
    includeLogs
      ? db
          .from("daily_logs")
          .select("log_date, is_late, hours, exact_seconds, status, submitted_at")
          .eq("user_id", auth.userId)
          .in("status", ["submitted", "approved"])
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

  const monthRecords = attRes.data ?? [];
  const monthSessionIds = monthRecords.map((r: any) => r.id).filter(Boolean);

  let monthExtensions: any[] = [];
  let monthObligations: any[] = [];
  let monthBreaks: any[] = [];

  if (monthSessionIds.length > 0) {
    const [extRes, obRes, brkRes] = await Promise.all([
      db
        .from("attendance_extensions")
        .select("id, attendance_id, old_confirmed_end_at, new_confirmed_end_at, reason, created_at")
        .in("attendance_id", monthSessionIds)
        .order("created_at", { ascending: true }),
      db
        .from("logging_obligations")
        .select("id, attendance_id, status, captured_seconds, deadline_at")
        .in("attendance_id", monthSessionIds),
      db
        .from("attendance_breaks")
        .select("id, attendance_id, start_at, end_at, closure_reason")
        .in("attendance_id", monthSessionIds)
        .order("start_at", { ascending: true }),
    ]);
    monthExtensions = extRes.data ?? [];
    monthObligations = obRes.data ?? [];
    monthBreaks = brkRes.data ?? [];
  }

  return ok(c, {
    monthRecords,
    monthExtensions,
    monthObligations,
    monthBreaks,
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
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  if (!body?.work_mode) {
    return fail(c, 400, "work_mode is required", "INVALID_INPUT");
  }

  // Server UTC is authoritative — client clock_in / date values are intentionally ignored
  const { data, error } = await db.rpc("clock_in_session", {
    p_work_mode: body.work_mode,
    p_declared_end_at: body.declared_end_at ?? null,
    p_notes: body.notes ?? null,
    p_translations: body.translations ?? {},
    p_ip_address: body.ip_address ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to clock in");
  return ok(c, data ?? { clockedIn: true }, 201);
});

app.post("/sessions/:id/extend", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("extend_attendance_session", {
    p_attendance_id: id,
    p_expected_version: body?.expected_version ?? null,
    p_add_minutes: body?.add_minutes ?? null,
    p_new_end_at: body?.new_end_at ?? null,
    p_reason: body?.reason ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to extend working session");
  return ok(c, data);
});

app.get("/sessions/clock-out/preview", async (c) => {
  const db = c.get("db");
  const attendanceId = c.req.query("attendanceId") || null;

  const { data, error } = await db.rpc("preview_clock_out", {
    p_attendance_id: attendanceId,
  });

  if (error) return handleDbError(c, error, "Failed to preview clock-out");
  return ok(c, { preview: data });
});

app.post("/sessions/:id/clock-out", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("confirm_clock_out", {
    p_attendance_id: id,
    p_expected_version: body?.expected_version ?? null,
    p_timer_action: body?.timer_action ?? "PAUSE",
    p_confirm: Boolean(body?.confirm),
    p_submit_drafts: Boolean(body?.submit_drafts),
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to clock out");
  return ok(c, data);
});

app.post("/sessions/:id/close-with-missed-log", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("close_with_missed_log", {
    p_attendance_id: id,
    p_expected_version: body?.expected_version ?? null,
    p_confirm: Boolean(body?.confirm),
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to close session");
  return ok(c, data);
});

app.post("/breaks/start", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("start_break", {
    p_attendance_id: body?.attendance_id ?? null,
    p_expected_version: body?.expected_version ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to start break");
  return ok(c, data, 201);
});

app.post("/breaks/end", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("end_break", {
    p_break_id: body?.break_id ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to end break");
  return ok(c, data);
});

app.post("/sign-out-safe-pause", async (c) => {
  const db = c.get("db");
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("safe_pause_on_signout", {
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to pause active timer before sign-out");
  return ok(c, data);
});

app.post("/clock-out/:id", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;

  const { data, error } = await db.rpc("confirm_clock_out", {
    p_attendance_id: id,
    p_expected_version: body?.expected_version ?? null,
    p_timer_action: body?.timer_action ?? "PAUSE",
    p_confirm: true,
    p_submit_drafts: Boolean(body?.submit_drafts),
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to clock out");
  return ok(c, { clockedOut: true, ...(data ?? {}) });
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

async function fetchAdminAttendanceBundle(
  db: any,
  auth: any,
  fromDate: string,
  toDate: string
) {
  const isPrivileged = auth.role === "admin" || auth.role === "hr_manager";

  const [recordsRes, openRes, usersRes, waiversRes, fullLeavesRes] = await Promise.all([
    db
      .from("attendance")
      .select(
        "*, users!attendance_user_id_fkey(full_name, department, email, role, is_oversight, shift_start, has_custom_shift)"
      )
      .gte("date", fromDate)
      .lte("date", toDate)
      .order("date", { ascending: false })
      .order("clock_in", { ascending: true }),
    db
      .from("attendance")
      .select("*, users!attendance_user_id_fkey(full_name, department, role, is_oversight)")
      .or("status.in.(ACTIVE,CLOSING),and(status.is.null,clock_out.is.null)")
      .not("clock_in", "is", null)
      .order("clock_in", { ascending: true }),
    db
      .from("users")
      .select("id, full_name, department, role, is_oversight, shift_start, has_custom_shift")
      .eq("status", "active")
      .in("role", ALLOWED_ATTENDANCE_ROLES)
      .lte("join_date", toDate),
    isPrivileged
      ? (() => {
          let q = db
            .from("late_waivers")
            .select("attendance_id, reason, note, waived_at, waiver:users!late_waivers_waived_by_fkey(full_name)")
            .gte("attendance_date", fromDate)
            .lte("attendance_date", toDate)
            .is("unwaived_at", null);
          if (auth.tenantId) q = q.eq("tenant_id", auth.tenantId);
          return q;
        })()
      : Promise.resolve({ data: [], error: null }),
    db
      .from("leave_requests")
      .select("user_id, start_date, end_date")
      .eq("status", "approved")
      .is("hours", null)
      .lte("start_date", toDate)
      .gte("end_date", fromDate),
  ]);

  if (recordsRes.error) return { error: recordsRes.error };

  const records = (recordsRes.data ?? []).filter((r: any) =>
    ALLOWED_ATTENDANCE_ROLES.includes(r.users?.role)
  );
  const openSessions = (openRes.data ?? []).filter((s: any) =>
    ALLOWED_ATTENDANCE_ROLES.includes(s.users?.role)
  );
  const waivers = waiversRes.error
    ? {}
    : Object.fromEntries((waiversRes.data ?? []).map((w: any) => [w.attendance_id, w]));

  const sessionIds = Array.from(new Set(records.map((r: any) => r.id).filter(Boolean)));
  let extensions: any[] = [];
  let breaks: any[] = [];
  let obligations: any[] = [];

  if (sessionIds.length > 0) {
    const [extRes, brkRes, obRes] = await Promise.all([
      db
        .from("attendance_extensions")
        .select("id, attendance_id, old_confirmed_end_at, new_confirmed_end_at, reason, created_at")
        .in("attendance_id", sessionIds)
        .order("created_at", { ascending: true }),
      db
        .from("attendance_breaks")
        .select("id, attendance_id, start_at, end_at, closure_reason")
        .in("attendance_id", sessionIds)
        .order("start_at", { ascending: true }),
      db
        .from("logging_obligations")
        .select("id, attendance_id, status, captured_seconds, deadline_at")
        .in("attendance_id", sessionIds),
    ]);
    extensions = extRes.data ?? [];
    breaks = brkRes.data ?? [];
    obligations = obRes.data ?? [];
  }

  return {
    error: null,
    data: {
      from: fromDate,
      to: toDate,
      records,
      openSessions,
      activeUsers: usersRes.data ?? [],
      waivers,
      fullDayLeaveUserIds: Array.from(new Set((fullLeavesRes.data ?? []).map((l: any) => l.user_id))),
      extensions,
      breaks,
      obligations,
    },
  };
}

app.get(
  "/admin/day",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const date = c.req.query("date");
    if (!date) return fail(c, 400, "date is required", "INVALID_INPUT");

    const res = await fetchAdminAttendanceBundle(db, auth, date, date);
    if (res.error) return handleDbError(c, res.error, "Failed to load attendance records");
    return ok(c, res.data);
  }
);

app.get(
  "/admin/range",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const auth = c.get("auth");
    const db = c.get("db");
    const from = c.req.query("from") || c.req.query("date");
    const to = c.req.query("to") || from;
    if (!from || !to) return fail(c, 400, "from and to dates are required", "INVALID_INPUT");
    if (from > to) return fail(c, 400, "from date cannot be after to date", "INVALID_INPUT");

    const res = await fetchAdminAttendanceBundle(db, auth, from, to);
    if (res.error) return handleDbError(c, res.error, "Failed to load attendance records");
    return ok(c, res.data);
  }
);

app.get(
  "/admin/:id/detail",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");

    const { data: attendance, error: attErr } = await db
      .from("attendance")
      .select(
        "*, users!attendance_user_id_fkey(id, full_name, department, email, role, designation, avatar_url)"
      )
      .eq("id", id)
      .maybeSingle();

    if (attErr) return handleDbError(c, attErr, "Failed to load attendance session");
    if (!attendance) return fail(c, 404, "Attendance session not found", "NOT_FOUND");

    const [extRes, brkRes, segRes, obRes, logRes, auditRes] = await Promise.all([
      db
        .from("attendance_extensions")
        .select("*, actor:users!attendance_extensions_actor_id_fkey(full_name)")
        .eq("attendance_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("attendance_breaks")
        .select("*")
        .eq("attendance_id", id)
        .order("start_at", { ascending: true }),
      db
        .from("task_timer_sessions")
        .select("id, task_id, project_id, status, started_at, ended_at, effective_end_at, accumulated_seconds, closure_reason, tasks(title), projects(name)")
        .eq("attendance_id", id)
        .order("started_at", { ascending: true }),
      db
        .from("logging_obligations")
        .select("id, timer_session_id, project_id, task_id, original_work_date, captured_seconds, status, deadline_at, reconciled_outcome, tasks(title), projects(name)")
        .eq("attendance_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("daily_logs")
        .select("id, log_date, project_id, task_id, category, hours, exact_seconds, status, source, submitted_by_actor, description, submitted_at, voided_at, projects(name), tasks(title)")
        .eq("attendance_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("audit_logs")
        .select("id, action, command, reason, created_at, actor_id, before_state, after_state, metadata, actor:users!audit_logs_actor_id_fkey(full_name)")
        .eq("target_id", id)
        .order("created_at", { ascending: false })
        .limit(25),
    ]);

    return ok(c, {
      detail: {
        attendance,
        extensions: extRes.data ?? [],
        breaks: brkRes.data ?? [],
        timerSegments: segRes.data ?? [],
        obligations: obRes.data ?? [],
        linkedLogs: logRes.data ?? [],
        auditTrail: auditRes.data ?? [],
      },
    });
  }
);

app.post(
  "/admin/:id/terminate",
  requireRoles(["admin", "hr_manager"]),
  async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => null);
    const idempotencyKey = c.req.header("idempotency-key") || null;

    const { data, error } = await db.rpc("admin_terminate_attendance", {
      p_attendance_id: id,
      p_effective_end_at: body?.effective_end_at ?? null,
      p_reason: body?.reason ?? null,
      p_evidence: body?.evidence ?? null,
      p_idempotency_key: idempotencyKey,
    });

    if (error) return handleDbError(c, error, "Failed to end attendance session");
    return ok(c, data);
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
  const db = c.get("db");
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const idempotencyKey = c.req.header("idempotency-key") || null;
  if (!body || typeof body !== "object") return fail(c, 400, "Invalid payload", "INVALID_INPUT");

  const { data, error } = await db.rpc("admin_correct_attendance", {
    p_attendance_id: id,
    p_clock_in: body.clock_in,
    p_clock_out: body.clock_out ?? null,
    p_work_mode: body.work_mode ?? null,
    p_notes: body.notes ?? null,
    p_translations: body.translations ?? null,
    p_reason: body.reason ?? null,
    p_evidence: body.evidence ?? null,
    p_expected_version: body.expected_version ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) return handleDbError(c, error, "Failed to update attendance record");
  return ok(c, data ?? { id });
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
