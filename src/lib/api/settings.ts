import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "./client";
import type { TranslationsMap } from "@/lib/localizedContent";

export interface DepartmentDto {
  id: string;
  name: string;
  tenant_id: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  translations?: TranslationsMap | null;
}

export interface WorkContextResponse {
  globalSettings: Record<string, string>;
  userShift: {
    shift_start: string | null;
    shift_end: string | null;
    has_custom_shift: boolean | null;
    working_days: number | null;
    working_days_of_week: number[] | null;
  } | null;
}

export interface BrandingPayload {
  app_name: string;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string;
  secondary_color: string;
}

export interface AuditLogsResponse {
  logs: Array<{
    id: string;
    actor_id: string | null;
    action: string;
    target_entity: string;
    target_id: string | null;
    metadata: any;
    created_at: string;
    tenant_id?: string | null;
    users?: {
      full_name: string;
      avatar_url: string | null;
      designation: string | null;
      department: string | null;
      role: string | null;
    } | null;
  }>;
  userNamesMap: Record<string, string>;
  tenants: Array<{ id: string; name: string; slug: string }>;
}

export const settingsApi = {
  getSystemSettings: (keys?: string[]) =>
    apiGet<{ settings: Record<string, string> }>("/api-settings/system", {
      keys: keys?.length ? keys.join(",") : undefined,
    }),

  updateSystemSettings: (settings: Record<string, string>) =>
    apiPut<{ updated_keys: string[] }>("/api-settings/system", { settings }),

  getWorkContext: () => apiGet<WorkContextResponse>("/api-settings/work-context"),

  getBranding: () =>
    apiGet<{ branding: BrandingPayload | null }>("/api-settings/branding"),

  updateBranding: (payload: BrandingPayload) =>
    apiPut<{ saved: boolean }>("/api-settings/branding", payload),

  listDepartments: (opts?: { includeUserCounts?: boolean; includeLegacyNames?: boolean }) =>
    apiGet<{
      departments: DepartmentDto[];
      userCounts?: Record<string, number>;
      legacyDepartments?: string[];
    }>("/api-settings/departments", {
      includeUserCounts: opts?.includeUserCounts ? "true" : undefined,
      includeLegacyNames: opts?.includeLegacyNames ? "true" : undefined,
    }),

  createDepartment: (payload: { name: string; translations?: TranslationsMap | null }) =>
    apiPost<{ department: DepartmentDto }>("/api-settings/departments", payload),

  updateDepartment: (
    id: string,
    payload: { name?: string; rename_name?: boolean; translations?: TranslationsMap | null }
  ) => apiPatch<{ updated_users_count: number }>(`/api-settings/departments/${id}`, payload),

  deleteDepartment: (id: string) =>
    apiDelete<{ deleted: boolean }>(`/api-settings/departments/${id}`),

  getAuditLogs: (opts?: { tenantId?: string; limit?: number }) =>
    apiGet<AuditLogsResponse>("/api-settings/audit-logs", {
      tenantId: opts?.tenantId,
      limit: opts?.limit,
    }),
};
