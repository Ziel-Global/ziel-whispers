import { tasksApi } from "@/lib/api/tasks";

export type TaskType = {
  id: string;
  project_id: string | null;
  name: string;
  description: string | null;
  color: string;
  created_at: string;
};

/**
 * Fetches available task types for a project.
 * Combines organization default types (project_id IS NULL) with project-specific custom types.
 */
export async function getTaskTypes(projectId: string | null): Promise<TaskType[]> {
  try {
    const res = await tasksApi.listTypes(projectId);
    return res.taskTypes || [];
  } catch (error) {
    console.error("Failed to load task types:", error);
    return [];
  }
}

/**
 * Creates a new task type (organization default or project custom).
 */
export async function createTaskType(type: {
  project_id?: string | null;
  name: string;
  description?: string | null;
  color?: string;
}): Promise<TaskType> {
  const res = await tasksApi.createType(type);
  return res.taskType;
}
