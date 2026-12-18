import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { TenantFeatureMode } from "@/lib/tenantTheme";

export interface TenantFeatures {
  /** Active feature mode stored on the tenant record (`all` | `attendance_only`) */
  featureMode: TenantFeatureMode;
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
  /** When true, tenant portals expose the English / Arabic (RTL) switcher */
  arabicEnabled: boolean;
}

export type TenantFeatureKey = Exclude<
  keyof TenantFeatures,
  "featureMode" | "isAttendanceOnly" | "attendanceReportsOnly" | "arabicEnabled"
>;

export function getTenantFeatures(
  featureMode: TenantFeatureMode | string | null | undefined,
  isSSA = false,
  arabicEnabled = false
): TenantFeatures {
  const normalizedMode: TenantFeatureMode =
    !isSSA && featureMode === "attendance_only" ? "attendance_only" : "all";
  const isAttendanceOnly = normalizedMode === "attendance_only";
  const full = !isAttendanceOnly;

  return {
    featureMode: normalizedMode,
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
    arabicEnabled: !isSSA && Boolean(arabicEnabled),
  };
}

export function useTenantFeatures(): TenantFeatures {
  const { tenant, isSSA } = useAuth();
  const featureMode = tenant?.feature_mode ?? "all";
  const arabicEnabled = Boolean(tenant?.arabic_enabled);

  return useMemo(
    () => getTenantFeatures(featureMode, isSSA, arabicEnabled),
    [featureMode, isSSA, arabicEnabled]
  );
}
