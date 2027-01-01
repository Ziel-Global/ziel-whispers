import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:8080";
const API_BASE = process.env.E2E_API_BASE || `${BASE_URL}/api`;

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "b.fawwad@zielglobal.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "Admin@12345";

const EMP_EMAIL = process.env.E2E_EMP_EMAIL || "qa.logtester@zielglobal.com";
const EMP_PASSWORD = process.env.E2E_EMP_PASSWORD || "Test@12345";

const PROJECT_ID = "8093c817-b9b2-42c5-b001-afb39632fc78"; // [SEED] Apex Banking Portal
const PROJECT_SLUG = "seed-apex-banking-portal";

const TASK_TITLES = {
  t1: "[PW-LOG] 1. Multi Pause/Resume Task",
  t2: "[PW-LOG] 2. Finish & Single-Task Lock Task",
  t3: "[PW-LOG] 3. Live Estimate Update Task",
  t4: "[PW-LOG] 4. Backlog Outside Sprint Task",
};

function pktToday(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

interface ApiResp {
  status: number;
  ok: boolean;
  body: any;
  raw: string;
}

async function api(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  token: string | null,
  data?: unknown
): Promise<ApiResp> {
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
  return { status: res.status(), ok: res.ok(), body, raw: raw.slice(0, 400) };
}

function parseClockSeconds(hhmmss: string): number {
  const m = hhmmss.trim().match(/(\d{2,}):(\d{2}):(\d{2})/);
  if (!m) return -1;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function dismissPopupModals(page: Page) {
  for (let i = 0; i < 4; i++) {
    const dialog = page.locator('[role="dialog"][data-state="open"]');
    if ((await dialog.count()) === 0) break;
    const text = (await dialog.first().innerText().catch(() => "")) || "";
    // Don't dismiss Task Timer or Pending Log dialogs we intentionally opened
    if (/Task Based Logs|Pending Log Required|Submit All/i.test(text)) break;
    const dismissBtn = dialog
      .first()
      .getByRole("button", { name: /^(Dismiss|Got it|Close|Later|Skip)$/i })
      .first();
    if ((await dismissBtn.count()) > 0) {
      await dismissBtn.click().catch(() => {});
      await page.waitForTimeout(400);
    } else {
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(400);
    }
  }
}

async function loginInBrowser(page: Page, email: string, password: string) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 20_000 });
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"], input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 25_000 });
  await page.waitForTimeout(1500);
  await dismissPopupModals(page);
}

async function fillAndAddTimerDraft(page: Page, descriptionText: string, categoryLabel = "Development") {
  await dismissPopupModals(page);
  await page.waitForSelector('main button[type="submit"]', { timeout: 15_000 });

  // Second combobox inside <main> is Category (first is locked Project)
  const categoryTrigger = page.locator('main button[role="combobox"]').nth(1);
  await categoryTrigger.click();
  await page.getByRole("option", { name: new RegExp(`^${categoryLabel}$`, "i") }).first().click();

  const editor = page.locator('main [contenteditable="true"], main textarea').first();
  await editor.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(descriptionText);

  await page.locator('main button[type="submit"]').click();
  await page.waitForTimeout(2000);
}

