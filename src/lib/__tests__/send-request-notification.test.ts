import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

// Helper to load the real Deno edge function source with a mocked Supabase service-role client
function loadEdgeFunctionHandler(mockSupabase: any) {
  const srcPath = path.resolve("supabase/functions/send-request-notification/index.ts");
  let src = fs.readFileSync(srcPath, "utf8");
  // Remove Deno ESM import and capture the Deno.serve handler
  src = src.replace(/^import\s+\{[^}]+\}\s+from\s+"https:\/\/esm\.sh\/[^"]+";\s*/m, "");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  let capturedHandler: ((req: Request) => Promise<Response>) | null = null;
  const fakeDeno = {
    env: {
      get: (k: string) =>
        k === "SUPABASE_URL"
          ? "https://test.supabase.co"
          : k === "SUPABASE_SERVICE_ROLE_KEY"
            ? "service-role-key"
            : undefined,
    },
    serve: (fn: (req: Request) => Promise<Response>) => {
      capturedHandler = fn;
    },
  };

  const runner = new Function("Deno", "createClient", transpiled);
  runner(fakeDeno, () => mockSupabase);
  if (!capturedHandler) throw new Error("Failed to capture Deno.serve handler");
  return capturedHandler;
}

function createTwoTenantMockSupabase() {
  const T_A = "11111111-1111-1111-1111-111111111111";
  const T_B = "22222222-2222-2222-2222-222222222222";

  const users = [
    { id: "u-a-emp", tenant_id: T_A, role: "employee", status: "active", full_name: "Alice Emp", email: "alice@a.com" },
    { id: "u-a-admin", tenant_id: T_A, role: "admin", status: "active", full_name: "Admin A", email: "admin@a.com" },
    { id: "u-a-hr", tenant_id: T_A, role: "hr_manager", status: "active", full_name: "HR A", email: "hr@a.com" },
    { id: "u-a-inactive", tenant_id: T_A, role: "admin", status: "inactive", full_name: "Old Admin", email: "old@a.com" },
    { id: "u-b-emp", tenant_id: T_B, role: "employee", status: "active", full_name: "Bob Emp", email: "bob@b.com" },
    { id: "u-b-admin", tenant_id: T_B, role: "admin", status: "active", full_name: "Admin B", email: "admin@b.com" },
    { id: "u-b-hr", tenant_id: T_B, role: "hr_manager", status: "active", full_name: "HR B", email: "hr@b.com" },
  ];

  const system_settings = [
    { tenant_id: T_A, key: "admin_email", value: "ops@a.com" },
    { tenant_id: T_B, key: "admin_email", value: "ops@b.com" },
  ];

  const leave_requests = [
    {
      id: "lr-a-1",
      tenant_id: T_A,
      user_id: "u-a-emp",
      start_date: "2026-08-10",
      end_date: "2026-08-10",
      days_count: 1,
      hours: null,
      reason: "Sick Leave - fever",
      leave_types: { name: "Sick Leave" },
      users: { full_name: "Alice Emp", email: "alice@a.com" },
    },
    {
      id: "lr-b-1",
      tenant_id: T_B,
      user_id: "u-b-emp",
      start_date: "2026-08-11",
      end_date: "2026-08-11",
      days_count: 1,
      hours: null,
      reason: "Casual Leave",
      leave_types: { name: "Casual Leave" },
      users: { full_name: "Bob Emp", email: "bob@b.com" },
    },
  ];

  const remote_work_requests = [
    {
      id: "wfh-b-1",
      tenant_id: T_B,
      user_id: "u-b-emp",
      start_date: "2026-08-12",
      end_date: "2026-08-12",
      days_count: 1,
      reason: "Home repair",
      users: { full_name: "Bob Emp", email: "bob@b.com" },
    },
  ];

  const tables: Record<string, any[]> = { users, system_settings, leave_requests, remote_work_requests };
  const sentEmails: Array<{ to: string; subject: string; html: string }> = [];

  const tokens: Record<string, string> = {
    "tok-a-emp": "u-a-emp",
    "tok-a-admin": "u-a-admin",
    "tok-a-hr": "u-a-hr",
    "tok-b-emp": "u-b-emp",
    "tok-b-admin": "u-b-admin",
  };

  function makeQuery(tableName: string) {
    let rows = [...(tables[tableName] || [])];
    const q: any = {
      select: () => q,
      eq: (col: string, val: any) => {
        rows = rows.filter((r) => r[col] === val);
        return q;
      },
      in: (col: string, vals: any[]) => {
        rows = rows.filter((r) => vals.includes(r[col]));
        return q;
      },
      maybeSingle: async () => {
        if (rows.length > 1) return { data: null, error: { message: "Multiple rows returned" } };
        return { data: rows[0] ?? null, error: null };
      },
      single: async () => {
        if (rows.length !== 1) return { data: null, error: { message: "Expected 1 row" } };
        return { data: rows[0], error: null };
      },
      then: (resolve: any) => resolve({ data: rows, error: null }),
    };
    return q;
  }

  const supabase = {
    auth: {
      getUser: async (jwt: string) => {
        const uid = tokens[jwt];
        return uid ? { data: { user: { id: uid } }, error: null } : { data: { user: null }, error: { message: "Invalid JWT" } };
      },
    },
    from: (table: string) => makeQuery(table),
    functions: {
      invoke: async (name: string, opts: any) => {
        if (name === "send-email") {
          sentEmails.push({ to: opts.body.to, subject: opts.body.subject, html: opts.body.html });
        }
        return { data: { ok: true, id: "email-1" }, error: null };
      },
    },
  };

  return { supabase, sentEmails, tables };
}

