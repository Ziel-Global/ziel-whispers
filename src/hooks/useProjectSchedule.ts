import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import {
  hhmmToMinutes, scheduleHealth, scheduleRange, summarise, toTimelineTasks, todayDay,
  type OfficeHours, type StatusChange,
} from "@/lib/projectTimeline";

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

/** Every status change of the project's tasks, oldest first (pages past the 1000-row API cap). */
async function fetchStatusHistory(projectId: string) {
  const rows: StatusChange[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (supabase as any)
      .from("task_status_history")
      .select("task_id, to_status_id, changed_at, tasks!inner(project_id)")
      .eq("tasks.project_id", projectId)
      .order("changed_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []).map((r: any) => ({ task_id: r.task_id, to_status_id: r.to_status_id, changed_at: r.changed_at })));
    if (!data || data.length < 1000) return rows;
  }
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
  const assigneeIds = useMemo(
    () => Array.from(new Set(rawTasks.map((t) => t.assigned_to).filter(Boolean))) as string[],
    [rawTasks]
  );
  // Changes whenever any task moves status, so tracking refetches with it.
  const statusKey = useMemo(() => rawTasks.map((t) => t.id + ":" + (t.status_id || "")).join(","), [rawTasks]);
  const { tenantShiftStart, tenantShiftEnd, breakMinutes } = useWorkSettings();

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

  // Status history = the tracking source.
  const { data: history = [] } = useQuery({
    queryKey: ["project-status-history", projectId, statusKey],
    queryFn: () => fetchStatusHistory(projectId!),
    enabled: !!projectId,
  });

  const firstChange = history[0]?.changed_at?.slice(0, 10) || null;
  const { data: holidays = [] } = useQuery({
    queryKey: ["project-timeline-holidays", firstChange],
    queryFn: async () => {
      const { data } = await supabase.from("holidays").select("date").gte("date", firstChange!);
      return (data || []).map((h: any) => h.date as string);
    },
    enabled: !!firstChange,
  });

  // Approved leave of the assignees (RLS may hide some for non-admins; then that leave just isn't skipped).
  const { data: leaves = [] } = useQuery({
    queryKey: ["project-timeline-leaves", firstChange, assigneeIds],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("user_id, start_date, end_date, days_count, hours, start_time, end_time")
        .in("user_id", assigneeIds)
        .eq("status", "approved")
        .gte("end_date", firstChange!);
      return (data || []) as any[];
    },
    enabled: !!firstChange && assigneeIds.length > 0,
  });

  // ponytail: break position isn't stored in settings (only its length); office break is 1 PM.
  const office: OfficeHours = useMemo(() => ({
    start: hhmmToMinutes(tenantShiftStart),
    end: hhmmToMinutes(tenantShiftEnd),
    breakStart: 13 * 60,
    breakMinutes,
  }), [tenantShiftStart, tenantShiftEnd, breakMinutes]);

  const today = todayDay();
  return useMemo(() => {
    const tracking = { history, holidays, leaves, office, nowMs: Date.now(), today };
    const tasks = toTimelineTasks(rawTasks, { sprints, phases, workflowStatuses, doneStatusIds, deps, tracking });
    const model = summarise(tasks, today);
    return {
      tasks, model, today, history, office,
      health: scheduleHealth(tasks, model), range: scheduleRange(tasks),
      dayHours: Math.max(1, (office.end - office.start - office.breakMinutes) / 60),
    };
  }, [rawTasks, sprints, phases, workflowStatuses, doneStatusIds, deps, history, holidays, leaves, office, today]);
}
