/**
 * Deterministic Backend & API Verification Suite (Developer A Scope: D01–D13, D24–D30, Reporting & RBAC)
 *
 * Runs against a live Supabase/Edge Function environment when configured with:
 *   API_BASE_URL (default http://localhost:8080/api)
 *   QA_EMPLOYEE_TOKEN (JWT for an active employee)
 *   QA_ADMIN_TOKEN (JWT for a workspace admin)
 *
 * Safely skips when live tokens are not supplied so CI without live secrets stays green.
 */
import { test, expect } from "@playwright/test";

const API_BASE = process.env.API_BASE_URL || "http://localhost:8080/api";
const EMP_TOKEN = process.env.QA_EMPLOYEE_TOKEN || "";
const ADMIN_TOKEN = process.env.QA_ADMIN_TOKEN || "";

test.describe("Developer A Deterministic Backend Contracts (Policies, Attendance, Reporting, Ops)", () => {
  test.skip(!EMP_TOKEN || !ADMIN_TOKEN, "Set QA_EMPLOYEE_TOKEN and QA_ADMIN_TOKEN to run live backend contract tests.");

  const empHeaders = (idem?: string) => ({
    Authorization: `Bearer ${EMP_TOKEN}`,
    "Content-Type": "application/json",
    ...(idem ? { "Idempotency-Key": idem } : {}),
  });

  const adminHeaders = (idem?: string) => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "Content-Type": "application/json",
    ...(idem ? { "Idempotency-Key": idem } : {}),
  });

  test("D01/D02/D28/D29/D30 — Canonical state, idempotent clock-in, extension cap & overlap guard", async ({ request }) => {
    const stateRes = await request.get(`${API_BASE}/api-attendance/state`, {
      headers: empHeaders(),
    });
    expect(stateRes.status()).toBe(200);
    const stateJson = await stateRes.json();
    expect(stateJson.ok).toBe(true);
    expect(stateJson.data?.state?.server_now).toBeTruthy();

    // Ensure no open session before starting deterministic clock-in sequence
    if (stateJson.data?.state?.attendance?.id) {
      await request.post(
        `${API_BASE}/api-attendance/sessions/${stateJson.data.state.attendance.id}/clock-out`,
        {
          headers: empHeaders(`cleanup-${Date.now()}`),
          data: { confirm: true },
        }
      );
    }

    // D01: Clock-in with declared end exceeding max cap -> clamped to max_end_at; idempotent replay returns same session
    const clockInKey = `det-clockin-${Date.now()}`;
    const farFuture = new Date(Date.now() + 20 * 3600 * 1000).toISOString();
    const ci1 = await request.post(`${API_BASE}/api-attendance/clock-in`, {
      headers: empHeaders(clockInKey),
      data: { work_mode: "remote", declared_end_at: farFuture, notes: "Deterministic QA" },
    });
    expect(ci1.status()).toBe(201);
    const ci1Json = await ci1.json();
    const att = ci1Json.data?.attendance;
    expect(att?.id).toBeTruthy();
    expect(ci1Json.data?.clamped_to_cap).toBe(true);
    expect(att.confirmed_end_at).toBe(att.max_end_at);

    // Replay with same Idempotency-Key returns same session without error
    const ciReplay = await request.post(`${API_BASE}/api-attendance/clock-in`, {
      headers: empHeaders(clockInKey),
      data: { work_mode: "remote", declared_end_at: farFuture, notes: "Deterministic QA" },
    });
    expect([200, 201]).toContain(ciReplay.status());
    const ciReplayJson = await ciReplay.json();
    expect(ciReplayJson.data?.attendance?.id).toBe(att.id);

    // D02: Duplicate concurrent clock-in with new key is rejected with SESSION_ALREADY_OPEN
    const dupRes = await request.post(`${API_BASE}/api-attendance/clock-in`, {
      headers: empHeaders(`det-dup-${Date.now()}`),
      data: { work_mode: "remote" },
    });
    expect(dupRes.status()).toBeGreaterThanOrEqual(400);
    const dupJson = await dupRes.json();
    expect(dupJson.code).toBe("SESSION_ALREADY_OPEN");

    // D29: Extending past max_end_at is rejected with EXTENSION_LIMIT
    const extOver = await request.post(`${API_BASE}/api-attendance/sessions/${att.id}/extend`, {
      headers: empHeaders(`det-ext-${Date.now()}`),
      data: { expected_version: att.version, add_minutes: 30 },
    });
    expect(extOver.status()).toBeGreaterThanOrEqual(400);
    const extOverJson = await extOver.json();
    expect(extOverJson.code).toBe("EXTENSION_LIMIT");

    // Clean break start + end
    const brkStart = await request.post(`${API_BASE}/api-attendance/breaks/start`, {
      headers: empHeaders(`det-brk-start-${Date.now()}`),
      data: { attendance_id: att.id },
    });
    expect(brkStart.status()).toBe(201);
    const brkEnd = await request.post(`${API_BASE}/api-attendance/breaks/end`, {
      headers: empHeaders(`det-brk-end-${Date.now()}`),
      data: {},
    });
    expect(brkEnd.status()).toBe(200);

    // Clean clock-out
    const coRes = await request.post(`${API_BASE}/api-attendance/sessions/${att.id}/clock-out`, {
      headers: empHeaders(`det-co-${Date.now()}`),
      data: { confirm: true },
    });
    expect(coRes.status()).toBe(200);
    const coJson = await coRes.json();
    expect(coJson.data?.status).toBe("CLOSED");
  });

  test("Canonical Reporting RPCs & Ops Monitoring endpoints return exact-second contracts", async ({ request }) => {
    const today = new Date().toISOString().slice(0, 10);

    const [attWorkRes, compRes, projRes, opsRes] = await Promise.all([
      request.get(`${API_BASE}/api-analytics/reports/attendance-vs-work?from=${today}&to=${today}`, {
        headers: adminHeaders(),
      }),
      request.get(`${API_BASE}/api-analytics/reports/compliance-exceptions?from=${today}&to=${today}`, {
        headers: adminHeaders(),
      }),
      request.get(`${API_BASE}/api-analytics/reports/project-effort?from=${today}&to=${today}`, {
        headers: adminHeaders(),
      }),
      request.get(`${API_BASE}/api-analytics/ops/monitoring`, {
        headers: adminHeaders(),
      }),
    ]);

    expect(attWorkRes.status()).toBe(200);
    expect(compRes.status()).toBe(200);
    expect(projRes.status()).toBe(200);
    expect(opsRes.status()).toBe(200);

    const attWork = (await attWorkRes.json()).data.report;
    expect(attWork.units).toBe("exact_seconds");
    expect(typeof attWork.totals.net_attendance_seconds).toBe("number");
    expect(typeof attWork.totals.integrity_anomaly_rows).toBe("number");

    const comp = (await compRes.json()).data.report;
    if (comp.totals.total_obligations === 0) {
      expect(comp.totals.timely_compliance_pct).toBeNull();
    }

    const proj = (await projRes.json()).data.report;
    expect(proj.units).toBe("exact_seconds");

    const ops = (await opsRes.json()).data.monitoring;
    expect(typeof ops.healthy).toBe("boolean");
    expect(typeof ops.overdue_cutoffs_count).toBe("number");
    expect(typeof ops.failed_outbox_count).toBe("number");
    expect(typeof ops.unassigned_exceptions_count).toBe("number");
  });
});
