import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Always status 200 — errors surface in the body so supabase-js never swallows them.
function jsonResponse(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function loadTenantSetting(
  client: ReturnType<typeof createClient>,
  tenantId: string,
  key: string
): Promise<string | null> {
  const { data } = await (client as any)
    .from("system_settings")
    .select("value")
    .eq("tenant_id", tenantId)
    .eq("key", key)
    .maybeSingle();
  return data?.value ?? null;
}

async function resolveTenantByEmail(
  client: ReturnType<typeof createClient>,
  normalizedEmail: string
): Promise<string | null> {
  const { data } = await (client as any)
    .from("users")
    .select("tenant_id")
    .ilike("email", normalizedEmail)
    .limit(1)
    .maybeSingle();
  return data?.tenant_id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const body = await req.json();
    const { action, email, success } = body;

    if (!email || typeof email !== "string") {
      return jsonResponse({ ok: false, error: "Invalid email" });
    }
    const normalizedEmail = email.toLowerCase().trim();

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tenantId = await resolveTenantByEmail(adminClient, normalizedEmail);

    if (action === "check") {
      // Read lockout window + max attempts scoped to the user's tenant (with safe defaults)
      const lockoutMinutesStr = tenantId
        ? await loadTenantSetting(adminClient, tenantId, "lockout_window_minutes")
        : null;
      const maxAttemptsStr = tenantId
        ? await loadTenantSetting(adminClient, tenantId, "max_failed_login_attempts")
        : null;
      const lockoutMinutes = Number(lockoutMinutesStr) || 15;
      const maxAttempts = Number(maxAttemptsStr) || 5;

      const windowAgo = new Date(Date.now() - lockoutMinutes * 60 * 1000).toISOString();
      const { data, error } = await adminClient
        .from("login_attempts")
        .select("id")
        .eq("email", normalizedEmail)
        .eq("success", false)
        .gte("attempted_at", windowAgo);
      if (error) return jsonResponse({ ok: false, error: error.message });
      return jsonResponse({ ok: true, locked: (data?.length ?? 0) >= maxAttempts });
    }

    if (action === "record") {
      const ip =
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        req.headers.get("cf-connecting-ip") ||
        null;
      const row: Record<string, unknown> = {
        email: normalizedEmail,
        success: !!success,
        ip_address: ip,
      };
      if (tenantId) row.tenant_id = tenantId;
      const { error } = await adminClient.from("login_attempts").insert(row);
      if (error) return jsonResponse({ ok: false, error: error.message });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: "Unknown action" });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("log-login-attempt error:", message);
    return jsonResponse({ ok: false, error: message });
  }
});
