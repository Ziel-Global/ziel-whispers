import { createApiApp, ok, fail, handleDbError } from "../_shared/app.ts";
import { requireAuth, requireRoles } from "../_shared/auth.ts";
import { createAdminClient, createCallerClient } from "../_shared/db.ts";

const app = createApiApp("api-analytics");

const WORKFORCE_ROLES = ["employee", "hr_manager", "project_manager", "manager"];

function isWorkforceMember(u: { role?: string | null; designation?: string | null }): boolean {
  const role = (u.role || "").toLowerCase().trim();
  if (!WORKFORCE_ROLES.includes(role)) return false;
  const des = (u.designation || "").toLowerCase();
  if (
    des.includes("ssa") ||
    des.includes("platform master") ||
    des.includes("platform admin") ||
    des.includes("super admin") ||
    des === "client" ||
    des === "client member"
  ) {
    return false;
  }
  return true;
}

function addDaysToDateStr(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

async function fetchAllRows<T = any>(
  buildQuery: () => any,
  pageSize = 1000
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    const chunk = (data || []) as T[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function resolveOrCreateSeedSkill(
  db: any,
  skillId: string,
  seed?: { name: string; category: string; description?: string | null } | null
): Promise<string> {
  if (!skillId.startsWith("sk-") || !seed?.name) return skillId;

  const { data: existingSkill } = await db
    .from("skills")
    .select("id")
    .eq("name", seed.name)
    .maybeSingle();

  if (existingSkill?.id) return existingSkill.id;

  const { data: newSkill, error } = await db
    .from("skills")
    .insert({
      name: seed.name,
      category: seed.category,
      description: seed.description || null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return newSkill.id;
}

app.use("*", requireAuth, async (c, next) => {
  const auth = c.get("auth");
  c.set("db", createCallerClient(auth.accessToken));
  await next();
});

// ===========================================================================
// 1. Skills & Staffing Domain
// ===========================================================================

app.get("/skills/dictionary", async (c) => {
  const db = c.get("db");
  const { data, error } = await db.from("skills").select("*").order("name");
  if (error) return ok(c, { skills: [] });
  return ok(c, { skills: data || [] });
});

app.post("/skills/dictionary", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.name?.trim() || !body?.category) {
    return fail(c, 400, "Skill name and category are required", "INVALID_INPUT");
  }

  const { error } = await db.from("skills").insert({
    name: String(body.name).trim(),
    category: body.category,
    description: body.description ? String(body.description).trim() : null,
  });
  if (error) return handleDbError(c, error, "Failed to add skill");
  return ok(c, { created: true }, 201);
});

app.get("/skills/employee/:userId", async (c) => {
  const db = c.get("db");
  const userId = c.req.param("userId");

  const [skillsRes, evalsRes] = await Promise.all([
    db.from("employee_skills").select("*, skills(*)").eq("user_id", userId),
    db
      .from("skill_evaluations")
      .select("*, skills(*), evaluator:users!skill_evaluations_evaluator_id_fkey(full_name)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  return ok(c, {
    employeeSkills: skillsRes.error ? [] : skillsRes.data || [],
    skillEvaluations: evalsRes.error ? [] : evalsRes.data || [],
  });
});

app.put("/skills/employee/:userId", async (c) => {
  const db = c.get("db");
  const userId = c.req.param("userId");
  const body = await c.req.json().catch(() => null);
  if (!body?.skill_id || body?.proficiency_level === undefined) {
    return fail(c, 400, "skill_id and proficiency_level are required", "INVALID_INPUT");
  }

  let validSkillId: string;
  try {
    validSkillId = await resolveOrCreateSeedSkill(db, String(body.skill_id), body.seed);
  } catch (err) {
    return handleDbError(c, err, "Failed to resolve skill");
  }

  const { error } = await db.from("employee_skills").upsert(
    {
      user_id: userId,
      skill_id: validSkillId,
      proficiency_level: body.proficiency_level,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,skill_id" }
  );
  if (error) return handleDbError(c, error, "Failed to update employee skill");
  return ok(c, { skillId: validSkillId });
});

app.delete("/skills/employee/:userId/:skillId", async (c) => {
  const db = c.get("db");
  const userId = c.req.param("userId");
  const skillId = c.req.param("skillId");

  const { error } = await db
    .from("employee_skills")
    .delete()
    .eq("user_id", userId)
    .eq("skill_id", skillId);
  if (error) return handleDbError(c, error, "Failed to remove skill");
  return ok(c, { deleted: true });
});

app.post("/skills/employee/:userId/evaluations", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const userId = c.req.param("userId");
  const body = await c.req.json().catch(() => null);
  if (!body?.skill_id || body?.score === undefined) {
    return fail(c, 400, "skill_id and score are required", "INVALID_INPUT");
  }

  const { error } = await db.from("skill_evaluations").insert({
    user_id: userId,
    skill_id: body.skill_id,
    evaluator_id: auth.userId,
    score: body.score,
    comments: body.comments ? String(body.comments).trim() : null,
  });
  if (error) return handleDbError(c, error, "Failed to submit evaluation");
  return ok(c, { created: true }, 201);
});

app.get("/skills/project/:projectId", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const { data, error } = await db
    .from("project_skill_requirements")
    .select("*, skills(*)")
    .eq("project_id", projectId);
  if (error) return ok(c, { projectRequirements: [] });
  return ok(c, { projectRequirements: data || [] });
});

app.put("/skills/project/:projectId", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const body = await c.req.json().catch(() => null);
  if (!body?.skill_id || body?.required_proficiency_level === undefined) {
    return fail(c, 400, "skill_id and required_proficiency_level are required", "INVALID_INPUT");
  }

  let validSkillId: string;
  try {
    validSkillId = await resolveOrCreateSeedSkill(db, String(body.skill_id), body.seed);
  } catch (err) {
    return handleDbError(c, err, "Failed to resolve skill");
  }

  const { error } = await db.from("project_skill_requirements").upsert(
    {
      project_id: projectId,
      skill_id: validSkillId,
      required_proficiency_level: body.required_proficiency_level,
    },
    { onConflict: "project_id,skill_id" }
  );
  if (error) return handleDbError(c, error, "Failed to add skill requirement");
  return ok(c, { skillId: validSkillId });
});

app.delete("/skills/project/:projectId/:skillId", async (c) => {
  const db = c.get("db");
  const projectId = c.req.param("projectId");
  const skillId = c.req.param("skillId");

  const { error } = await db
    .from("project_skill_requirements")
    .delete()
    .eq("project_id", projectId)
    .eq("skill_id", skillId);
  if (error) return handleDbError(c, error, "Failed to remove skill requirement");
  return ok(c, { deleted: true });
});

app.get("/skills/recommendations-source", async (c) => {
  const db = c.get("db");
  const [empRes, skillsRes, memRes] = await Promise.all([
    db
      .from("users")
      .select("id, full_name, email, role, department, avatar_url")
      .eq("status", "active")
      .neq("role", "client member"),
    db.from("employee_skills").select("user_id, skill_id, proficiency_level, skills(*)"),
    db.from("project_members").select("user_id, project_id").is("removed_at", null),
  ]);

  return ok(c, {
    employees: empRes.data || [],
    allEmployeeSkills: skillsRes.error ? [] : skillsRes.data || [],
    activeMemberships: memRes.data || [],
  });
});

app.get("/skills/staffing-overview", async (c) => {
  const db = c.get("db");
  const [projectsRes, usersRes, empSkillsRes, reqsRes] = await Promise.all([
    db.from("projects").select("id, name, status").eq("status", "active").order("name"),
    db
      .from("users")
      .select("id, full_name, email, role, department, designation, status, avatar_url")
      .eq("status", "active")
      .order("full_name"),
    db.from("employee_skills").select("user_id, skill_id, proficiency_level"),
    db
      .from("project_skill_requirements")
      .select("project_id, skill_id, required_proficiency_level, projects (name)"),
  ]);

  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load projects");
  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load users");

  return ok(c, {
    projects: projectsRes.data || [],
    users: usersRes.data || [],
    employeeSkills: empSkillsRes.error ? [] : empSkillsRes.data || [],
    projectRequirements: reqsRes.error ? [] : reqsRes.data || [],
  });
});

// ===========================================================================
// 2. Operational Dashboards (TeamDashboard, Admin DashboardView, Employee Hub)
// ===========================================================================

app.get("/dashboard/team-home", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const today = c.req.query("today");
  const leaveYearStart = c.req.query("leaveYearStart");
  const leaveYearEnd = c.req.query("leaveYearEnd");
  if (!today || !leaveYearStart || !leaveYearEnd) {
    return fail(c, 400, "today, leaveYearStart, and leaveYearEnd are required", "INVALID_INPUT");
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  const [
    attRes,
    todayLogsRes,
    usedLeavesRes,
    halfDayRes,
    myProjectsRes,
    recentLogsRes,
    announcementsRes,
    unnotifiedRes,
    recentLeavesRes,
    recentWfhRes,
    authUserRes,
  ] = await Promise.all([
    db
      .from("attendance")
      .select("*")
      .eq("user_id", auth.userId)
      .eq("date", today)
      .order("clock_in", { ascending: true }),
    db
      .from("daily_logs")
      .select("*, projects(name)")
      .eq("user_id", auth.userId)
      .eq("log_date", today)
      .eq("status", "submitted"),
    db
      .from("leave_requests")
      .select("days_count")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .gte("start_date", leaveYearStart)
      .lte("start_date", leaveYearEnd),
    db
      .from("leave_requests")
      .select("hours")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .not("hours", "is", null)
      .gte("start_date", leaveYearStart)
      .lte("start_date", leaveYearEnd),
    db
      .from("project_members")
      .select("project_id, project_roles(name), projects(id, name, status, clients(name))")
      .eq("user_id", auth.userId)
      .is("removed_at", null),
    db
      .from("daily_logs")
      .select("*, projects(name)")
      .eq("user_id", auth.userId)
      .eq("status", "submitted")
      .order("log_date", { ascending: false })
      .limit(5),
    db
      .from("announcements")
      .select("*, announcement_reads(user_id, dismissed)")
      .eq("priority", "urgent")
      .lte("publish_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(5),
    db
      .from("project_members")
      .select("project_id, projects(name)")
      .eq("user_id", auth.userId)
      .eq("notified", false)
      .is("removed_at", null),
    db
      .from("leave_requests")
      .select("id, status, start_date, end_date, hours, reviewed_at, admin_comment, leave_types(name)")
      .eq("user_id", auth.userId)
      .in("status", ["approved", "rejected"])
      .gte("reviewed_at", thirtyDaysAgo)
      .gte("end_date", today),
    db
      .from("remote_work_requests")
      .select("id, status, start_date, end_date, reviewed_at")
      .eq("user_id", auth.userId)
      .in("status", ["approved", "rejected"])
      .gte("reviewed_at", thirtyDaysAgo)
      .gte("end_date", today),
    db.auth.getUser(),
  ]);

  const usedLeaveDays = (usedLeavesRes.data || []).reduce(
    (sum: number, r: any) => sum + Number(r.days_count || 0),
    0
  );
  const halfDayHours =
    (halfDayRes.data || []).reduce((sum: number, r: any) => sum + Number(r.hours || 0), 0) % 8;

  const urgentAnnouncements = (announcementsRes.data || []).filter((a: any) => {
    const reads = a.announcement_reads as any[];
    return !reads?.some((r: any) => r.user_id === auth.userId && r.dismissed);
  });

  const requestsSeenAt =
    (authUserRes.data?.user?.user_metadata?.requests_seen_at as string | undefined) ?? null;

  return ok(c, {
    todayRecords: attRes.data || [],
    todayLogs: todayLogsRes.data || [],
    usedLeaveDays,
    halfDayHours,
    myProjects: myProjectsRes.data || [],
    recentLogs: recentLogsRes.data || [],
    urgentAnnouncements,
    unnotifiedProjects: unnotifiedRes.data || [],
    recentLeaves: recentLeavesRes.data || [],
    recentWfh: recentWfhRes.data || [],
    requestsSeenAt,
  });
});

app.get("/dashboard/team-today", async (c) => {
  const db = c.get("db");
  const today = c.req.query("today");
  if (!today) return fail(c, 400, "today is required", "INVALID_INPUT");

  const { data: rpcData, error: rpcError } = await db.rpc("get_dashboard_team_today", {
    p_date: today,
  });

  if (!rpcError && rpcData) {
    return ok(c, { usedRpc: true, rpcData });
  }

  const minD = addDaysToDateStr(today, -1);
  const maxD = addDaysToDateStr(today, 1);

  const [usersRes, attRes, leavesRes] = await Promise.all([
    db
      .from("users")
      .select(
        "id, full_name, designation, avatar_url, role, is_on_leave, is_on_leave_from, is_on_leave_to"
      )
      .in("role", WORKFORCE_ROLES)
      .eq("status", "active"),
    db.from("attendance").select("user_id, work_mode, clock_in, clock_out").eq("date", today),
    db
      .from("leave_requests")
      .select(
        "user_id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)"
      )
      .lte("start_date", maxD)
      .gte("end_date", minD)
      .eq("status", "approved"),
  ]);

  return ok(c, {
    usedRpc: false,
    users: usersRes.data || [],
    attendance: attRes.data || [],
    todayLeaves: leavesRes.data || [],
  });
});

app.post("/dashboard/dismiss-announcement", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.announcement_id) {
    return fail(c, 400, "announcement_id is required", "INVALID_INPUT");
  }

  const { error } = await db
    .from("announcement_reads")
    .upsert(
      { announcement_id: body.announcement_id, user_id: auth.userId, dismissed: true },
      { onConflict: "announcement_id,user_id" }
    );
  if (error) return handleDbError(c, error, "Failed to dismiss announcement");
  return ok(c, { dismissed: true });
});

app.post("/dashboard/dismiss-project-notifications", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const projectIds: string[] = Array.isArray(body?.project_ids) ? body.project_ids : [];
  if (projectIds.length === 0) return ok(c, { dismissed: true });

  const { error } = await db
    .from("project_members")
    .update({ notified: true })
    .in("project_id", projectIds)
    .eq("user_id", auth.userId);
  if (error) return handleDbError(c, error, "Failed to dismiss project notifications");
  return ok(c, { dismissed: true });
});

