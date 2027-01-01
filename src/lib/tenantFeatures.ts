import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { TenantFeatureMode } from "@/lib/tenantTheme";

const AI_ENABLED_STORAGE_PREFIX = "ziel_ai_enabled_tenant:";
const AI_ENABLED_CHANGE_EVENT = "ziel:ai-enabled-change";

export function getTenantAiEnabledOverride(tenantId: string | null | undefined): boolean | null {
  if (!tenantId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${AI_ENABLED_STORAGE_PREFIX}${tenantId}`);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setTenantAiEnabledOverride(tenantId: string, enabled: boolean): void {
  if (!tenantId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${AI_ENABLED_STORAGE_PREFIX}${tenantId}`, String(enabled));
    window.dispatchEvent(
      new CustomEvent(AI_ENABLED_CHANGE_EVENT, { detail: { tenantId, enabled } })
    );
  } catch {
    // ignore storage errors
  }
}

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
  /** When true, tenant portals expose the French language option */
  frenchEnabled: boolean;
  /** When true, tenant portals expose the Ziel AI Command Centre launcher & workspace */
  aiEnabled: boolean;
}

export type TenantFeatureKey = Exclude<
  keyof TenantFeatures,
  "featureMode" | "isAttendanceOnly" | "attendanceReportsOnly" | "arabicEnabled" | "frenchEnabled" | "aiEnabled"
>;

export function getTenantFeatures(
  featureMode: TenantFeatureMode | string | null | undefined,
  isSSA = false,
  arabicEnabled = false,
  frenchEnabled = false,
  aiEnabled = true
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
    frenchEnabled: !isSSA && Boolean(frenchEnabled),
    aiEnabled: !isSSA && aiEnabled !== false,
  };
}

export function useTenantFeatures(): TenantFeatures {
  const { tenant, isSSA } = useAuth();
  const tenantId = tenant?.id ?? null;
  const featureMode = tenant?.feature_mode ?? "all";
  const arabicEnabled = Boolean(tenant?.arabic_enabled);
  const frenchEnabled = Boolean(tenant?.french_enabled);

  const [aiOverride, setAiOverride] = useState<boolean | null>(() =>
    getTenantAiEnabledOverride(tenantId)
  );

  useEffect(() => {
    setAiOverride(getTenantAiEnabledOverride(tenantId));
    if (!tenantId || typeof window === "undefined") return;

    const sync = () => setAiOverride(getTenantAiEnabledOverride(tenantId));
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<{ tenantId?: string }>).detail;
      if (!detail?.tenantId || detail.tenantId === tenantId) sync();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === `${AI_ENABLED_STORAGE_PREFIX}${tenantId}`) sync();
    };

    window.addEventListener(AI_ENABLED_CHANGE_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(AI_ENABLED_CHANGE_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, [tenantId]);

  const aiEnabled = aiOverride !== null ? aiOverride : tenant?.ai_enabled !== false;

  return useMemo(
    () => getTenantFeatures(featureMode, isSSA, arabicEnabled, frenchEnabled, aiEnabled),
    [featureMode, isSSA, arabicEnabled, frenchEnabled, aiEnabled]
  );
}
