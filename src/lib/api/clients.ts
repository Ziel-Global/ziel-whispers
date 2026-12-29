import { apiGet, apiPost, apiPatch, apiDelete } from "./client";

export interface ClientsListResponse {
  clients: any[];
  projectCounts?: Record<string, number>;
}

export const clientsApi = {
  list: (opts?: { includeProjectCounts?: boolean }) =>
    apiGet<ClientsListResponse>("/api-clients", {
      includeProjectCounts: opts?.includeProjectCounts ? "true" : undefined,
    }),

  create: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-clients", payload),

  update: (id: string, payload: Record<string, unknown>) =>
    apiPatch<{ id: string }>(`/api-clients/${id}`, payload),

  delete: (id: string) => apiDelete<{ deleted: boolean }>(`/api-clients/${id}`),

  bulkDelete: (ids: string[]) =>
    apiPost<{ deleted: number; skipped: number }>("/api-clients/bulk-delete", { ids }),

  // Project Action Items & Portal Messages
  listActionItems: (projectId: string) =>
    apiGet<{ actionItems: any[] }>(`/api-clients/projects/${projectId}/action-items`),

  createActionItem: (projectId: string, payload: Record<string, unknown>) =>
    apiPost<{ id: string }>(`/api-clients/projects/${projectId}/action-items`, payload),

  completeActionItem: (projectId: string, itemId: string) =>
    apiPost<{ completed: boolean; completedItem: any; blockerRow: any }>(
      `/api-clients/projects/${projectId}/action-items/${itemId}/complete`,
      {}
    ),

  listActionItemMessages: (actionItemId: string) =>
    apiGet<{ messages: any[] }>(`/api-clients/action-items/${actionItemId}/messages`),

  sendActionItemMessage: (actionItemId: string, payload: { content: string; translations?: any }) =>
    apiPost<{ id: string }>(`/api-clients/action-items/${actionItemId}/messages`, payload),

  listPortalMessages: (projectId: string) =>
    apiGet<{ messages: any[] }>(`/api-clients/projects/${projectId}/portal-messages`),
};
