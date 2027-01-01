import { test, expect, type APIRequestContext } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:8080";
const API_BASE = process.env.E2E_API_BASE || `${BASE_URL}/api`;

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "b.fawwad@zielglobal.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "Admin@12345";

// Known active tenant fixtures in Ziel Default Workspace
const ACTIVE_PROJECT_ID = "8093c817-b9b2-42c5-b001-afb39632fc78"; // [SEED] Apex Banking Portal
const ACTIVE_EMPLOYEE_ID = "896995ac-c95f-47d3-9864-4a1e6f7af584"; // [SEED] Ali Raza
const SEED_WORKFLOW_ID = "4339b0c6-1ea0-4cd7-854b-825e255d5416"; // [SEED] Standard Delivery Workflow

const RUN_TAG = `pw-crud-${Date.now()}`;

function pktToday(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

interface ApiCallResult {
  status: number;
  ok: boolean;
  body: any;
  rawText: string;
}

async function apiCall(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  token: string | null,
  data?: unknown
): Promise<ApiCallResult> {
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (data !== undefined) headers["Content-Type"] = "application/json";

  const res = await request.fetch(`${API_BASE}${path}`, {
    method,
    headers,
    data: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const rawText = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(rawText);
  } catch {
    body = null;
  }
  return { status: res.status(), ok: res.ok(), body, rawText: rawText.slice(0, 300) };
}

function assertApiOk(res: ApiCallResult, label: string) {
  expect(
    res.ok && res.body?.ok === true,
    `${label} failed -> HTTP ${res.status}: ${res.rawText}`
  ).toBe(true);
}

test.describe("Full CRUD API Suite (All 14 api-* Edge Functions)", () => {
  let adminToken = "";
  let adminUserId = "";
  const today = pktToday();

  async function ensureAdminToken(request: APIRequestContext) {
    if (adminToken) return adminToken;
    const login = await apiCall(request, "POST", "/api-auth/login", null, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });
    assertApiOk(login, "POST /api-auth/login");
    adminToken = login.body.data.session.access_token;
    adminUserId = login.body.data.profile.id;
    return adminToken;
  }

  test.beforeEach(async ({ request }) => {
    await ensureAdminToken(request);
  });

  test("1. api-auth: health, unauth 401, me, heartbeat", async ({ request }) => {
    const health = await apiCall(request, "GET", "/api-auth/health", null);
    assertApiOk(health, "GET /api-auth/health");

    const unauth = await apiCall(request, "GET", "/api-auth/me", null);
    expect(unauth.status, "GET /api-auth/me without token should be 401").toBe(401);

    const me = await apiCall(request, "GET", "/api-auth/me", adminToken);
    assertApiOk(me, "GET /api-auth/me");
    expect(me.body.data.profile.email).toBe(ADMIN_EMAIL);

    const hb = await apiCall(request, "GET", "/api-auth/heartbeat", adminToken);
    assertApiOk(hb, "GET /api-auth/heartbeat");
  });

  test("2. api-clients: full CRUD + auto-cleanup", async ({ request }) => {
    const list = await apiCall(request, "GET", "/api-clients", adminToken);
    assertApiOk(list, "GET /api-clients");
    expect(Array.isArray(list.body.data.clients)).toBe(true);

    let clientId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-clients", adminToken, {
        name: `[${RUN_TAG}] Test Client`,
        email: `${RUN_TAG}@example.com`,
        industry: "Software",
        notes: "Playwright CRUD smoke test",
      });
      assertApiOk(created, "POST /api-clients");
      clientId = created.body.data.client?.id || created.body.data.id;
      expect(clientId).toBeTruthy();

      const updated = await apiCall(request, "PATCH", `/api-clients/${clientId}`, adminToken, {
        name: `[${RUN_TAG}] Test Client Updated`,
      });
      assertApiOk(updated, "PATCH /api-clients/:id");
    } finally {
      if (clientId) {
        const del = await apiCall(request, "DELETE", `/api-clients/${clientId}`, adminToken);
        assertApiOk(del, "DELETE /api-clients/:id (cleanup)");
      }
    }

    const actionItems = await apiCall(
      request,
      "GET",
      `/api-clients/projects/${ACTIVE_PROJECT_ID}/action-items`,
      adminToken
    );
    assertApiOk(actionItems, "GET /api-clients/projects/:id/action-items");
  });

  test("3. api-projects: full CRUD + settings-kv + auto-cleanup", async ({ request }) => {
    const ov = await apiCall(request, "GET", "/api-projects/overview", adminToken);
    assertApiOk(ov, "GET /api-projects/overview");

    const opts = await apiCall(request, "GET", "/api-projects/create-options", adminToken);
    assertApiOk(opts, "GET /api-projects/create-options");

    let projectId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-projects", adminToken, {
        name: `QA ${RUN_TAG}`,
        description: "Automated CRUD project",
        status: "active",
        workflow_template_id: SEED_WORKFLOW_ID,
        budget_hours: 40,
        start_date: today,
        end_date: today,
      });
      assertApiOk(created, "POST /api-projects");
      projectId = created.body.data.project?.id || created.body.data.id;
      expect(projectId).toBeTruthy();

      const patched = await apiCall(request, "PATCH", `/api-projects/${projectId}`, adminToken, {
        description: "Updated automated CRUD project",
        budget_hours: 60,
      });
      assertApiOk(patched, "PATCH /api-projects/:id");

      const roles = await apiCall(request, "GET", `/api-projects/${projectId}/roles`, adminToken);
      assertApiOk(roles, "GET /api-projects/:id/roles");

      const kvGet = await apiCall(
        request,
        "GET",
        `/api-projects/settings-kv?projectId=${projectId}&key=test_key`,
        adminToken
      );
      assertApiOk(kvGet, "GET /api-projects/settings-kv");
    } finally {
      if (projectId) {
        const del = await apiCall(request, "DELETE", `/api-projects/${projectId}`, adminToken);
        assertApiOk(del, "DELETE /api-projects/:id (cleanup)");
      }
    }
  });

  test("4. api-workflows: overview, project workflow, template CRUD + auto-cleanup", async ({
    request,
  }) => {
    const ov = await apiCall(request, "GET", "/api-workflows/overview", adminToken);
    assertApiOk(ov, "GET /api-workflows/overview");

    const projWf = await apiCall(
      request,
      "GET",
      `/api-workflows/project/${ACTIVE_PROJECT_ID}`,
      adminToken
    );
    assertApiOk(projWf, "GET /api-workflows/project/:projectId");

    let templateId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-workflows/templates", adminToken, {
        name: `[${RUN_TAG}] Workflow`,
        description: "CRUD verification template",
      });
      assertApiOk(created, "POST /api-workflows/templates");
      templateId = created.body.data.template?.id || created.body.data.id;
      expect(templateId).toBeTruthy();

      const patched = await apiCall(
        request,
        "PATCH",
        `/api-workflows/templates/${templateId}`,
        adminToken,
        { name: `[${RUN_TAG}] Workflow Updated` }
      );
      assertApiOk(patched, "PATCH /api-workflows/templates/:id");
    } finally {
      if (templateId) {
        const del = await apiCall(
          request,
          "DELETE",
          `/api-workflows/templates/${templateId}`,
          adminToken
        );
        assertApiOk(del, "DELETE /api-workflows/templates/:id (cleanup)");
      }
    }
  });

  test("5. api-tasks: project sub-resources + phase/task CRUD + auto-cleanup", async ({
    request,
  }) => {
    const types = await apiCall(request, "GET", "/api-tasks/types", adminToken);
    assertApiOk(types, "GET /api-tasks/types");

    const assignees = await apiCall(request, "GET", "/api-tasks/admin-assignees", adminToken);
    assertApiOk(assignees, "GET /api-tasks/admin-assignees");

    for (const sub of [
      "detail",
      "members",
      "logs",
      "tasks",
      "phases",
      "sprints",
      "workflow",
      "health",
      "settings",
      "status-updates",
      "blockers",
      "automations",
    ]) {
      const r = await apiCall(
        request,
        "GET",
        `/api-tasks/projects/${ACTIVE_PROJECT_ID}/${sub}`,
        adminToken
      );
      assertApiOk(r, `GET /api-tasks/projects/:id/${sub}`);
    }

    let phaseId: string | null = null;
    let taskId: string | null = null;
    try {
      const phase = await apiCall(
        request,
        "POST",
        `/api-tasks/projects/${ACTIVE_PROJECT_ID}/phases`,
        adminToken,
        { title: `[${RUN_TAG}] Temp Phase`, due_date: today, sort_order: 99 }
      );
      assertApiOk(phase, "POST /api-tasks/projects/:id/phases");
      phaseId = phase.body.data.phase?.id || phase.body.data.id;

      const createdTask = await apiCall(request, "POST", "/api-workflows/tasks", adminToken, {
        project_id: ACTIVE_PROJECT_ID,
        title: `[${RUN_TAG}] Temp Task`,
        description: "CRUD test task",
        priority: "medium",
        estimated_hours: 4,
        assigned_to: ACTIVE_EMPLOYEE_ID,
        phase_id: phaseId,
      });
      assertApiOk(createdTask, "POST /api-workflows/tasks");
      taskId = createdTask.body.data.task?.id || createdTask.body.data.id;
      expect(taskId).toBeTruthy();

      const got = await apiCall(request, "GET", `/api-tasks/${taskId}`, adminToken);
      assertApiOk(got, "GET /api-tasks/:taskId");

      const patched = await apiCall(request, "PATCH", `/api-tasks/${taskId}`, adminToken, {
        estimated_hours: 6,
      });
      assertApiOk(patched, "PATCH /api-tasks/:taskId");

      const comment = await apiCall(
        request,
        "POST",
        `/api-tasks/${taskId}/comments`,
        adminToken,
        { body: `[${RUN_TAG}] Test comment` }
      );
      assertApiOk(comment, "POST /api-tasks/:taskId/comments");
    } finally {
      if (taskId) {
        const delTask = await apiCall(request, "DELETE", `/api-tasks/${taskId}`, adminToken);
        assertApiOk(delTask, "DELETE /api-tasks/:taskId (cleanup)");
      }
      if (phaseId) {
        const delPhase = await apiCall(
          request,
          "DELETE",
          `/api-projects/phases/${phaseId}`,
          adminToken
        );
        assertApiOk(delPhase, "DELETE /api-projects/phases/:phaseId (cleanup)");
      }
    }
  });

  test("6. api-employees: directory, profile, sub-tabs", async ({ request }) => {
    for (const ep of [
      "/api-employees/directory",
      "/api-employees/client-assignable-projects",
      "/api-employees/log-eligible",
      "/api-employees/me",
      `/api-employees/${ACTIVE_EMPLOYEE_ID}`,
      `/api-employees/${ACTIVE_EMPLOYEE_ID}/work-logs`,
      `/api-employees/${ACTIVE_EMPLOYEE_ID}/projects`,
      `/api-employees/${ACTIVE_EMPLOYEE_ID}/monthly-summary?month=${today.slice(0, 7)}`,
      `/api-employees/${ACTIVE_EMPLOYEE_ID}/today-leave?today=${today}`,
      `/api-employees/${ACTIVE_EMPLOYEE_ID}/profile-cards`,
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }
  });

  test("7. api-logs: admin day, team-activity, admin log CRUD + auto-cleanup", async ({
    request,
  }) => {
    const day = await apiCall(request, "GET", `/api-logs/admin/day?date=${today}`, adminToken);
    assertApiOk(day, "GET /api-logs/admin/day");

    const ta = await apiCall(
      request,
      "GET",
      `/api-logs/team-activity?today=${today}`,
      adminToken
    );
    assertApiOk(ta, "GET /api-logs/team-activity");

    const up = await apiCall(
      request,
      "GET",
      `/api-logs/admin/user-projects/${ACTIVE_EMPLOYEE_ID}`,
      adminToken
    );
    assertApiOk(up, "GET /api-logs/admin/user-projects/:userId");

    // Pick a known Monday-Friday date within the current week for admin log create/delete
    const logDate = today;
    let createdLogId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-logs/admin", adminToken, {
        user_id: ACTIVE_EMPLOYEE_ID,
        project_id: ACTIVE_PROJECT_ID,
        category: "development",
        hours: 0.5,
        description: `[${RUN_TAG}] Automated admin log CRUD verification entry`,
        log_date: logDate,
      });
      assertApiOk(created, "POST /api-logs/admin");

      // Locate created log to PATCH and DELETE
      const after = await apiCall(
        request,
        "GET",
        `/api-logs/admin/day?date=${logDate}`,
        adminToken
      );
      assertApiOk(after, "GET /api-logs/admin/day (after create)");
      const match = (after.body.data.logs || []).find((l: any) =>
        String(l.description || "").includes(RUN_TAG)
      );
      expect(match?.id, "Created admin log should appear in /admin/day").toBeTruthy();
      createdLogId = match.id;

      const patched = await apiCall(
        request,
        "PATCH",
        `/api-logs/admin/${createdLogId}`,
        adminToken,
        { description: `[${RUN_TAG}] Updated admin log CRUD verification entry` }
      );
      assertApiOk(patched, "PATCH /api-logs/admin/:id");
    } finally {
      if (createdLogId) {
        const del = await apiCall(
          request,
          "DELETE",
          `/api-logs/admin/${createdLogId}`,
          adminToken
        );
        assertApiOk(del, "DELETE /api-logs/admin/:id (cleanup)");
      }
    }
  });

  test("8. api-attendance: read endpoints & late-deductions", async ({ request }) => {
    const monthStart = `${today.slice(0, 7)}-01`;
    for (const ep of [
      `/api-attendance/me/today?today=${today}`,
      `/api-attendance/me/month?monthStart=${monthStart}&monthEnd=${today}`,
      `/api-attendance/auto-clockouts/unacked`,
      `/api-attendance/admin/day?date=${today}`,
      `/api-attendance/late-deductions/settings`,
      `/api-attendance/late-deductions/summary?userId=${ACTIVE_EMPLOYEE_ID}`,
      `/api-attendance/late-deductions/report`,
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }
  });

  test("9. api-leaves: overview, capacity, holiday CRUD + auto-cleanup", async ({ request }) => {
    for (const ep of [
      "/api-leaves/me/overview",
      "/api-leaves/admin/overview",
      "/api-leaves/capacity/settings",
      "/api-leaves/holidays",
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }

    let holidayId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-leaves/holidays", adminToken, {
        name: `[${RUN_TAG}] Temp Holiday`,
        date: "2029-12-31",
      });
      assertApiOk(created, "POST /api-leaves/holidays");
      holidayId = created.body.data.holiday?.id || created.body.data.id;
      expect(holidayId).toBeTruthy();
    } finally {
      if (holidayId) {
        const del = await apiCall(
          request,
          "DELETE",
          `/api-leaves/holidays/${holidayId}`,
          adminToken
        );
        assertApiOk(del, "DELETE /api-leaves/holidays/:id (cleanup)");
      }
    }
  });

  test("10. api-comms: notifications, sidebar badges, announcements CRUD + auto-cleanup", async ({
    request,
  }) => {
    for (const ep of [
      "/api-comms/notifications",
      "/api-comms/announcements",
      "/api-comms/recipients/admins",
      `/api-comms/recipients/project-members/${ACTIVE_PROJECT_ID}`,
      "/api-comms/sidebar/badges",
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }

    let annId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-comms/announcements", adminToken, {
        title: `[${RUN_TAG}] Temp Announcement`,
        body: "Automated CRUD announcement check.",
        priority: "normal",
        audience: "all",
      });
      assertApiOk(created, "POST /api-comms/announcements");
      annId = created.body.data.announcement?.id || created.body.data.id;
      expect(annId).toBeTruthy();

      const patched = await apiCall(
        request,
        "PATCH",
        `/api-comms/announcements/${annId}`,
        adminToken,
        { title: `[${RUN_TAG}] Temp Announcement Updated` }
      );
      assertApiOk(patched, "PATCH /api-comms/announcements/:id");
    } finally {
      if (annId) {
        const del = await apiCall(
          request,
          "DELETE",
          `/api-comms/announcements/${annId}`,
          adminToken
        );
        assertApiOk(del, "DELETE /api-comms/announcements/:id (cleanup)");
      }
    }
  });

  test("11. api-settings: system, work-context, branding, departments CRUD + auto-cleanup", async ({
    request,
  }) => {
    for (const ep of [
      "/api-settings/system",
      "/api-settings/work-context",
      "/api-settings/branding",
      "/api-settings/departments",
      "/api-settings/audit-logs",
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }

    let deptId: string | null = null;
    try {
      const created = await apiCall(request, "POST", "/api-settings/departments", adminToken, {
        name: `QA ${RUN_TAG}`,
      });
      assertApiOk(created, "POST /api-settings/departments");
      deptId = created.body.data.department?.id || created.body.data.id;
      expect(deptId).toBeTruthy();

      const patched = await apiCall(
        request,
        "PATCH",
        `/api-settings/departments/${deptId}`,
        adminToken,
        { name: `QA ${RUN_TAG} Updated` }
      );
      assertApiOk(patched, "PATCH /api-settings/departments/:id");
    } finally {
      if (deptId) {
        const del = await apiCall(
          request,
          "DELETE",
          `/api-settings/departments/${deptId}`,
          adminToken
        );
        assertApiOk(del, "DELETE /api-settings/departments/:id (cleanup)");
      }
    }
  });

  test("12. api-analytics: dashboards, executive, reports, skills, admin directory", async ({
    request,
  }) => {
    const startDate = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);
    for (const ep of [
      "/api-analytics/skills/dictionary",
      "/api-analytics/skills/staffing-overview",
      `/api-analytics/dashboard/admin-overview?today=${today}`,
      `/api-analytics/dashboard/team-home?today=${today}`,
      `/api-analytics/dashboard/team-today?today=${today}`,
      "/api-analytics/filters",
      `/api-analytics/executive/overview?from=${startDate}&to=${today}`,
      `/api-analytics/portfolio/delivery?from=${startDate}&to=${today}`,
      `/api-analytics/compliance/overview?from=${startDate}&to=${today}`,
      `/api-analytics/alerts/source?today=${today}`,
      `/api-analytics/financials/overview?from=${startDate}&to=${today}`,
      `/api-analytics/reports/daily-logs?startDate=${startDate}&endDate=${today}`,
      `/api-analytics/reports/attendance-trend?startDate=${startDate}&endDate=${today}`,
      `/api-analytics/reports/leaves?startDate=${startDate}&endDate=${today}`,
      `/api-analytics/reports/missed-logs?startDate=${startDate}&endDate=${today}`,
      "/api-analytics/admin/people",
      "/api-analytics/admin/project-metrics",
      "/api-analytics/admin/directory",
    ]) {
      const r = await apiCall(request, "GET", ep, adminToken);
      assertApiOk(r, `GET ${ep}`);
    }
  });

  test("13. api-storage & api-platform: boot health & authorization checks", async ({
    request,
  }) => {
    // Storage rejects unknown buckets cleanly (400/404, never 500/503)
    const badBucket = await apiCall(
      request,
      "GET",
      "/api-storage/media/invalid-bucket/test.png",
      adminToken
    );
    expect([400, 404]).toContain(badBucket.status);

    // Platform endpoint must boot (NOT 503 BOOT_ERROR) and strictly block non-SSA tenant admin (403)
    const platformCheck = await apiCall(request, "GET", "/api-platform/tenants", adminToken);
    expect(
      platformCheck.status,
      `GET /api-platform/tenants should return 403 for non-SSA admin, got ${platformCheck.status}: ${platformCheck.rawText}`
    ).toBe(403);
  });
});

