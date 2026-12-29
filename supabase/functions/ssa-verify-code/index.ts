import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// Super Admin login, step 3: check the typed code on the server. On success, record this
// login session in ssa_verified_sessions — platform_role()/is_ssa() grant Super Admin
// powers only to sessions listed there.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const MAX_ATTEMPTS = 5;

async function hashCode(userId: string, code: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}:${code}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The token was just validated by getUser, so its payload can be read as-is.
function payloadOf(token: string): any {
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
  } catch {
    return {};
  }
}

// The Super Admin code is only the second step after a password login (not an email-code login).
const signedInWithPassword = (payload: any) =>
  Array.isArray(payload.amr) && payload.amr.some((a: any) => a?.method === "password");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse({ ok: false, error: "Missing authorization" });

    const internalSecret = Deno.env.get("INTERNAL_API_SECRET");
    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      {
        auth: { autoRefreshToken: false, persistSession: false },
        ...(internalSecret ? { global: { headers: { "x-internal-api-secret": internalSecret } } } : {}),
      },
    );

    const { data: userData } = await adminClient.auth.getUser(token);
    const user = userData?.user;
    const payload = payloadOf(token);
    const sessionId = payload.session_id ?? null;
    if (!user || !sessionId || !signedInWithPassword(payload)) {
      return jsonResponse({ ok: false, error: "Please sign in again.", restart: true });
    }

    const body = await req.json().catch(() => ({}));
    const code = String(body?.code ?? "").trim();

    const { data: row } = await adminClient
      .from("ssa_login_codes").select("code_hash, expires_at, attempts").eq("user_id", user.id).maybeSingle();
    if (!row) {
      return jsonResponse({ ok: false, error: "Verification session expired. Please sign in again.", restart: true });
    }
    if (Date.now() > Date.parse(row.expires_at)) {
      return jsonResponse({ ok: false, error: "This code has expired. Please request a new code." });
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await adminClient.from("ssa_login_codes").delete().eq("user_id", user.id);
      return jsonResponse({ ok: false, error: "Too many incorrect attempts. Please sign in again.", restart: true });
    }

    if (!/^\d{6}$/.test(code) || (await hashCode(user.id, code)) !== row.code_hash) {
      await adminClient.from("ssa_login_codes").update({ attempts: row.attempts + 1 }).eq("user_id", user.id);
      return jsonResponse({ ok: false, error: "Invalid verification code. Please check your email and try again." });
    }

    // Success: the code is used up, and this login session gets Super Admin powers.
    await adminClient.from("ssa_login_codes").delete().eq("user_id", user.id);
    const { error: saveError } = await adminClient
      .from("ssa_verified_sessions").upsert({ session_id: sessionId, user_id: user.id });
    if (saveError) {
      console.error("ssa-verify-code: save failed:", saveError.message);
      return jsonResponse({ ok: false, error: "Could not complete verification. Please try again." });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("ssa-verify-code error:", err instanceof Error ? err.message : String(err));
    return jsonResponse({ ok: false, error: "Something went wrong. Please try again." });
  }
});
