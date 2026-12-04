import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

function loadTaskAssignmentHandler(mockSupabase: any) {
  const srcPath = path.resolve("supabase/functions/send-task-assignment/index.ts");
  let src = fs.readFileSync(srcPath, "utf8");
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

function createTwoTenantMock() {
  const T_A = "11111111-1111-1111-1111-111111111111";
  const T_B = "22222222-2222-2222-2222-222222222222";

  const users = [
    { id: "u-a-pm", tenant_id: T_A, role: "project_manager", status: "active", full_name: "PM A", email: "pm@a.com", designation: "PM" },
    { id: "u-a-client", tenant_id: T_A, role: "client member", status: "active", full_name: "Client A", email: "client@a.com", designation: "Client" },
    { id: "u-b-client", tenant_id: T_B, role: "client member", status: "active", full_name: "Client B", email: "secret@b.com", designation: "Client" },
  ];
  const projects = [
    { id: "proj-a", tenant_id: T_A },
    { id: "proj-b", tenant_id: T_B },
  ];
  const tables: Record<string, any[]> = { users, projects };
  const sentEmails: Array<{ to: string; subject: string }> = [];

  const tokens: Record<string, string> = { "tok-a-pm": "u-a-pm" };

  function makeQuery(tableName: string) {
    let rows = [...(tables[tableName] || [])];
    const q: any = {
      select: () => q,
      eq: (col: string, val: any) => {
        rows = rows.filter((r) => r[col] === val);
        return q;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      single: async () => (rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "Not found" } }),
    };
    return q;
  }

  return {
    sentEmails,
    supabase: {
      auth: {
        getUser: async (jwt: string) => {
          const uid = tokens[jwt];
          return uid ? { data: { user: { id: uid } }, error: null } : { data: { user: null }, error: { message: "Invalid JWT" } };
        },
      },
      from: (table: string) => makeQuery(table),
      functions: {
        invoke: async (name: string, opts: any) => {
          if (name === "send-email") sentEmails.push({ to: opts.body.to, subject: opts.body.subject });
          return { data: { ok: true, id: "mail-1" }, error: null };
        },
      },
    },
  };
}

describe("send-task-assignment tenant isolation (two tenants)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { supabase, sentEmails } = createTwoTenantMock();
    const handler = loadTaskAssignmentHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        body: JSON.stringify({ assignee_user_id: "u-b-client", task_title: "T", project_name: "P" }),
      })
    );
    expect(res.status).toBe(401);
    expect(sentEmails).toHaveLength(0);
  });

  it("blocks Tenant A caller from emailing Tenant B assignee (404, no email leak)", async () => {
    const { supabase, sentEmails } = createTwoTenantMock();
    const handler = loadTaskAssignmentHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-pm" },
        body: JSON.stringify({ assignee_user_id: "u-b-client", task_title: "T", project_name: "P" }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(404);
    expect(json.to).toBeUndefined();
    expect(sentEmails).toHaveLength(0);
  });

  it("blocks Tenant A caller passing Tenant B project_id (404)", async () => {
    const { supabase, sentEmails } = createTwoTenantMock();
    const handler = loadTaskAssignmentHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-pm" },
        body: JSON.stringify({ assignee_user_id: "u-a-client", project_id: "proj-b", task_title: "T", project_name: "P" }),
      })
    );
    expect(res.status).toBe(404);
    expect(sentEmails).toHaveLength(0);
  });

  it("allows same-tenant assignment email and does not expose recipient email in response", async () => {
    const { supabase, sentEmails } = createTwoTenantMock();
    const handler = loadTaskAssignmentHandler(supabase);

    const res = await handler(
      new Request("https://fn.test", {
        method: "POST",
        headers: { Authorization: "Bearer tok-a-pm" },
        body: JSON.stringify({ assignee_user_id: "u-a-client", project_id: "proj-a", task_title: "Review Wireframes", project_name: "Portal" }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.to).toBeUndefined();
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("client@a.com");
  });
});
