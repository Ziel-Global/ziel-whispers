import { apiGet, apiPost, apiPatch, apiPut, apiDelete } from "./client";
import type { TaskTimerSession } from "@/lib/taskTimer";

export interface MyTimersResponse {
  sessions: TaskTimerSession[];
  collaboratorTaskIds: string[];
  isClockedIn: boolean;
  priorLoggedSecondsByTask?: Record<string, number>;
  taskLoggedHoursByTask?: Record<string, number>;
}

export interface MyLogsResponse {
  logs: any[];
  totalCount: number;
  projects?: any[];
}

export interface LogSubmitContextResponse {
  drafts: any[];
  perEmployeeLogEditDays: number | null;
  approvedLeaves: any[];
  logsTotals: Record<string, number>;
  projects: any[];
}

export interface LogSubmitProjectContextResponse {
  workflowStatuses: any[] | null;
  transitions: any[];
  userProjectRoleId: string | null;
  availableTasks: any[];
}

export type AdminLogView = "submitted" | "draft" | "voided" | "reconciled";

export interface AdminLogsDayResponse {
  logs: any[];
  employees: any[];
  projects: any[];
  attendanceRecords: any[];
  standupRecords: any[];
  dayLeaves: any[];
}

export interface TeamActivityResponse {
  users: any[];
  projects: any[];
  tasks: any[];
  logs: any[];
  timers: any[];
  attendance: any[];
  openBreaks?: any[];
  obligations?: any[];
}

export const logsApi = {
  // Task Timers
  getMyTimers: () => apiGet<MyTimersResponse>("/api-logs/timers/mine"),

  getPendingTimer: (sessionId?: string | null) =>
    apiGet<{ session: TaskTimerSession | null }>("/api-logs/timers/pending", {
      sessionId: sessionId || undefined,
    }),

  startTimer: (taskId: string, key?: string) =>
    apiPost<{ session: TaskTimerSession }>("/api-logs/timers/start", { task_id: taskId }, { idempotencyKey: key }),

  pauseTimer: (sessionId: string, key?: string) =>
    apiPost<{ session: TaskTimerSession }>(`/api-logs/timers/${sessionId}/pause`, {}, { idempotencyKey: key }),

  resumeTimer: (sessionId: string, key?: string) =>
    apiPost<{ session: TaskTimerSession }>(`/api-logs/timers/${sessionId}/resume`, {}, { idempotencyKey: key }),

  completeTimer: (sessionId: string, key?: string) =>
    apiPost<{ session: TaskTimerSession }>(`/api-logs/timers/${sessionId}/complete`, {}, { idempotencyKey: key }),

  finishPausedTimer: (taskId: string, key?: string) =>
    apiPost<{ finished: boolean }>("/api-logs/timers/finish-paused", { task_id: taskId }, { idempotencyKey: key }),

  quickLog: (sessionId: string, payload: { category: string; description: string }, key?: string) =>
    apiPost<{ id: string; exact_seconds: number }>(`/api-logs/timers/${sessionId}/quick-log`, payload, {
      idempotencyKey: key,
    }),

  getCategories: () =>
    apiGet<{ categories: Array<{ code: string; label: string; translations: any }> }>("/api-logs/categories"),

  markTimerLogged: (sessionId: string, dailyLogId: string, loggedHours: number) =>
    apiPost<{ session: TaskTimerSession }>(`/api-logs/timers/${sessionId}/mark-logged`, {
      daily_log_id: dailyLogId,
      logged_hours: loggedHours,
    }),

  // My Logs & Missing Check
  listMyLogs: (opts: {
    date?: string;
    projectId?: string;
    page?: number;
    pageSize?: number;
    includeProjects?: boolean;
  }) =>
    apiGet<MyLogsResponse>("/api-logs/mine", {
      date: opts.date || undefined,
      projectId: opts.projectId || undefined,
      page: opts.page,
      pageSize: opts.pageSize,
      includeProjects: opts.includeProjects ? "true" : undefined,
    }),

  checkMissingLogs: (targetDate: string) =>
    apiGet<{ leaves: any[]; totalLogged: number }>("/api-logs/missing-check", { targetDate }),

  // Log Submit
  getSubmitContext: (minDate: string, today: string) =>
    apiGet<LogSubmitContextResponse>("/api-logs/submit-context", { minDate, today }),

  getSubmittedDateLogs: (date: string) =>
    apiGet<{ logs: any[] }>("/api-logs/submit-date", { date }),

  getSubmitProjectContext: (projectId: string, editingTaskId?: string | null) =>
    apiGet<LogSubmitProjectContextResponse>("/api-logs/submit-project-context", {
      projectId,
      editingTaskId: editingTaskId || undefined,
    }),

  getDeclaredMoves: (taskIds: string[], targetByTask: Record<string, string>) =>
    apiPost<{ moves: any[] }>("/api-logs/declared-moves", {
      task_ids: taskIds,
      target_by_task: targetByTask,
    }),

  createDraft: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-logs/drafts", payload),

  updateDraft: (id: string, payload: Record<string, unknown>) =>
    apiPatch<{ id: string }>(`/api-logs/drafts/${id}`, payload),

  deleteDraft: (id: string) => apiDelete<{ deleted: boolean }>(`/api-logs/drafts/${id}`),

  bulkDeleteDrafts: (ids: string[]) =>
    apiPost<{ deletedCount: number }>("/api-logs/drafts/bulk-delete", { ids }),

  submitDrafts: (
    payload: {
      items: Array<{ id: string; is_late: boolean; is_overtime: boolean }>;
      clock_out: boolean;
    },
    key?: string
  ) =>
    apiPost<{ submittedCount: number; clockedOut: boolean; outcomeErrors: string[] }>(
      "/api-logs/submit",
      payload,
      { idempotencyKey: key }
    ),

  // Logs Admin
  getAdminDay: (date: string, view?: AdminLogView) =>
    apiGet<AdminLogsDayResponse>("/api-logs/admin/day", { date, view }),

  getAdminLogHistory: (id: string) =>
    apiGet<{ history: any[] }>(`/api-logs/admin/${id}/history`),

  reviewAdminLog: (id: string, approve: boolean, reason?: string) =>
    apiPost<unknown>(`/api-logs/admin/${id}/approval`, { approve, reason }),

  getAdminUserProjects: (userId: string) =>
    apiGet<{ projects: any[] }>(`/api-logs/admin/user-projects/${userId}`),

  createAdminLog: (payload: Record<string, unknown>) =>
    apiPost<{ created: boolean; outcomeError: string | null }>("/api-logs/admin", payload),

  updateAdminLog: (id: string, payload: Record<string, unknown>) =>
    apiPatch<{ id: string }>(`/api-logs/admin/${id}`, payload),

  deleteAdminLog: (id: string, reason: string) =>
    apiDelete<{ deleted: boolean }>(`/api-logs/admin/${id}`, { reason }),

  bulkDeleteAdminLogs: (ids: string[], reason: string) =>
    apiPost<{ deletedCount: number }>("/api-logs/admin/bulk-delete", { ids, reason }),

  saveLogRules: (settings: Record<string, string>) =>
    apiPut<{ saved: boolean }>("/api-logs/admin/rules", { settings }),

  // Team Activity
  getTeamActivity: (today: string) =>
    apiGet<TeamActivityResponse>("/api-logs/team-activity", { today }),
};