app.post("/dashboard/mark-requests-seen", async (c) => {
  const auth = c.get("auth");
  const adminClient = createAdminClient();
  const { data: userRes } = await adminClient.auth.admin.getUserById(auth.userId);
  const existingMeta = userRes?.user?.user_metadata || {};
  const seenAt = new Date().toISOString();

  const { error } = await adminClient.auth.admin.updateUserById(auth.userId, {
    user_metadata: { ...existingMeta, requests_seen_at: seenAt },
  });
  if (error) return fail(c, 500, error.message || "Failed to mark requests seen", "UPDATE_FAILED");
  return ok(c, { requestsSeenAt: seenAt });
});

app.get("/dashboard/admin-overview", async (c) => {
  const db = c.get("db");
  const today = c.req.query("today");
  const from = c.req.query("from");
  const includeLogs = c.req.query("includeLogs") !== "false";
  const includeLeave = c.req.query("includeLeave") !== "false";
  const includeAudit = c.req.query("includeAudit") !== "false";

  if (!today || !from) {
    return fail(c, 400, "today and from are required", "INVALID_INPUT");
  }

  try {
    const [
      staff,
      attendance,
      openAttendance,
      logs,
      todayDraftsRes,
      todayConfirmedRes,
      activeBreaksRes,
      runningTimersRes,
      pendingObsRes,
      missedObsRes,
      openCasesRes,
      leaves,
      remote,
      holidaysRes,
      auditRes,
    ] = await Promise.all([
      fetchAllRows(() =>
        db
          .from("users")
          .select("id, role, designation, department, join_date, working_days, working_days_of_week")
          .eq("status", "active")
          .in("role", WORKFORCE_ROLES)
      ),
      fetchAllRows(() =>
        db
          .from("attendance")
          .select("id, user_id, work_mode, is_late, status, closure_reason, confirmed_end_at, max_end_at, effective_end_at, clock_in, clock_out, iana_timezone")
          .eq("date", today)
          .not("clock_in", "is", null)
      ),
      db
        .from("attendance")
        .select("id, user_id, status, work_mode, confirmed_end_at, max_end_at")
        .in("status", ["ACTIVE", "CLOSING"]),
      includeLogs
        ? fetchAllRows(() =>
            db
              .from("daily_logs")
              .select("id, user_id, log_date, hours, exact_seconds, source, status")
              .gte("log_date", from)
              .lte("log_date", today)
              .in("status", ["submitted", "approved"])
              .is("voided_at", null)
          )
        : Promise.resolve([]),
      includeLogs
        ? db
            .from("daily_logs")
            .select("id, hours, exact_seconds")
            .eq("log_date", today)
            .eq("status", "draft")
            .is("voided_at", null)
        : Promise.resolve({ data: [], error: null }),
      includeLogs
        ? db
            .from("daily_logs")
            .select("id, hours, exact_seconds, source")
            .eq("log_date", today)
            .in("status", ["submitted", "approved"])
            .is("voided_at", null)
        : Promise.resolve({ data: [], error: null }),
      db.from("attendance_breaks").select("id, user_id").is("end_at", null),
      db.from("task_timer_sessions").select("id, user_id").eq("status", "running"),
      db
        .from("logging_obligations")
        .select("id, captured_seconds")
        .eq("status", "PENDING_LOG"),
      db
        .from("logging_obligations")
        .select("id, captured_seconds")
        .eq("status", "MISSED_LOG"),
      db
        .from("reconciliation_cases")
        .select("id, review_state")
        .in("review_state", ["OPEN", "IN_REVIEW", "ESCALATED"]),
      includeLeave
        ? fetchAllRows(() =>
            db
              .from("leave_requests")
              .select("id, user_id, status, start_date, end_date, hours")
              .in("status", ["approved", "pending"])
          )
        : Promise.resolve([]),
      includeLeave
        ? fetchAllRows(() =>
            db.from("remote_work_requests").select("id").eq("status", "pending")
          )
        : Promise.resolve([]),
      db.from("holidays").select("date").gte("date", from).lte("date", today),
      includeAudit
        ? db
            .from("audit_logs")
            .select("*, users:actor_id(full_name)")
            .order("created_at", { ascending: false })
            .limit(10)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const filteredStaff = staff.filter(
      (u: any) => isWorkforceMember(u) && (!u.join_date || u.join_date <= today)
    );
    const staffIdSet = new Set(filteredStaff.map((u: any) => u.id));
    const holidays = (holidaysRes.data || []).map((h: any) => h.date);

    const openList = (openAttendance.data || []).filter((a: any) => staffIdSet.has(a.user_id));
    const activeCount = openList.filter((a: any) => a.status === "ACTIVE").length;
    const closingCount = openList.filter((a: any) => a.status === "CLOSING").length;
    const onBreakCount = (activeBreaksRes.data || []).filter((b: any) => staffIdSet.has(b.user_id)).length;
    const autoClosedTodayCount = attendance.filter(
      (a: any) => staffIdSet.has(a.user_id) && a.closure_reason === "AUTO_CUTOFF"
    ).length;
    const runningTimersCount = (runningTimersRes.data || []).filter((t: any) => staffIdSet.has(t.user_id)).length;

    const pendingObs = pendingObsRes.data || [];
    const missedObs = missedObsRes.data || [];
    const draftRows = todayDraftsRes.data || [];
    const confirmedRows = todayConfirmedRes.data || [];

    const secsOf = (row: any) =>
      row.exact_seconds != null ? Number(row.exact_seconds) : Math.round(Number(row.hours || 0) * 3600);

    const submittedSeconds = confirmedRows
      .filter((r: any) => r.source !== "ADMIN_RECONCILED")
      .reduce((sum: number, r: any) => sum + secsOf(r), 0);
    const reconciledSeconds = confirmedRows
      .filter((r: any) => r.source === "ADMIN_RECONCILED")
      .reduce((sum: number, r: any) => sum + secsOf(r), 0);

    return ok(c, {
      staff: filteredStaff,
      attendance,
      logs,
      leaves,
      remote,
      holidays,
      audit: auditRes.error ? [] : auditRes.data || [],
      liveSummary: {
        serverNow: new Date().toISOString(),
        activeCount,
        closingCount,
        onBreakCount,
        autoClosedTodayCount,
        runningTimersCount,
        pendingObligationsCount: pendingObs.length,
        pendingUnverifiedSeconds: pendingObs.reduce((s: number, o: any) => s + Number(o.captured_seconds || 0), 0),
        missedObligationsCount: missedObs.length,
        missedUnverifiedSeconds: missedObs.reduce((s: number, o: any) => s + Number(o.captured_seconds || 0), 0),
        openReconciliationCount: (openCasesRes.data || []).length,
        draftLogsCount: draftRows.length,
        draftSeconds: draftRows.reduce((s: number, r: any) => s + secsOf(r), 0),
        submittedSeconds,
        reconciledSeconds,
      },
    });
  } catch (err) {
    return handleDbError(c, err, "Failed to load admin dashboard");
  }
});

app.get("/dashboard/employee-hub", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const today = c.req.query("today");
  const monthStart = c.req.query("monthStart");
  const monthEnd = c.req.query("monthEnd");
  const year = c.req.query("year");
  const leaveYearStart = c.req.query("leaveYearStart");
  const leaveYearEnd = c.req.query("leaveYearEnd");
  const yesterday = c.req.query("yesterday");

  if (!today || !monthStart || !monthEnd || !year || !leaveYearStart || !leaveYearEnd) {
    return fail(c, 400, "Missing required date parameters", "INVALID_INPUT");
  }

  const minD = addDaysToDateStr(today, -1);
  const maxD = addDaysToDateStr(today, 1);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const yest = yesterday || addDaysToDateStr(today, -1);

  const [
    holidaysRes,
    todayAttAllRes,
    todayLeavesRes,
    monthAttRes,
    standupRes,
    todayLogsRes,
    monthLogsRes,
    myTasksRes,
    myProjectsRes,
    monthLeavesRes,
    yearLeavesRes,
    yestAutoClockRes,
    myObligationsRes,
  ] = await Promise.all([
    db.from("holidays").select("date, name").gte("date", yearStart).lte("date", yearEnd),
    db
      .from("attendance")
      .select("*")
      .eq("user_id", auth.userId)
      .eq("date", today)
      .order("clock_in", { ascending: true }),
    db
      .from("leave_requests")
      .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", maxD)
      .gte("end_date", minD),
    db
      .from("attendance")
      .select("date, clock_in, clock_out, is_late, minutes_late, work_mode")
      .eq("user_id", auth.userId)
      .gte("date", monthStart)
      .lte("date", monthEnd),
    db
      .from("daily_standups")
      .select("*")
      .eq("user_id", auth.userId)
      .eq("date", today)
      .maybeSingle(),
    db
      .from("daily_logs")
      .select("*, projects(name)")
      .eq("user_id", auth.userId)
      .eq("log_date", today)
      .is("voided_at", null),
    db
      .from("daily_logs")
      .select(
        "id, hours, exact_seconds, category, log_date, project_id, task_id, is_late, status, source, submitted_at, projects(name)"
      )
      .eq("user_id", auth.userId)
      .gte("log_date", monthStart)
      .lte("log_date", monthEnd)
      .in("status", ["submitted", "approved"])
      .is("voided_at", null),
    db
      .from("tasks")
      .select(
        "id, title, priority, due_date, estimated_hours, created_at, completed_at, status_id, project_id, is_flagged, projects(name), workflow_statuses(id, name, category, color)"
      )
      .eq("assigned_to", auth.userId),
    db
      .from("project_members")
      .select(
        "id, allocation_percentage, project_id, project_roles(name), projects(id, name, status, start_date, end_date, clients(name))"
      )
      .eq("user_id", auth.userId)
      .is("removed_at", null),
    db
      .from("leave_requests")
      .select("id, days_count, hours, start_date, end_date, leave_types(name)")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart),
    db
      .from("leave_requests")
      .select("days_count, hours")
      .eq("user_id", auth.userId)
      .eq("status", "approved")
      .gte("start_date", leaveYearStart)
      .lte("start_date", leaveYearEnd),
    db
      .from("attendance")
      .select("id, date")
      .eq("user_id", auth.userId)
      .eq("date", yest)
      .eq("auto_clocked_out", true)
      .order("clock_in", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("logging_obligations")
      .select("id, attendance_id, timer_session_id, project_id, task_id, original_work_date, captured_seconds, status, deadline_at, tasks(title), projects(name)")
      .eq("user_id", auth.userId)
      .in("status", ["PENDING_LOG", "MISSED_LOG"])
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const todayAttendanceRecords = todayAttAllRes.data || [];
  const todayAttendance =
    todayAttendanceRecords.find((a: any) => a.status === "ACTIVE" || a.status === "CLOSING" || !a.clock_out) ??
    todayAttendanceRecords[todayAttendanceRecords.length - 1] ??
    null;
  const todayAttIds = todayAttendanceRecords.map((a: any) => a.id).filter(Boolean);

  const myProjects = myProjectsRes.data || [];
  const projectIds = myProjects.map((p: any) => p.project_id).filter(Boolean);

  const [teammatesRes, ackRes, todayBreaksRes] = await Promise.all([
    projectIds.length > 0
      ? db
          .from("project_members")
          .select("id", { count: "exact", head: true })
          .in("project_id", projectIds)
          .neq("user_id", auth.userId)
          .is("removed_at", null)
      : Promise.resolve({ count: 0, error: null }),
    yestAutoClockRes.data?.id
      ? db
          .from("auto_clockout_acks")
          .select("id")
          .eq("attendance_id", yestAutoClockRes.data.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    todayAttIds.length > 0
      ? db
          .from("attendance_breaks")
          .select("id, attendance_id, start_at, end_at")
          .in("attendance_id", todayAttIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  return ok(c, {
    holidays: holidaysRes.error ? [] : holidaysRes.data || [],
    todayAttendance,
    todayAttendanceRecords,
    todayBreaks: todayBreaksRes.data || [],
    todayObligations: myObligationsRes.data || [],
    todayApprovedLeaves: todayLeavesRes.data || [],
    monthAttendance: monthAttRes.data || [],
    todayStandup: standupRes.data ?? null,
    todayLogs: todayLogsRes.data || [],
    monthLogs: monthLogsRes.data || [],
    myTasks: myTasksRes.data || [],
    myProjects,
    hasTeammates: (teammatesRes.count || 0) > 0,
    approvedLeavesMonth: monthLeavesRes.data || [],
    leaveYearRequests: yearLeavesRes.data || [],
    unacknowledgedAutoClockout:
      yestAutoClockRes.data && !ackRes.data ? yestAutoClockRes.data : null,
  });
});

app.get("/dashboard/employee-today-leaves", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const today = c.req.query("today");
  if (!today) return fail(c, 400, "today is required", "INVALID_INPUT");

  const minD = addDaysToDateStr(today, -1);
  const maxD = addDaysToDateStr(today, 1);

  const { data, error } = await db
    .from("leave_requests")
    .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
    .eq("user_id", auth.userId)
    .eq("status", "approved")
    .lte("start_date", maxD)
    .gte("end_date", minD);
  if (error) return handleDbError(c, error, "Failed to load today's approved leaves");
  return ok(c, { leaves: data || [] });
});

app.post("/dashboard/standup", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.date) return fail(c, 400, "date is required", "INVALID_INPUT");

  const { error } = await db.from("daily_standups").upsert(
    {
      user_id: auth.userId,
      date: body.date,
      is_done: true,
    },
    { onConflict: "user_id,date" }
  );
  if (error) return handleDbError(c, error, "Failed to mark standup");
  return ok(c, { done: true });
});

app.post("/dashboard/ack-auto-clockout", async (c) => {
  const auth = c.get("auth");
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.attendance_id) {
    return fail(c, 400, "attendance_id is required", "INVALID_INPUT");
  }

  const { error } = await db.from("auto_clockout_acks").insert({
    user_id: auth.userId,
    attendance_id: body.attendance_id,
  });
  if (error) return handleDbError(c, error, "Failed to acknowledge auto clock-out");
  return ok(c, { acknowledged: true });
});

// ===========================================================================
// 3. Team Lead & Department Operational Analytics
// ===========================================================================

app.get("/team-lead/base", async (c) => {
  const db = c.get("db");

  const [deptsRes, usersRes] = await Promise.all([
    db.from("departments").select("name").order("name", { ascending: true }),
    db
      .from("users")
      .select(
        "id, full_name, email, department, designation, role, status, avatar_url, join_date, working_days, shift_start, shift_end, has_custom_shift"
      )
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES)
      .order("full_name"),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load workforce users");

  const tenantDepartments = deptsRes.error
    ? []
    : (deptsRes.data || []).map((d: any) => String(d.name).trim()).filter(Boolean);
  const allUsers = (usersRes.data || []).filter((u: any) => isWorkforceMember(u));

  return ok(c, { tenantDepartments, allUsers });
});

app.post("/team-lead/metrics", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const memberIds: string[] = Array.isArray(body?.member_ids) ? body.member_ids : [];
  const today = body?.today;
  const yesterday = body?.yesterday;
  const thirtyDaysAgo = body?.thirty_days_ago;

  if (!today || !yesterday || !thirtyDaysAgo) {
    return fail(c, 400, "today, yesterday, and thirty_days_ago are required", "INVALID_INPUT");
  }

  const holidaysRes = await db
    .from("holidays")
    .select("date")
    .gte("date", thirtyDaysAgo)
    .lte("date", today);
  const holidays = holidaysRes.error
    ? []
    : (holidaysRes.data || []).map((h: any) => String(h.date).slice(0, 10));

  if (memberIds.length === 0) {
    return ok(c, {
      todayAttendance: [],
      yesterdayLogs: [],
      todayLogs: [],
      teamTasks: [],
      pastMonthLogs: [],
      approvedLeaves: [],
      holidays,
      pastMonthAttendance: [],
      completedTasks: [],
    });
  }

  const [
    todayAttRes,
    yestLogsRes,
    todayLogsRes,
    tasksRes,
    pastLogsRes,
    leavesRes,
    pastAttRes,
    completedRes,
  ] = await Promise.all([
    db
      .from("attendance")
      .select("id, user_id, clock_in, clock_out, work_mode, minutes_late")
      .in("user_id", memberIds)
      .eq("date", today),
    db
      .from("daily_logs")
      .select("id, user_id, hours, status")
      .in("user_id", memberIds)
      .eq("log_date", yesterday)
      .in("status", ["submitted", "approved"]),
    db
      .from("daily_logs")
      .select("id, user_id, hours, status")
      .in("user_id", memberIds)
      .eq("log_date", today)
      .in("status", ["submitted", "approved"]),
    db
      .from("tasks")
      .select(
        "id, title, assigned_to, project_id, status, status_id, priority, estimated_hours, due_date, completed_at, is_flagged, projects (name), workflow_statuses:status_id (name, category)"
      )
      .in("assigned_to", memberIds),
    db
      .from("daily_logs")
      .select("id, user_id, hours, log_date")
      .in("user_id", memberIds)
      .gte("log_date", thirtyDaysAgo)
      .in("status", ["submitted", "approved"]),
    db
      .from("leave_requests")
      .select("id, user_id, start_date, end_date, days_count, hours, status")
      .in("user_id", memberIds)
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", thirtyDaysAgo),
    db
      .from("attendance")
      .select("id, user_id, date, minutes_late")
      .in("user_id", memberIds)
      .gte("date", thirtyDaysAgo),
    db
      .from("tasks")
      .select("id, title, assigned_to, completed_at, projects (name)")
      .in("assigned_to", memberIds)
      .not("completed_at", "is", null)
      .gte("completed_at", `${thirtyDaysAgo}T00:00:00Z`)
      .order("completed_at", { ascending: false })
      .limit(50),
  ]);

  return ok(c, {
    todayAttendance: todayAttRes.data || [],
    yesterdayLogs: yestLogsRes.data || [],
    todayLogs: todayLogsRes.data || [],
    teamTasks: tasksRes.data || [],
    pastMonthLogs: pastLogsRes.data || [],
    approvedLeaves: leavesRes.error ? [] : leavesRes.data || [],
    holidays,
    pastMonthAttendance: pastAttRes.data || [],
    completedTasks: completedRes.data || [],
  });
});

app.post("/department/metrics", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  const memberIds: string[] = Array.isArray(body?.member_ids) ? body.member_ids : [];
  const startDate = body?.start_date;
  const endDate = body?.end_date;
  const today = body?.today;

  if (!startDate || !endDate || !today) {
    return fail(c, 400, "start_date, end_date, and today are required", "INVALID_INPUT");
  }

  const holidaysRes = await db
    .from("holidays")
    .select("date")
    .gte("date", startDate)
    .lte("date", endDate);
  const holidays = holidaysRes.error
    ? []
    : (holidaysRes.data || []).map((h: any) => String(h.date).slice(0, 10));

  if (memberIds.length === 0) {
    return ok(c, {
      holidays,
      deptLogs: [],
      attendanceRecords: [],
      todayAttendance: [],
      deptTasks: [],
      projectMemberships: [],
      leaveRequests: [],
    });
  }

  const [logsRes, attRes, todayAttRes, tasksRes, membershipsRes, leavesRes] = await Promise.all([
    db
      .from("daily_logs")
      .select(
        "id, user_id, project_id, task_id, log_date, hours, category, status, is_late, projects (id, name, is_billable, client_id, clients (name))"
      )
      .in("user_id", memberIds)
      .gte("log_date", startDate)
      .lte("log_date", endDate)
      .in("status", ["submitted", "approved"]),
    db
      .from("attendance")
      .select("id, user_id, date, clock_in, clock_out, work_mode, minutes_late, auto_clocked_out")
      .in("user_id", memberIds)
      .gte("date", startDate)
      .lte("date", endDate),
    db
      .from("attendance")
      .select("id, user_id, clock_in, clock_out, work_mode, minutes_late")
      .in("user_id", memberIds)
      .eq("date", today),
    db
      .from("tasks")
      .select(
        "id, title, assigned_to, status, status_id, sprint_id, priority, estimated_hours, due_date, completed_at, project_id, projects (name)"
      )
      .in("assigned_to", memberIds),
    db
      .from("project_members")
      .select(
        "id, project_id, user_id, allocation_percentage, projects (id, name, status, billing_type, client_id, is_billable)"
      )
      .in("user_id", memberIds)
      .is("removed_at", null),
    db
      .from("leave_requests")
      .select("id, user_id, start_date, end_date, days_count, hours, start_time, end_time, status")
      .in("user_id", memberIds)
      .eq("status", "approved")
      .lte("start_date", endDate)
      .gte("end_date", startDate),
  ]);

  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load department logs");
  if (attRes.error) return handleDbError(c, attRes.error, "Failed to load department attendance");

  return ok(c, {
    holidays,
    deptLogs: logsRes.data || [],
    attendanceRecords: attRes.data || [],
    todayAttendance: todayAttRes.data || [],
    deptTasks: tasksRes.data || [],
    projectMemberships: membershipsRes.data || [],
    leaveRequests: leavesRes.data || [],
  });
});

// ===========================================================================
// 4. Global Analytics Filters, Executive, Portfolio, Compliance, Alerts & Financials
// ===========================================================================

app.get("/filters", async (c) => {
  const db = c.get("db");

  const [clientsRes, projectsRes, sprintsRes, deptsRes, empsRes] = await Promise.all([
    db.from("clients").select("id, name").order("name", { ascending: true }),
    db
      .from("projects")
      .select("id, name, client_id, status")
      .neq("status", "archived")
      .order("name", { ascending: true }),
    db
      .from("sprints")
      .select("id, name, project_id, status")
      .order("start_date", { ascending: false }),
    db.from("departments").select("name").order("name", { ascending: true }),
    db
      .from("users")
      .select("id, full_name, department, designation, role, avatar_url")
      .is("left_at", null)
      .order("full_name", { ascending: true }),
  ]);

  return ok(c, {
    clients: clientsRes.data || [],
    projects: projectsRes.data || [],
    sprints: sprintsRes.data || [],
    tenantDepartments: deptsRes.error
      ? []
      : (deptsRes.data || []).map((d: any) => String(d.name).trim()).filter(Boolean),
    allEmployees: empsRes.data || [],
  });
});

app.get("/executive/overview", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const today = c.req.query("today");
  const projectId = c.req.query("projectId") || null;
  const comparisonStartDate = c.req.query("comparisonStartDate") || null;
  const comparisonEndDate = c.req.query("comparisonEndDate") || null;

  if (!startDate || !endDate || !today) {
    return fail(c, 400, "startDate, endDate, and today are required", "INVALID_INPUT");
  }

  let logsQuery = db
    .from("daily_logs")
    .select(
      "id, user_id, project_id, task_id, log_date, hours, category, status, submitted_at, users:user_id(department), projects(client_id, is_billable, name, clients(name))"
    )
    .gte("log_date", startDate)
    .lte("log_date", endDate)
    .in("status", ["submitted", "approved"]);
  if (projectId) logsQuery = logsQuery.eq("project_id", projectId);

  let compLogsPromise: Promise<{ data: any[] | null; error: any }> = Promise.resolve({
    data: [],
    error: null,
  });
  if (comparisonStartDate && comparisonEndDate) {
    let compQuery = db
      .from("daily_logs")
      .select("id, user_id, project_id, task_id, log_date, hours, status, projects(client_id, is_billable)")
      .gte("log_date", comparisonStartDate)
      .lte("log_date", comparisonEndDate)
      .in("status", ["submitted", "approved"]);
    if (projectId) compQuery = compQuery.eq("project_id", projectId);
    compLogsPromise = compQuery;
  }

  let tasksQuery = db
    .from("tasks")
    .select(
      "id, title, project_id, sprint_id, assigned_to, status, status_id, due_date, completed_at, is_flagged, created_at, workflow_statuses:status_id(name, category)"
    );
  if (projectId) tasksQuery = tasksQuery.eq("project_id", projectId);

  const [
    usersRes,
    holidaysRes,
    projectsRes,
    currentLogsRes,
    comparisonLogsRes,
    attendanceRes,
    todayAttRes,
    leavesRes,
    tasksRes,
  ] = await Promise.all([
    db
      .from("users")
      .select(
        "id, full_name, email, role, designation, department, join_date, status, avatar_url, shift_start, shift_end, has_custom_shift, working_days"
      )
      .in("role", WORKFORCE_ROLES)
      .order("full_name"),
    db.from("holidays").select("date").gte("date", startDate).lte("date", endDate),
    db
      .from("projects")
      .select(
        "id, name, status, budget_hours, baseline_end_date, client_id, is_billable, billing_type, clients(name)"
      )
      .order("name"),
    logsQuery,
    compLogsPromise,
    db
      .from("attendance")
      .select("id, user_id, date, clock_in, clock_out, work_mode, minutes_late, auto_clocked_out")
      .gte("date", startDate)
      .lte("date", endDate),
    db.from("attendance").select("id, user_id, clock_in, clock_out, work_mode").eq("date", today),
    db
      .from("leave_requests")
      .select("id, user_id, start_date, end_date, hours, days_count, status")
      .eq("status", "approved")
      .lte("start_date", endDate)
      .gte("end_date", startDate),
    tasksQuery,
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load executive users");
  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load projects");
  if (currentLogsRes.error) return handleDbError(c, currentLogsRes.error, "Failed to load logs");

  return ok(c, {
    users: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    holidays: holidaysRes.error
      ? []
      : (holidaysRes.data || []).map((h: any) => String(h.date).slice(0, 10)),
    projects: projectsRes.data || [],
    currentLogs: currentLogsRes.data || [],
    comparisonLogs: comparisonLogsRes.data || [],
    attendanceRecords: attendanceRes.data || [],
    todayAttendance: todayAttRes.data || [],
    leaveRequests: leavesRes.data || [],
    tasks: tasksRes.data || [],
  });
});

app.get("/portfolio/delivery", async (c) => {
  const db = c.get("db");

  const [
    projectsRes,
    membersRes,
    tasksRes,
    logsRes,
    statusesRes,
    historyRes,
    updatesRes,
    goalsRes,
    depsRes,
  ] = await Promise.all([
    db
      .from("projects")
      .select(
        "id, name, status, start_date, end_date, baseline_end_date, budget_hours, client_id, is_billable, billing_type, created_by, clients (id, name), creator:created_by (id, full_name)"
      )
      .order("name"),
    db
      .from("project_members")
      .select("id, project_id, user_id, allocation_percentage, users (full_name)"),
    db
      .from("tasks")
      .select(
        "id, project_id, title, status, status_id, priority, due_date, created_at, started_at, completed_at, estimated_hours, is_flagged, sprint_id, assigned_to, sprints (id, name, status, start_date, end_date)"
      ),
    db
      .from("daily_logs")
      .select("id, user_id, project_id, hours, log_date, category, status, users:user_id(department)")
      .in("status", ["submitted", "approved"]),
    db.from("workflow_statuses").select("id, name, category, color, sort_order"),
    db
      .from("task_status_history")
      .select("id, task_id, from_status_id, to_status_id, changed_at, changed_by")
      .order("changed_at", { ascending: true })
      .limit(2000),
    db
      .from("project_status_updates")
      .select(
        "id, project_id, summary, created_at, author_id, users:author_id (full_name), projects (name)"
      )
      .order("created_at", { ascending: false })
      .limit(20),
    db.from("goals").select("id, project_id, title, status, due_date"),
    db.from("task_dependencies").select("id, task_id, depends_on_task_id, dependency_type"),
  ]);

  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load portfolio");
  if (tasksRes.error) return handleDbError(c, tasksRes.error, "Failed to load tasks");

  return ok(c, {
    projects: projectsRes.data || [],
    projectMembers: membersRes.data || [],
    tasks: tasksRes.data || [],
    dailyLogs: logsRes.data || [],
    workflowStatuses: statusesRes.data || [],
    statusHistory: historyRes.data || [],
    projectStatusUpdates: updatesRes.data || [],
    goals: goalsRes.error ? [] : goalsRes.data || [],
    taskDependencies: depsRes.data || [],
  });
});

app.get("/compliance/overview", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  if (!startDate || !endDate) {
    return fail(c, 400, "startDate and endDate are required", "INVALID_INPUT");
  }

  const [
    usersRes,
    attRes,
    logsRes,
    clientsRes,
    projectsRes,
    actionsRes,
    standupsRes,
    loginsRes,
  ] = await Promise.all([
    db
      .from("users")
      .select("id, full_name, email, department, role, status, avatar_url")
      .eq("status", "active")
      .order("full_name"),
    db
      .from("attendance")
      .select(
        "id, user_id, date, clock_in, clock_out, minutes_late, auto_clocked_out, work_mode, edited_by"
      )
      .gte("date", startDate)
      .lte("date", endDate),
    db
      .from("daily_logs")
      .select(
        "id, user_id, project_id, log_date, hours, status, is_late, is_missed, submitted_at, projects (client_id, is_billable)"
      )
      .gte("log_date", startDate)
      .lte("log_date", endDate),
    db
      .from("clients")
      .select("id, name, status, contact_name, contact_email, industry")
      .order("name"),
    db.from("projects").select("id, name, client_id, status"),
    db
      .from("client_action_items")
      .select("id, project_id, title, status, due_date, created_at, projects (client_id)")
      .order("created_at", { ascending: false }),
    db
      .from("daily_standups")
      .select("user_id, date, is_done")
      .gte("date", startDate)
      .lte("date", endDate),
    db
      .from("login_attempts")
      .select("id, email, success, attempted_at, ip_address")
      .order("attempted_at", { ascending: false })
      .limit(20),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load compliance data");

  return ok(c, {
    users: usersRes.data || [],
    attendanceRecords: attRes.data || [],
    dailyLogs: logsRes.data || [],
    clients: clientsRes.data || [],
    projects: projectsRes.data || [],
    clientActionItems: actionsRes.data || [],
    standups: standupsRes.error ? [] : standupsRes.data || [],
    loginAttempts: loginsRes.error ? [] : loginsRes.data || [],
  });
});

app.get("/alerts/source", async (c) => {
  const db = c.get("db");
  const today = c.req.query("today");
  const fourteenDaysAgo = c.req.query("fourteenDaysAgo");
  const thirtyDaysAgo = c.req.query("thirtyDaysAgo");
  if (!today || !fourteenDaysAgo || !thirtyDaysAgo) {
    return fail(c, 400, "today, fourteenDaysAgo, and thirtyDaysAgo are required", "INVALID_INPUT");
  }

  const [
    usersRes,
    projectsRes,
    logsRes,
    attRes,
    tasksRes,
    historyRes,
    pendingLeavesRes,
    approvedLeavesRes,
    membersRes,
    clientActionsRes,
    loginsRes,
  ] = await Promise.all([
    db
      .from("users")
      .select("id, full_name, email, role, department, designation, status")
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES),
    db
      .from("projects")
      .select("id, name, status, budget_hours, baseline_end_date, is_billable"),
    db
      .from("daily_logs")
      .select("id, user_id, project_id, task_id, log_date, hours, status, is_late")
      .in("status", ["submitted", "approved"]),
    db
      .from("attendance")
      .select("id, user_id, date, minutes_late")
      .gte("date", thirtyDaysAgo),
    db
      .from("tasks")
      .select(
        "id, title, assigned_to, status, priority, is_flagged, created_at, started_at, completed_at, projects (name)"
      )
      .or("is_flagged.eq.true,status.eq.in_progress"),
    db
      .from("task_status_history")
      .select("task_id, changed_at")
      .gte("changed_at", fourteenDaysAgo),
    db
      .from("leave_requests")
      .select("id, user_id, created_at, status, hours")
      .eq("status", "pending"),
    db
      .from("leave_requests")
      .select("id, user_id, start_date, end_date, days_count, hours, status")
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", fourteenDaysAgo),
    db
      .from("project_members")
      .select("id, user_id, project_id, allocation_percentage")
      .is("removed_at", null),
    db
      .from("client_action_items")
      .select("id, title, status, due_date, projects (name)")
      .eq("status", "pending"),
    db
      .from("login_attempts")
      .select("id, email, success, attempted_at, ip_address")
      .eq("success", false)
      .order("attempted_at", { ascending: false })
      .limit(100),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load alerts data");

  return ok(c, {
    users: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    projects: projectsRes.data || [],
    dailyLogs: logsRes.data || [],
    attendanceRecords: attRes.data || [],
    tasks: tasksRes.data || [],
    recentTaskHistory: historyRes.error ? [] : historyRes.data || [],
    pendingLeaves: pendingLeavesRes.data || [],
    approvedLeaves14d: approvedLeavesRes.error ? [] : approvedLeavesRes.data || [],
    projectMembers: membersRes.data || [],
    clientActionItems: clientActionsRes.error ? [] : clientActionsRes.data || [],
    recentLogins: loginsRes.error ? [] : loginsRes.data || [],
  });
});

app.get("/financials/overview", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate") || null;
  const endDate = c.req.query("endDate") || null;
  const includeApproved = c.req.query("includeApproved") === "true";

  let logsQuery = db
    .from("daily_logs")
    .select("id, user_id, project_id, hours, log_date, users:user_id(department)");

  if (includeApproved) {
    logsQuery = logsQuery.in("status", ["submitted", "approved"]);
  } else {
    logsQuery = logsQuery.eq("status", "submitted");
  }
  if (startDate) logsQuery = logsQuery.gte("log_date", startDate);
  if (endDate) logsQuery = logsQuery.lte("log_date", endDate);

  const [projectsRes, logsRes, usersRes] = await Promise.all([
    db
      .from("projects")
      .select("id, name, is_billable, billing_type, budget_hours, client_id, clients (name)")
      .order("name"),
    logsQuery,
    db
      .from("users")
      .select("id, full_name, role, department, designation")
      .eq("status", "active"),
  ]);

  if (projectsRes.error) return handleDbError(c, projectsRes.error, "Failed to load financials");
  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load financial logs");

  return ok(c, {
    projects: projectsRes.data || [],
    logs: logsRes.data || [],
    users: usersRes.data || [],
  });
});

// ===========================================================================
// 5. Reports Domain (Missed Logs, Daily Logs, Attendance Trend, Leave, Generator)
// ===========================================================================

app.get("/reports/missed-logs", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  if (!startDate || !endDate) {
    return fail(c, 400, "startDate and endDate are required", "INVALID_INPUT");
  }

  const [missedRes, usersRes, logsRes, leavesRes] = await Promise.all([
    db
      .from("missed_logs")
      .select(
        "id, user_id, log_date, users(full_name, department, role, status, designation, join_date, created_at, working_days, working_days_of_week)"
      )
      .gte("log_date", startDate)
      .lte("log_date", endDate)
      .order("log_date", { ascending: false }),
    db
      .from("users")
      .select(
        "id, full_name, department, role, designation, join_date, created_at, working_days, working_days_of_week"
      )
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES)
      .order("full_name"),
    db
      .from("daily_logs")
      .select("user_id, log_date, hours")
      .gte("log_date", startDate)
      .lte("log_date", endDate)
      .in("status", ["submitted", "approved"]),
    db
      .from("leave_requests")
      .select("user_id, start_date, end_date, hours")
      .eq("status", "approved")
      .lte("start_date", endDate)
      .gte("end_date", startDate),
  ]);

  if (missedRes.error) return handleDbError(c, missedRes.error, "Failed to load missed logs");
  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load workforce");

  return ok(c, {
    missed: missedRes.data || [],
    activeWorkforce: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    dailyLogs: logsRes.error ? [] : logsRes.data || [],
    leaves: leavesRes.error ? [] : leavesRes.data || [],
  });
});

app.post("/reports/missed-logs/remind", async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => null);
  if (!body?.user_id || !body?.message?.trim()) {
    return fail(c, 400, "user_id and message are required", "INVALID_INPUT");
  }

  const { error } = await db.from("notifications").insert({
    user_id: body.user_id,
    type: "missed_log_reminder",
    channel: "in_app",
    metadata: {
      title: body.title || "Missed daily log reminder",
      message: String(body.message).trim(),
      log_date: body.log_date || null,
    },
    read: false,
  });
  if (error) return handleDbError(c, error, "Failed to send reminder");
  return ok(c, { sent: true }, 201);
});

