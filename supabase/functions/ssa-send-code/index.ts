import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// Super Admin login, step 2: after the password is accepted, the server makes a 6-digit code,
// stores only its hash, and emails it (same sender, subject and body as before) to the
// Super Admin's inbox. The code is never returned to the browser.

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

const CODE_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;

async function hashCode(userId: string, code: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}:${code}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The token is validated by getUser below, so its payload can be read as-is.
// The Super Admin code is only the second step after a password login (not an email-code login).
function signedInWithPassword(token: string): boolean {
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const amr = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))).amr;
    return Array.isArray(amr) && amr.some((a: any) => a?.method === "password");
  } catch {
    return false;
  }
}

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

    // Caller = the session created by the password step.
    const { data: userData } = await adminClient.auth.getUser(token);
    const user = userData?.user;
    if (!user?.email || !signedInWithPassword(token)) {
      return jsonResponse({ ok: false, error: "Please sign in again." });
    }

    const { data: roleRow } = await adminClient
      .from("platform_roles").select("role").eq("user_id", user.id).maybeSingle();
    if (!roleRow?.role) {
      return jsonResponse({ ok: false, error: "Access Denied: This account is not a registered Platform Super Admin." });
    }

    // One email per minute; the code already sent stays valid.
    const { data: existing } = await adminClient
      .from("ssa_login_codes").select("sent_at").eq("user_id", user.id).maybeSingle();
    const waitMs = existing ? RESEND_COOLDOWN_MS - (Date.now() - Date.parse(existing.sent_at)) : 0;
    if (waitMs > 0) {
      return jsonResponse({ ok: true, already_sent: true, retry_in: Math.ceil(waitMs / 1000) });
    }

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const { error: saveError } = await adminClient.from("ssa_login_codes").upsert({
      user_id: user.id,
      code_hash: await hashCode(user.id, code),
      expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
      attempts: 0,
      sent_at: new Date().toISOString(),
    });
    if (saveError) {
      console.error("ssa-send-code: save failed:", saveError.message);
      return jsonResponse({ ok: false, error: "Could not create a verification code. Please try again." });
    }

    const resendKey = Deno.env.get("RESEND_DEV_API_KEY");
    if (!resendKey) return jsonResponse({ ok: false, error: "Email service is not configured." });

    const html = `
        <div style="font-family:Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
          <h2 style="font-size:20px;color:#1A1B1E;margin:0 0 12px 0;">Ziel Cloud Security</h2>
          <p style="color:#4B5563;font-size:14px;line-height:1.6;margin:0 0 20px 0;">
            A sign-in request was received for your <strong>Platform Super Admin</strong> account.
            Please use the one-time verification code below to complete your sign-in:
          </p>
          <div style="text-align:center;margin:24px 0;padding:18px;background:#F9FAFB;border-radius:10px;border:1px dashed #D1D5DB;">
            <span style="font-size:32px;letter-spacing:8px;font-weight:700;color:#EB5A1E;font-family:monospace;">${code}</span>
          </div>
          <p style="color:#6B7280;font-size:12.5px;line-height:1.5;margin:20px 0 0 0;">
            This code will expire in <strong>10 minutes</strong>. If you did not initiate this login attempt, please secure your account immediately.
          </p>
        </div>
      `;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify({
        from: "Ziel Cloud Security <noreply@zielglobal.com>",
        to: [user.email],
        subject: `${code} is your Platform Super Admin verification code`,
        html,
      }),
    });
    if (!res.ok) {
      console.error("ssa-send-code: Resend returned", res.status);
      return jsonResponse({ ok: false, error: "Could not send the verification email. Please try again." });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("ssa-send-code error:", err instanceof Error ? err.message : String(err));
    return jsonResponse({ ok: false, error: "Something went wrong. Please try again." });
  }
});
