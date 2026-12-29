import { apiGet, apiPost, apiPatch, apiDelete } from "./client";

export const employeesApi = {
  // Directory & Lists
  getDirectory: () =>
    apiGet<{
      employees: any[];
      platformAdminIds: string[];
      clientsOf: Record<string, any[]>;
    }>("/api-employees/directory"),

  getClientAssignableProjects: () =>
    apiGet<{ projects: Array<{ id: string; name: string }> }>(
      "/api-employees/client-assignable-projects"
    ),

  getLogEligibleEmployees: () =>
    apiGet<{ employees: any[] }>("/api-employees/log-eligible"),

  // Self-service Profile
  getMe: () => apiGet<{ employee: any }>("/api-employees/me"),

  updateMe: (payload: { phone?: string | null; avatar_url?: string }) =>
    apiPatch<{ updated: boolean }>("/api-employees/me", payload),

  changeMyPassword: (currentPassword: string, newPassword: string) =>
    apiPost<{ updated: boolean }>("/api-employees/me/change-password", {
      current_password: currentPassword,
      new_password: newPassword,
    }),

  // Invite & Admin User Management
  invite: (payload: Record<string, any>) =>
    apiPost<{ user_id: string; email: string }>("/api-employees/invite", payload),

  setStatus: (id: string, action: "deactivate" | "reactivate") =>
    apiPost<{ updated: boolean; status: string }>(`/api-employees/${id}/status`, { action }),

  setOversight: (id: string, enabled: boolean) =>
    apiPost<{ updated: boolean; is_oversight: boolean }>(`/api-employees/${id}/oversight`, {
      enabled,
    }),

  updateEmail: (id: string, newEmail: string) =>
    apiPost<{ updated: boolean; email: string }>(`/api-employees/${id}/email`, {
      new_email: newEmail,
    }),

  setPassword: (id: string, newPassword: string) =>
    apiPost<{ updated: boolean }>(`/api-employees/${id}/password`, {
      new_password: newPassword,
    }),

  deleteUser: (id: string) => apiDelete<{ deleted: boolean }>(`/api-employees/${id}`),

  // Employee Detail & Profile Tabs
  getById: (id: string) =>
    apiGet<{ employee: any; clientProjectIds: string[] }>(`/api-employees/${id}`),

  update: (id: string, payload: Record<string, any>) =>
    apiPatch<{ id: string }>(`/api-employees/${id}`, payload),

  updateLogEditDays: (id: string, logEditDays: number | null) =>
    apiPatch<{ updated: boolean }>(`/api-employees/${id}/log-edit-days`, {
      log_edit_days: logEditDays,
    }),

  updateAccessControls: (
    id: string,
    payload: {
      remote_access: boolean;
      remote_access_from?: string | null;
      remote_access_to?: string | null;
      restrict_logs?: boolean;
      task_timer_enabled?: boolean;
      is_on_leave: boolean;
      is_on_leave_from?: string | null;
      is_on_leave_to?: string | null;
    }
  ) => apiPatch<{ updated: boolean }>(`/api-employees/${id}/access-controls`, payload),

  getWorkLogs: (
    id: string,
    filters?: { date?: string; projectId?: string; activity?: string }
  ) =>
    apiGet<{ logs: any[] }>(`/api-employees/${id}/work-logs`, {
      date: filters?.date || undefined,
      projectId: filters?.projectId || undefined,
      activity: filters?.activity || undefined,
    }),

  deleteWorkLog: (logId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-employees/work-logs/${logId}`),

  bulkDeleteWorkLogs: (ids: string[]) =>
    apiPost<{ deletedCount: number }>("/api-employees/work-logs/bulk-delete", { ids }),

  getProjects: (id: string) => apiGet<{ projects: any[] }>(`/api-employees/${id}/projects`),

  getMonthlySummary: (id: string, monthStart: string, monthEnd: string) =>
    apiGet<{
      monthlyLogs: any[];
      monthlyLeaves: any[];
      monthlyAttendance: any[];
    }>(`/api-employees/${id}/monthly-summary`, { monthStart, monthEnd }),

  getTodayLeave: (id: string, today: string) =>
    apiGet<{ leaves: any[] }>(`/api-employees/${id}/today-leave`, { today }),

  getProfileCards: (id: string, monthStart: string) =>
    apiGet<{ att: any[]; logs: any[]; last: any | null }>(`/api-employees/${id}/profile-cards`, {
      monthStart,
    }),
};
