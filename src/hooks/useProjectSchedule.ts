import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scheduleHealth, scheduleRange, summarise, toTimelineTasks, todayDay } from "@/lib/projectTimeline";

export type ScheduleEvent = { id: string; taskId: string; text: string; at: string };

/** Saved timeline changes for a project (audit_logs, action task.schedule_updated) — spec 2.11. */
export function useScheduleEvents(projectId?: string | null) {
  return useQuery({
    queryKey: ["project-timeline-events", projectId],
    queryFn: async () => {
      const { data } = await supabase
        .from("audit_logs")
        .select("id, target_id, metadata, created_at")
        .eq("action", "task.schedule_updated")
        .eq("metadata->>project_id", projectId!)
        .order("created_at", { ascending: false })
        .limit(200);
      return (data || []).map((e: any) => ({
        id: e.id, taskId: e.target_id, text: e.metadata?.text || "Schedule updated", at: e.created_at,
      })) as ScheduleEvent[];
    },
    enabled: !!projectId,
  });
}

/**
 * One schedule model per project, shared by the header, Overview and Timeline tab
 * so their numbers always agree (spec 1.3).
 */
export function useProjectSchedule(args: {
  projectId?: string | null;
  tasks: any[];
  sprints: any[];
  phases: any[];
  workflowStatuses: any[];
  doneStatusIds: Set<string>;
}) {
  const { projectId, tasks: rawTasks, sprints, phases, workflowStatuses, doneStatusIds } = args;
  const taskIds = useMemo(() => rawTasks.map((t) => t.id as string), [rawTasks]);

  const { data: deps = [] } = useQuery({
    queryKey: ["project-timeline-deps", projectId, taskIds.length],
    queryFn: async () => {
      if (!taskIds.length) return [];
      const { data } = await supabase
        .from("task_dependencies")
        .select("task_id, depends_on_task_id")
        .in("task_id", taskIds)
        .eq("dependency_type", "finish_to_start");
      return (data || []) as { task_id: string; depends_on_task_id: string }[];
    },
    enabled: !!projectId,
  });

  const today = todayDay();
  return useMemo(() => {
    const tasks = toTimelineTasks(rawTasks, { sprints, phases, workflowStatuses, doneStatusIds, deps });
    const model = summarise(tasks, today);
    return { tasks, model, today, health: scheduleHealth(tasks, model), range: scheduleRange(tasks) };
  }, [rawTasks, sprints, phases, workflowStatuses, doneStatusIds, deps, today]);
}