describe("send-request-notification tenant isolation (two tenants)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        body: JSON.stringify({ type: "leave", action: "new", request_id: "lr-a-1" }),
      })
    );
    expect(res.status).toBe(401);
    expect(sentEmails).toHaveLength(0);
  });

  it("emails ONLY same-tenant admin_email + active admin + active hr_manager on new leave", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-emp" },
        body: JSON.stringify({ type: "leave", action: "new", request_id: "lr-a-1" }),
      })
    );
    expect(res.status).toBe(200);
    const recipients = sentEmails.map((e) => e.to).sort();
    expect(recipients).toEqual(["admin@a.com", "hr@a.com", "ops@a.com"]);
  });

  it("blocks Tenant A user from triggering emails for Tenant B request (even with forged tenant_id in body)", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-admin" },
        body: JSON.stringify({
          type: "leave",
          action: "approved",
          request_id: "lr-b-1",
          tenant_id: "22222222-2222-2222-2222-222222222222",
        }),
      })
    );
    expect(res.status).toBe(404);
    expect(sentEmails).toHaveLength(0);
  });

  it("blocks regular employee from sending approved/rejected notification (403)", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-emp" },
        body: JSON.stringify({ type: "leave", action: "approved", request_id: "lr-a-1" }),
      })
    );
    expect(res.status).toBe(403);
    expect(sentEmails).toHaveLength(0);
  });

  it("allows same-tenant HR manager to send approved notification to same-tenant employee", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-hr" },
        body: JSON.stringify({ type: "leave", action: "approved", request_id: "lr-a-1" }),
      })
    );
    expect(res.status).toBe(200);
    expect(sentEmails.map((e) => e.to)).toEqual(["alice@a.com"]);
  });

  it("scopes WFH new request notifications strictly to Tenant B admin + HR", async () => {
    const { supabase, sentEmails } = createTwoTenantMockSupabase();
    const handler = loadEdgeFunctionHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-b-emp" },
        body: JSON.stringify({ type: "wfh", action: "new", request_id: "wfh-b-1" }),
      })
    );
    expect(res.status).toBe(200);
    expect(sentEmails.map((e) => e.to).sort()).toEqual(["admin@b.com", "hr@b.com", "ops@b.com"]);
  });
});

