import { workflowsApi } from "@/lib/api/workflows";
import type { WorkflowStatus } from "@/lib/workflow";

export interface UnfinishedDependency {
  taskId: string;
  title: string;
}

export function isDependencyWarnTarget(category: string | undefined | null): boolean {
  return category === "done" || category === "in_progress";
}

export async function getUnfinishedDependencies(
  taskId: string,
  workflowStatuses: WorkflowStatus[]
): Promise<UnfinishedDependency[]> {
  try {
    const res = await workflowsApi.getTaskDependencies(taskId);
    const data = res.dependencies ?? [];
    if (data.length === 0) return [];
    return data
      .filter((d: any) => {
        const depStatus = workflowStatuses.find((s: any) => s.id === d.depends_on?.status_id);
        return depStatus?.category !== "done";
      })
      .map((d: any) => ({ taskId: d.depends_on.id, title: d.depends_on.title }));
  } catch {
    return [];
  }
}
