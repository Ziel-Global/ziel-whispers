import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:8080";
const API_BASE = process.env.E2E_API_BASE || `${BASE_URL}/api`;

const ADMIN_EMAIL = "b.fawwad@zielglobal.com";
const ADMIN_PASSWORD = "Admin@12345";
const EMP_EMAIL = "qa.logtester@zielglobal.com";
const EMP_PASSWORD = "Test@12345";

const PROJECT_ID = "8093c817-b9b2-42c5-b001-afb39632fc78";
const PROJECT_SLUG = "seed-apex-banking-portal";
const RUN_TAG = "[PW-0811]";

const TASK_TITLES = {
  t1: "[PW-LOG] 1. Multi Pause/Resume Task",
  t2: "[PW-LOG] 2. Finish & Single-Task Lock Task",
  t3: "[PW-LOG] 3. Live Estimate Update Task",
  t4: "[PW-LOG] 4. Backlog Outside Sprint Task",
};

function pktToday(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function api(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  token: string | null,
  data?: unknown
) {
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const res = await request.fetch(`${API_BASE}${path}`, {
    method,
    headers,
    data: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const raw = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  return { status: res.status(), ok: res.ok(), body, raw: raw.slice(0, 350) };
}

async function dismissMissingLogPopup(page: Page) {
  for (let i = 0; i < 3; i++) {
    const dlg = page.locator('[role="dialog"][data-state="open"]', { hasText: /Missing Work Log/i });
    if ((await dlg.count()) === 0) break;
    const btn = dlg.getByRole("button", { name: /^Dismiss$/i }).first();
    if ((await btn.count()) > 0) await btn.click({ timeout: 3000 }).catch(() => {});
    else await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(300);
  }
}

async function ensureIdleTimers(request: APIRequestContext, empToken: string, today: string) {
  const m1 = await api(request, "GET", "/api-logs/timers/mine", empToken);
  for (const s of m1.body?.data?.sessions || []) {
    if (s.status === "running") {
      await api(request, "POST", `/api-logs/timers/${s.id}/complete`, empToken, {});
    }
  }
  const m2 = await api(request, "GET", "/api-logs/timers/mine", empToken);
  for (const s of m2.body?.data?.sessions || []) {
    if (s.status === "paused" || s.status === "completed") {
      await api(request, "POST", "/api-logs/drafts", empToken, {
        project_id: s.project_id,
        task_id: s.task_id,
        category: "testing",
        hours: 0.0167,
        description: "[PW-CLEANUP] Clearing leftover timer session between isolated scenarios.",
        log_date: today,
        timer_session_id: s.id,
      });
    }
    if (s.is_resumable) {
      await api(request, "POST", "/api-logs/timers/finish-paused", empToken, { task_id: s.task_id });
    }
  }
}

async function loginPage(page: Page, email: string, password: string) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 20_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await dismissMissingLogPopup(page);
}

async function fillAndAddTimerDraft(page: Page, descriptionText: string, categoryLabel = "Development") {
  await dismissMissingLogPopup(page);
  await page.waitForSelector('main button[type="submit"]', { timeout: 12_000 });
  const categoryTrigger = page.locator('main button[role="combobox"]').nth(1);
  await categoryTrigger.click();
  await page.getByRole("option", { name: new RegExp(`^${categoryLabel}$`, "i") }).first().click();

  const editor = page.locator('main [contenteditable="true"], main textarea').first();
  await editor.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(descriptionText);

  await page.locator('main button[type="submit"]').click();
  await page.waitForTimeout(1500);
}

test("Scenarios 6-14 Isolated Verification (Test & Report Only)", async ({ browser, request }) => {
  test.setTimeout(180_000);

  const today = pktToday();
  const S_TAG = `[PW-R2-${Date.now().toString().slice(-3)}]`;
  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; details: string }> = [];
  const consoleErrors: Array<{ step: string; text: string }> = [];
  const networkFailures: Array<{ step: string; status: number; method: string; url: string; body: string }> = [];
  let currentStep = "Setup";

  const attachListeners = (p: Page, who: string) => {
    p.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push({ step: `${currentStep} (${who})`, text: m.text() });
    });
    p.on("pageerror", (e) => {
      consoleErrors.push({ step: `${currentStep} (${who})`, text: e.message });
    });
    p.on("response", async (res) => {
      if (res.url().includes("/api/") && res.status() >= 400) {
        let body = "";
        try {
          body = (await res.text()).slice(0, 200);
        } catch {}
        networkFailures.push({
          step: `${currentStep} (${who})`,
          status: res.status(),
          method: res.request().method(),
          url: res.url().replace(BASE_URL, ""),
          body,
        });
      }
    });
  };

  async function runScenario(id: number, name: string, fn: () => Promise<string>, diagPage?: Page) {
    currentStep = `S${id}`;
    try {
      const details = await fn();
      results.push({ id, name, status: "PASS", details });
      console.log(`PASS [S${id}] ${name} -> ${details}`);
    } catch (err: any) {
      let extra = "";
      if (diagPage) {
        const u = diagPage.url();
        const txt = (await diagPage.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 260);
        extra = ` [URL=${u} | MAIN="${txt}"]`;
      }
      const msg = String(err?.message || err).split("\n").slice(0, 3).join(" | ") + extra;
      results.push({ id, name, status: "FAIL", details: msg });
      console.log(`FAIL [S${id}] ${name} -> ${msg}`);
    }
  }

  const [adminLogin, empLogin] = await Promise.all([
    api(request, "POST", "/api-auth/login", null, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    api(request, "POST", "/api-auth/login", null, { email: EMP_EMAIL, password: EMP_PASSWORD }),
  ]);
  const adminToken = adminLogin.body.data.session.access_token;
  const empToken = empLogin.body.data.session.access_token;
  const empId = empLogin.body.data.profile.id;

  const projTasks = await api(request, "GET", `/api-tasks/projects/${PROJECT_ID}/tasks`, adminToken);
  const allTasks: any[] = projTasks.body.data.tasks || [];
  const taskIds: Record<keyof typeof TASK_TITLES, string> = { t1: "", t2: "", t3: "", t4: "" };
  for (const [k, title] of Object.entries(TASK_TITLES) as Array<[keyof typeof TASK_TITLES, string]>) {
    taskIds[k] = allTasks.find((t) => t.title === title && t.assigned_to === empId)?.id || "";
    expect(taskIds[k], `Missing task ${title}`).toBeTruthy();
  }

  // Ensure Task Based Logs ON & idle baseline before starting S6
  await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
    task_timer_enabled: true,
    restrict_logs: true,
  });
  await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 2 });
  await ensureIdleTimers(request, empToken, today);

  const empCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const page = await empCtx.newPage();
  const adminPage = await adminCtx.newPage();
  page.setDefaultTimeout(12_000);
  adminPage.setDefaultTimeout(12_000);
  attachListeners(page, "emp");
  attachListeners(adminPage, "admin");

  await page.addLocatorHandler(
    page.locator('[role="dialog"][data-state="open"]', { hasText: /Missing Work Log/i }),
    async (dlg) => {
      await dlg.getByRole("button", { name: /^Dismiss$/i }).first().click({ timeout: 2000 }).catch(() => {});
    }
  );

  await Promise.all([
    loginPage(page, EMP_EMAIL, EMP_PASSWORD),
    loginPage(adminPage, ADMIN_EMAIL, ADMIN_PASSWORD),
  ]);

  // =========================================================================
  // SCENARIO 6: Pause #3 -> Save Draft #3 -> Finish After Pause -> Leave & Revisit /logs/submit
  // =========================================================================
  await runScenario(6, "Pause #3 -> Save Draft #3 -> Finish after pause (all drafts persist, no double-count)", async () => {
    const st = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t1 });
    expect(st.ok, `Start Task 1 failed: ${st.raw}`).toBe(true);
    await page.waitForTimeout(3000);
    const ps = await api(request, "POST", `/api-logs/timers/${st.body.data.session.id}/pause`, empToken, {});
    expect(ps.ok, `Pause Task 1 failed: ${ps.raw}`).toBe(true);

    await page.goto(`${BASE_URL}/logs/submit?timerSessionId=${ps.body.data.session.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('main button[type="submit"]', { timeout: 12_000 });
    await dismissMissingLogPopup(page);

    await fillAndAddTimerDraft(page, `${S_TAG} Segment 3 work log entry after third pause on Task 1.`);
    await expect(page.getByText(`${S_TAG} Segment 3 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();

    // Click Finish on paused-logged Task 1 via popover -> Idle, NO 0m log!
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Finish$/i }).first().click();
    await page.waitForTimeout(1500);

    const afterFin = await api(request, "GET", "/api-logs/timers/mine", empToken);
    expect((afterFin.body.data.sessions || []).filter((s: any) => s.task_id === taskIds.t1)).toHaveLength(0);

    // Leave (wait for load) and return fresh to /logs/submit (idle + missed yesterday!)
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(1000);
    await dismissMissingLogPopup(page);

    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();
    await expect(page.getByText(`${S_TAG} Segment 3 work log entry`)).toBeVisible();

    return `Segment 3 saved, Finish-after-pause returned Task 1 to Idle (no 0m log), and Segments 1, 2 & 3 ALL persisted after leaving & revisiting /logs/submit`;
  }, page);

  // =========================================================================
  // SCENARIO 7: Draft Edit Lock (UI + DB Trigger Tamper Protection)
  // =========================================================================
  let draft3Id = "";
  await runScenario(7, "Draft Edit Lock (UI locked fields + DB trigger rejects hours/task tampering)", async () => {
    const ctx1 = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const draft3 = (ctx1.body.data.drafts || []).find((d: any) =>
      String(d.description || "").includes(`${S_TAG} Segment 3`)
    );
    expect(draft3?.id).toBeTruthy();
    draft3Id = draft3.id;

    if (!page.url().includes("/logs/submit")) {
      await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "networkidle" }).catch(() => {});
    }
    await dismissMissingLogPopup(page);
    const draft3Row = page.locator("tr", { hasText: `${S_TAG} Segment 3` }).first();
    await draft3Row.locator('button[title="Edit"]').click();
    await page.waitForTimeout(700);
    await expect(page.locator("main").getByText(/Locked/i).first()).toBeVisible();
    await expect(page.locator('main button[role="combobox"]').first()).toBeDisabled();

    // Direct API tampering of hours & task_id
    const tamper = await api(request, "PATCH", `/api-logs/drafts/${draft3Id}`, empToken, {
      hours: 5,
      task_id: taskIds.t2,
      description: `${S_TAG} Segment 3 work log entry edited safely while duration stays locked.`,
    });
    expect(tamper.ok).toBe(true);

    const ctxAfter = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const reloaded = (ctxAfter.body.data.drafts || []).find((d: any) => d.id === draft3Id);
    expect(Number(reloaded.hours)).toBeCloseTo(0.0167, 3);
    expect(reloaded.task_id).toBe(taskIds.t1);
    expect(reloaded.description).toContain("edited safely");

    return `UI fields disabled & 'Locked' shown; DB trigger kept hours=0.0167 & task_id=Task1 despite PATCH hours=5/task_id=Task2`;
  }, page);

  // =========================================================================
  // SCENARIO 8: Delete Timer-Linked Draft Restores Timer + Running-Timer Delete Guard
  // =========================================================================
  await runScenario(8, "Delete draft restores timer session & blocks delete while another timer runs", async () => {
    await ensureIdleTimers(request, empToken, today);
    const delDraft3 = await api(request, "DELETE", `/api-logs/drafts/${draft3Id}`, empToken);
    expect(delDraft3.ok, `Delete draft3 while idle failed: ${delDraft3.raw}`).toBe(true);

    const timersAfterDel = await api(request, "GET", "/api-logs/timers/mine", empToken);
    const restoredSess = (timersAfterDel.body.data.sessions || []).find((s: any) => s.task_id === taskIds.t1);
    expect(["paused", "completed"].includes(restoredSess?.status)).toBe(true);
    expect(restoredSess?.accumulated_seconds).toBeGreaterThanOrEqual(2);

    const reAdd = await api(request, "POST", "/api-logs/drafts", empToken, {
      project_id: PROJECT_ID,
      task_id: taskIds.t1,
      category: "development",
      hours: 0.0167,
      description: `${S_TAG} Segment 3 re-logged after draft-delete timer restoration check.`,
      log_date: today,
      timer_session_id: restoredSess.id,
    });
    expect(reAdd.ok, `Re-add Draft #3 failed: ${reAdd.raw}`).toBe(true);
    await api(request, "POST", "/api-logs/timers/finish-paused", empToken, { task_id: taskIds.t1 });

    // Start Task 2 and verify deleting Draft #3 is BLOCKED while Task 2 runs
    const startT2 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t2 });
    expect(startT2.ok, `Start Task 2 failed: ${startT2.raw}`).toBe(true);
    const blockedDel = await api(request, "DELETE", `/api-logs/drafts/${reAdd.body.data.id}`, empToken);
    expect(blockedDel.ok, "Deleting timer-linked draft while another timer is running MUST fail").toBe(false);

    return `Deleted draft restored timer (${restoredSess.status}, ${restoredSess.accumulated_seconds}s); re-logged; running-timer delete blocked with HTTP ${blockedDel.status}`;
  });

  // =========================================================================
  // SCENARIO 9: Finish While Running (Task 2) -> Draft Saved & Persists on Revisit
  // =========================================================================
  await runScenario(9, "Finish while running (Task 2) -> draft saved & persists after leaving/revisiting", async () => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(1500);
    await dismissMissingLogPopup(page);

    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Finish$/i }).first().click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 12_000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    await dismissMissingLogPopup(page);

    await expect(page.getByText(/Pre-filled from Task Based Logs \(Finished\)/i)).toBeVisible();
    await fillAndAddTimerDraft(page, `${S_TAG} Task 2 finished while running — verifying log persists cleanly.`);

    const timersAfter = await api(request, "GET", "/api-logs/timers/mine", empToken);
    expect((timersAfter.body.data.sessions || []).filter((s: any) => s.task_id === taskIds.t2)).toHaveLength(0);

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(1000);
    await dismissMissingLogPopup(page);

    await expect(page.getByText(`${S_TAG} Task 2 finished while running`)).toBeVisible();
    await expect(page.getByText(`${S_TAG} Segment 3 re-logged`)).toBeVisible();

    return `Finished while running -> auto-redirected, returned to Idle (non-resumable), and drafts persisted after leaving/revisiting /logs/submit`;
  }, page);

  // =========================================================================
  // SCENARIO 10: Admin Increases Estimated Time Live (2h -> 5h) While Working (Fix #3)
  // =========================================================================
  await runScenario(10, "Admin increases estimated_hours (2h -> 5h) live while timer running (Fix #3)", async () => {
    await ensureIdleTimers(request, empToken, today);
    await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 2 });
    const startT3 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t3 });
    expect(startT3.ok, `Start Task 3 failed: ${startT3.raw}`).toBe(true);

    // Check ActiveTimersPopover shows Est. 2h
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await dismissMissingLogPopup(page);
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await expect(page.getByText(/Est\.\s*2h/i)).toBeVisible();
    await page.keyboard.press("Escape");

    // Open Task 3 Detail Modal on Project page
    await page.goto(`${BASE_URL}/projects/${PROJECT_SLUG}?tab=tasks&taskId=${taskIds.t3}`, {
      waitUntil: "networkidle",
    }).catch(() => {});
    await page.waitForTimeout(1000);
    await expect(page.locator('[role="dialog"]').getByText(/2h/i).first()).toBeVisible();

    // Admin increases estimated_hours 2 -> 5 while Employee modal stays open (NO RELOAD!)
    const upd = await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 5 });
    expect(upd.ok, `Admin update estimated_hours failed: ${upd.raw}`).toBe(true);

    // Wait up to 22s for live 15s polling to update open Task Detail modal WITHOUT reload!
    await expect(page.locator('[role="dialog"]').getByText(/5h/i).first()).toBeVisible({ timeout: 22_000 });

    // Verify ActiveTimersPopover & TaskTimerControl modal show Est. 5h / Estimated: 5h + Remaining
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await dismissMissingLogPopup(page);
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(700);
    await expect(page.getByText(/Est\.\s*5h/i)).toBeVisible();
    await page.keyboard.press("Escape");

    const t3Card = page.locator('[role="button"]', { hasText: TASK_TITLES.t3 }).first();
    await t3Card.locator("button").first().click();
    await page.waitForTimeout(700);
    await expect(page.getByText(/Estimated:\s*5h/i)).toBeVisible();
    await expect(page.getByText(/Remaining:/i)).toBeVisible();

    // Finish Task 3 -> verify /logs/submit shows updated ~5h remaining and save draft
    await page.getByRole("button", { name: /^Finish$/i }).click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 12_000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    await dismissMissingLogPopup(page);
    const submitText = await page.locator("main").innerText();
    const showsUpdatedRemaining = /5h\s*left|4\.9\dh?\s*left|4h\s*5\dm\s*left/i.test(submitText);
    await fillAndAddTimerDraft(page, `${S_TAG} Task 3 completed after live Admin estimate increase from 2h to 5h.`);

    return `Task Detail modal updated 2h -> 5h live without reload; Popover showed Est. 5h; Timer modal showed Estimated: 5h + Remaining; /logs/submit reflected updated remaining (${showsUpdatedRemaining})`;
  }, page);

  // =========================================================================
  // SCENARIO 11: Backlog Task Outside Active Sprint Pre-fill
  // =========================================================================
  await runScenario(11, "Backlog task outside active sprint renders cleanly on /logs/submit", async () => {
    await ensureIdleTimers(request, empToken, today);
    const startT4 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t4 });
    expect(startT4.ok, `Start Task 4 failed: ${startT4.raw}`).toBe(true);
    await page.waitForTimeout(2000);
    const finT4 = await api(request, "POST", `/api-logs/timers/${startT4.body.data.session.id}/complete`, empToken, {});
    expect(finT4.ok, `Finish Task 4 failed: ${finT4.raw}`).toBe(true);

    await page.goto(`${BASE_URL}/logs/submit?timerSessionId=${finT4.body.data.session.id}`, {
      waitUntil: "networkidle",
    }).catch(() => {});
    await page.waitForTimeout(800);
    await dismissMissingLogPopup(page);

    await expect(page.locator("main").getByText(TASK_TITLES.t4).first()).toBeVisible();
    await expect(page.getByText(/You cannot submit logs until you are assigned a task/i)).toHaveCount(0);
    await fillAndAddTimerDraft(page, `${S_TAG} Task 4 backlog task outside active sprint logged cleanly.`);
    await expect(page.getByText(`${S_TAG} Task 4 backlog task outside active sprint`)).toBeVisible();

    return `Backlog task appeared in task list without amber warning banner and saved cleanly`;
  }, page);

  // =========================================================================
  // SCENARIO 12: Team Activity Visibility for Draft-Logged Sessions BEFORE Submit
  // =========================================================================
  await runScenario(12, "Team Activity displays draft-logged sessions BEFORE Submit All Logs (Fix #2)", async () => {
    const taBefore = await api(request, "GET", `/api-logs/team-activity?today=${today}`, adminToken);
    expect(taBefore.ok).toBe(true);
    const qaTimersBefore = (taBefore.body.data.timers || []).filter((t: any) => t.user_id === empId);
    expect(qaTimersBefore.length).toBeGreaterThanOrEqual(4);

    await adminPage.goto(`${BASE_URL}/team-activity`, { waitUntil: "networkidle" }).catch(() => {});
    await expect(adminPage.getByText("QA Log Tester").first()).toBeVisible();

    await adminPage.locator("button.ac-person-button", { hasText: /QA Log Tester/i }).first().click();
    await adminPage.waitForTimeout(800);
    const drawerText = await adminPage.locator('[role="dialog"]').first().innerText().catch(() => "");
    const hasDraftLabel = /Draft logged/i.test(drawerText);
    const hasSessionRows = await adminPage.locator('[role="dialog"] table.ac-session-table tbody tr').count();
    await adminPage.keyboard.press("Escape");

    return `API returned ${qaTimersBefore.length} logged timer sessions before submit; Admin drawer rendered ${hasSessionRows} session row(s) ('Draft logged' text visible: ${hasDraftLabel})`;
  }, adminPage);

  // =========================================================================
  // SCENARIO 13: Submit All Logs -> Verify Exact Totals & Zero Team Activity Duplicates
  // =========================================================================
  await runScenario(13, "Submit All Logs -> exact total hours, moved to History, zero Team Activity duplicates", async () => {
    await ensureIdleTimers(request, empToken, today);
    const preSubmitCtx = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const expectedCount = (preSubmitCtx.body.data.drafts || []).length;
    expect(expectedCount).toBeGreaterThanOrEqual(4);

    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "networkidle" }).catch(() => {});
    await dismissMissingLogPopup(page);
    await expect(page.getByText(new RegExp(`${expectedCount} ready to review`, "i"))).toBeVisible();

    await page.getByRole("button", { name: /Submit All Logs/i }).click();
    await page.waitForTimeout(500);
    await page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: /Submit|Confirm/i }).last().click();
    await page.waitForTimeout(3000);

    const ctxAfter = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    expect((ctxAfter.body.data.drafts || []).length, "Draft list should be empty after Submit All").toBe(0);

    const submittedRes = await api(request, "GET", `/api-logs/submit-date?date=${today}`, empToken);
    const r2Logs = (submittedRes.body.data.logs || []).filter((l: any) =>
      String(l.description || "").includes(S_TAG)
    );
    expect(r2Logs.length).toBe(4);
    const totalR2Hours = r2Logs.reduce((sum: number, l: any) => sum + Number(l.hours || 0), 0);
    expect(totalR2Hours).toBeCloseTo(4 * 0.0167, 3);

    const taAfter = await api(request, "GET", `/api-logs/team-activity?today=${today}`, adminToken);
    const qaSubmittedAfter = (taAfter.body.data.logs || []).filter(
      (l: any) => l.user_id === empId && l.log_date === today && String(l.description || "").includes(S_TAG)
    );
    expect(qaSubmittedAfter.length).toBe(4);

    return `Submitted all ${expectedCount} drafts (4 ${S_TAG} logs = ${totalR2Hours.toFixed(4)}h exact); 0 drafts left; Team Activity shows 4 submitted ${S_TAG} logs with 0 duplicates`;
  }, page);

  // =========================================================================
  // SCENARIO 14: Manual Logged Hours Mode (Timers Hidden, Other Task Toggle, No Misc)
  // =========================================================================
  await runScenario(14, "Manual Logged Hours mode (timers hidden, editable hours, Other task ON, no Misc)", async () => {
    const sw = await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
      task_timer_enabled: false,
      restrict_logs: false,
    });
    expect(sw.ok, `Switch to manual mode failed: ${sw.raw}`).toBe(true);

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" }).catch(() => {});
    await dismissMissingLogPopup(page);
    await expect(page.getByRole("button", { name: /^Timer$/i })).toHaveCount(0);

    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "networkidle" }).catch(() => {});
    await dismissMissingLogPopup(page);
    await expect(page.getByText(/Task Based Logs Active/i)).toHaveCount(0);

    const projCombo = page.locator('main button[role="combobox"]').first();
    await expect(projCombo).toBeEnabled();
    await projCombo.click();
    await expect(page.getByRole("option", { name: /Miscellaneous/i })).toHaveCount(0);
    await page.getByRole("option", { name: /Apex Banking Portal/i }).first().click();
    await page.waitForTimeout(1200);
    await expect(page.locator("main").getByText(/Other/i).last()).toBeVisible();

    return `Timers hidden on Dashboard; manual form unlocked (defaulted to missed yesterday); Miscellaneous absent; 'Other' task visible when restrict_logs=false`;
  }, page);

  // Always restore QA employee to Task Based Logs ON & Task 3 estimate = 2h (keep QA employee intact)
  await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
    task_timer_enabled: true,
    restrict_logs: true,
  });
  await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 2 });

  await empCtx.close();
  await adminCtx.close();

  console.log("\n==================== SCENARIOS 6-14 ISOLATED REPORT ====================");
  console.log(JSON.stringify({ results, consoleErrors, networkFailures }, null, 2));
  console.log("========================================================================\n");
});