test.describe("Local Browser UI & Network Audit (Admin)", () => {
  test("Admin navigates all major pages with 0 failed API calls & 0 console errors", async ({
    page,
  }) => {
    const failedApiCalls: Array<{ status: number; method: string; url: string; body: string }> = [];
    const consoleErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });
    page.on("response", async (res) => {
      if (res.url().includes("/api/") && res.status() >= 400) {
        let body = "";
        try {
          body = (await res.text()).slice(0, 200);
        } catch {}
        failedApiCalls.push({
          status: res.status(),
          method: res.request().method(),
          url: res.url().replace(BASE_URL, ""),
          body,
        });
      }
    });

    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await page.fill('input[type="email"], input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"], input[name="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20_000 });

    const routes = [
      "/dashboard",
      "/projects",
      "/employees",
      "/logs",
      "/attendance",
      "/leaves",
      "/announcements",
      "/reports",
      "/team-activity",
      "/workflows",
      "/clients",
      "/settings",
    ];

    for (const route of routes) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1800);
    }

    if (failedApiCalls.length > 0) {
      console.log("FAILED API CALLS:", JSON.stringify(failedApiCalls, null, 2));
    }
    if (consoleErrors.length > 0) {
      console.log("CONSOLE ERRORS:", JSON.stringify(consoleErrors, null, 2));
    }

    expect(
      failedApiCalls,
      `Found ${failedApiCalls.length} failed API calls in browser`
    ).toEqual([]);
    expect(consoleErrors, `Found ${consoleErrors.length} console errors`).toEqual([]);
  });
});
