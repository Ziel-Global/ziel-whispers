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

export interface WorkingPolicyDto {
  id: string;
  tenant_id: string;
  name: string;
  scope_type: "org" | "group" | "employee";
  is_default: boolean;
  iana_timezone: string;
  planned_duration_seconds: number;
  max_continuous_seconds: number;
  allow_declared_end: boolean;
  extension_increments_minutes: number[];
  reminder_before_end_minutes: number[];
  pending_reminder_minutes: number[];
  log_grace_minutes: number;
  auto_submit_valid_drafts: boolean;
  approval_enabled: boolean;
  manual_logs_enabled: boolean;
  breaks_enabled: boolean;
  reference_shift_start: string | null;
  reference_shift_end: string | null;
  review_reminder_business_days: number;
  review_escalation_business_days: number;
  version: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WorkingPolicyAssignmentDto {
  id: string;
  policy_id: string;
  target_type: "group" | "employee";
  target_department: string | null;
  target_user_id: string | null;
  created_at: string;
  users?: {
    id: string;
    full_name: string;
    department: string | null;
  } | null;
}

export interface ResolvedPolicyResponse {
  ok: boolean;
  conflict: boolean;
  source?: "employee_override" | "group" | "org_default";
  policy?: WorkingPolicyDto;
  error_code?: string;
  message?: string;
  conflicting_policies?: Array<{ id: string; name: string; version: number }>;
}

export interface PolicyPreviewResponse {
  policy_id: string;
  policy_version: number;
  iana_timezone: string;
  sample_clock_in_utc: string;
  initial_expected_end_utc: string;
  max_end_utc: string;
  local_clock_in: string;
  local_expected_end: string;
  local_max_end: string;
  log_grace_minutes: number;
  reference_shift_start: string | null;
  reference_shift_end: string | null;
}

export interface WorkLogCategoryDto {
  id: string;
  tenant_id: string;
  code: string;
  label: string;
  translations?: TranslationsMap | null;
  is_active: boolean;
  retired_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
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
  resolvedPolicy?: ResolvedPolicyResponse | null;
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
    command?: string | null;
    idempotency_key?: string | null;
    before_state?: any;
    after_state?: any;
    reason?: string | null;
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

  // Working Policies (v1.4 Module A1)
  listWorkingPolicies: () =>
    apiGet<{
      policies: WorkingPolicyDto[];
      assignments: WorkingPolicyAssignmentDto[];
      conflictingDepartments: string[];
    }>("/api-settings/policies"),

  resolveMyPolicy: () =>
    apiGet<{ resolved: ResolvedPolicyResponse | null }>("/api-settings/policies/resolve/me"),

  resolveEmployeePolicy: (userId: string) =>
    apiGet<{ resolved: ResolvedPolicyResponse | null }>(
      `/api-settings/policies/resolve/${encodeURIComponent(userId)}`
    ),

  createWorkingPolicy: (payload: Partial<WorkingPolicyDto>) =>
    apiPost<{ policy: WorkingPolicyDto }>("/api-settings/policies", payload),

  updateWorkingPolicy: (id: string, payload: Partial<WorkingPolicyDto>) =>
    apiPut<{ policy: WorkingPolicyDto }>(`/api-settings/policies/${encodeURIComponent(id)}`, payload),

  assignWorkingPolicy: (payload: {
    policy_id?: string | null;
    target_type: "group" | "employee";
    target_department?: string | null;
    target_user_id?: string | null;
    remove?: boolean;
  }) => apiPost<{ result: any }>("/api-settings/policies/assign", payload),

  previewPolicyEffectiveEnd: (payload: {
    policy_id: string;
    sample_clock_in: string;
    declared_end_at?: string | null;
  }) => apiPost<{ preview: PolicyPreviewResponse }>("/api-settings/policies/preview", payload),

  // Work Log Categories (v1.4 Module A1)
  listWorkLogCategories: (includeRetired = false) =>
    apiGet<{ categories: WorkLogCategoryDto[] }>("/api-settings/categories", {
      includeRetired: includeRetired ? "true" : undefined,
    }),

  createWorkLogCategory: (payload: {
    code: string;
    label: string;
    sort_order?: number;
    translations?: TranslationsMap | null;
  }) => apiPost<{ category: WorkLogCategoryDto }>("/api-settings/categories", payload),

  updateWorkLogCategory: (
    id: string,
    payload: { label: string; sort_order?: number; translations?: TranslationsMap | null }
  ) => apiPatch<{ category: WorkLogCategoryDto }>(`/api-settings/categories/${encodeURIComponent(id)}`, payload),

  retireWorkLogCategory: (id: string) =>
    apiPost<{ category: WorkLogCategoryDto }>(`/api-settings/categories/${encodeURIComponent(id)}/retire`, {}),

  restoreWorkLogCategory: (id: string) =>
    apiPost<{ category: WorkLogCategoryDto }>(`/api-settings/categories/${encodeURIComponent(id)}/restore`, {}),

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
