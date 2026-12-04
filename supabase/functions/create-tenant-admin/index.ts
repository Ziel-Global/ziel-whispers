import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// Create Tenant, step 1: create the new tenant admin's login account on the server,
// already email-confirmed (a Super Admin created it on purpose). Replaces the browser
// signUp call, which needed a confirmation email the built-in mailer never delivered.
// provision_tenant_workspace (called next by the modal) sets role 'admin', the new tenant and 'active'.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Always status 200 — errors surface in the body so supabase-js never swallows them.
function jsonResponse(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ ok: false, error: "Missing authorization" });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Same permission as provision_tenant_workspace.
    const { data: platformRole } = await callerClient.rpc("platform_role");
    if (platformRole !== "Master_SSA" && platformRole !== "Provisioning_SSA") {
      return jsonResponse({ ok: false, error: "Only platform provisioning admins can create tenant admins" });
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    const fullName = String(body?.full_name ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName) {
      return jsonResponse({ ok: false, error: "Please provide the administrator's name and a valid email" });
    }
    if (password.length < 8) {
      return jsonResponse({ ok: false, error: "Password must be at least 8 characters long" });
    }

    const adminClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, user_type: "tenant_admin" },
    });
    if (error || !data.user) {
      return jsonResponse({ ok: false, error: error?.message || "Failed to create administrator account" });
    }

    return jsonResponse({ ok: true, user_id: data.user.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("create-tenant-admin error:", message);
    return jsonResponse({ ok: false, error: message });
  }
});
