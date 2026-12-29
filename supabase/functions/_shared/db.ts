import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function getEnv(name: string): string {
  const val = Deno.env.get(name);
  if (!val) {
    throw new Error(`Missing required runtime environment variable: ${name}`);
  }
  return val;
}

/**
 * Returns the internal gateway header (read strictly from Supabase Edge Function
 * secrets — never hardcoded or stored in .env) so the PostgreSQL double-lock
 * `pgrst.db_pre_request` guard allows Edge Function traffic while rejecting
 * direct browser requests to /rest/v1/*.
 */
export function getInternalApiHeaders(): Record<string, string> {
  const secret = Deno.env.get("INTERNAL_API_SECRET");
  return secret ? { "x-internal-api-secret": secret } : {};
}

/**
 * Creates an RLS-enforced Supabase client scoped to the authenticated caller's JWT.
 * All 211 PostgreSQL RLS policies and AS RESTRICTIVE multi-tenant guards execute automatically.
 */
export function createCallerClient(accessToken: string): SupabaseClient {
  const supabaseUrl = getEnv("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || getEnv("SUPABASE_PUBLISHABLE_KEY");

  return createClient(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...getInternalApiHeaders(),
      },
    },
  });
}

/**
 * Creates a public anon client (no user JWT) for unauthenticated auth flows
 * like password login / token refresh / OTP verification.
 */
export function createAnonClient(): SupabaseClient {
  const supabaseUrl = getEnv("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || getEnv("SUPABASE_PUBLISHABLE_KEY");

  return createClient(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        ...getInternalApiHeaders(),
      },
    },
  });
}

/**
 * Opt-in service-role client ONLY for privileged server operations (e.g., auth admin,
 * login attempt tracking, storage signed URLs, cross-tenant SSA checks).
 * Callers MUST explicitly validate role and tenant_id before using this client.
 */
export function createAdminClient(): SupabaseClient {
  const supabaseUrl = getEnv("SUPABASE_URL");
  const serviceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        ...getInternalApiHeaders(),
      },
    },
  });
}
