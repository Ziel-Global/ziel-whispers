import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "./client";

export interface ProjectsOverviewResponse {
  projects: any[];
  clients: any[];
  templates: any[];
  myMemberships: any[];
  projectStats: {
    teamSize: Record<string, number>;
    totalHours: Record<string, number>;
  };
  taskProgress: Record<string, number>;
}

export const projectsApi = {
  getOverview: () => apiGet<ProjectsOverviewResponse>("/api-projects/overview"),

  getCreateOptions: () =>
    apiGet<{ clients: any[]; templates: any[] }>("/api-projects/create-options"),

  resolveSlug: (slug: string) =>
    apiGet<{ project: { id: string; name: string } | null }>(
      `/api-projects/resolve-slug/${encodeURIComponent(slug)}`
    ),

  create: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-projects", payload),

  update: (id: string, payload: Record<string, unknown>) =>
    apiPatch<{ id: string }>(`/api-projects/${id}`, payload),

  delete: (id: string) => apiDelete<{ deleted: boolean }>(`/api-projects/${id}`),

  // Phases & Sprints
  getPhaseDetail: (phaseId: string) =>
    apiGet<{ phase: any | null; sprints: any[] }>(`/api-projects/phases/${phaseId}`),

  updatePhase: (phaseId: string, payload: { title: string; due_date?: string | null; translations?: any }) =>
    apiPatch<{ id: string }>(`/api-projects/phases/${phaseId}`, payload),

  deletePhase: (phaseId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-projects/phases/${phaseId}`),

  createSprint: (
    projectId: string,
    payload: {
      phase_id?: string | null;
      name: string;
      start_date: string;
      end_date: string;
      status?: string;
      translations?: any;
    }
  ) => apiPost<{ id: string }>(`/api-projects/${projectId}/sprints`, payload),

  deleteSprint: (sprintId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-projects/sprints/${sprintId}`),

  bulkDeleteSprints: (ids: string[]) =>
    apiPost<{ deletedCount: number }>("/api-projects/sprints/bulk-delete", { ids }),

  // Members, Roles & KV Settings
  addMembers: (
    projectId: string,
    members: Array<{ user_id: string; role_name?: string; allocation_percentage?: number }>
  ) => apiPost<{ addedCount: number }>(`/api-projects/${projectId}/members`, { members }),

  removeMember: (projectId: string, memberId: string, userId?: string) =>
    apiDelete<{ removed: boolean }>(
      `/api-projects/${projectId}/members/${memberId}${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`
    ),

  listRoles: (projectId: string) =>
    apiGet<{ roles: any[] }>(`/api-projects/${projectId}/roles`),

  updateRolePermissions: (roleId: string, permissions: Record<string, any>) =>
    apiPatch<{ updated: boolean }>(`/api-projects/roles/${roleId}/permissions`, { permissions }),

  checkPermission: (projectId: string, key: string, userId?: string) =>
    apiGet<{ allowed: boolean }>(`/api-projects/${projectId}/permission-check`, {
      key,
      userId: userId || undefined,
    }),

  getSettingKv: (projectId: string | null, key: string) =>
    apiGet<{ found: boolean; value: any }>("/api-projects/settings-kv", {
      projectId: projectId || undefined,
      key,
    }),

  setSettingKv: (projectId: string | null, key: string, value: any) =>
    apiPut<{ saved: boolean }>("/api-projects/settings-kv", {
      project_id: projectId,
      key,
      value,
    }),

  // Schedule & Comment Counts
  getScheduleEvents: (projectId: string) =>
    apiGet<{ events: Array<{ id: string; taskId: string; text: string; at: string }> }>(
      `/api-projects/${projectId}/schedule-events`
    ),

  getScheduleData: (projectId: string, taskIds: string[], assigneeIds: string[]) =>
    apiPost<{
      history: Array<{ task_id: string; to_status_id: string | null; changed_at: string }>;
      deps: Array<{ task_id: string; depends_on_task_id: string }>;
      holidays: string[];
      leaves: any[];
    }>(`/api-projects/${projectId}/schedule-data`, {
      task_ids: taskIds,
      assignee_ids: assigneeIds,
    }),

  getCommentCounts: (projectId: string) =>
    apiGet<{ counts: Record<string, number> }>(`/api-projects/${projectId}/comment-counts`),
};