app.get("/reports/daily-logs", async (c) => {
  const db = c.get("db");
  const logDate = c.req.query("logDate");
  if (!logDate) return fail(c, 400, "logDate is required", "INVALID_INPUT");

  const [usersRes, logsRes, leavesRes, cutoffRes] = await Promise.all([
    db
      .from("users")
      .select(
        "id, full_name, department, role, designation, join_date, created_at, working_days, working_days_of_week"
      )
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES)
      .order("full_name"),
    db
      .from("daily_logs")
      .select("id, user_id, log_date, hours, description, category, is_late, projects(name)")
      .eq("log_date", logDate)
      .in("status", ["submitted", "approved"])
      .order("created_at", { ascending: false }),
    db
      .from("leave_requests")
      .select("user_id, hours")
      .eq("status", "approved")
      .lte("start_date", logDate)
      .gte("end_date", logDate),
    db.from("system_settings").select("value").eq("key", "default_shift_end").maybeSingle(),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load employees");
  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load daily logs");

  return ok(c, {
    employees: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    logs: logsRes.data || [],
    leaves: leavesRes.error ? [] : leavesRes.data || [],
    cutoffSetting: cutoffRes.data?.value || "19:00",
  });
});

app.get("/reports/attendance-trend", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const today = c.req.query("today");
  if (!startDate || !today) {
    return fail(c, 400, "startDate and today are required", "INVALID_INPUT");
  }

  const [usersRes, attRes, leavesRes] = await Promise.all([
    db
      .from("users")
      .select("id, full_name, role, status, designation")
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES),
    db
      .from("attendance")
      .select("user_id, date, clock_in")
      .gte("date", startDate)
      .lte("date", today),
    db
      .from("leave_requests")
      .select("user_id")
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", today),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load employees");
  if (attRes.error) return handleDbError(c, attRes.error, "Failed to load attendance");

  return ok(c, {
    employees: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    attendance: attRes.data || [],
    todayLeaves: leavesRes.error ? [] : leavesRes.data || [],
  });
});

