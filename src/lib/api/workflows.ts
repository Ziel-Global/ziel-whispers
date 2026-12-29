import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "./client";

export interface WorkflowOverviewResponse {
  templates: any[];
  statusesMap: Record<string, any[]>;
  transitionsMap: Record<string, any[]>;
}

export interface ProjectWorkflowResponse {
  template: { id: string; name: string; description: string | null } | null;
  statuses: any[];
  transitions: any[];
}

export const workflowsApi = {
  getOverview: () => apiGet<WorkflowOverviewResponse>("/api-workflows/overview"),

  getProjectWorkflow: (projectId: string) =>
    apiGet<ProjectWorkflowResponse>(`/api-workflows/project/${projectId}`),

  createTemplate: (payload: { name: string; description?: string | null; translations?: any }) =>
    apiPost<{ id: string }>("/api-workflows/templates", payload),

  updateTemplate: (
    id: string,
    payload: { name: string; description?: string | null; translations?: any }
  ) => apiPatch<{ id: string }>(`/api-workflows/templates/${id}`, payload),

  deleteTemplate: (id: string) =>
    apiDelete<{ deleted: boolean }>(`/api-workflows/templates/${id}`),

  createStatus: (
    templateId: string,
    payload: {
      name: string;
      category: string;
      color: string;
      order_position: number;
      is_initial: boolean;
      translations?: any;
    }
  ) => apiPost<{ id: string }>(`/api-workflows/templates/${templateId}/statuses`, payload),

  updateStatus: (
    id: string,
    payload: {
      name: string;
      category: string;
      color: string;
      is_initial: boolean;
      retired: boolean;
      translations?: any;
      template_id?: string;
      ordered_ids?: string[];
    }
  ) => apiPatch<{ id: string }>(`/api-workflows/statuses/${id}`, payload),

  reorderStatuses: (templateId: string, ids: string[]) =>
    apiPut<{ reordered: boolean }>(`/api-workflows/templates/${templateId}/statuses/reorder`, {
      ids,
    }),

  deleteStatus: (id: string, templateId?: string | null) =>
    apiDelete<{ deleted: boolean }>(
      `/api-workflows/statuses/${id}${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ""}`
    ),

  toggleTransition: (templateId: string, fromStatusId: string, toStatusId: string) =>
    apiPost<{ enabled: boolean }>(`/api-workflows/templates/${templateId}/transitions/toggle`, {
      from_status_id: fromStatusId,
      to_status_id: toStatusId,
    }),

  seedSequentialTransitions: (templateId: string) =>
    apiPost<{ added: number }>(
      `/api-workflows/templates/${templateId}/transitions/seed-sequential`,
      {}
    ),

  // Task workflow helpers
  changeTaskStatus: (
    taskId: string,
    newStatusId: string,
    changedByType: "admin" | "system" | "auto" = "system"
  ) =>
    apiPost<{ updated: boolean }>(`/api-workflows/tasks/${taskId}/change-status`, {
      new_status_id: newStatusId,
      changed_by_type: changedByType,
    }),

  declareStageOutcome: (taskId: string, toStatusId: string, changedByType: string) =>
    apiPost<{ updated: boolean }>(`/api-workflows/tasks/${taskId}/declare-outcome`, {
      to_status_id: toStatusId,
      changed_by_type: changedByType,
    }),

  getTaskDependencies: (taskId: string) =>
    apiGet<{ dependencies: any[] }>(`/api-workflows/tasks/${taskId}/dependencies`),

  createTask: (payload: Record<string, unknown>) =>
    apiPost<{ id: string }>("/api-workflows/tasks", payload),

  updateTaskVersioned: (taskId: string, expectedVersion: number, updates: Record<string, any>) =>
    apiPatch<{ task: any }>(`/api-workflows/tasks/${taskId}/versioned`, {
      expected_version: expectedVersion,
      updates,
    }),
};
