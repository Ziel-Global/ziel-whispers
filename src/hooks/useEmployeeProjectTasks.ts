import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { tasksApi } from "@/lib/api/tasks";
import { MISC_PROJECT_ID } from "@/lib/utils";
import { getAllowedTransitions, type WorkflowStatus, type WorkflowTransition } from "@/lib/workflow";

export interface EmployeeProjectTask {
  id: string;
  title: string;
  priority: string;
  estimated_hours: number | null;
  status: string | null;
  status_id: string | null;
  is_flagged: boolean;
  parent_id: string | null;
  sprint_id: string | null;
  parent?: { title: string } | null;
  remaining_hours: number | null;
}

/**
 * Reusable hook to load an employee's active assigned tasks, remaining estimated hours,
 * and workflow statuses/transitions for a given project.
 */
export function useEmployeeProjectTasks(
  employeeId: string | null | undefined,
  projectId: string | null | undefined,
  selectedTaskId?: string | null
) {
  const isValidProject = !!projectId && projectId !== MISC_PROJECT_ID;

  const { data, isLoading: loadingTasks } = useQuery({
    queryKey: ["employee-project-tasks", projectId, employeeId],
    queryFn: async () => {
      const res = await tasksApi.getEmployeeProjectTasks(projectId!, employeeId || undefined);
      return {
        statuses: (res.workflowStatuses || []) as WorkflowStatus[],
        transitions: (res.workflowTransitions || []) as WorkflowTransition[],
        tasks: (res.tasks || []) as EmployeeProjectTask[],
      };
    },
    enabled: isValidProject,
  });

  const workflowStatuses = data?.statuses || [];
  const workflowTransitions = data?.transitions || [];
  const rawTasks = data?.tasks || [];

  const selectedTask = useMemo(
    () => (selectedTaskId ? rawTasks.find((t) => t.id === selectedTaskId) || null : null),
    [rawTasks, selectedTaskId]
  );

  const allowedTransitions = useMemo(() => {
    if (!selectedTask?.status_id || workflowStatuses.length === 0) return [];
    return getAllowedTransitions(workflowStatuses, workflowTransitions, selectedTask.status_id);
  }, [selectedTask, workflowStatuses, workflowTransitions]);

  return {
    tasksWithRemaining: rawTasks,
    loadingTasks,
    workflowStatuses,
    workflowTransitions,
    selectedTask,
    allowedTransitions,
  };
}
