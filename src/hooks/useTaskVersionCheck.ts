import { workflowsApi, ApiError } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

export interface VersionCheckedTaskUpdate {
  taskId: string;
  expectedVersion: number;
  updates: Record<string, any>;
}

export function useTaskVersionCheck() {
  const { toast } = useToast();

  const updateTaskWithVersion = async ({
    taskId,
    expectedVersion,
    updates,
  }: VersionCheckedTaskUpdate): Promise<{ success: boolean; data?: any; error?: string }> => {
    try {
      const res = await workflowsApi.updateTaskVersioned(taskId, expectedVersion, updates);
      return {
        success: true,
        data: res.task,
      };
    } catch (err: any) {
      if (err instanceof ApiError && (err.status === 409 || err.code === "VERSION_CONFLICT")) {
        const conflictMessage =
          err.message ||
          "Concurrency Conflict: This task was modified by another process or team member while you were editing. Please refresh to view the latest status.";

        toast({
          title: "Conflict Detected",
          description: conflictMessage,
          variant: "destructive",
        });

        return {
          success: false,
          error: conflictMessage,
        };
      }

      console.error("Error performing version-checked task update:", err);
      toast({
        title: "Update Failed",
        description: err?.message || "Failed to update task.",
        variant: "destructive",
      });
      return {
        success: false,
        error: err?.message,
      };
    }
  };

  return { updateTaskWithVersion };
}
