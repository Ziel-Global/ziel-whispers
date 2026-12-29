import { projectsApi } from "@/lib/api/projects";

/**
 * Service to resolve key-value project settings with organization-level fallback via api-projects.
 */
export async function getProjectSetting<T = any>(
  projectId: string | null,
  key: string,
  defaultValue: T
): Promise<T> {
  try {
    const res = await projectsApi.getSettingKv(projectId, key);
    if (res.found && res.value !== null && res.value !== undefined) {
      return res.value as T;
    }
    return defaultValue;
  } catch (error) {
    console.warn(`Failed to resolve setting key "${key}" for project "${projectId}":`, error);
    return defaultValue;
  }
}

/**
 * Upserts a project or organization setting key-value pair.
 */
export async function setProjectSetting(
  projectId: string | null,
  key: string,
  value: any
): Promise<void> {
  await projectsApi.setSettingKv(projectId, key, value);
}