test("All 14 Log-Submission & Task Timer Scenarios (Test & Report Only)", async ({ page, request }) => {
  test.setTimeout(360_000);

  const today = pktToday();
  const RUN_TAG = `[PW-${Date.now().toString().slice(-4)}]`;
  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; details: string }> = [];
  const consoleErrors: Array<{ step: string; text: string }> = [];
  const networkFailures: Array<{ step: string; status: number; method: string; url: string; body: string }> = [];
  let currentStep = "Setup";

  // Automatically dismiss the async "Missing Work Log" popup whenever it intercepts any Playwright action
  await page.addLocatorHandler(
    page.locator('[role="dialog"][data-state="open"]', { hasText: /Missing Work Log/i }),
    async (dialog) => {
      const btn = dialog.getByRole("button", { name: /^Dismiss$/i }).first();
      if ((await btn.count()) > 0) {
        await btn.click().catch(() => {});
      } else {
        await page.keyboard.press("Escape").catch(() => {});
      }
    }
  );

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push({ step: currentStep, text: msg.text() });
  });
  page.on("pageerror", (err) => {
    consoleErrors.push({ step: currentStep, text: err.message });
  });
  page.on("response", async (res) => {
    if (res.url().includes("/api/") && res.status() >= 400) {
      let body = "";
      try {
        body = (await res.text()).slice(0, 200);
      } catch {}
      networkFailures.push({
        step: currentStep,
        status: res.status(),
        method: res.request().method(),
        url: res.url().replace(BASE_URL, ""),
        body,
      });
    }
  });

  async function runScenario(id: number, name: string, fn: () => Promise<string>) {
    currentStep = `S${id}: ${name}`;
    try {
      const details = await test.step(`Scenario ${id}: ${name}`, fn);
      results.push({ id, name, status: "PASS", details });
      console.log(`PASS [S${id}] ${name} -> ${details}`);
    } catch (err: any) {
      const msg = String(err?.message || err).split("\n").slice(0, 4).join(" | ");
      results.push({ id, name, status: "FAIL", details: msg });
      console.log(`FAIL [S${id}] ${name} -> ${msg}`);
    }
  }

  // --- SETUP: Authenticate Admin + Employee & Prepare Clean Idle Baseline ---
  const adminLogin = await api(request, "POST", "/api-auth/login", null, {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  expect(adminLogin.ok && adminLogin.body?.ok, `Admin login failed: ${adminLogin.raw}`).toBe(true);
  const adminToken = adminLogin.body.data.session.access_token;

  const empLogin = await api(request, "POST", "/api-auth/login", null, {
    email: EMP_EMAIL,
    password: EMP_PASSWORD,
  });
  expect(empLogin.ok && empLogin.body?.ok, `Employee login failed: ${empLogin.raw}`).toBe(true);
  const empToken = empLogin.body.data.session.access_token;
  const empId = empLogin.body.data.profile.id;

  const projTasks = await api(request, "GET", `/api-tasks/projects/${PROJECT_ID}/tasks`, adminToken);
  expect(projTasks.ok && projTasks.body?.ok).toBe(true);
  const allTasks: any[] = projTasks.body.data.tasks || [];
  const taskIds: Record<keyof typeof TASK_TITLES, string> = { t1: "", t2: "", t3: "", t4: "" };
  for (const [key, title] of Object.entries(TASK_TITLES) as Array<[keyof typeof TASK_TITLES, string]>) {
    const found = allTasks.find((t) => t.title === title && t.assigned_to === empId);
    expect(found?.id, `Missing seeded task "${title}"`).toBeTruthy();
    taskIds[key] = found.id;
  }

  // Ensure Task Based Logs ON & Task 3 estimate = 2h
  await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
    task_timer_enabled: true,
    restrict_logs: true,
  });
  await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 2 });

  // Clear any leftover active/pending timer session from earlier runs
  const mine0 = await api(request, "GET", "/api-logs/timers/mine", empToken);
  for (const s of mine0.body?.data?.sessions || []) {
    if (s.status === "running") {
      await api(request, "POST", `/api-logs/timers/${s.id}/complete`, empToken, {});
    }
  }
  const mine1 = await api(request, "GET", "/api-logs/timers/mine", empToken);
  for (const s of mine1.body?.data?.sessions || []) {
    if (s.status === "paused" || s.status === "completed") {
      await api(request, "POST", "/api-logs/drafts", empToken, {
        project_id: s.project_id,
        task_id: s.task_id,
        category: "testing",
        hours: 0.0167,
        description: "[PW-BASELINE] Clearing leftover pending session before Playwright run.",
        log_date: today,
        timer_session_id: s.id,
      });
    }
    if (s.status === "logged" && s.is_resumable) {
      await api(request, "POST", "/api-logs/timers/finish-paused", empToken, { task_id: s.task_id });
    }
  }
  const mine2 = await api(request, "GET", "/api-logs/timers/mine", empToken);
  for (const s of mine2.body?.data?.sessions || []) {
    if (s.status === "logged" && s.is_resumable) {
      await api(request, "POST", "/api-logs/timers/finish-paused", empToken, { task_id: s.task_id });
    }
  }
  const ctxInit = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
  const baselineDraftCount = (ctxInit.body?.data?.drafts || []).length;

  await loginInBrowser(page, EMP_EMAIL, EMP_PASSWORD);

  // =========================================================================
  // SCENARIO 1: Manual Entry Blocked in Task Based Logs Mode + Misc Rejected
  // =========================================================================
  await runScenario(1, "Manual entry blocked on /logs/submit & Misc rejected", async () => {
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    await expect(page.getByText(/Task Based Logs Active/i)).toBeVisible({ timeout: 10_000 });
    const mainBtns = await page.locator("main button").allInnerTexts();
    const hasGoToTasks = mainBtns.some((t) => /Go to My Tasks/i.test(t));
    expect(hasGoToTasks, `Expected 'Go to My Tasks' CTA in <main>, got buttons: ${JSON.stringify(mainBtns)}`).toBe(true);

    const miscAttempt = await api(request, "POST", "/api-logs/drafts", empToken, {
      project_id: "__misc__",
      category: "development",
      hours: 1,
      description: "Attempting invalid miscellaneous project draft log entry",
      log_date: today,
    });
    expect(miscAttempt.ok, "Misc project draft should be rejected").toBe(false);
    return `Blocked card & 'Go to My Tasks' visible; __misc__ rejected with HTTP ${miscAttempt.status}`;
  });

  // =========================================================================
  // SCENARIO 2: Start Task 1 & Single-Task Lock (No Parallel Timers)
  // =========================================================================
  await runScenario(2, "Start Task 1 via UI & verify single-task lock blocks Task 2", async () => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    const task1Card = page.locator('[role="button"]', { hasText: TASK_TITLES.t1 }).first();
    await expect(task1Card).toBeVisible({ timeout: 15_000 });
    await task1Card.locator("button").first().click();

    await expect(page.getByRole("button", { name: /Start Timer/i })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Start Timer/i }).click();
    await page.waitForTimeout(1500);

    const parallelStart = await api(request, "POST", "/api-logs/timers/start", empToken, {
      task_id: taskIds.t2,
    });
    expect(parallelStart.ok, `Parallel start must be blocked`).toBe(false);
    expect(parallelStart.raw.toLowerCase()).toContain("one task");
    return `Task 1 started; parallel Task 2 start blocked with HTTP ${parallelStart.status}`;
  });

  // =========================================================================
  // SCENARIO 3: Pause #1 Auto-Redirect, Locked Fields & Pending-Log Lockout
  // =========================================================================
  await runScenario(3, "Pause #1 auto-redirect, locked fields & pending-log lockout", async () => {
    await page.waitForTimeout(4000);
    await page.getByRole("button", { name: /^Pause$/i }).click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    await expect(page.getByText(/Pre-filled from Task Based Logs/i)).toBeVisible();
    await expect(page.locator("main").getByText(/Locked/i).first()).toBeVisible();
    await expect(page.locator('main button[role="combobox"]').first()).toBeDisabled();

    const timersRes = await api(request, "GET", "/api-logs/timers/mine", empToken);
    const pendingSession = (timersRes.body.data.sessions || []).find((s: any) => s.task_id === taskIds.t1);
    expect(pendingSession?.status).toBe("paused");
    expect(pendingSession?.accumulated_seconds).toBeGreaterThanOrEqual(3);

    const earlyResume = await api(request, "POST", `/api-logs/timers/${pendingSession.id}/resume`, empToken, {});
    const earlyComplete = await api(request, "POST", `/api-logs/timers/${pendingSession.id}/complete`, empToken, {});
    const earlyFinishPaused = await api(request, "POST", `/api-logs/timers/finish-paused`, empToken, {
      task_id: taskIds.t1,
    });
    const blockedTask2 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t2 });

    expect(earlyResume.ok).toBe(false);
    expect(earlyComplete.ok).toBe(false);
    expect(earlyFinishPaused.ok).toBe(false);
    expect(blockedTask2.ok).toBe(false);

    // Check UI PendingLogRequiredDialog when clicking Task 2 on Dashboard
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await dismissPopupModals(page);
    const task2Card = page.locator('[role="button"]', { hasText: TASK_TITLES.t2 }).first();
    await task2Card.locator("button").first().click();
    await expect(page.getByText(/Pending Log Required/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Add Pending Log/i }).click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });

    // Direct visit to /logs/submit (no query param) auto-attaches pending session
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await dismissPopupModals(page);
    await expect(page.getByText(/Pre-filled from Task Based Logs/i)).toBeVisible({ timeout: 10_000 });

    return `Auto-redirected, fields locked, Resume/Finish/Task2 blocked, PendingLogRequiredDialog & auto-attach verified (${pendingSession.accumulated_seconds}s)`;
  });

  // =========================================================================
  // SCENARIO 4: Save Draft #1 -> Resume #1 Seamless Continuation (Fix #1) & No Vanishing Draft (Fix #2)
  // =========================================================================
  let prior1 = 0;
  await runScenario(4, "Save Draft #1 -> Resume #1 seamless clock (Fix #1) & draft stays visible (Fix #2)", async () => {
    await fillAndAddTimerDraft(page, `${RUN_TAG} Segment 1 work log entry after first pause on Task 1.`);
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible({ timeout: 10_000 });

    const afterLog1 = await api(request, "GET", "/api-logs/timers/mine", empToken);
    prior1 = afterLog1.body.data.priorLoggedSecondsByTask?.[taskIds.t1] ?? 0;
    const sess1 = (afterLog1.body.data.sessions || []).find((s: any) => s.task_id === taskIds.t1);
    expect(sess1?.status).toBe("logged");
    expect(sess1?.is_resumable).toBe(true);
    expect(prior1).toBeGreaterThanOrEqual(3);

    // Go to Dashboard, open Task 1 timer modal -> must show prior1 (NOT 00:00:00)
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await dismissPopupModals(page);
    const task1Card = page.locator('[role="button"]', { hasText: TASK_TITLES.t1 }).first();
    await task1Card.locator("button").first().click();
    await page.waitForTimeout(800);

    const bigClock = page.locator("div.font-mono.text-4xl").first();
    const pausedDisplay = await bigClock.innerText();
    expect(parseClockSeconds(pausedDisplay), `Paused modal showed ${pausedDisplay}, expected >= ${prior1}s`).toBeGreaterThanOrEqual(prior1);

    // Click Resume #1 -> clock must continue seamlessly from prior1 (NOT reset to 0!)
    await page.getByRole("button", { name: /^Resume$/i }).click();
    await page.waitForTimeout(3000);
    const resumedDisplay1 = await bigClock.innerText();
    const resumedSec1 = parseClockSeconds(resumedDisplay1);
    expect(resumedSec1, `Resumed clock showed ${resumedDisplay1} (${resumedSec1}s), expected >= ${prior1 + 1}s`).toBeGreaterThanOrEqual(prior1 + 1);
    await expect(page.getByText(/This session:/i)).toBeVisible();
    await expect(page.getByText(/Previously logged:/i)).toBeVisible();

    // Navigate to /logs/submit while running (with missed yesterday!) -> Draft #1 MUST NOT VANISH!
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await expect(page.getByText(/Task Based Logs Active/i)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`), "Draft #1 VANISHED after Resume #1!").toBeVisible();

    return `Paused=${pausedDisplay}, Resumed=${resumedDisplay1} (prior=${prior1}s, 'This session' + 'Previously logged' shown), Draft #1 persisted on /logs/submit`;
  });

  // =========================================================================
  // SCENARIO 5: Pause #2 -> Save Draft #2 -> Resume #2 (No Double-Count, Cumulative Clock)
  // =========================================================================
  let prior2 = 0;
  await runScenario(5, "Pause #2 -> Save Draft #2 -> Resume #2 (no double-count, drafts persist)", async () => {
    await page.waitForTimeout(2000);
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Pause$/i }).first().click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await fillAndAddTimerDraft(page, `${RUN_TAG} Segment 2 work log entry after second pause on Task 1.`);
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();

    const afterLog2 = await api(request, "GET", "/api-logs/timers/mine", empToken);
    prior2 = afterLog2.body.data.priorLoggedSecondsByTask?.[taskIds.t1] ?? 0;
    const sess2 = (afterLog2.body.data.sessions || []).find((s: any) => s.task_id === taskIds.t1);
    expect(prior2, `prior2 (${prior2}s) must exceed prior1 (${prior1}s)`).toBeGreaterThan(prior1);

    // Resume #2
    const res2 = await api(request, "POST", `/api-logs/timers/${sess2.id}/resume`, empToken, {});
    expect(res2.ok, `Resume #2 failed: ${res2.raw}`).toBe(true);
    await page.waitForTimeout(3500);

    // Revisit /logs/submit while running -> both Draft #1 and Draft #2 must stay visible!
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();

    // Check popover cumulative clock >= prior2 + 2s
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(700);
    const popClockText = await page.locator("div.font-mono.text-xs.font-bold").first().innerText();
    expect(parseClockSeconds(popClockText), `Popover clock ${popClockText} expected >= ${prior2 + 2}s`).toBeGreaterThanOrEqual(prior2 + 2);

    return `prior1=${prior1}s -> prior2=${prior2}s, Resume #2 popover=${popClockText}, both Draft #1 & #2 visible`;
  });

  // =========================================================================
  // SCENARIO 6: Pause #3 -> Save Draft #3 -> Finish After Pause (Fix #2 Finish)
  // =========================================================================
  await runScenario(6, "Pause #3 -> Save Draft #3 -> Finish after pause (all 3 drafts persist, no double-count)", async () => {
    await page.getByRole("button", { name: /^Pause$/i }).first().click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    await fillAndAddTimerDraft(page, `${RUN_TAG} Segment 3 work log entry after third pause on Task 1.`);
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 3 work log entry`)).toBeVisible();

    // Click Finish on paused-logged Task 1 -> Idle, NO 0m log!
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Finish$/i }).first().click();
    await page.waitForTimeout(1500);

    const afterFin = await api(request, "GET", "/api-logs/timers/mine", empToken);
    expect((afterFin.body.data.sessions || []).filter((s: any) => s.task_id === taskIds.t1)).toHaveLength(0);

    // Leave and return fresh to /logs/submit (idle + missed yesterday!) -> ALL 3 drafts MUST stay visible!
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('main', { timeout: 15_000 });
    await page.waitForTimeout(2500);
    await dismissPopupModals(page);
    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`${RUN_TAG} Segment 3 work log entry`)).toBeVisible({ timeout: 15_000 });

    const ctx = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const t1Drafts = (ctx.body.data.drafts || []).filter(
      (d: any) => d.task_id === taskIds.t1 && String(d.description || "").includes(RUN_TAG)
    );
    expect(t1Drafts).toHaveLength(3);
    const sumHours = t1Drafts.reduce((s: number, d: any) => s + Number(d.hours || 0), 0);
    expect(sumHours).toBeCloseTo(3 * 0.0167, 3);

    return `3 drafts recorded (${sumHours.toFixed(4)}h total, no double-count), Finish-after-pause returned Task 1 to Idle, all 3 drafts stayed visible`;
  });

  // =========================================================================
  // SCENARIO 7: Draft Edit Lock (UI + DB Trigger Tamper Protection)
  // =========================================================================
  let draft3Id = "";
  await runScenario(7, "Draft Edit Lock (UI locked fields + DB trigger rejects hours/task tampering)", async () => {
    const ctx1 = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const draft3 = (ctx1.body.data.drafts || []).find((d: any) =>
      String(d.description || "").includes(`${RUN_TAG} Segment 3`)
    );
    expect(draft3?.id).toBeTruthy();
    draft3Id = draft3.id;

    await dismissPopupModals(page);
    const draft3Row = page.locator("tr", { hasText: `${RUN_TAG} Segment 3` }).first();
    await draft3Row.locator('button[title*="Edit" i]').click();
    await page.waitForTimeout(800);
    await expect(page.locator("main").getByText(/Locked/i).first()).toBeVisible();
    await expect(page.locator('main button[role="combobox"]').first()).toBeDisabled();

    // Attempt direct API tampering of hours & task_id
    const tamper = await api(request, "PATCH", `/api-logs/drafts/${draft3Id}`, empToken, {
      hours: 5,
      task_id: taskIds.t2,
      description: `${RUN_TAG} Segment 3 work log entry edited safely while duration stays locked.`,
    });
    expect(tamper.ok).toBe(true);

    const ctxAfter = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    const reloaded = (ctxAfter.body.data.drafts || []).find((d: any) => d.id === draft3Id);
    expect(Number(reloaded.hours)).toBeCloseTo(0.0167, 3);
    expect(reloaded.task_id).toBe(taskIds.t1);
    expect(reloaded.description).toContain("edited safely");

    return `UI fields disabled; DB trigger enforced hours=0.0167 & task_id=Task1 despite PATCH hours=5/task_id=Task2`;
  });

  // =========================================================================
  // SCENARIO 8: Delete Timer-Linked Draft Restores Timer + Running-Timer Delete Guard
  // =========================================================================
  await runScenario(8, "Delete draft restores timer session & blocks delete while another timer runs", async () => {
    const delDraft3 = await api(request, "DELETE", `/api-logs/drafts/${draft3Id}`, empToken);
    expect(delDraft3.ok, `Delete draft3 while idle failed: ${delDraft3.raw}`).toBe(true);

    const timersAfterDel = await api(request, "GET", "/api-logs/timers/mine", empToken);
    const restoredSess = (timersAfterDel.body.data.sessions || []).find((s: any) => s.task_id === taskIds.t1);
    expect(["paused", "completed"].includes(restoredSess?.status)).toBe(true);
    expect(restoredSess?.accumulated_seconds).toBeGreaterThanOrEqual(2);

    // Re-add Draft #3 & close Task 1 back to Idle
    const reAdd = await api(request, "POST", "/api-logs/drafts", empToken, {
      project_id: PROJECT_ID,
      task_id: taskIds.t1,
      category: "development",
      hours: 0.0167,
      description: `${RUN_TAG} Segment 3 re-logged after draft-delete timer restoration check.`,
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

    return `Draft deleted -> restored timer (${restoredSess.status}, ${restoredSess.accumulated_seconds}s) -> re-logged -> running-timer delete guard blocked with HTTP ${blockedDel.status}`;
  });

  // =========================================================================
  // SCENARIO 9: Finish While Running (Task 2) -> Draft Saved & Persists on Revisit
  // =========================================================================
  await runScenario(9, "Finish while running (Task 2) -> draft saved & persists after leaving/revisiting", async () => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    await dismissPopupModals(page);

    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Finish$/i }).first().click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);

    await expect(page.getByText(/Pre-filled from Task Based Logs \(Finished\)/i)).toBeVisible();
    await fillAndAddTimerDraft(page, `${RUN_TAG} Task 2 finished while running — verifying log persists cleanly.`);

    const timersAfter = await api(request, "GET", "/api-logs/timers/mine", empToken);
    expect((timersAfter.body.data.sessions || []).filter((s: any) => s.task_id === taskIds.t2)).toHaveLength(0);

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await dismissPopupModals(page);

    await expect(page.getByText(`${RUN_TAG} Segment 1 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 2 work log entry`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Segment 3 re-logged`)).toBeVisible();
    await expect(page.getByText(`${RUN_TAG} Task 2 finished while running`)).toBeVisible();

    return `Finished while running -> returned to Idle (non-resumable), all 4 drafts persisted after revisit`;
  });

  // =========================================================================
  // SCENARIO 10: Admin Increases Estimated Time Live (2h -> 5h) While Working (Fix #3)
  // =========================================================================
  await runScenario(10, "Admin increases estimated_hours (2h -> 5h) live while timer running (Fix #3)", async () => {
    const startT3 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t3 });
    expect(startT3.ok, `Start Task 3 failed: ${startT3.raw}`).toBe(true);

    // Check ActiveTimersPopover shows Est. 2h
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(700);
    await expect(page.getByText(/Est\.\s*2h/i)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");

    // Open Task 3 Detail Modal on Project page
    await page.goto(`${BASE_URL}/projects/${PROJECT_SLUG}?tab=tasks&taskId=${taskIds.t3}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(2500);
    await expect(page.getByText(/Est\.\s*2h|2h/i).first()).toBeVisible({ timeout: 10_000 });

    // Admin increases estimated_hours 2 -> 5 while Employee modal stays open (NO RELOAD!)
    const upd = await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, {
      estimated_hours: 5,
    });
    expect(upd.ok, `Admin update estimated_hours failed: ${upd.raw}`).toBe(true);

    // Wait up to 22s for 15s polling to update open Task Detail modal WITHOUT reload!
    await expect(page.locator('[role="dialog"]').getByText(/5h/i).first()).toBeVisible({ timeout: 22_000 });

    // Verify ActiveTimersPopover & TaskTimerControl modal show Est. 5h / Estimated: 5h + Remaining
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await page.locator('button[aria-label="Task Based Logs"]').first().click();
    await page.waitForTimeout(900);
    await expect(page.getByText(/Est\.\s*5h/i)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");

    const t3Card = page.locator('[role="button"]', { hasText: TASK_TITLES.t3 }).first();
    await t3Card.locator("button").first().click();
    await page.waitForTimeout(900);
    await expect(page.getByText(/Estimated:\s*5h/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Remaining:/i)).toBeVisible();

    // Finish Task 3 -> verify /logs/submit shows ~5h left and save Draft #5
    await page.getByRole("button", { name: /^Finish$/i }).click();
    await page.waitForURL(/\/logs\/submit\?timerSessionId=/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await expect(page.locator("main").getByText(/5h\s*left/i).first()).toBeVisible({ timeout: 10_000 });
    await fillAndAddTimerDraft(page, `${RUN_TAG} Task 3 completed after live Admin estimate increase from 2h to 5h.`);

    return `Task Detail modal updated 2h -> 5h live without reload; Popover showed Est. 5h; Timer modal showed Estimated: 5h + Remaining; /logs/submit showed 5h left`;
  });

  // =========================================================================
  // SCENARIO 11: Backlog Task Outside Active Sprint Pre-fill
  // =========================================================================
  await runScenario(11, "Backlog task outside active sprint renders cleanly on /logs/submit", async () => {
    const startT4 = await api(request, "POST", "/api-logs/timers/start", empToken, { task_id: taskIds.t4 });
    expect(startT4.ok, `Start Task 4 failed: ${startT4.raw}`).toBe(true);
    await page.waitForTimeout(2500);
    const finT4 = await api(request, "POST", `/api-logs/timers/${startT4.body.data.session.id}/complete`, empToken, {});
    expect(finT4.ok, `Finish Task 4 failed: ${finT4.raw}`).toBe(true);

    await page.goto(`${BASE_URL}/logs/submit?timerSessionId=${finT4.body.data.session.id}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(2500);
    await dismissPopupModals(page);

    await expect(page.locator("main").getByText(TASK_TITLES.t4).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/You cannot submit logs until you are assigned a task/i)).toHaveCount(0);
    await fillAndAddTimerDraft(page, `${RUN_TAG} Task 4 backlog task outside active sprint logged cleanly.`);
    await expect(page.getByText(`${RUN_TAG} Task 4 backlog task outside active sprint`)).toBeVisible();

    return `Backlog task appeared in task list without amber error banner and saved cleanly`;
  });

  // =========================================================================
  // SCENARIO 12: Team Activity Visibility for Draft-Logged Sessions BEFORE Submit
  // =========================================================================
  await runScenario(12, "Team Activity displays draft-logged sessions BEFORE Submit All Logs (Fix #2)", async () => {
    const taBefore = await api(request, "GET", `/api-logs/team-activity?today=${today}`, adminToken);
    expect(taBefore.ok).toBe(true);
    const qaTimersBefore = (taBefore.body.data.timers || []).filter((t: any) => t.user_id === empId);
    expect(qaTimersBefore.length).toBeGreaterThanOrEqual(6);

    await loginInBrowser(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.goto(`${BASE_URL}/team-activity`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await dismissPopupModals(page);
    await expect(page.getByText("QA Log Tester").first()).toBeVisible({ timeout: 10_000 });

    // Open QA Log Tester drawer to verify draft-logged sessions appear in UI
    await page.locator("button.ac-person-button", { hasText: /QA Log Tester/i }).first().click();
    await page.waitForTimeout(1000);
    const drawerText = await page.locator('[role="dialog"]').first().innerText().catch(() => "");
    const hasDraftLabel = /Draft logged/i.test(drawerText);
    await page.keyboard.press("Escape");

    return `API returned ${qaTimersBefore.length} logged timer sessions before submit; Admin Team Activity UI shows QA Log Tester (Draft logged visible: ${hasDraftLabel})`;
  });

  // =========================================================================
  // SCENARIO 13: Submit All Logs -> Verify Exact Totals & Zero Team Activity Duplicates
  // =========================================================================
  await runScenario(13, "Submit All Logs -> exact total hours, moved to History, zero Team Activity duplicates", async () => {
    await loginInBrowser(page, EMP_EMAIL, EMP_PASSWORD);
    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await dismissPopupModals(page);

    const expectedTotalDrafts = 6 + baselineDraftCount;
    await expect(page.getByText(new RegExp(`${expectedTotalDrafts} ready to review`, "i"))).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: /Submit All Logs/i }).click();
    await page.waitForTimeout(600);
    await page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: /Submit|Confirm/i }).last().click();
    await page.waitForTimeout(3500);

    const ctxAfter = await api(request, "GET", `/api-logs/submit-context?minDate=${today}&today=${today}`, empToken);
    expect((ctxAfter.body.data.drafts || []).length, "Draft list should be empty after Submit All").toBe(0);

    const submittedRes = await api(request, "GET", `/api-logs/submit-date?date=${today}`, empToken);
    expect(submittedRes.ok).toBe(true);
    const pwLogs = (submittedRes.body.data.logs || []).filter((l: any) =>
      String(l.description || "").includes(RUN_TAG)
    );
    expect(pwLogs.length).toBe(6);
    const totalPwHours = pwLogs.reduce((sum: number, l: any) => sum + Number(l.hours || 0), 0);
    expect(totalPwHours).toBeCloseTo(6 * 0.0167, 3);

    const taAfter = await api(request, "GET", `/api-logs/team-activity?today=${today}`, adminToken);
    const qaSubmittedAfter = (taAfter.body.data.logs || []).filter(
      (l: any) => l.user_id === empId && l.log_date === today && String(l.description || "").includes(RUN_TAG)
    );
    expect(qaSubmittedAfter.length).toBe(6);

    return `Submitted all ${expectedTotalDrafts} drafts (6 ${RUN_TAG} = ${totalPwHours.toFixed(4)}h exact); 0 drafts left; Team Activity shows 6 submitted logs with 0 duplicates`;
  });

  // =========================================================================
  // SCENARIO 14: Manual Logged Hours Mode (Timers Hidden, Other Task Toggle, No Misc)
  // =========================================================================
  await runScenario(14, "Manual Logged Hours mode (timers hidden, editable hours, Other task ON, no Misc)", async () => {
    const sw = await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
      task_timer_enabled: false,
      restrict_logs: false,
    });
    expect(sw.ok, `Switch to manual mode failed: ${sw.raw}`).toBe(true);

    // Reload browser so AuthContext fetches updated profile
    await loginInBrowser(page, EMP_EMAIL, EMP_PASSWORD);

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await expect(page.getByRole("button", { name: /^Timer$/i })).toHaveCount(0);

    await page.goto(`${BASE_URL}/logs/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await dismissPopupModals(page);
    await expect(page.getByText(/Task Based Logs Active/i)).toHaveCount(0);

    const projCombo = page.locator('main button[role="combobox"]').first();
    await expect(projCombo).toBeEnabled();
    await projCombo.click();
    await expect(page.getByRole("option", { name: /Miscellaneous/i })).toHaveCount(0);
    await page.getByRole("option", { name: /Apex Banking Portal/i }).first().click();
    await page.waitForTimeout(1500);
    await expect(page.locator("main").getByText(/Other/i).last()).toBeVisible({ timeout: 10_000 });

    // Restore Task Based Logs ON + Task 3 estimate = 2h (keep QA employee intact)
    await api(request, "PATCH", `/api-employees/${empId}/access-controls`, adminToken, {
      task_timer_enabled: true,
      restrict_logs: true,
    });
    await api(request, "PATCH", `/api-tasks/${taskIds.t3}`, adminToken, { estimated_hours: 2 });

    return `Timers hidden on Dashboard; manual form unlocked; Miscellaneous absent; 'Other' task visible when restrict_logs=false; restored Task Based mode`;
  });

  // Print complete structured report at end
  console.log("\n==================== FINAL 14-SCENARIO REPORT ====================");
  console.log(JSON.stringify({ results, consoleErrors, networkFailures }, null, 2));
  console.log("==================================================================\n");

  const failed = results.filter((r) => r.status === "FAIL");
  expect(failed, `${failed.length} scenario(s) failed — see report above`).toEqual([]);
});
