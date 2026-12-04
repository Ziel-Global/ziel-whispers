import { describe, it, expect } from "vitest";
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
  const sentEmails: Array<{ to: string; subject: string }> = [];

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
          sentEmails.push({ to: opts.body.to, subject: opts.body.subject });
        }
        return { data: { ok: true, id: "email-1" }, error: null };
      },
    },
  };

  return { supabase, sentEmails };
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
