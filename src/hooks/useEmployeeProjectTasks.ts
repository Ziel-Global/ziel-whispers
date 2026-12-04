import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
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

  // 1. Workflow statuses & transitions for the project
  const { data: workflowData } = useQuery({
    queryKey: ["employee-project-workflow", projectId],
    queryFn: async () => {
      const { data: proj } = await supabase
        .from("projects")
        .select("workflow_template_id")
        .eq("id", projectId!)
        .single();
      if (!proj?.workflow_template_id) {
        return { statuses: [] as WorkflowStatus[], transitions: [] as WorkflowTransition[] };
      }
      const [statusesRes, transitionsRes] = await Promise.all([
        supabase.from("workflow_statuses").select("*").eq("workflow_template_id", proj.workflow_template_id),
        supabase.from("workflow_transitions").select("*").eq("workflow_template_id", proj.workflow_template_id),
      ]);
      return {
        statuses: (statusesRes.data || []) as WorkflowStatus[],
        transitions: (transitionsRes.data || []) as WorkflowTransition[],
      };
    },
    enabled: isValidProject,
  });

  const workflowStatuses = workflowData?.statuses || [];
  const workflowTransitions = workflowData?.transitions || [];

  // 2. Active tasks assigned to the employee in this project
  const { data: rawTasks = [], isLoading: loadingTasks } = useQuery({
    queryKey: ["employee-project-tasks", projectId, employeeId, workflowStatuses.length],
    queryFn: async () => {
      const doneStatusIds = workflowStatuses
        .filter((s) => s.category === "done")
        .map((s) => s.id);

      let query = supabase
        .from("tasks")
        .select("id, title, priority, estimated_hours, status, status_id, is_flagged, parent_id, sprint_id")
        .eq("project_id", projectId!)
        .eq("assigned_to", employeeId!)
        .order("title");

      if (doneStatusIds.length > 0) {
        query = query.not("status_id", "in", `(${doneStatusIds.join(",")})`);
      }

      const { data: tasks, error } = await query;
      if (error || !tasks) return [];

      // Resolve parent titles for subtasks in a second query
      const parentIds = [...new Set(tasks.map((t: any) => t.parent_id).filter(Boolean))] as string[];
      let parentTitleMap: Record<string, string> = {};
      if (parentIds.length > 0) {
        const { data: parents } = await supabase
          .from("tasks")
          .select("id, title")
          .in("id", parentIds);
        parentTitleMap = Object.fromEntries((parents || []).map((p: any) => [p.id, p.title]));
      }

      // Fetch logged hours per task to compute remaining_hours
      const taskIds = tasks.map((t: any) => t.id);
      let loggedByTask: Record<string, number> = {};
      if (taskIds.length > 0) {
        const { data: logs } = await supabase
          .from("daily_logs")
          .select("task_id, hours")
          .in("task_id", taskIds);
        (logs || []).forEach((l: any) => {
          if (l.task_id) {
            loggedByTask[l.task_id] = (loggedByTask[l.task_id] || 0) + Number(l.hours || 0);
          }
        });
      }

      return tasks.map((t: any) => {
        const logged = loggedByTask[t.id] || 0;
        const remaining =
          t.estimated_hours != null
            ? Math.max(0, Math.round((Number(t.estimated_hours) - logged) * 100) / 100)
            : null;
        return {
          ...t,
          parent: t.parent_id && parentTitleMap[t.parent_id] ? { title: parentTitleMap[t.parent_id] } : null,
          remaining_hours: remaining,
        } as EmployeeProjectTask;
      });
    },
    enabled: !!employeeId && isValidProject,
  });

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
