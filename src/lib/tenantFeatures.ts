import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Tenant IDs restricted to Attendance-Only mode.
 *
 * NOTE: This is the ONLY place where hardcoded tenant IDs live.
 * When migrating to a toggle-based approach later, replace
 * `isAttendanceOnlyTenant` below with the tenant's toggle value —
 * no pages, routes, or components need to change.
 */
export const ATTENDANCE_ONLY_TENANT_IDS: ReadonlySet<string> = new Set([
  "e6b5589e-bd3b-46fc-9e44-57d5d1cb8a68",
  "342285be-cd7d-4aef-97a8-58ff5ec0bb8f",
  // Temporary test tenant ID — remove after testing is complete
  "083d8cc5-b7ef-4409-afb9-7ee57819c74a",
]);

export interface TenantFeatures {
  /** True when the current tenant is in Attendance-Only mode */
  isAttendanceOnly: boolean;
  /** Feature capability flags consumed by sidebar, routes, and pages */
  logs: boolean;
  leave: boolean;
  projects: boolean;
  clients: boolean;
  analytics: boolean;
  announcements: boolean;
  notifications: boolean;
  workflow: boolean;
  audit: boolean;
  /** When true, Reports page & modals only expose attendance reports */
  attendanceReportsOnly: boolean;
}

export type TenantFeatureKey = Exclude<
  keyof TenantFeatures,
  "isAttendanceOnly" | "attendanceReportsOnly"
>;

export function isAttendanceOnlyTenant(
  tenantId: string | null | undefined
): boolean {
  if (!tenantId) return false;
  return ATTENDANCE_ONLY_TENANT_IDS.has(tenantId.toLowerCase());
}

export function getTenantFeatures(
  tenantId: string | null | undefined,
  isSSA = false
): TenantFeatures {
  const isAttendanceOnly = !isSSA && isAttendanceOnlyTenant(tenantId);
  const full = !isAttendanceOnly;

  return {
    isAttendanceOnly,
    logs: full,
    leave: full,
    projects: full,
    clients: full,
    analytics: full,
    announcements: full,
    notifications: full,
    workflow: full,
    audit: full,
    attendanceReportsOnly: isAttendanceOnly,
  };
}

export function useTenantFeatures(): TenantFeatures {
  const { tenant, profile, isSSA } = useAuth();
  const tenantId = tenant?.id ?? profile?.tenant_id ?? null;

  return useMemo(
    () => getTenantFeatures(tenantId, isSSA),
    [tenantId, isSSA]
  );
}
