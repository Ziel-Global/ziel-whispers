import { supabase } from "@/integrations/supabase/client";
import { formatDate } from "@/lib/formatters";

/**
 * Daily capacity limits (max employees on leave / on remote per day).
 * Settings live in system_settings; counting + enforcement live in the DB
 * (get_capacity_full_dates RPC + triggers), so every create/approve path is covered.
 */
export type CapacityKind = "leave" | "remote";

export const CAPACITY_SETTING_KEYS = {
  leave: { enabled: "leave_capacity_enabled", max: "leave_capacity_max" },
  remote: { enabled: "remote_capacity_enabled", max: "remote_capacity_max" },
} as const;

/**
 * Dates in [from, to] where the limit is already reached for `userId`'s working days
 * (their own requests are not counted). Defaults to the signed-in user.
 * Returns [] when the limit is off or the DB function is not installed yet,
 * so the portal behaves exactly as it does today.
 */
export async function fetchCapacityFullDates(
  kind: CapacityKind,
  from: string,
  to: string,
  userId?: string
): Promise<string[]> {
  const { data, error } = await (supabase.rpc as any)("get_capacity_full_dates", {
    p_kind: kind,
    p_from: from,
    p_to: to,
    p_user_id: userId ?? null,
  });
  if (error) return []; // ponytail: missing RPC = feature off; the DB trigger is the real guard
  return ((data || []) as string[]).map((d) => String(d).slice(0, 10));
}

export const fullDatesInRange = (fullDates: string[], start: string, end: string) =>
  fullDates.filter((d) => d >= start && d <= end);

export const formatFullDates = (dates: string[]) =>
  dates.map((d) => formatDate(new Date(d + "T00:00:00"), "d MMM yyyy")).join(", ");
