import { supabase } from "@/integrations/supabase/client";
import { createProjectRelatedNotifications, notifyTaskAssigned } from "@/lib/notification-helpers";

export type NewTask = {
  title: string;
  description: string | null;
  priority: string;
  estimated_hours: number | null;
  due_date: string | null;
  client_visible: boolean;
  assigned_to: string | null;
  sprint_id: string | null;
  status_id: string | null;
  phase_id?: string | null;
  start_date?: string | null;
  parent_id?: string | null;
  translations: unknown;
};

/** Saves a task, calls `onCreated`, then tells the project and the assignee. Throws when saving fails. */
export async function createTask(project: { id: string; name?: string }, profile: any, task: NewTask, onCreated: () => void) {
  const { error } = await supabase.from("tasks").insert({ project_id: project.id, ...task, created_by: profile?.id } as any);
  if (error) throw error;
  onCreated();

  await createProjectRelatedNotifications({
    createdByUserId: profile?.id || "",
    projectId: project.id,
    type: "task_created",
    title: "Task Created",
    message: `${profile?.full_name || "A user"} created task "${task.title}" in project "${project.name}"`,
    recipientUserIds: [],
  });

  if (task.assigned_to) {
    await notifyTaskAssigned({
      assigneeUserId: task.assigned_to,
      assignedByUserId: profile?.id,
      taskTitle: task.title,
      projectId: project.id,
      projectName: project.name || "Project",
      assignedByName: profile?.full_name || "an administrator",
      dueDate: task.due_date,
      priority: task.priority || null,
    });
  }
}