app.get("/reports/leaves", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  if (!startDate || !endDate) {
    return fail(c, 400, "startDate and endDate are required", "INVALID_INPUT");
  }

  const { data, error } = await db
    .from("leave_requests")
    .select(
      "id, start_date, end_date, days_count, hours, status, users!leave_requests_user_id_fkey(full_name, department, role, designation), leave_types(name)"
    )
    .lte("start_date", endDate)
    .gte("end_date", startDate)
    .order("start_date", { ascending: false });

  if (error) return handleDbError(c, error, "Failed to load leave report");

  const requests = (data || []).filter((r: any) => {
    const u = r.users as any;
    if (!u) return false;
    return isWorkforceMember(u);
  });

  return ok(c, { requests });
});

app.get("/reports/preview", async (c) => {
  const db = c.get("db");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  if (!startDate || !endDate) {
    return fail(c, 400, "startDate and endDate are required", "INVALID_INPUT");
  }

  const [usersRes, logsRes] = await Promise.all([
    db
      .from("users")
      .select(
        "id, full_name, department, role, designation, join_date, created_at, working_days, working_days_of_week"
      )
      .eq("status", "active")
      .in("role", WORKFORCE_ROLES)
      .order("full_name"),
    db
      .from("daily_logs")
      .select("user_id, hours")
      .gte("log_date", startDate)
      .lte("log_date", endDate)
      .in("status", ["submitted", "approved"]),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load report preview users");
  if (logsRes.error) return handleDbError(c, logsRes.error, "Failed to load report preview logs");

  return ok(c, {
    users: (usersRes.data || []).filter((u: any) => isWorkforceMember(u)),
    logs: logsRes.data || [],
  });
});

// ---------------------------------------------------------------------------
// Exact-Second Canonical Reporting & Operational Monitoring Endpoints
// ---------------------------------------------------------------------------

app.get(
  "/reports/attendance-vs-work",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const from = c.req.query("from");
    const to = c.req.query("to");
    const department = c.req.query("department") || null;
    const userId = c.req.query("userId") || null;

    if (!from || !to) {
      return fail(c, 400, "from and to dates are required", "INVALID_INPUT");
    }

    const { data, error } = await db.rpc("report_attendance_vs_work", {
      p_from: from,
      p_to: to,
      p_department: department && department !== "all" ? department : null,
      p_user_id: userId,
    });
    if (error) return handleDbError(c, error, "Failed to generate attendance vs. work report");
    return ok(c, { report: data });
  }
);

app.get(
  "/reports/compliance-exceptions",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const from = c.req.query("from");
    const to = c.req.query("to");
    const department = c.req.query("department") || null;

    if (!from || !to) {
      return fail(c, 400, "from and to dates are required", "INVALID_INPUT");
    }

    const { data, error } = await db.rpc("report_compliance_and_exceptions", {
      p_from: from,
      p_to: to,
      p_department: department && department !== "all" ? department : null,
    });
    if (error) return handleDbError(c, error, "Failed to generate compliance & exceptions report");
    return ok(c, { report: data });
  }
);

