import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const internalSecret = Deno.env.get("INTERNAL_API_SECRET");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      ...(internalSecret ? { global: { headers: { "x-internal-api-secret": internalSecret } } } : {}),
    });

    const timezone = "Asia/Karachi";
    const now = new Date();
    
    // Get Today in PKT
    const todayPKT = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

    const pktDayOfWeek = new Date(todayPKT).getDay();

    // Get current time in PKT
    const nowInTZ = new Intl.DateTimeFormat("en-GB", { 
      timeZone: timezone, 
      hour: "2-digit", 
      minute: "2-digit", 
      hour12: false 
    }).format(now);
    const [nowHour, nowMin] = nowInTZ.split(":").map(Number);
    const nowTotalMinutes = nowHour * 60 + nowMin;

    // 1. Fetch global settings per tenant
    const { data: globalSettings } = await supabase
      .from("system_settings")
      .select("tenant_id, key, value")
      .in("key", ["default_shift_start", "default_shift_end"]);

    const settingsByTenant = new Map<string, Record<string, string>>();
    (globalSettings || []).forEach((s: any) => {
      const tid = s.tenant_id || "__default__";
      if (!settingsByTenant.has(tid)) settingsByTenant.set(tid, {});
      settingsByTenant.get(tid)![s.key] = s.value;
    });

    // 2. Fetch all active users with their shift settings and tenant_id
    const { data: users, error: userError } = await supabase
      .from("users")
      .select("id, tenant_id, full_name, has_custom_shift, shift_start, shift_end, created_at, working_days, working_days_of_week")
      .eq("status", "active");

    if (userError) throw userError;
    if (!users) return jsonResponse({ ok: true, missed: 0, message: "No active users" });

    // 3. Fetch already logged users for today
    const { data: todayLogs } = await supabase
      .from("daily_logs")
      .select("tenant_id, user_id, hours")
      .eq("log_date", todayPKT)
      .eq("status", "submitted");
    const loggedUserKeys = new Set((todayLogs || []).map((l: any) => `${l.tenant_id}:${l.user_id}`));
    const loggedHoursByKey = new Map<string, number>();
    (todayLogs || []).forEach((l: any) => {
      const key = `${l.tenant_id}:${l.user_id}`;
      loggedHoursByKey.set(key, (loggedHoursByKey.get(key) || 0) + Number(l.hours));
    });

    // 4. Fetch users already marked as missed today (to avoid duplicates)
    const { data: alreadyMissed } = await supabase
      .from("missed_logs")
      .select("tenant_id, user_id")
      .eq("log_date", todayPKT);
    const alreadyMissedKeys = new Set((alreadyMissed || []).map((m: any) => `${m.tenant_id}:${m.user_id}`));

    // 5. Fetch approved leaves overlapping today (supporting multiple hourly leaves & overnight)
    const yesterdayDate = new Date(new Date(`${todayPKT}T00:00:00+05:00`).getTime() - 86400000);
    const yesterdayPKT = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(yesterdayDate);

    const { data: todayLeaves } = await supabase
      .from("leave_requests")
      .select("tenant_id, user_id, start_date, end_date, hours, days_count, start_time, end_time")
      .eq("status", "approved")
      .lte("start_date", todayPKT)
      .gte("end_date", yesterdayPKT);

    const leavesByKey = new Map<string, any[]>();
    (todayLeaves || []).forEach((l: any) => {
      const key = `${l.tenant_id}:${l.user_id}`;
      if (!leavesByKey.has(key)) leavesByKey.set(key, []);
      leavesByKey.get(key)!.push(l);
    });

    const toMarkAsMissed: Array<{ tenant_id: string; user_id: string; log_date: string; reason: string }> = [];

    for (const user of users as any[]) {
      const userKey = `${user.tenant_id}:${user.id}`;
      if (loggedUserKeys.has(userKey)) continue;
      if (alreadyMissedKeys.has(userKey)) continue;

      const tenantSettings = settingsByTenant.get(user.tenant_id) || settingsByTenant.get("__default__") || {};
      const shiftStartStr = (user.has_custom_shift && user.shift_start) ? user.shift_start : (tenantSettings.default_shift_start || "09:00");
      const shiftEndStr = (user.has_custom_shift && user.shift_end) ? user.shift_end : (tenantSettings.default_shift_end || "18:00");

      const [sH, sM] = shiftStartStr.split(":").map(Number);
      const [eH, eM] = shiftEndStr.split(":").map(Number);
      const shiftStartMs = new Date(`${todayPKT}T${String(sH).padStart(2, "0")}:${String(sM).padStart(2, "0")}:00+05:00`).getTime();
      let shiftEndMs = new Date(`${todayPKT}T${String(eH).padStart(2, "0")}:${String(eM).padStart(2, "0")}:00+05:00`).getTime();
      if (shiftEndMs <= shiftStartMs) shiftEndMs += 86400000;
      const shiftHours = (shiftEndMs - shiftStartMs) / 3600000;

      const userLeaves = leavesByKey.get(userKey) || [];
      const hasFullDayLeave = userLeaves.some(
        (l) => (l.hours === null || l.hours === undefined) && l.start_date <= todayPKT && l.end_date >= todayPKT
      );
      if (hasFullDayLeave) continue;

      // Compute approved timed hourly leave overlap with shift + latest leave end affecting deadline
      let leaveOverlapMs = 0;
      let latestAffectingLeaveEndMs = 0;
      for (const l of userLeaves) {
        if (!l.start_time || !l.end_time) continue;
        const lStartMs = new Date(`${l.start_date}T${l.start_time.slice(0, 5)}:00+05:00`).getTime();
        let lEndMs = new Date(`${l.start_date}T${l.end_time.slice(0, 5)}:00+05:00`).getTime();
        if (lEndMs <= lStartMs) lEndMs += 86400000;

        const ovStart = Math.max(shiftStartMs, lStartMs);
        const ovEnd = Math.min(shiftEndMs, lEndMs);
        if (ovEnd > ovStart) {
          leaveOverlapMs += ovEnd - ovStart;
        }
        // If leave starts on todayPKT or overlaps shift/deadline, it can extend the log deadline
        if (l.start_date === todayPKT || ovEnd > ovStart) {
          if (lEndMs > latestAffectingLeaveEndMs) {
            latestAffectingLeaveEndMs = lEndMs;
          }
        }
      }

      const leaveHoursInShift = leaveOverlapMs / 3600000;
      const requiredHours = Math.max(0, shiftHours - leaveHoursInShift);
      const logged = loggedHoursByKey.get(userKey) || 0;
      if (requiredHours <= 0 || logged >= requiredHours) {
        continue;
      }

      const createdAtDate = user.created_at ? user.created_at.split("T")[0] : null;
      if (createdAtDate && todayPKT < createdAtDate) {
        console.log(`Skipping missed log for ${user.full_name} - Created on ${createdAtDate}, checking for ${todayPKT}`);
        continue;
      }

      const userWorkingDays = Number(user.working_days || 5);
      const userWorkingDaysOfWeek: number[] =
        Array.isArray(user.working_days_of_week) && user.working_days_of_week.length > 0
          ? user.working_days_of_week.map(Number)
          : userWorkingDays === 6
            ? [1, 2, 3, 4, 5, 6]
            : [1, 2, 3, 4, 5];
      if (!userWorkingDaysOfWeek.includes(pktDayOfWeek)) continue;

      // Deadline: later of shift end + 30 min or leave end + 30 min
      const deadlineMs = Math.max(shiftEndMs + 30 * 60000, latestAffectingLeaveEndMs > 0 ? latestAffectingLeaveEndMs + 30 * 60000 : 0);

      if (now.getTime() > deadlineMs) {
        toMarkAsMissed.push({
          tenant_id: user.tenant_id,
          user_id: user.id,
          log_date: todayPKT,
          reason: "Past shift/leave deadline without log",
        });
      }
    }

    if (toMarkAsMissed.length > 0) {
      const { error: insertError } = await supabase
        .from("missed_logs")
        .insert(toMarkAsMissed.map(({ tenant_id, user_id, log_date }) => ({ tenant_id, user_id, log_date })));
      
      if (insertError) {
        console.error("Error inserting missed logs:", insertError);
        return jsonResponse({ ok: false, error: insertError.message });
      }
    }

    return jsonResponse({ 
      ok: true, 
      processed: users.length, 
      missed: toMarkAsMissed.length,
      todayPKT,
      nowPKT: nowInTZ
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("detect-missed-logs error:", message);
    return jsonResponse({ ok: false, error: message });
  }
});
