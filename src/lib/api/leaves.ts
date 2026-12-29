import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "./client";

export interface MyLeaveOverviewResponse {
  requests: any[];
  wfhRequests: any[];
  annualEntitlement: number;
  approvedInYear: Array<{ days_count: number; hours: number | null }>;
}

export interface AdminLeaveOverviewResponse {
  requests: any[];
  wfhRequests: any[];
  leaveTypes: any[];
  allEmployees: Array<{ id: string; full_name: string }>;
  approvedInYear: Array<{ user_id: string; days_count: number; hours: number | null }>;
}

export interface EmployeeBalancesResponse {
  balances: any[];
  leaveTypes: any[];
  employeeName: string;
  usedDaysByType: Record<string, number>;
  usedHalfDayHours: number;
}

export const leavesApi = {
  // Employee self-service
  getMyOverview: (yearStart: string, yearEnd: string) =>
    apiGet<MyLeaveOverviewResponse>("/api-leaves/me/overview", { yearStart, yearEnd }),

  checkMyOverlap: (minDate: string, maxDate: string) =>
    apiGet<{ existingLeaves: any[]; serverNow: string }>("/api-leaves/me/overlap-check", {
      minDate,
      maxDate,
    }),

  createLeaveRequest: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-leaves/requests", payload),

  createWfhRequest: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-leaves/wfh", payload),

  // Shared actions
  reviewLeaveRequest: (
    requestId: string,
    payload: {
      action: "approve" | "reject";
      admin_comment?: string | null;
      translations?: any;
      app_url?: string;
    }
  ) => apiPost<{ result: any }>(`/api-leaves/requests/${requestId}/review`, payload),

  deleteLeaveRequest: (requestId: string) =>
    apiDelete<{ result: { deleted: boolean; id: string; action: string } }>(
      `/api-leaves/requests/${requestId}`
    ),

  // Capacity
  getCapacityFullDates: (kind: "leave" | "remote", from: string, to: string, userId?: string) =>
    apiGet<{ dates: string[] }>("/api-leaves/capacity/full-dates", {
      kind,
      from,
      to,
      userId: userId || undefined,
    }),

  getCapacitySettings: () =>
    apiGet<{ settings: Record<string, string> }>("/api-leaves/capacity/settings"),

  updateCapacitySettings: (rules: Record<string, { enabled: boolean; max: string }>) =>
    apiPut<{ saved: boolean }>("/api-leaves/capacity/settings", { rules }),

  // Admin
  getAdminOverview: (yearStart: string, yearEnd: string) =>
    apiGet<AdminLeaveOverviewResponse>("/api-leaves/admin/overview", { yearStart, yearEnd }),

  updateEntitlement: (annualLeaveEntitlement: string) =>
    apiPut<{ saved: boolean }>("/api-leaves/admin/entitlement", {
      annual_leave_entitlement: annualLeaveEntitlement,
    }),

  bulkEnableRemote: (from: string, to: string) =>
    apiPost<{ enabled: boolean }>("/api-leaves/admin/bulk-remote/enable", { from, to }),

  bulkDisableRemote: () =>
    apiPost<{ disabled: boolean }>("/api-leaves/admin/bulk-remote/disable", {}),

  reviewWfhRequest: (
    id: string,
    payload: { action: "approve" | "reject"; user_id: string; reviewer_name?: string; app_url?: string }
  ) => apiPost<{ status: string }>(`/api-leaves/admin/wfh/${id}/review`, payload),

  deleteWfhRequest: (id: string) =>
    apiDelete<{ deleted: boolean }>(`/api-leaves/admin/wfh/${id}`),

  bulkDeleteWfhRequests: (ids: string[]) =>
    apiPost<{ deletedCount: number }>("/api-leaves/admin/wfh/bulk-delete", { ids }),

  getUserSchedule: (userId: string) =>
    apiGet<{ schedule: { working_days: number | null; working_days_of_week: number[] | null } }>(
      `/api-leaves/admin/user-schedule/${userId}`
    ),

  createOnBehalf: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-leaves/admin/create-on-behalf", payload),

  getLateCounts: (from: string, to: string) =>
    apiGet<{ counts: Record<string, number> }>("/api-leaves/admin/late-counts", { from, to }),

  // Holidays
  listHolidays: () => apiGet<{ holidays: any[] }>("/api-leaves/holidays"),

  createHoliday: (payload: { date: string; name: string; translations?: any }) =>
    apiPost<{ holiday: any }>("/api-leaves/holidays", payload),

  deleteHoliday: (id: string) => apiDelete<{ deleted: boolean }>(`/api-leaves/holidays/${id}`),

  // Employee Leave Balances
  getEmployeeBalances: (employeeId: string, year: number, yearStart: string, yearEnd: string) =>
    apiGet<EmployeeBalancesResponse>(`/api-leaves/balances/${employeeId}`, {
      year,
      yearStart,
      yearEnd,
    }),

  addEmployeeBalance: (payload: {
    user_id: string;
    leave_type_id: string;
    year: number;
    total_days: number;
  }) => apiPost<{ created: boolean }>("/api-leaves/balances", payload),

  updateEmployeeBalance: (id: string, totalDays: number) =>
    apiPatch<{ id: string }>(`/api-leaves/balances/${id}`, { total_days: totalDays }),

  deleteEmployeeBalance: (id: string, meta?: { employee_name?: string; leave_type?: string }) =>
    apiDelete<{ deleted: boolean }>(`/api-leaves/balances/${id}`, meta),
};