app.get(
  "/reports/project-effort",
  requireRoles(["admin", "hr_manager", "project_manager"]),
  async (c) => {
    const db = c.get("db");
    const from = c.req.query("from");
    const to = c.req.query("to");
    const projectId = c.req.query("projectId") || null;

    if (!from || !to) {
      return fail(c, 400, "from and to dates are required", "INVALID_INPUT");
    }

    const { data, error } = await db.rpc("report_project_effort", {
      p_from: from,
      p_to: to,
      p_project_id: projectId && projectId !== "all" ? projectId : null,
    });
    if (error) return handleDbError(c, error, "Failed to generate project effort report");
    return ok(c, { report: data });
  }
);

app.get(
  "/ops/monitoring",
  requireRoles(["admin", "hr_manager"]),
  async (c) => {
    const db = c.get("db");
    const { data, error } = await db.rpc("get_ops_monitoring_summary");
    if (error) return handleDbError(c, error, "Failed to load operational monitoring summary");
    return ok(c, { monitoring: data });
  }
);

// ===========================================================================
// 6. Admin Portal Shell (usePeople, useProjectMetrics, Global Directory Search)
// ===========================================================================

app.get("/admin/people", async (c) => {
  const db = c.get("db");
  try {
    const people = await fetchAllRows(() =>
      db
        .from("users")
        .select("id, full_name, translations, department, designation, role, status, join_date, avatar_url")
        .order("id")
    );
    return ok(c, { people });
  } catch (err) {
    return handleDbError(c, err, "Failed to load people directory");
  }
});