describe("send-request-notification enriched email content & formatting", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("includes leave balance, late deductions, last approved leave range, and clean category/reason in admin leave email", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T06:00:00Z")); // 2026-12-24 11:00 PKT (Leave Year Jun 2026 - May 2027)

    const { supabase, sentEmails, tables } = createTwoTenantMockSupabase();
    const T_A = "11111111-1111-1111-1111-111111111111";

    tables.system_settings.push(
      { tenant_id: T_A, key: "annual_leave_entitlement", value: "12" },
      { tenant_id: T_A, key: "default_shift_start", value: "09:00" },
      { tenant_id: T_A, key: "default_shift_end", value: "18:00" }
    );

    tables.leave_requests.push(
      // Current pending leave being submitted (2 days)
      {
        id: "lr-a-new",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-12-28",
        end_date: "2026-12-29",
        days_count: 2,
        hours: null,
        status: "pending",
        reason: "Sick Leave - High fever & rest advised",
        leave_types: { name: "Sick Leave" },
        users: {
          full_name: "Alice Emp",
          email: "alice@a.com",
          department: "Engineering",
          designation: "Senior Developer",
        },
      },
      // Approved multi-day leave in current leave year (3 days, most recent past)
      {
        id: "lr-a-prev-1",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-12-10",
        end_date: "2026-12-12",
        days_count: 3,
        hours: null,
        status: "approved",
        reason: "Casual Leave - Family trip",
        leave_types: { name: "Casual Leave" },
      },
      // Approved single-day leave earlier in current leave year (1 day)
      {
        id: "lr-a-prev-2",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-09-05",
        end_date: "2026-09-05",
        days_count: 1,
        hours: null,
        status: "approved",
        reason: "Sick Leave - Flu",
        leave_types: { name: "Sick Leave" },
      },
      // Approved hourly leave (3 hours — partial, doesn't add full day yet)
      {
        id: "lr-a-prev-3",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-10-02",
        end_date: "2026-10-02",
        days_count: 0,
        hours: 3,
        status: "approved",
        reason: "Hourly Leave - Dentist",
        leave_types: null,
      },
      // Rejected leave (must NOT be counted or shown as last leave)
      {
        id: "lr-a-rej",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-12-20",
        end_date: "2026-12-21",
        days_count: 2,
        hours: null,
        status: "rejected",
        reason: "Casual Leave - Rejected",
        leave_types: { name: "Casual Leave" },
      },
      // Previous leave year approved leave (must NOT count in current year usage)
      {
        id: "lr-a-old-year",
        tenant_id: T_A,
        user_id: "u-a-emp",
        start_date: "2026-04-01",
        end_date: "2026-04-03",
        days_count: 3,
        hours: null,
        status: "approved",
        reason: "Casual Leave - Old year",
        leave_types: { name: "Casual Leave" },
      }
    );

    // 1 active covered late deduction in leave year 2026 -> total used = 4 + 1 = 5 days, remaining = 7, if approved = 5
    tables.late_deductions = [
      { id: "ld-1", tenant_id: T_A, user_id: "u-a-emp", leave_year: 2026, status: "active", is_uncovered: false },
      { id: "ld-2", tenant_id: T_A, user_id: "u-a-emp", leave_year: 2026, status: "reversed", is_uncovered: false },
    ];

    const handler = loadEdgeFunctionHandler(supabase);
    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-emp" },
        body: JSON.stringify({
          type: "leave",
          action: "new",
          request_id: "lr-a-new",
          app_url: "https://app.zielglobal.com",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(sentEmails.length).toBeGreaterThan(0);

    const mail = sentEmails[0];
    expect(mail.subject).toBe("New Leave Request (Sick Leave) — Alice Emp");
    expect(mail.html).toContain("Engineering · Senior Developer");
    expect(mail.html).toContain("Sick Leave");
    // Clean reason without redundant "Sick Leave - " prefix
    expect(mail.html).toContain("High fever &amp; rest advised");
    expect(mail.html).not.toContain("Sick Leave - High fever");
    // Leave summary stats
    expect(mail.html).toContain("Jun 2026 – May 2027");
    expect(mail.html).toContain("5 days"); // 4 leave + 1 late
    expect(mail.html).toContain("4 leave + 1 late · +3h hourly");
    expect(mail.html).toContain("7 days"); // 12 - 5
    expect(mail.html).toContain("5 days</strong> left if approved"); // 7 - 2
    // Last approved leave (multi-day range + category)
    expect(mail.html).toContain("Dec 10 – Dec 12, 2026 (Casual Leave)");
    // Should NOT include remote work stats in leave email
    expect(mail.html).not.toContain("Remote Work Taken (This Month)");
  });

  it("formats hourly leave with time window and strips blank/category-only reasons in both admin and employee emails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));

    const { supabase, sentEmails, tables } = createTwoTenantMockSupabase();
    const T_A = "11111111-1111-1111-1111-111111111111";

    tables.leave_requests.push({
      id: "lr-a-hourly",
      tenant_id: T_A,
      user_id: "u-a-emp",
      start_date: "2026-12-24",
      end_date: "2026-12-24",
      days_count: 0,
      hours: 2,
      start_time: "14:00:00",
      end_time: "16:00:00",
      status: "pending",
      reason: "Hourly Leave",
      leave_types: null,
      users: { full_name: "Alice Emp", email: "alice@a.com" },
    });

    const handler = loadEdgeFunctionHandler(supabase);

    // Admin new email
    const adminRes = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-emp" },
        body: JSON.stringify({ type: "leave", action: "new", request_id: "lr-a-hourly" }),
      })
    );
    expect(adminRes.status).toBe(200);
    const adminMail = sentEmails[0];
    expect(adminMail.html).toContain("Hourly Leave");
    expect(adminMail.html).toContain("2:00 PM – 4:00 PM PKT");
    expect(adminMail.html).toContain("2 hours");
    expect(adminMail.html).toContain("Not provided");

    // Employee rejected email
    sentEmails.length = 0;
    const empRes = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-hr" },
        body: JSON.stringify({
          type: "leave",
          action: "rejected",
          request_id: "lr-a-hourly",
          admin_comment: "Client demo scheduled <urgent>",
        }),
      })
    );
    expect(empRes.status).toBe(200);
    expect(sentEmails).toHaveLength(1);
    const empMail = sentEmails[0];
    expect(empMail.to).toBe("alice@a.com");
    expect(empMail.html).toContain("Hourly Leave");
    expect(empMail.html).toContain("2:00 PM – 4:00 PM PKT");
    expect(empMail.html).toContain("Not provided");
    expect(empMail.html).toContain("Client demo scheduled &lt;urgent&gt;");
  });

  it("includes approved current-month WFH request count and last approved WFH date in admin remote work email", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));

    const { supabase, sentEmails, tables } = createTwoTenantMockSupabase();
    const T_B = "22222222-2222-2222-2222-222222222222";

    tables.remote_work_requests.push(
      // Current pending WFH request
      {
        id: "wfh-b-new",
        tenant_id: T_B,
        user_id: "u-b-emp",
        start_date: "2026-12-29",
        end_date: "2026-12-30",
        days_count: 2,
        status: "pending",
        reason: "Internet technician visit",
        users: {
          full_name: "Bob Emp",
          email: "bob@b.com",
          department: "Design",
          designation: "UI Designer",
        },
      },
      // Approved in Dec 2026 (request #1 - multi-day, most recent)
      {
        id: "wfh-b-dec-1",
        tenant_id: T_B,
        user_id: "u-b-emp",
        start_date: "2026-12-15",
        end_date: "2026-12-17",
        days_count: 3,
        status: "approved",
        reason: "Remote sprint",
      },
      // Approved in Dec 2026 (request #2 - single day)
      {
        id: "wfh-b-dec-2",
        tenant_id: T_B,
        user_id: "u-b-emp",
        start_date: "2026-12-03",
        end_date: "2026-12-03",
        days_count: 1,
        status: "approved",
        reason: "Plumbing work",
      },
      // Pending in Dec 2026 (must NOT count)
      {
        id: "wfh-b-dec-pending",
        tenant_id: T_B,
        user_id: "u-b-emp",
        start_date: "2026-12-22",
        end_date: "2026-12-22",
        days_count: 1,
        status: "pending",
        reason: "Pending one",
      },
      // Approved in Nov 2026 (must NOT count for Dec 2026)
      {
        id: "wfh-b-nov",
        tenant_id: T_B,
        user_id: "u-b-emp",
        start_date: "2026-11-18",
        end_date: "2026-11-18",
        days_count: 1,
        status: "approved",
        reason: "Last month",
      }
    );

    const handler = loadEdgeFunctionHandler(supabase);
    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-b-emp" },
        body: JSON.stringify({
          type: "wfh",
          action: "new",
          request_id: "wfh-b-new",
          app_url: "https://app.zielglobal.com",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(sentEmails.length).toBeGreaterThan(0);

    const mail = sentEmails[0];
    expect(mail.subject).toBe("New Remote Work Request — Bob Emp");
    expect(mail.html).toContain("Design · UI Designer");
    expect(mail.html).toContain("Internet technician visit");
    expect(mail.html).toContain("December 2026");
    expect(mail.html).toContain("2 requests");
    expect(mail.html).toContain("Dec 15 – Dec 17, 2026");
    // Should NOT include leave balance stats in remote work email
    expect(mail.html).not.toContain("Leaves Taken");
  });
});
