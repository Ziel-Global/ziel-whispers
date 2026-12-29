import { projectsApi } from "@/lib/api/projects";

export type ProjectRole = {
  id: string;
  project_id: string | null;
  name: string;
  permissions: Record<string, any>;
  created_at: string;
};

/**
 * Fetches all project-defined roles for a project (including global template roles).
 */
export async function getProjectRoles(projectId: string): Promise<ProjectRole[]> {
  try {
    const res = await projectsApi.listRoles(projectId);
    return (res.roles ?? []) as ProjectRole[];
  } catch (error) {
    console.error("Error fetching project roles:", error);
    return [];
  }
}

/**
 * Checks if a user has a specific permission in a project.
 */
export async function hasProjectPermission(
  userId: string,
  projectId: string,
  permissionKey: string
): Promise<boolean> {
  try {
    const res = await projectsApi.checkPermission(projectId, permissionKey, userId);
    return Boolean(res.allowed);
  } catch (error) {
    console.error("Error checking project permission:", error);
    return false;
  }
}

/**
 * Updates the permissions JSONB object for a project role.
 */
export async function updateRolePermissions(
  roleId: string,
  permissions: Record<string, any>
): Promise<void> {
  await projectsApi.updateRolePermissions(roleId, permissions);
}