app.get("/admin/project-metrics", async (c) => {
  const db = c.get("db");
  try {
    const [projects, members, tasks, statuses] = await Promise.all([
      fetchAllRows(() =>
        db
          .from("projects")
          .select("id, name, status, client_id, translations, end_date, created_at")
          .order("id")
      ),
      fetchAllRows(() =>
        db
          .from("project_members")
          .select("id, project_id, user_id, project_roles(name)")
          .is("removed_at", null)
          .order("id")
      ),
      fetchAllRows(() =>
        db
          .from("tasks")
          .select("id, project_id, status_id, completed_at, due_date")
          .order("id")
      ),
      fetchAllRows(() => db.from("workflow_statuses").select("id, category").order("id")),
    ]);
    return ok(c, { projects, members, tasks, statuses });
  } catch (err) {
    return handleDbError(c, err, "Failed to load admin project metrics");
  }
});

app.get("/admin/directory", async (c) => {
  const db = c.get("db");
  const includeProjects = c.req.query("includeProjects") !== "false";
  const includeClients = c.req.query("includeClients") !== "false";

  const [usersRes, projectsRes, clientsRes] = await Promise.all([
    db.from("users").select("id, full_name, translations").order("full_name"),
    includeProjects
      ? db.from("projects").select("id, name, translations").order("name")
      : Promise.resolve({ data: [], error: null }),
    includeClients
      ? db.from("clients").select("id, name, translations").order("name")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (usersRes.error) return handleDbError(c, usersRes.error, "Failed to load directory");
  return ok(c, {
    users: usersRes.data || [],
    projects: projectsRes.error ? [] : projectsRes.data || [],
    clients: clientsRes.error ? [] : clientsRes.data || [],
  });
});

Deno.serve(app.fetch);
