import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import { createCallerClient } from "../_shared/db.ts";

const app = createApiApp("api-reconciliation");

const OPEN_STATES = ["OPEN", "IN_REVIEW", "ESCALATED"];
const CASE_COLS =
  "*, employee:user_id(id, full_name, avatar_url, department), reviewer:assigned_reviewer_id(id, full_name), decider:decided_by(full_name), tasks(title), projects(name, translations)";

app.use("*", requireAuth, async (c, next) => {
  c.set("db", createCallerClient(c.get("auth").accessToken));
  await next();
});

const key = (c: any) => c.req.header("Idempotency-Key")?.slice(0, 200) || null;
const readBody = async (c: any) => (await c.req.json().catch(() => null)) ?? {};

// scope: mine | assigned | all. Row-level security limits "all" to what the caller may see.
app.get("/cases", async (c) => {
  const auth = c.get("auth");
  const scope = c.req.query("scope") || "mine";
  const state = c.req.query("state") || "open";

  let query = c.get("db").from("reconciliation_cases").select(CASE_COLS);
  if (scope === "mine") query = query.eq("user_id", auth.userId);
  else if (scope === "assigned") query = query.eq("assigned_reviewer_id", auth.userId);
  if (state === "open") query = query.in("review_state", OPEN_STATES);
  else if (state === "resolved") query = query.in("review_state", ["RESOLVED", "REJECTED"]);

  const { data, error } = await query.order("created_at", { ascending: state === "open" }).limit(200);
  if (error) return handleDbError(c, error, "Failed to load requests");
  return ok(c, { cases: data ?? [] });
});

app.get("/cases/:id", async (c) => {
  const db = c.get("db");
  const { data, error } = await db
    .from("reconciliation_cases")
    .select(CASE_COLS)
    .eq("id", c.req.param("id"))
    .maybeSingle();
  if (error) return handleDbError(c, error, "Failed to load request");
  if (!data) return fail(c, 404, "Request not found", "NOT_FOUND");

  const [timer, attendance, log, day] = await Promise.all([
    data.timer_session_id
      ? db
          .from("task_timer_sessions")
          .select("started_at, effective_end_at, ended_at, accumulated_seconds, closure_reason")
          .eq("id", data.timer_session_id)
          .maybeSingle()
      : { data: null },
    data.attendance_id
      ? db
          .from("attendance")
          .select("id, date, clock_in, clock_out, status, version, iana_timezone")
          .eq("id", data.attendance_id)
          .maybeSingle()
      : { data: null },
    data.reconciled_log_id
      ? db
          .from("daily_logs")
          .select("id, hours, exact_seconds, category, description, log_date, status")
          .eq("id", data.reconciled_log_id)
          .maybeSingle()
      : { data: null },
    // Only the reviewer or an admin gets these; for the employee it is an error, and stays null
    OPEN_STATES.includes(data.review_state) ? db.rpc("get_case_day_totals", { p_case_id: data.id }) : { data: null },
  ]);
  return ok(c, { case: data, timer: timer.data, attendance: attendance.data, log: log.data, day: day.data ?? null });
});

app.post("/cases", async (c) => {
  const body = await readBody(c);
  const { data, error } = await c.get("db").rpc("request_correction", {
    p_type: body.type ?? null,
    p_work_date: body.work_date || null,
    p_explanation: body.explanation ?? "",
    p_evidence: body.evidence || null,
    p_task_id: body.task_id || null,
    p_log_id: body.log_id || null,
    p_seconds: Math.round(Number(body.seconds) || 0),
    p_idempotency_key: key(c),
  });
  if (error) return handleDbError(c, error, "Failed to send request");
  return ok(c, { case: data }, 201);
});

app.post("/cases/:id/explanation", async (c) => {
  const body = await readBody(c);
  const { data, error } = await c.get("db").rpc("submit_case_explanation", {
    p_case_id: c.req.param("id"),
    p_explanation: body.explanation ?? "",
    p_evidence: body.evidence || null,
    p_expected_version: body.version ?? null,
  });
  if (error) return handleDbError(c, error, "Failed to save explanation");
  return ok(c, { case: data });
});

// Who may decide is checked in the database: an admin or the assigned reviewer
app.post("/cases/:id/decision", async (c) => {
  const body = await readBody(c);
  if (!Number.isInteger(body.version)) return fail(c, 400, "version is required", "INVALID_INPUT");
  const { data, error } = await c.get("db").rpc("decide_case", {
    p_case_id: c.req.param("id"),
    p_decision: body.decision ?? null,
    p_expected_version: body.version,
    p_reason: body.reason || null,
    p_accepted_seconds: Number.isFinite(body.accepted_seconds) ? Math.round(body.accepted_seconds) : null,
    p_category: body.category || null,
    p_summary: body.summary || null,
    p_evidence: body.evidence || null,
    p_idempotency_key: key(c),
    p_accepted_start: body.accepted_start || null,
    p_accepted_end: body.accepted_end || null,
  });
  if (error) return handleDbError(c, error, "Failed to save decision");
  return ok(c, { case: data });
});

// Live view: who still owes a log, and whose session is open
app.get("/pending", requireRoles(["admin", "hr_manager", "project_manager"]), async (c) => {
  const db = c.get("db");
  const [pending, sessions] = await Promise.all([
    db
      .from("logging_obligations")
      .select(
        "id, user_id, timer_session_id, attendance_id, original_work_date, captured_seconds, deadline_at, created_at, employee:user_id(full_name, avatar_url), tasks(title), projects(name, translations)"
      )
      .eq("status", "PENDING_LOG")
      .order("created_at")
      .limit(200),
    db
      .from("attendance")
      .select(
        "id, user_id, status, clock_in, confirmed_end_at, max_end_at, logging_deadline_at, employee:user_id(full_name, avatar_url)"
      )
      .in("status", ["ACTIVE", "CLOSING"])
      .not("clock_in", "is", null)
      .order("clock_in")
      .limit(500),
  ]);
  if (pending.error) return handleDbError(c, pending.error, "Failed to load pending logs");
  if (sessions.error) return handleDbError(c, sessions.error, "Failed to load open sessions");
  return ok(c, { pending: pending.data ?? [], sessions: sessions.data ?? [] });
});

app.post("/attendance/:id/terminate", requireRoles(["admin", "hr_manager"]), async (c) => {
  const body = await readBody(c);
  const { data, error } = await c.get("db").rpc("admin_terminate_session", {
    p_attendance_id: c.req.param("id"),
    p_reason: body.reason ?? "",
  });
  if (error) return handleDbError(c, error, "Failed to end session");
  return ok(c, data);
});

app.patch("/attendance/:id", requireRoles(["admin"]), async (c) => {
  const body = await readBody(c);
  const { data, error } = await c.get("db").rpc("correct_attendance", {
    p_attendance_id: c.req.param("id"),
    p_clock_in: body.clock_in || null,
    p_clock_out: body.clock_out || null,
    p_reason: body.reason ?? "",
    p_evidence: body.evidence || null,
    p_expected_version: body.version ?? null,
  });
  if (error) return handleDbError(c, error, "Failed to correct attendance");
  return ok(c, data);
});

Deno.serve(app.fetch);
