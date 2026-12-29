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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const internalSecret = Deno.env.get("INTERNAL_API_SECRET");
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      ...(internalSecret ? { global: { headers: { "x-internal-api-secret": internalSecret } } } : {}),
    });

    // 1. Fetch configuration from system_settings grouped strictly by tenant_id
    const { data: settings } = await adminClient
      .from("system_settings")
      .select("tenant_id, key, value")
      .in("key", ["auto_clockout_time", "timezone"]);

    const tenantSettings = new Map<string, { timezone: string; autoClockoutTime: string }>();
    for (const s of settings || []) {
      if (!s.tenant_id) continue;
      const cur = tenantSettings.get(s.tenant_id) || { timezone: "Asia/Karachi", autoClockoutTime: "00:00" };
      if (s.key === "timezone" && s.value) cur.timezone = s.value;
      if (s.key === "auto_clockout_time" && s.value) cur.autoClockoutTime = s.value;
      tenantSettings.set(s.tenant_id, cur);
    }

    const now = new Date();
    const todayInTzCache = new Map<string, string>();
    const getTodayInTz = (tz: string) => {
      let cached = todayInTzCache.get(tz);
      if (!cached) {
        try {
          cached = new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(now);
        } catch {
          cached = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Karachi",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(now);
        }
        todayInTzCache.set(tz, cached);
      }
      return cached;
    };

    // 2. Fetch all currently open sessions across tenants; filter each against its own tenant's local date
    const { data: openSessions, error: fetchError } = await adminClient
      .from("attendance")
      .select(`
        id,
        user_id,
        tenant_id,
        clock_in,
        date
      `)
      .is("clock_out", null)
      .not("clock_in", "is", null);

    if (fetchError) {
      console.error("Error fetching open sessions:", fetchError);
      return jsonResponse({ ok: false, error: fetchError.message });
    }

    const tzOffset = "+05:00"; // Asia/Karachi fixed offset
    const succeeded: Array<{ id: string; user_id: string; tenant_id: string; sessionDate: string; clock_out: string; timezone: string }> = [];

    for (const session of openSessions || []) {
      const cfg = tenantSettings.get(session.tenant_id) || { timezone: "Asia/Karachi", autoClockoutTime: "00:00" };
      const tenantToday = getTodayInTz(cfg.timezone);

      // Only clock out sessions from PREVIOUS dates in that tenant's timezone
      if (!session.date || session.date >= tenantToday) {
        continue;
      }

      const clockInTime = new Date(session.clock_in);
      const clockOutDateStr = session.date;
      let clockOutTimestamp = new Date(`${clockOutDateStr}T${cfg.autoClockoutTime}:00${tzOffset}`);

      // If the calculated clock-out is before or equal to clock-in (e.g. 00:00 on the same day),
      // move it to the next day to ensure a positive duration.
      if (clockOutTimestamp <= clockInTime) {
        clockOutTimestamp = new Date(clockOutTimestamp.getTime() + 24 * 60 * 60 * 1000);
      }

      const clockOutValue = clockOutTimestamp.toISOString();
      console.log(`Clocking out session ${session.id} (tenant ${session.tenant_id}) for user ${session.user_id} at ${clockOutValue}`);

      try {
        const { error: updateError } = await adminClient
          .from("attendance")
          .update({
            clock_out: clockOutValue,
            auto_clocked_out: true,
            auto_clockout_notes: `System auto clock-out at ${cfg.autoClockoutTime}.`,
          })
          .eq("id", session.id)
          .eq("tenant_id", session.tenant_id)
          .is("clock_out", null);

        if (!updateError) {
          succeeded.push({
            id: session.id,
            user_id: session.user_id,
            tenant_id: session.tenant_id,
            sessionDate: session.date,
            clock_out: clockOutValue,
            timezone: cfg.timezone,
          });
        } else {
          console.error(`Failed to update attendance ${session.id}:`, updateError);
        }
      } catch (e) {
        console.error(`Exception updating attendance ${session.id}:`, e instanceof Error ? e.message : String(e));
      }
    }

    const processed = succeeded.length;
    if (processed > 0) {
      const auditRows = succeeded.map((s) => ({
        tenant_id: s.tenant_id,
        actor_id: null,
        action: "attendance.auto_clockout",
        target_entity: "attendance",
        target_id: s.id,
        metadata: {
          user_id: s.user_id,
          clock_in_date: s.sessionDate,
          clock_out_recorded: s.clock_out,
          timezone_used: s.timezone,
          suppress_notifications: true,
        },
      }));
      await adminClient.from("audit_logs").insert(auditRows);
    }

    return jsonResponse({ ok: true, processed });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("auto-clockout error:", message);
    return jsonResponse({ ok: false, error: message });
  }
});
