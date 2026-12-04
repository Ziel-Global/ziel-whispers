import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

function loadEdgeHandler(relPath: string, mockSupabase: any, extraEnv: Record<string, string> = {}) {
  const srcPath = path.resolve(relPath);
  let src = fs.readFileSync(srcPath, "utf8");
  src = src.replace(/^import\s+\{[^}]+\}\s+from\s+"https:\/\/esm\.sh\/[^"]+";\s*/m, "");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  let capturedHandler: ((req: Request) => Promise<Response>) | null = null;
  const env: Record<string, string> = {
    SUPABASE_URL: "https://test.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    RESEND_DEV_API_KEY: "re_test_123456",
    ...extraEnv,
  };
  const fakeDeno = {
    env: { get: (k: string) => env[k] },
    serve: (fn: (req: Request) => Promise<Response>) => {
      capturedHandler = fn;
    },
  };

  const runner = new Function("Deno", "createClient", transpiled);
  runner(fakeDeno, () => mockSupabase);
  if (!capturedHandler) throw new Error(`Failed to capture Deno.serve handler in ${relPath}`);
  return capturedHandler;
}

const T_A = "11111111-1111-1111-1111-111111111111";
const T_B = "22222222-2222-2222-2222-222222222222";

function createInMemorySupabase(tables: Record<string, any[]>) {
  const inserts: Record<string, any[]> = {};
  const updates: Array<{ table: string; patch: any; filters: Array<[string, any]> }> = [];

  function makeQuery(table: string) {
    let rows = [...(tables[table] || [])];
    const filters: Array<[string, any]> = [];
    const q: any = {
      select: () => q,
      eq: (col: string, val: any) => {
        filters.push([col, val]);
        rows = rows.filter((r) => r[col] === val);
        return q;
      },
      ilike: (col: string, val: string) => {
        rows = rows.filter((r) => String(r[col] || "").toLowerCase() === val.toLowerCase());
        return q;
      },
      in: (col: string, vals: any[]) => {
        rows = rows.filter((r) => vals.includes(r[col]));
        return q;
      },
      is: (col: string, val: any) => {
        rows = rows.filter((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return q;
      },
      not: (col: string, op: string, val: any) => {
        if (op === "is" && val === null) rows = rows.filter((r) => r[col] !== null && r[col] !== undefined);
        return q;
      },
      gte: (col: string, val: any) => {
        rows = rows.filter((r) => r[col] >= val);
        return q;
      },
      limit: (n: number) => {
        rows = rows.slice(0, n);
        return q;
      },
      maybeSingle: async () => {
        if (rows.length > 1) return { data: null, error: { message: "Multiple rows returned" } };
        return { data: rows[0] ?? null, error: null };
      },
      insert: async (payload: any) => {
        const list = Array.isArray(payload) ? payload : [payload];
        inserts[table] = [...(inserts[table] || []), ...list];
        tables[table] = [...(tables[table] || []), ...list];
        return { data: list, error: null };
      },
      update: (patch: any) => {
        const uq: any = {
          eq: (c: string, v: any) => {
            filters.push([c, v]);
            return uq;
          },
          is: () => uq,
          then: (resolve: any) => {
            updates.push({ table, patch, filters: [...filters] });
            return resolve({ error: null });
          },
        };
        return uq;
      },
      then: (resolve: any) => resolve({ data: rows, error: null }),
    };
    return q;
  }

  return {
    inserts,
    updates,
    supabase: { from: (t: string) => makeQuery(t) },
  };
}

describe("Group 2 edge functions tenant isolation (two tenants)", () => {
  it("log-login-attempt applies each tenant's own lockout policy without failing open", async () => {
    const nowIso = new Date().toISOString();
    const { supabase, inserts } = createInMemorySupabase({
      users: [
        { id: "u-a", tenant_id: T_A, email: "alice@a.com" },
        { id: "u-b", tenant_id: T_B, email: "bob@b.com" },
      ],
      system_settings: [
        { tenant_id: T_A, key: "lockout_window_minutes", value: "15" },
        { tenant_id: T_A, key: "max_failed_login_attempts", value: "2" },
        { tenant_id: T_B, key: "lockout_window_minutes", value: "15" },
        { tenant_id: T_B, key: "max_failed_login_attempts", value: "5" },
      ],
      login_attempts: [
        { id: "1", email: "alice@a.com", success: false, attempted_at: nowIso },
        { id: "2", email: "alice@a.com", success: false, attempted_at: nowIso },
        { id: "3", email: "bob@b.com", success: false, attempted_at: nowIso },
        { id: "4", email: "bob@b.com", success: false, attempted_at: nowIso },
      ],
    });

    const handler = loadEdgeHandler("supabase/functions/log-login-attempt/index.ts", supabase);

    const resA = await (await handler(new Request("https://fn.test", {
      method: "POST",
      body: JSON.stringify({ action: "check", email: "alice@a.com" }),
    }))).json();
    expect(resA).toEqual({ ok: true, locked: true });

    const resB = await (await handler(new Request("https://fn.test", {
      method: "POST",
      body: JSON.stringify({ action: "check", email: "bob@b.com" }),
    }))).json();
    expect(resB).toEqual({ ok: true, locked: false });

    await handler(new Request("https://fn.test", {
      method: "POST",
      body: JSON.stringify({ action: "record", email: "bob@b.com", success: false }),
    }));
    expect(inserts.login_attempts?.[0]?.tenant_id).toBe(T_B);
  });

  it("auto-clockout applies each tenant's own auto_clockout_time without overwriting other tenants", async () => {
    const { supabase, updates, inserts } = createInMemorySupabase({
      system_settings: [
        { tenant_id: T_A, key: "auto_clockout_time", value: "23:00" },
        { tenant_id: T_A, key: "timezone", value: "Asia/Karachi" },
        { tenant_id: T_B, key: "auto_clockout_time", value: "00:00" },
        { tenant_id: T_B, key: "timezone", value: "Asia/Karachi" },
      ],
      attendance: [
        { id: "att-a", tenant_id: T_A, user_id: "u-a", date: "2026-08-01", clock_in: "2026-08-01T09:00:00+05:00", clock_out: null },
        { id: "att-b", tenant_id: T_B, user_id: "u-b", date: "2026-08-01", clock_in: "2026-08-01T09:00:00+05:00", clock_out: null },
      ],
      audit_logs: [],
    });

    const handler = loadEdgeHandler("supabase/functions/auto-clockout/index.ts", supabase);
    const res = await (await handler(new Request("https://fn.test", { method: "POST" }))).json();

    expect(res).toEqual({ ok: true, processed: 2 });
    const updA = updates.find((u) => u.filters.some(([c, v]) => c === "id" && v === "att-a"));
    const updB = updates.find((u) => u.filters.some(([c, v]) => c === "id" && v === "att-b"));
    expect(updA?.patch.auto_clockout_notes).toBe("System auto clock-out at 23:00.");
    expect(updB?.patch.auto_clockout_notes).toBe("System auto clock-out at 00:00.");
    expect(inserts.audit_logs?.map((a) => a.tenant_id).sort()).toEqual([T_A, T_B]);
  });

  it("send-email logs notifications to the recipient's tenant and skips logging when tenant is unknown", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: "resend-123" }),
    }) as any;

    try {
      const { supabase, inserts } = createInMemorySupabase({
        users: [{ id: "u-b", tenant_id: T_B, email: "bob@b.com" }],
        notifications: [],
      });

      const handler = loadEdgeHandler("supabase/functions/send-email/index.ts", supabase);

      // 1. Known user in Tenant B -> logged with T_B
      const r1 = await (await handler(new Request("https://fn.test", {
        method: "POST",
        body: JSON.stringify({ to: "bob@b.com", subject: "Hi", html: "<p>Hi</p>" }),
      }))).json();
      expect(r1.ok).toBe(true);
      expect(inserts.notifications).toHaveLength(1);
      expect(inserts.notifications[0].tenant_id).toBe(T_B);
      expect(inserts.notifications[0].user_id).toBe("u-b");

      // 2. Unknown external email without tenant_id -> email sends, NO notification row written to Tenant 1
      const r2 = await (await handler(new Request("https://fn.test", {
        method: "POST",
        body: JSON.stringify({ to: "external@example.com", subject: "Hi", html: "<p>Hi</p>" }),
      }))).json();
      expect(r2.ok).toBe(true);
      expect(inserts.notifications).toHaveLength(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
