import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

interface EmployeeInfo {
  fullName: string;
  email: string;
  department: string;
  designation: string;
}

interface ParsedLeaveDetails {
  category: string;
  cleanReason: string;
  isHourly: boolean;
  hours: number | null;
  timeWindow: string;
}

interface LeaveSummaryStats {
  leaveYearLabel: string;
  entitlementDays: number;
  approvedLeaveDays: number;
  lateDeductionDays: number;
  totalUsedDays: number;
  remainderHours: number;
  remainingDays: number;
  projectedRemainingDays: number;
  projectedRemainderHours: number;
  lastApprovedLeaveText: string;
}

interface WfhSummaryStats {
  monthLabel: string;
  approvedRequestsThisMonth: number;
  lastApprovedWfhText: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getPKTToday(): string {
  const pkt = new Date(Date.now() + PKT_OFFSET_MS);
  const y = pkt.getUTCFullYear();
  const m = String(pkt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(pkt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getCurrentLeaveYearPKT(todayStr: string): {
  startYear: number;
  start: string;
  end: string;
  label: string;
} {
  const [yStr, mStr] = todayStr.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1; // 0-indexed (5 = June)
  const startYear = monthIdx >= 5 ? year : year - 1;
  return {
    startYear,
    start: `${startYear}-06-01`,
    end: `${startYear + 1}-05-31`,
    label: `Jun ${startYear} – May ${startYear + 1}`,
  };
}

function getCurrentMonthRangePKT(todayStr: string): {
  start: string;
  end: string;
  label: string;
} {
  const [yStr, mStr] = todayStr.split("-");
  const year = Number(yStr);
  const month = Number(mStr); // 1-12
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthDate = new Date(Date.UTC(year, month - 1, 1));
  const label = monthDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return {
    start: `${yStr}-${mStr}-01`,
    end: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
    label,
  };
}

function normalizeHHMM(time?: string | null): string | null {
  if (!time) return null;
  const parts = String(time).trim().split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function formatTime12h(time?: string | null): string {
  const hhmm = normalizeHHMM(time);
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function getTenantWorkingDayMinutes(defaultShiftStart?: string | null, defaultShiftEnd?: string | null): number {
  const s = normalizeHHMM(defaultShiftStart || "09:00");
  const e = normalizeHHMM(defaultShiftEnd || "18:00");
  if (!s || !e) return 540;
  const [sh, sm] = s.split(":").map(Number);
  const [eh, em] = e.split(":").map(Number);
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;
  const span = endMins > startMins ? endMins - startMins : 1440 - startMins + endMins;
  return span > 0 ? span : 540;
}

function convertHourlyLeaveToDays(
  totalHours: number,
  workingDayMinutes: number,
): { days: number; remainderHours: number } {
  const safeDayMins = workingDayMinutes > 0 ? Math.round(workingDayMinutes) : 540;
  const totalMins = Math.max(0, Math.round((Number(totalHours) || 0) * 60));
  const days = Math.floor(totalMins / safeDayMins);
  const remainderHours = Math.round(((totalMins % safeDayMins) / 60) * 100) / 100;
  return { days, remainderHours };
}

function formatNumberCompact(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

function pluralize(count: number, singular: string, plural?: string): string {
  return `${formatNumberCompact(count)} ${count === 1 ? singular : plural || `${singular}s`}`;
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatShortDate(dateStr: string): string {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatShortDateRange(startDate: string, endDate: string): string {
  if (!startDate) return "—";
  const effectiveEnd = endDate || startDate;
  if (startDate === effectiveEnd) {
    return formatShortDate(startDate);
  }
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${effectiveEnd}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startDate} – ${effectiveEnd}`;
  }
  if (s.getUTCFullYear() === e.getUTCFullYear()) {
    const startPart = s.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const endPart = e.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return `${startPart} – ${endPart}`;
  }
  return `${formatShortDate(startDate)} – ${formatShortDate(effectiveEnd)}`;
}

function getInitials(name: string): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "E";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const KNOWN_LEAVE_CATEGORIES = [
  "Sick Leave",
  "Casual Leave",
  "Hourly Leave",
  "Half Day",
  "Half Day Leave",
  "Annual Leave",
  "Annual",
  "Others",
  "Other",
  "Unpaid Leave",
  "Emergency Leave",
  "Maternity Leave",
  "Paternity Leave",
  "Bereavement Leave",
];

function isKnownCategoryLabel(candidate: string, dbTypeName: string): boolean {
  const norm = candidate.trim().toLowerCase();
  if (!norm) return false;
  if (dbTypeName && norm === dbTypeName.trim().toLowerCase()) return true;
  if (KNOWN_LEAVE_CATEGORIES.some((c) => c.toLowerCase() === norm)) return true;
  if (norm.endsWith(" leave")) return true;
  return false;
}

function parseLeaveCategoryAndReason(r: Record<string, unknown>): ParsedLeaveDetails {
  const rawHours = r?.hours != null ? Number(r.hours) : null;
  const isHourly = rawHours !== null && Number.isFinite(rawHours) && rawHours > 0;
  const leaveTypes = r?.leave_types as Record<string, unknown> | null | undefined;
  const dbTypeName = String(leaveTypes?.name || "").trim();
  const rawReason = String(r?.reason || "").trim();

  let timeWindow = "";
  if (isHourly) {
    const s = formatTime12h(r?.start_time as string | null);
    const e = formatTime12h(r?.end_time as string | null);
    if (s && e) {
      timeWindow = `${s} – ${e} PKT`;
    }
  }

  let extractedCategory = "";
  let cleanReason = rawReason;

  // Match "Category: actual reason" (e.g. "Others: Attending family wedding")
  const colonMatch = rawReason.match(/^([^:\n]+?)\s*:\s*(.*)$/s);
  // Match "Category - actual reason" (e.g. "Sick Leave - High fever" or "Half-Day Leave - appointment")
  const dashMatch = rawReason.match(/^([^\n]+?)\s+-\s+(.*)$/s);

  if (colonMatch && isKnownCategoryLabel(colonMatch[1], dbTypeName)) {
    extractedCategory = colonMatch[1].trim();
    cleanReason = colonMatch[2].trim();
  } else if (dashMatch && isKnownCategoryLabel(dashMatch[1], dbTypeName)) {
    extractedCategory = dashMatch[1].trim();
    cleanReason = dashMatch[2].trim();
  } else if (isKnownCategoryLabel(rawReason, dbTypeName)) {
    // Reason only stored the category label with no extra text (e.g. "Casual Leave")
    extractedCategory = rawReason;
    cleanReason = "";
  }

  let category = "";
  if (isHourly) {
    category = "Hourly Leave";
  } else {
    category = extractedCategory || dbTypeName || "Annual Leave";
  }

  return {
    category,
    cleanReason,
    isHourly,
    hours: isHourly ? rawHours : null,
    timeWindow,
  };
}

function getCategoryBadgeColors(category: string): { bg: string; color: string; border: string } {
  const lower = category.toLowerCase();
  if (lower.includes("sick")) return { bg: "#fef2f2", color: "#b91c1c", border: "#fecaca" };
  if (lower.includes("casual")) return { bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe" };
  if (lower.includes("hourly") || lower.includes("half")) return { bg: "#f5f3ff", color: "#6d28d9", border: "#ddd6fe" };
  if (lower.includes("other")) return { bg: "#fffbeb", color: "#b45309", border: "#fde68a" };
  return { bg: "#f4f4f5", color: "#27272a", border: "#e4e4e7" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const internalSecret = Deno.env.get("INTERNAL_API_SECRET");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      ...(internalSecret ? { global: { headers: { "x-internal-api-secret": internalSecret } } } : {}),
    });

    // 1. Authenticate caller from Authorization JWT — never trust tenant_id from client input
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return jsonResponse({ ok: false, error: "Authentication required" }, 401);
    }

    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) {
      return jsonResponse({ ok: false, error: "Invalid or expired session" }, 401);
    }

    const callerId = authData.user.id;
    const { data: callerProfile, error: callerErr } = await supabase
      .from("users")
      .select("id, tenant_id, role, status")
      .eq("id", callerId)
      .maybeSingle();

    if (callerErr || !callerProfile || callerProfile.status !== "active" || !callerProfile.tenant_id) {
      return jsonResponse({ ok: false, error: "Active tenant user profile required" }, 403);
    }

    const callerTenantId: string = callerProfile.tenant_id;
    const isPrivilegedReviewer = callerProfile.role === "admin" || callerProfile.role === "hr_manager";

    const { type, action, request_id, admin_comment, app_url } = await req.json();

    if (!type || !action || !request_id) {
      return jsonResponse({ ok: false, error: "Missing type, action, or request_id" }, 400);
    }

    if ((action === "approved" || action === "rejected") && !isPrivilegedReviewer) {
      return jsonResponse({ ok: false, error: "Only admins or HR managers can send approval/rejection notifications" }, 403);
    }

    const adminPanelUrl = app_url || "https://goutpygixoxkgbrfmkey.supabase.co";

    let employeeId: string;
    let employee: EmployeeInfo;
    let requestData: Record<string, unknown>;
    let parsedLeave: ParsedLeaveDetails | null = null;

    if (type === "leave") {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("*, leave_types(name), users!leave_requests_user_id_fkey(full_name, email, department, designation)")
        .eq("id", request_id)
        .eq("tenant_id", callerTenantId)
        .maybeSingle();
      if (error || !data) {
        console.error("send-request-notification: leave request not found in caller tenant", error);
        return jsonResponse({ ok: false, error: "Leave request not found" }, 404);
      }

      const row = data as Record<string, unknown>;
      const userObj = (row.users as Record<string, unknown> | null) || {};
      employeeId = row.user_id as string;
      employee = {
        fullName: (userObj.full_name as string) || "Employee",
        email: (userObj.email as string) || "",
        department: (userObj.department as string) || "",
        designation: (userObj.designation as string) || "",
      };
      parsedLeave = parseLeaveCategoryAndReason(row);
      requestData = {
        start_date: row.start_date,
        end_date: row.end_date,
        days_count: row.days_count,
        hours: row.hours,
        start_time: row.start_time,
        end_time: row.end_time,
        reason: row.reason,
      };
    } else if (type === "wfh") {
      const { data, error } = await supabase
        .from("remote_work_requests")
        .select("*, users!remote_work_requests_user_id_fkey(full_name, email, department, designation)")
        .eq("id", request_id)
        .eq("tenant_id", callerTenantId)
        .maybeSingle();
      if (error || !data) {
        console.error("send-request-notification: WFH request not found in caller tenant", error);
        return jsonResponse({ ok: false, error: "Work from home request not found" }, 404);
      }

      const row = data as Record<string, unknown>;
      const userObj = (row.users as Record<string, unknown> | null) || {};
      employeeId = row.user_id as string;
      employee = {
        fullName: (userObj.full_name as string) || "Employee",
        email: (userObj.email as string) || "",
        department: (userObj.department as string) || "",
        designation: (userObj.designation as string) || "",
      };
      requestData = {
        start_date: row.start_date,
        end_date: row.end_date,
        days_count: row.days_count,
        reason: row.reason,
      };
    } else {
      return jsonResponse({ ok: false, error: "Invalid type. Must be 'leave' or 'wfh'" }, 400);
    }

    if (action === "new" && employeeId !== callerId && !isPrivilegedReviewer) {
      return jsonResponse({ ok: false, error: "You can only notify for your own request" }, 403);
    }

    if (!employee.email) {
      console.error("send-request-notification: employee email not found");
      return jsonResponse({ ok: false, error: "Employee email not found" });
    }

    if (action === "new") {
      const { data: settingsRows } = await supabase
        .from("system_settings")
        .select("key, value")
        .eq("tenant_id", callerTenantId)
        .in("key", ["admin_email", "annual_leave_entitlement", "default_shift_start", "default_shift_end"]);

      const settingsMap: Record<string, string> = {};
      if (Array.isArray(settingsRows)) {
        for (const row of settingsRows) {
          if (row && typeof row.key === "string" && row.value != null) {
            settingsMap[row.key] = String(row.value);
          }
        }
      }

      const { data: reviewers } = await supabase
        .from("users")
        .select("email")
        .eq("tenant_id", callerTenantId)
        .in("role", ["admin", "hr_manager"])
        .eq("status", "active");

      const recipientEmails = new Set<string>();
      if (settingsMap.admin_email) recipientEmails.add(settingsMap.admin_email);
      if (reviewers) reviewers.forEach((r) => { if (r.email) recipientEmails.add(r.email); });

      if (recipientEmails.size === 0) {
        console.error("send-request-notification: no admin/HR email configured for tenant", callerTenantId);
        return jsonResponse({ ok: false, error: "Admin email not configured" });
      }

      const todayPKT = getPKTToday();
      let subject: string;
      let html: string;

      if (type === "leave" && parsedLeave) {
        const leaveSummary = await computeLeaveSummaryStats(
          supabase,
          callerTenantId,
          employeeId,
          request_id,
          requestData,
          settingsMap,
          todayPKT,
        );
        subject = `New Leave Request (${parsedLeave.category}) — ${employee.fullName}`;
        html = buildNewLeaveRequestHtml(employee, requestData, parsedLeave, leaveSummary, adminPanelUrl);
      } else {
        const wfhSummary = await computeWfhSummaryStats(
          supabase,
          callerTenantId,
          employeeId,
          request_id,
          todayPKT,
        );
        subject = `New Remote Work Request — ${employee.fullName}`;
        html = buildNewWfhRequestHtml(employee, requestData, wfhSummary, adminPanelUrl);
      }

      for (const recipientEmail of recipientEmails) {
        await callSendEmail(supabase, recipientEmail, subject, html, callerTenantId);
      }
    } else if (action === "approved" || action === "rejected") {
      const statusLabel = action === "approved" ? "Approved" : "Rejected";
      let subject: string;
      let html: string;

      if (type === "leave" && parsedLeave) {
        subject = action === "approved"
          ? "Your Leave Request Has Been Approved"
          : "Your Leave Request Has Been Rejected";
        html = buildLeaveStatusHtml(employee.fullName, statusLabel, requestData, parsedLeave, admin_comment || "");
      } else {
        subject = action === "approved"
          ? "Your Remote Work Request Has Been Approved"
          : "Your Remote Work Request Has Been Rejected";
        html = buildWfhStatusHtml(employee.fullName, statusLabel, requestData, admin_comment || "");
      }

      await callSendEmail(supabase, employee.email, subject, html, callerTenantId);
    } else {
      return jsonResponse({ ok: false, error: "Invalid action. Must be 'new', 'approved', or 'rejected'" });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("send-request-notification error:", message);
    return jsonResponse({ ok: false, error: message });
  }
});

async function computeLeaveSummaryStats(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  employeeId: string,
  currentRequestId: string,
  currentRequestData: Record<string, unknown>,
  settingsMap: Record<string, string>,
  todayPKT: string,
): Promise<LeaveSummaryStats> {
  const leaveYear = getCurrentLeaveYearPKT(todayPKT);
  const parsedEntitlement = Number(settingsMap.annual_leave_entitlement);
  const entitlementDays = Number.isFinite(parsedEntitlement) && parsedEntitlement > 0 ? parsedEntitlement : 12;
  const workingDayMinutes = getTenantWorkingDayMinutes(
    settingsMap.default_shift_start,
    settingsMap.default_shift_end,
  );

  // Fetch approved leave requests for this employee in this tenant
  const { data: approvedRows } = await supabase
    .from("leave_requests")
    .select("id, start_date, end_date, days_count, hours, start_time, end_time, reason, status, leave_types(name)")
    .eq("tenant_id", tenantId)
    .eq("user_id", employeeId)
    .eq("status", "approved");

  const approvedLeaves = (Array.isArray(approvedRows) ? approvedRows : []).filter(
    (r: Record<string, unknown>) => String(r.id) !== String(currentRequestId),
  );

  let approvedFullDays = 0;
  let approvedHourlyHours = 0;

  for (const r of approvedLeaves) {
    const startDate = String(r.start_date || "");
    if (startDate >= leaveYear.start && startDate <= leaveYear.end) {
      approvedFullDays += Number(r.days_count || 0);
      approvedHourlyHours += Number(r.hours || 0);
    }
  }

  // Late-arrival leave deductions (best-effort if table exists)
  let lateDeductionDays = 0;
  try {
    const { data: lateRows, error: lateErr } = await supabase
      .from("late_deductions")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", employeeId)
      .eq("leave_year", leaveYear.startYear)
      .eq("status", "active")
      .eq("is_uncovered", false);
    if (!lateErr && Array.isArray(lateRows)) {
      lateDeductionDays = lateRows.length;
    }
  } catch {
    lateDeductionDays = 0;
  }

  const convertedHourly = convertHourlyLeaveToDays(approvedHourlyHours, workingDayMinutes);
  const approvedLeaveDays = approvedFullDays + convertedHourly.days;
  const totalUsedDays = approvedLeaveDays + lateDeductionDays;
  const remainingDays = Math.max(0, entitlementDays - totalUsedDays);

  // Projected balance if the submitted request is approved
  const reqHours = currentRequestData.hours != null ? Number(currentRequestData.hours) : 0;
  const reqDays = Number(currentRequestData.days_count || 0);
  let projectedRemainingDays = remainingDays;
  let projectedRemainderHours = convertedHourly.remainderHours;

  if (reqHours > 0) {
    const projectedHourly = convertHourlyLeaveToDays(approvedHourlyHours + reqHours, workingDayMinutes);
    const projectedUsed = approvedFullDays + projectedHourly.days + lateDeductionDays;
    projectedRemainingDays = Math.max(0, entitlementDays - projectedUsed);
    projectedRemainderHours = projectedHourly.remainderHours;
  } else if (reqDays > 0) {
    projectedRemainingDays = Math.max(0, entitlementDays - (totalUsedDays + reqDays));
  }

  // Most recent approved leave actually taken (start_date <= todayPKT)
  const pastApprovedLeaves = approvedLeaves
    .filter((r: Record<string, unknown>) => {
      const sd = String(r.start_date || "");
      return sd !== "" && sd <= todayPKT;
    })
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
      const endA = String(a.end_date || a.start_date || "");
      const endB = String(b.end_date || b.start_date || "");
      if (endB !== endA) return endB.localeCompare(endA);
      return String(b.start_date || "").localeCompare(String(a.start_date || ""));
    });

  let lastApprovedLeaveText = "None";
  if (pastApprovedLeaves.length > 0) {
    const last = pastApprovedLeaves[0];
    const lastParsed = parseLeaveCategoryAndReason(last);
    const datePart = formatShortDateRange(
      String(last.start_date || ""),
      String(last.end_date || last.start_date || ""),
    );
    const typeLabel = lastParsed.isHourly && lastParsed.hours
      ? `Hourly Leave · ${formatNumberCompact(lastParsed.hours)}h`
      : lastParsed.category;
    lastApprovedLeaveText = `${datePart} (${typeLabel})`;
  }

  return {
    leaveYearLabel: leaveYear.label,
    entitlementDays,
    approvedLeaveDays,
    lateDeductionDays,
    totalUsedDays,
    remainderHours: convertedHourly.remainderHours,
    remainingDays,
    projectedRemainingDays,
    projectedRemainderHours,
    lastApprovedLeaveText,
  };
}

async function computeWfhSummaryStats(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  employeeId: string,
  currentRequestId: string,
  todayPKT: string,
): Promise<WfhSummaryStats> {
  const currentMonth = getCurrentMonthRangePKT(todayPKT);

  const { data: approvedRows } = await supabase
    .from("remote_work_requests")
    .select("id, start_date, end_date, days_count, status")
    .eq("tenant_id", tenantId)
    .eq("user_id", employeeId)
    .eq("status", "approved");

  const approvedWfh = (Array.isArray(approvedRows) ? approvedRows : []).filter(
    (r: Record<string, unknown>) => String(r.id) !== String(currentRequestId),
  );

  // Count approved remote work requests overlapping the current month (Option B: count of approved requests)
  const approvedRequestsThisMonth = approvedWfh.filter((r: Record<string, unknown>) => {
    const sd = String(r.start_date || "");
    const ed = String(r.end_date || sd);
    return sd !== "" && sd <= currentMonth.end && ed >= currentMonth.start;
  }).length;

  // Most recent approved remote work actually taken (start_date <= todayPKT)
  const pastApprovedWfh = approvedWfh
    .filter((r: Record<string, unknown>) => {
      const sd = String(r.start_date || "");
      return sd !== "" && sd <= todayPKT;
    })
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
      const endA = String(a.end_date || a.start_date || "");
      const endB = String(b.end_date || b.start_date || "");
      if (endB !== endA) return endB.localeCompare(endA);
      return String(b.start_date || "").localeCompare(String(a.start_date || ""));
    });

  let lastApprovedWfhText = "None";
  if (pastApprovedWfh.length > 0) {
    const last = pastApprovedWfh[0];
    lastApprovedWfhText = formatShortDateRange(
      String(last.start_date || ""),
      String(last.end_date || last.start_date || ""),
    );
  }

  return {
    monthLabel: currentMonth.label,
    approvedRequestsThisMonth,
    lastApprovedWfhText,
  };
}

async function callSendEmail(
  supabase: ReturnType<typeof createClient>,
  to: string,
  subject: string,
  html: string,
  tenantId: string,
) {
  try {
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const { data, error } = await supabase.functions.invoke("send-email", {
      body: { to, subject, html, fromName: "Ziel Logs", fromEmail: "noreply@zielglobal.com", tenant_id: tenantId },
      headers: serviceRoleKey ? { Authorization: `Bearer ${serviceRoleKey}` } : undefined,
    });

    if (error) {
      console.error("send-request-notification: send-email invoke error:", error);
      return;
    }

    if (!data?.ok) {
      console.error("send-request-notification: send-email returned error:", data?.error ?? "unknown");
      return;
    }

    console.log("send-request-notification: email sent via send-email, id=", data?.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("send-request-notification: callSendEmail error:", message);
  }
}

function wrapperHtml(options: {
  pageTitle: string;
  headerSubtitle: string;
  headerBadge?: { text: string; bg: string; color: string };
  bodyHtml: string;
}): string {
  const badgeHtml = options.headerBadge
    ? `<span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${options.headerBadge.bg};color:${options.headerBadge.color};font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">${escapeHtml(options.headerBadge.text)}</span>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(options.pageTitle)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e4e4e7;box-shadow:0 4px 16px rgba(0,0,0,0.05);">

          <!-- Brand Header -->
          <tr>
            <td style="padding:24px 32px;background:#18181b;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td valign="middle">
                    <div style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">Ziel Logs</div>
                    <div style="margin-top:3px;font-size:11px;font-weight:600;color:#a1a1aa;letter-spacing:0.8px;text-transform:uppercase;">${escapeHtml(options.headerSubtitle)}</div>
                  </td>
                  <td align="right" valign="middle">
                    ${badgeHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Signature Accent Strip -->
          <tr>
            <td style="height:4px;background:#d0ff71;font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:32px;">
              ${options.bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 32px;background:#fafafa;border-top:1px solid #e4e4e7;text-align:center;">
              <p style="margin:0;font-size:12px;color:#71717a;line-height:1.5;">
                This is an automated notification from <strong style="color:#3f3f46;">Ziel Logs</strong>.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildEmployeeBannerHtml(employee: EmployeeInfo): string {
  const metaParts = [employee.department, employee.designation].filter(Boolean);
  const metaLine = metaParts.length > 0 ? metaParts.join(" · ") : employee.email;
  const initials = getInitials(employee.fullName);

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa;border:1px solid #e4e4e7;border-radius:10px;margin-bottom:20px;">
    <tr>
      <td style="padding:14px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td width="44" valign="middle">
              <div style="width:40px;height:40px;border-radius:999px;background:#18181b;color:#d0ff71;font-size:14px;font-weight:700;line-height:40px;text-align:center;">${escapeHtml(initials)}</div>
            </td>
            <td valign="middle" style="padding-left:12px;">
              <div style="font-size:15px;font-weight:700;color:#18181b;line-height:1.3;">${escapeHtml(employee.fullName)}</div>
              <div style="margin-top:2px;font-size:12px;color:#71717a;line-height:1.3;">${escapeHtml(metaLine)}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

function buildReasonBlockHtml(reasonText: string): string {
  const hasReason = reasonText.trim().length > 0;
  return `
  <div style="margin-top:4px;padding:10px 14px;background:#fafafa;border-left:3px solid ${hasReason ? "#18181b" : "#d4d4d8"};border-radius:0 6px 6px 0;font-size:14px;color:${hasReason ? "#27272a" : "#a1a1aa"};line-height:1.55;${hasReason ? "" : "font-style:italic;"}">
    ${hasReason ? escapeHtml(reasonText) : "Not provided"}
  </div>`;
}

function buildAdminCtaHtml(adminPanelUrl: string, label: string): string {
  const targetUrl = `${adminPanelUrl.replace(/\/+$/, "")}/leave/requests`;
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
    <tr>
      <td align="center">
        <a href="${escapeHtml(targetUrl)}" target="_blank" style="display:inline-block;background:#d0ff71;color:#111827;padding:13px 28px;text-decoration:none;border-radius:9px;font-weight:700;font-size:14px;letter-spacing:-0.1px;border:1px solid #bef264;">
          ${escapeHtml(label)} &rarr;
        </a>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:10px;">
        <span style="font-size:11px;color:#a1a1aa;">Or open directly: <a href="${escapeHtml(targetUrl)}" style="color:#52525b;text-decoration:underline;">${escapeHtml(targetUrl)}</a></span>
      </td>
    </tr>
  </table>`;
}

function buildNewLeaveRequestHtml(
  employee: EmployeeInfo,
  data: Record<string, unknown>,
  parsedLeave: ParsedLeaveDetails,
  summary: LeaveSummaryStats,
  adminPanelUrl: string,
): string {
  const badge = getCategoryBadgeColors(parsedLeave.category);
  const startDateStr = String(data.start_date || "");
  const endDateStr = String(data.end_date || startDateStr);
  const durationText = parsedLeave.isHourly && parsedLeave.hours
    ? pluralize(parsedLeave.hours, "hour")
    : pluralize(Number(data.days_count || 0), "working day");

  const takenBreakdownParts: string[] = [];
  if (summary.lateDeductionDays > 0) {
    takenBreakdownParts.push(`${formatNumberCompact(summary.approvedLeaveDays)} leave + ${formatNumberCompact(summary.lateDeductionDays)} late`);
  }
  if (summary.remainderHours > 0) {
    takenBreakdownParts.push(`+${formatNumberCompact(summary.remainderHours)}h hourly`);
  }
  const takenSubtext = takenBreakdownParts.length > 0
    ? `<div style="margin-top:4px;font-size:11px;color:#64748b;">${escapeHtml(takenBreakdownParts.join(" · "))}</div>`
    : `<div style="margin-top:4px;font-size:11px;color:#64748b;">Out of ${formatNumberCompact(summary.entitlementDays)} annual days</div>`;

  const remainingColor = summary.remainingDays <= 0
    ? "#dc2626"
    : summary.remainingDays <= 2
      ? "#d97706"
      : "#15803d";

  const projectedNote = summary.projectedRemainingDays === 0
    ? `<span style="display:inline-block;margin-top:5px;padding:2px 8px;border-radius:999px;background:#fef2f2;color:#b91c1c;font-size:11px;font-weight:600;">0 days left if approved</span>`
    : `<div style="margin-top:4px;font-size:11px;color:#475569;"><strong>${escapeHtml(pluralize(summary.projectedRemainingDays, "day"))}</strong> left if approved</div>`;

  const dateSectionHtml = parsedLeave.isHourly
    ? `
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Date</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(startDateStr))}</div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Time Window</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(parsedLeave.timeWindow || "—")}</div>
        </td>
      </tr>`
    : `
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">From</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(startDateStr))}</div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">To</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(endDateStr))}</div>
        </td>
      </tr>`;

  const body = `
    <h2 style="margin:0 0 6px;font-size:20px;font-weight:700;color:#18181b;letter-spacing:-0.3px;">New Leave Request</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#52525b;line-height:1.5;">
      A new leave request has been submitted and is awaiting your review.
    </p>

    ${buildEmployeeBannerHtml(employee)}

    <!-- Request Details Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px;overflow:hidden;margin-bottom:20px;">
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Leave Category</div>
          <div style="margin-top:6px;">
            <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${badge.bg};color:${badge.color};border:1px solid ${badge.border};font-size:12px;font-weight:600;">${escapeHtml(parsedLeave.category)}</span>
          </div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Duration</div>
          <div style="margin-top:6px;font-size:14px;font-weight:700;color:#18181b;">${escapeHtml(durationText)}</div>
        </td>
      </tr>
      ${dateSectionHtml}
      <tr>
        <td colspan="2" style="padding:14px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;margin-bottom:6px;">Reason</div>
          ${buildReasonBlockHtml(parsedLeave.cleanReason)}
        </td>
      </tr>
    </table>

    <!-- Employee Leave Summary Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
      <tr>
        <td colspan="2" style="padding:10px 16px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#475569;">
            Employee Leave Summary &middot; ${escapeHtml(summary.leaveYearLabel)}
          </div>
        </td>
      </tr>
      <tr>
        <td width="50%" valign="top" style="padding:14px 16px;border-bottom:1px solid #e2e8f0;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;">Leaves Taken</div>
          <div style="margin-top:4px;font-size:20px;font-weight:800;color:#0f172a;line-height:1.2;">
            ${escapeHtml(pluralize(summary.totalUsedDays, "day"))}
          </div>
          ${takenSubtext}
        </td>
        <td width="50%" valign="top" style="padding:14px 16px;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;">Leaves Left</div>
          <div style="margin-top:4px;font-size:20px;font-weight:800;color:${remainingColor};line-height:1.2;">
            ${escapeHtml(pluralize(summary.remainingDays, "day"))}
          </div>
          ${projectedNote}
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:12px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;">Last Leave Taken On</div>
          <div style="margin-top:3px;font-size:13px;font-weight:600;color:#1e293b;">${escapeHtml(summary.lastApprovedLeaveText)}</div>
        </td>
      </tr>
    </table>

    ${buildAdminCtaHtml(adminPanelUrl, "Review in Admin Panel")}
  `;

  return wrapperHtml({
    pageTitle: `New Leave Request — ${employee.fullName}`,
    headerSubtitle: "Leave Management",
    headerBadge: { text: "Pending Review", bg: "#2e3322", color: "#d0ff71" },
    bodyHtml: body,
  });
}

function buildNewWfhRequestHtml(
  employee: EmployeeInfo,
  data: Record<string, unknown>,
  summary: WfhSummaryStats,
  adminPanelUrl: string,
): string {
  const startDateStr = String(data.start_date || "");
  const endDateStr = String(data.end_date || startDateStr);
  const dateRange = startDateStr === endDateStr
    ? formatDate(startDateStr)
    : `${formatDate(startDateStr)} — ${formatDate(endDateStr)}`;
  const daysText = pluralize(Number(data.days_count || 0), "working day");
  const cleanReason = String(data.reason || "").trim();

  const body = `
    <h2 style="margin:0 0 6px;font-size:20px;font-weight:700;color:#18181b;letter-spacing:-0.3px;">New Remote Work Request</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#52525b;line-height:1.5;">
      A new remote work request has been submitted and is awaiting your review.
    </p>

    ${buildEmployeeBannerHtml(employee)}

    <!-- Request Details Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px;overflow:hidden;margin-bottom:20px;">
      <tr>
        <td width="65%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Date Range</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(dateRange)}</div>
        </td>
        <td width="35%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Duration</div>
          <div style="margin-top:4px;font-size:14px;font-weight:700;color:#18181b;">${escapeHtml(daysText)}</div>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:14px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;margin-bottom:6px;">Reason</div>
          ${buildReasonBlockHtml(cleanReason)}
        </td>
      </tr>
    </table>

    <!-- Employee Remote Work Summary Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
      <tr>
        <td colspan="2" style="padding:10px 16px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#475569;">
            Remote Work History &middot; ${escapeHtml(summary.monthLabel)}
          </div>
        </td>
      </tr>
      <tr>
        <td width="50%" valign="top" style="padding:14px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;">Remote Work Taken (This Month)</div>
          <div style="margin-top:4px;font-size:20px;font-weight:800;color:#0f172a;line-height:1.2;">
            ${escapeHtml(pluralize(summary.approvedRequestsThisMonth, "request"))}
          </div>
          <div style="margin-top:4px;font-size:11px;color:#64748b;">Approved in ${escapeHtml(summary.monthLabel)}</div>
        </td>
        <td width="50%" valign="top" style="padding:14px 16px;border-left:1px solid #e2e8f0;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;">Last Remote Work Taken On</div>
          <div style="margin-top:6px;font-size:14px;font-weight:700;color:#1e293b;line-height:1.35;">
            ${escapeHtml(summary.lastApprovedWfhText)}
          </div>
          <div style="margin-top:4px;font-size:11px;color:#64748b;">Most recent approved request</div>
        </td>
      </tr>
    </table>

    ${buildAdminCtaHtml(adminPanelUrl, "Review in Admin Panel")}
  `;

  return wrapperHtml({
    pageTitle: `New Remote Work Request — ${employee.fullName}`,
    headerSubtitle: "Remote Work Management",
    headerBadge: { text: "Pending Review", bg: "#2e3322", color: "#d0ff71" },
    bodyHtml: body,
  });
}

function buildLeaveStatusHtml(
  employeeName: string,
  statusLabel: string,
  data: Record<string, unknown>,
  parsedLeave: ParsedLeaveDetails,
  adminComment: string,
): string {
  const isApproved = statusLabel === "Approved";
  const bannerBg = isApproved ? "#ecfdf5" : "#fef2f2";
  const bannerBorder = isApproved ? "#a7f3d0" : "#fecaca";
  const bannerColor = isApproved ? "#166534" : "#991b1b";
  const badge = getCategoryBadgeColors(parsedLeave.category);

  const startDateStr = String(data.start_date || "");
  const endDateStr = String(data.end_date || startDateStr);
  const durationText = parsedLeave.isHourly && parsedLeave.hours
    ? pluralize(parsedLeave.hours, "hour")
    : pluralize(Number(data.days_count || 0), "working day");

  const dateSectionHtml = parsedLeave.isHourly
    ? `
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Date</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(startDateStr))}</div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Time Window</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(parsedLeave.timeWindow || "—")}</div>
        </td>
      </tr>`
    : `
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">From</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(startDateStr))}</div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">To</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(formatDate(endDateStr))}</div>
        </td>
      </tr>`;

  const rejectionBlock = !isApproved && adminComment.trim()
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;">
        <tr>
          <td style="padding:14px 16px;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#991b1b;margin-bottom:4px;">Reason for Rejection</div>
            <div style="font-size:14px;color:#7f1d1d;line-height:1.55;">${escapeHtml(adminComment.trim())}</div>
          </td>
        </tr>
      </table>`
    : "";

  const body = `
    <p style="margin:0 0 16px;font-size:15px;color:#18181b;">
      Hello <strong>${escapeHtml(employeeName)}</strong>,
    </p>

    <!-- Status Banner -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bannerBg};border:1px solid ${bannerBorder};border-radius:10px;margin-bottom:20px;">
      <tr>
        <td style="padding:14px 18px;">
          <div style="font-size:15px;font-weight:700;color:${bannerColor};">
            Leave Request ${escapeHtml(statusLabel)}
          </div>
          <div style="margin-top:3px;font-size:13px;color:${bannerColor};opacity:0.9;">
            Your leave request has been <strong>${escapeHtml(statusLabel.toLowerCase())}</strong>.
          </div>
        </td>
      </tr>
    </table>

    <!-- Request Details Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px;overflow:hidden;">
      <tr>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Leave Category</div>
          <div style="margin-top:6px;">
            <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${badge.bg};color:${badge.color};border:1px solid ${badge.border};font-size:12px;font-weight:600;">${escapeHtml(parsedLeave.category)}</span>
          </div>
        </td>
        <td width="50%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Duration</div>
          <div style="margin-top:6px;font-size:14px;font-weight:700;color:#18181b;">${escapeHtml(durationText)}</div>
        </td>
      </tr>
      ${dateSectionHtml}
      <tr>
        <td colspan="2" style="padding:14px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;margin-bottom:6px;">Reason</div>
          ${buildReasonBlockHtml(parsedLeave.cleanReason)}
        </td>
      </tr>
    </table>

    ${rejectionBlock}
  `;

  return wrapperHtml({
    pageTitle: `Leave Request ${statusLabel}`,
    headerSubtitle: "Leave Request Update",
    headerBadge: {
      text: statusLabel,
      bg: isApproved ? "#14532d" : "#7f1d1d",
      color: isApproved ? "#bbf7d0" : "#fecaca",
    },
    bodyHtml: body,
  });
}

function buildWfhStatusHtml(
  employeeName: string,
  statusLabel: string,
  data: Record<string, unknown>,
  adminComment: string,
): string {
  const isApproved = statusLabel === "Approved";
  const bannerBg = isApproved ? "#ecfdf5" : "#fef2f2";
  const bannerBorder = isApproved ? "#a7f3d0" : "#fecaca";
  const bannerColor = isApproved ? "#166534" : "#991b1b";

  const startDateStr = String(data.start_date || "");
  const endDateStr = String(data.end_date || startDateStr);
  const dateRange = startDateStr === endDateStr
    ? formatDate(startDateStr)
    : `${formatDate(startDateStr)} — ${formatDate(endDateStr)}`;
  const daysText = pluralize(Number(data.days_count || 0), "working day");
  const cleanReason = String(data.reason || "").trim();

  const rejectionBlock = !isApproved && adminComment.trim()
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;">
        <tr>
          <td style="padding:14px 16px;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#991b1b;margin-bottom:4px;">Reason for Rejection</div>
            <div style="font-size:14px;color:#7f1d1d;line-height:1.55;">${escapeHtml(adminComment.trim())}</div>
          </td>
        </tr>
      </table>`
    : "";

  const body = `
    <p style="margin:0 0 16px;font-size:15px;color:#18181b;">
      Hello <strong>${escapeHtml(employeeName)}</strong>,
    </p>

    <!-- Status Banner -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bannerBg};border:1px solid ${bannerBorder};border-radius:10px;margin-bottom:20px;">
      <tr>
        <td style="padding:14px 18px;">
          <div style="font-size:15px;font-weight:700;color:${bannerColor};">
            Remote Work Request ${escapeHtml(statusLabel)}
          </div>
          <div style="margin-top:3px;font-size:13px;color:${bannerColor};opacity:0.9;">
            Your remote work request has been <strong>${escapeHtml(statusLabel.toLowerCase())}</strong>.
          </div>
        </td>
      </tr>
    </table>

    <!-- Request Details Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px;overflow:hidden;">
      <tr>
        <td width="65%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Date Range</div>
          <div style="margin-top:4px;font-size:14px;font-weight:600;color:#18181b;">${escapeHtml(dateRange)}</div>
        </td>
        <td width="35%" valign="top" style="padding:12px 16px;border-bottom:1px solid #f4f4f5;border-left:1px solid #f4f4f5;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;">Duration</div>
          <div style="margin-top:4px;font-size:14px;font-weight:700;color:#18181b;">${escapeHtml(daysText)}</div>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:14px 16px;">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;margin-bottom:6px;">Reason</div>
          ${buildReasonBlockHtml(cleanReason)}
        </td>
      </tr>
    </table>

    ${rejectionBlock}
  `;

  return wrapperHtml({
    pageTitle: `Remote Work Request ${statusLabel}`,
    headerSubtitle: "Remote Work Update",
    headerBadge: {
      text: statusLabel,
      bg: isApproved ? "#14532d" : "#7f1d1d",
      color: isApproved ? "#bbf7d0" : "#fecaca",
    },
    bodyHtml: body,
  });
}
