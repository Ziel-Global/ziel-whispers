import type { Context, Next } from "jsr:@hono/hono@4";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { createCallerClient } from "./db.ts";

export type PlatformRole = "Master_SSA" | "Provisioning_SSA" | "Support_SSA" | null;

export interface AuthContextData {
  userId: string;
  email: string;
  accessToken: string;
  role: string | null;
  tenantId: string | null;
  status: string | null;
  platformRole: PlatformRole;
  isSSA: boolean;
}

export interface ApiEnv {
  Variables: {
    auth: AuthContextData;
    db: SupabaseClient;
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Validates the caller's Bearer JWT against Supabase Auth, builds an RLS-enforced
 * caller client, and attaches verified user/role/tenant context to Hono.
 */
export async function requireAuth(c: Context<ApiEnv>, next: Next) {
  const token = extractBearerToken(c.req.raw);
  if (!token) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing authentication token" } },
      401
    );
  }

  const db = createCallerClient(token);
  const { data: userData, error: userErr } = await db.auth.getUser(token);
  if (userErr || !userData?.user) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Invalid or expired session" } },
      401
    );
  }

  const user = userData.user;

  const [{ data: profileRow }, { data: ssaRow }] = await Promise.all([
    db
      .from("users")
      .select("role, tenant_id, status")
      .eq("id", user.id)
      .maybeSingle(),
    db
      .from("platform_roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const platformRole = (ssaRow?.role as PlatformRole) ?? null;
  const isSSA = platformRole !== null;

  if (!isSSA && profileRow?.status === "inactive") {
    return c.json(
      {
        ok: false,
        error: {
          code: "ACCOUNT_INACTIVE",
          message: "Your account has been deactivated. Please contact your administrator.",
        },
      },
      403
    );
  }

  c.set("db", db);
  c.set("auth", {
    userId: user.id,
    email: user.email ?? "",
    accessToken: token,
    role: profileRow?.role ?? null,
    tenantId: profileRow?.tenant_id ?? null,
    status: profileRow?.status ?? null,
    platformRole,
    isSSA,
  });

  await next();
}

/**
 * Role guard middleware — allows users matching any listed tenant role,
 * or Platform SSAs when `allowSSA` is true.
 */
export function requireRoles(allowedRoles: string[], options?: { allowSSA?: boolean }) {
  const allowSSA = options?.allowSSA ?? false;
  return async (c: Context<ApiEnv>, next: Next) => {
    const auth = c.get("auth");
    if (!auth) {
      return c.json(
        { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        401
      );
    }
    if (allowSSA && auth.isSSA) {
      await next();
      return;
    }
    if (!auth.role || !allowedRoles.includes(auth.role)) {
      return c.json(
        { ok: false, error: { code: "FORBIDDEN", message: "You do not have permission to perform this action." } },
        403
      );
    }
    await next();
  };
}

export function requireSSA() {
  return async (c: Context<ApiEnv>, next: Next) => {
    const auth = c.get("auth");
    if (!auth?.isSSA) {
      return c.json(
        { ok: false, error: { code: "FORBIDDEN", message: "Platform Super Admin access required." } },
        403
      );
    }
    await next();
  };
}
