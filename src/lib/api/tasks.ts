import { apiGet, apiPost, apiPatch, apiDelete } from "./client";
import type { TaskTimerSession } from "@/lib/taskTimer";

export const tasksApi = {
  // Task Types
  listTypes: (projectId?: string | null) =>
    apiGet<{ taskTypes: any[] }>("/api-tasks/types", {
      projectId: projectId || undefined,
    }),

  createType: (payload: {
    project_id?: string | null;
    name: string;
    description?: string | null;
    color?: string;
  }) => apiPost<{ taskType: any }>("/api-tasks/types", payload),

  // Employee Project Tasks (LogSubmit / Timers)
  getEmployeeProjectTasks: (projectId: string, employeeId?: string | null) =>
    apiGet<{
      workflowStatuses: any[];
      workflowTransitions: any[];
      tasks: any[];
    }>("/api-tasks/employee-project", {
      projectId,
      employeeId: employeeId || undefined,
    }),

  // Admin Assignees
  getAdminAssignees: () =>
    apiGet<{
      allEmployees: Array<{ id: string; full_name: string; designation: string | null }>;
      employeeProjects: Record<string, string[]>;
    }>("/api-tasks/admin-assignees"),

  // Project-Scoped Reads
  getProjectDetail: (projectId: string) =>
    apiGet<{ project: any }>(`/api-tasks/projects/${projectId}/detail`),

  updateProjectStatus: (projectId: string, status: string, statusNote?: string | null) =>
    apiPost<{ updated: boolean }>(`/api-tasks/projects/${projectId}/status`, {
      status,
      status_note: statusNote || null,
    }),

  getProjectMembers: (projectId: string) =>
    apiGet<{ members: any[]; currentUserProjectRoleId: string | null }>(
      `/api-tasks/projects/${projectId}/members`
    ),

  getProjectLogs: (projectId: string) =>
    apiGet<{ logs: any[] }>(`/api-tasks/projects/${projectId}/logs`),

  getProjectTasks: (projectId: string) =>
    apiGet<{
      tasks: any[];
      scheduleSnapshots: Array<{ task_id: string; is_critical: boolean }>;
    }>(`/api-tasks/projects/${projectId}/tasks`),

  getProjectPhases: (projectId: string) =>
    apiGet<{ phases: any[] }>(`/api-tasks/projects/${projectId}/phases`),

  createPhase: (
    projectId: string,
    payload: { title: string; due_date?: string | null; translations?: any }
  ) => apiPost<{ id: string }>(`/api-tasks/projects/${projectId}/phases`, payload),

  getProjectSprints: (projectId: string) =>
    apiGet<{ sprints: any[] }>(`/api-tasks/projects/${projectId}/sprints`),

  createSprintWithTasks: (
    projectId: string,
    payload: {
      phase_id?: string | null;
      name: string;
      start_date: string;
      end_date: string;
      translations?: any;
      task_ids?: string[];
    }
  ) => apiPost<{ id: string }>(`/api-tasks/projects/${projectId}/sprints`, payload),

  updateSprintWithTasks: (
    sprintId: string,
    payload: {
      name: string;
      start_date: string;
      end_date: string;
      phase_id?: string | null;
      status?: string;
      translations?: any;
      unassign_task_ids?: string[];
      assign_task_ids?: string[];
    }
  ) => apiPatch<{ id: string }>(`/api-tasks/sprints/${sprintId}`, payload),

  getProjectWorkflow: (projectId: string) =>
    apiGet<{
      workflowTemplate: { id: string; name: string } | null;
      workflowStatuses: any[];
      workflowTransitions: any[];
    }>(`/api-tasks/projects/${projectId}/workflow`),

  getProjectHealth: (projectId: string) =>
    apiGet<{ latestHealth: any | null; healthTrend: any[] }>(
      `/api-tasks/projects/${projectId}/health`
    ),

  getProjectSettings: (projectId: string) =>
    apiGet<{ settings: any | null }>(`/api-tasks/projects/${projectId}/settings`),

  updateProjectSettings: (projectId: string, payload: Record<string, any>) =>
    apiPatch<{ saved: boolean }>(`/api-tasks/projects/${projectId}/settings`, payload),

  getProjectStatusUpdates: (projectId: string) =>
    apiGet<{ statusUpdates: any[] }>(`/api-tasks/projects/${projectId}/status-updates`),

  createProjectStatusUpdate: (
    projectId: string,
    payload: { summary: string; translations?: any; visible_to_client: boolean }
  ) => apiPost<{ created: boolean }>(`/api-tasks/projects/${projectId}/status-updates`, payload),

  getProjectBlockers: (projectId: string) =>
    apiGet<{ projectBlockers: any[]; eligibleBlockers: Array<{ id: string; description: string }> }>(
      `/api-tasks/projects/${projectId}/blockers`
    ),

  getProjectAutomations: (projectId: string) =>
    apiGet<{ automationRules: any[]; automationRuleRuns: any[] }>(
      `/api-tasks/projects/${projectId}/automations`
    ),

  createAutomationRule: (projectId: string, payload: Record<string, any>) =>
    apiPost<{ created: boolean }>(`/api-tasks/projects/${projectId}/automation-rules`, payload),

  updateAutomationRule: (ruleId: string, payload: Record<string, any>) =>
    apiPatch<{ id: string }>(`/api-tasks/automation-rules/${ruleId}`, payload),

  deleteAutomationRule: (ruleId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-tasks/automation-rules/${ruleId}`),

  // Single Task & Batch Mutations
  getTask: (taskId: string) => apiGet<{ task: any }>(`/api-tasks/${taskId}`),

  updateTask: (taskId: string, payload: Record<string, any>) =>
    apiPatch<{ id: string }>(`/api-tasks/${taskId}`, payload),

  completeTask: (taskId: string, key?: string) =>
    apiPost<{ task_id: string; status_id: string; session: TaskTimerSession | null }>(
      `/api-tasks/${taskId}/complete`,
      {},
      { idempotencyKey: key }
    ),

  deleteTask: (taskId: string) =>
    apiDelete<{
      deleted: boolean;
      deletedTask: {
        status_id: string | null;
        title: string | null;
        parent_id: string | null;
        assigned_to: string | null;
      } | null;
    }>(`/api-tasks/${taskId}`),

  bulkCreateTasks: (tasks: Array<Record<string, any>>) =>
    apiPost<{ insertedCount: number }>("/api-tasks/bulk", { tasks }),

  bulkDeleteTasks: (ids: string[]) =>
    apiPost<{ deletedCount: number }>("/api-tasks/bulk-delete", { ids }),

  createParentWithSubtasks: (payload: {
    project_id: string;
    existing_parent_id?: string | null;
    default_client_visible?: boolean;
    parent?: Record<string, any>;
    subtasks: Array<Record<string, any>>;
  }) => apiPost<{ parentId: string; insertedCount: number }>("/api-tasks/parent-with-subtasks", payload),

  // Comments, Blockers, Dependencies, History, Collaborators
  listComments: (taskId: string) =>
    apiGet<{ comments: any[] }>(`/api-tasks/${taskId}/comments`),

  addComment: (
    taskId: string,
    payload: { author_id?: string; author_type?: string; body: string; translations?: any }
  ) => apiPost<{ created: boolean }>(`/api-tasks/${taskId}/comments`, payload),

  listBlockers: (taskId: string) =>
    apiGet<{ blockers: any[] }>(`/api-tasks/${taskId}/blockers`),

  getOpenBlockers: (taskId: string) =>
    apiGet<{
      task: { is_flagged: boolean; title: string; translations: any } | null;
      isFlagged: boolean;
      openBlockers: Array<{
        id: string;
        description: string;
        translations: any;
        created_at: string;
        raised_by: string;
        raised_by_name: string | null;
        status: string;
        client_visible: boolean;
      }>;
    }>(`/api-tasks/${taskId}/open-blockers`),

  addBlocker: (
    taskId: string,
    payload: {
      project_id: string;
      description: string;
      client_visible: boolean;
      translations?: any;
      action_item?: {
        title: string;
        description: string;
        assigned_to: string;
        due_date?: string | null;
        translations?: any;
      } | null;
    }
  ) =>
    apiPost<{ blocker: any; actionItemError: string | null }>(
      `/api-tasks/${taskId}/blockers`,
      payload
    ),

  resolveBlocker: (blockerId: string) =>
    apiPost<{ resolved: boolean; linkedUsers: string[] }>(
      `/api-tasks/blockers/${blockerId}/resolve`,
      {}
    ),

  listDependencies: (taskId: string) =>
    apiGet<{ dependencies: any[] }>(`/api-tasks/${taskId}/dependencies`),

  addDependency: (
    taskId: string,
    payload: { depends_on_task_id: string; dependency_type: string }
  ) => apiPost<{ dependency: any }>(`/api-tasks/${taskId}/dependencies`, payload),

  deleteDependency: (depId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-tasks/dependencies/${depId}`),

  getHistory: (taskId: string, createdBy?: string | null) =>
    apiGet<{ history: any[]; creatorName: string | null }>(`/api-tasks/${taskId}/history`, {
      createdBy: createdBy || undefined,
    }),

  listCollaborators: (taskId: string) =>
    apiGet<{ collaborators: any[] }>(`/api-tasks/${taskId}/collaborators`),

  addCollaborator: (taskId: string, userId: string) =>
    apiPost<{ added: boolean; duplicate: boolean }>(`/api-tasks/${taskId}/collaborators`, {
      user_id: userId,
    }),

  removeCollaborator: (taskId: string, userId: string) =>
    apiDelete<{ removed: boolean }>(`/api-tasks/${taskId}/collaborators/${userId}`),
};
