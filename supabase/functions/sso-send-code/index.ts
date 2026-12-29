import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// "Sign in with SSO" step 1: email a 6-digit login code to a registered, active user.
// The code is created by Supabase Auth (server side) and checked by supabase.auth.verifyOtp
// in the browser. It is never returned in the response, logged, or stored by us.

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

const NO_ACCESS = "No access. Please contact your admin.";
const RESEND_COOLDOWN_MS = 60_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, error: "Please enter a valid email address" });
    }

    const internalSecret = Deno.env.get("INTERNAL_API_SECRET");
    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      {
        auth: { autoRefreshToken: false, persistSession: false },
        ...(internalSecret ? { global: { headers: { "x-internal-api-secret": internalSecret } } } : {}),
      },
    );

    // 1. Must be a registered (invited) user whose account is active.
    //    Case-insensitive match; escape LIKE wildcards so "a_b@x.com" matches only itself.
    const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: profile, error: profileError } = await adminClient
      .from("users")
      .select("id, status")
      .ilike("email", pattern)
      .maybeSingle();
    if (profileError || !profile || profile.status !== "active") {
      return jsonResponse({ ok: false, error: NO_ACCESS });
    }

    // Super Admins sign in only at /super-admin/login: same answer as an unregistered email.
    const { data: ssaRow } = await adminClient
      .from("platform_roles").select("role").eq("user_id", profile.id).maybeSingle();
    if (ssaRow?.role) {
      return jsonResponse({ ok: false, error: NO_ACCESS });
    }

    // 2. The login account must exist with the same email; otherwise generateLink would create one.
    const { data: authData } = await adminClient.auth.admin.getUserById(profile.id);
    const authUser = authData?.user;
    if (!authUser || authUser.email?.toLowerCase() !== email) {
      return jsonResponse({ ok: false, error: NO_ACCESS });
    }

    // 3. One code per minute per user (magic-link codes stamp recovery_sent_at).
    //    Within the minute, send nothing new: the code already emailed is still valid,
    //    so tell the page to open the code screen with the remaining wait.
    const lastSent = authUser.recovery_sent_at ? Date.parse(authUser.recovery_sent_at) : 0;
    const waitMs = RESEND_COOLDOWN_MS - (Date.now() - lastSent);
    if (waitMs > 0) {
      return jsonResponse({ ok: true, already_sent: true, retry_in: Math.ceil(waitMs / 1000) });
    }

    // 4. Supabase creates the code (no email is sent by Supabase itself).
    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: authUser.email!,
    });
    const code = linkData?.properties?.email_otp;
    if (linkError || !code) {
      console.error("sso-send-code: generateLink failed:", linkError?.message);
      return jsonResponse({ ok: false, error: "Could not create a sign-in code. Please try again." });
    }

    // 5. Email it through Resend — same key and sender as send-email.
    const resendKey = Deno.env.get("RESEND_DEV_API_KEY");
    if (!resendKey) {
      console.error("sso-send-code: RESEND_DEV_API_KEY not configured");
      return jsonResponse({ ok: false, error: "Email service is not configured." });
    }

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1d1d1f;">
        <h2 style="margin:0 0 12px;">Your Ziel Logs sign-in code</h2>
        <p style="margin:0 0 16px;">Use this code to sign in:</p>
        <div style="text-align:center;margin:24px 0;">
          <span style="font-size:32px;letter-spacing:8px;font-weight:700;color:#EB5A1E;font-family:monospace;">${code}</span>
        </div>
        <p style="margin:0 0 8px;">This code can only be used once.</p>
        <p style="margin:0;color:#666;font-size:13px;">If you did not try to sign in, you can ignore this email.</p>
      </div>`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify({
        from: "Ziel Logs <noreply@zielglobal.com>",
        to: [authUser.email],
        subject: "Your Ziel Logs sign-in code",
        html,
      }),
    });
    if (!res.ok) {
      console.error("sso-send-code: Resend returned", res.status);
      return jsonResponse({ ok: false, error: "Could not send the email. Please try again." });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("sso-send-code error:", err instanceof Error ? err.message : String(err));
    return jsonResponse({ ok: false, error: "Something went wrong. Please try again." });
  }
});
