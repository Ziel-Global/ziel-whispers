import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { projectsApi } from "@/lib/api/projects";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import {
  hhmmToMinutes,
  scheduleHealth,
  scheduleRange,
  summarise,
  toTimelineTasks,
  todayDay,
  type OfficeHours,
} from "@/lib/projectTimeline";

export type ScheduleEvent = { id: string; taskId: string; text: string; at: string };

/** Saved timeline changes for a project (audit_logs, action task.schedule_updated) — spec 2.11. */
export function useScheduleEvents(projectId?: string | null) {
  return useQuery({
    queryKey: ["project-timeline-events", projectId],
    queryFn: async () => {
      const res = await projectsApi.getScheduleEvents(projectId!);
      return res.events as ScheduleEvent[];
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
  const assigneeIds = useMemo(
    () => Array.from(new Set(rawTasks.map((t) => t.assigned_to).filter(Boolean))) as string[],
    [rawTasks]
  );
  // Changes whenever any task moves status, so tracking refetches with it.
  const statusKey = useMemo(
    () => rawTasks.map((t) => t.id + ":" + (t.status_id || "")).join(","),
    [rawTasks]
  );
  const { tenantShiftStart, tenantShiftEnd, breakMinutes } = useWorkSettings();

  const { data: scheduleBundle } = useQuery({
    queryKey: ["project-status-history", projectId, statusKey, taskIds.length, assigneeIds.join(",")],
    queryFn: async () => projectsApi.getScheduleData(projectId!, taskIds, assigneeIds),
    enabled: !!projectId,
  });

  const history = scheduleBundle?.history ?? [];
  const deps = scheduleBundle?.deps ?? [];
  const holidays = scheduleBundle?.holidays ?? [];
  const leaves = scheduleBundle?.leaves ?? [];

  const office: OfficeHours = useMemo(
    () => ({
      start: hhmmToMinutes(tenantShiftStart),
      end: hhmmToMinutes(tenantShiftEnd),
      breakStart: 13 * 60,
      breakMinutes,
    }),
    [tenantShiftStart, tenantShiftEnd, breakMinutes]
  );

  const today = todayDay();
  return useMemo(() => {
    const tracking = { history, holidays, leaves, office, nowMs: Date.now(), today };
    const tasks = toTimelineTasks(rawTasks, {
      sprints,
      phases,
      workflowStatuses,
      doneStatusIds,
      deps,
      tracking,
    });
    const model = summarise(tasks, today);
    return {
      tasks,
      model,
      today,
      history,
      office,
      health: scheduleHealth(tasks, model),
      range: scheduleRange(tasks),
      dayHours: Math.max(1, (office.end - office.start - office.breakMinutes) / 60),
    };
  }, [rawTasks, sprints, phases, workflowStatuses, doneStatusIds, deps, history, holidays, leaves, office, today]);
}
