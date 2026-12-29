import { apiGet, apiPost, apiPatch, apiDelete } from "./client";

export const platformApi = {
  listTenants: () => apiGet<{ tenants: any[] }>("/api-platform/tenants"),

  provisionTenant: (payload: {
    tenant_name: string;
    tenant_slug: string;
    admin_full_name: string;
    admin_email: string;
    admin_password: string;
    primary_color: string;
    secondary_color: string;
    logo_url?: string | null;
  }) =>
    apiPost<{ tenantId: string; adminUserId: string }>(
      "/api-platform/tenants/provision",
      payload
    ),

  setTenantStatus: (
    tenantId: string,
    status: "active" | "suspended" | "trial" | "archived"
  ) => apiPatch<{ updated: boolean }>(`/api-platform/tenants/${tenantId}/status`, { status }),

  setTenantFeatureMode: (tenantId: string, featureMode: "all" | "attendance_only") =>
    apiPatch<{ updated: boolean }>(`/api-platform/tenants/${tenantId}/feature-mode`, {
      feature_mode: featureMode,
    }),

  setTenantArabicEnabled: (tenantId: string, enabled: boolean) =>
    apiPatch<{ updated: boolean }>(`/api-platform/tenants/${tenantId}/arabic`, { enabled }),

  setTenantFrenchEnabled: (tenantId: string, enabled: boolean) =>
    apiPatch<{ updated: boolean }>(`/api-platform/tenants/${tenantId}/french`, { enabled }),

  getTenantAuditLogs: (tenantId: string) =>
    apiGet<{ logs: any[] }>(`/api-platform/tenants/${tenantId}/audit-logs`),

  listPlatformAdmins: () => apiGet<{ admins: any[] }>("/api-platform/admins"),

  assignPlatformRole: (
    targetUser: string,
    role: "Master_SSA" | "Provisioning_SSA" | "Support_SSA"
  ) =>
    apiPost<{ assigned: boolean; user_id: string; role: string }>(
      "/api-platform/admins/assign",
      { target_user: targetUser, role }
    ),

  revokePlatformRole: (userId: string) =>
    apiDelete<{ revoked: boolean }>(`/api-platform/admins/${userId}`),

  bootstrapMasterSsa: () =>
    apiPost<{ bootstrapped: boolean }>("/api-platform/bootstrap-master", {}),
};
