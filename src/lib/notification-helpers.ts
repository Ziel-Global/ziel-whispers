"use client";
import { commsApi } from "@/lib/api/comms";

export type NotificationType =
  | "project_update"
  | "action_item_created"
  | "action_item_completed"
  | "action_item_linked"
  | "action_item_auto_completed"
  | "blocker_created"
  | "blocker_resolved"
  | "leave_request"
  | "leave.approved"
  | "leave.rejected"
  | "leave.balance_exhausted"
  | "remote_work_request"
  | "remote_work.approved"
  | "remote_work.rejected"
  | "task_created"
  | "task_edited"
  | "task_deleted"
  | "task_completed"
  | "task_returned"
  | "task_assigned";

export async function createNotification({
  userId,
  type,
  title,
  message,
  projectId,
}: {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  projectId?: string;
}) {
  try {
    await commsApi.createNotification({
      user_id: userId,
      type,
      title,
      message,
      project_id: projectId,
    });
    return null;
  } catch (error) {
    console.error("createNotification error:", error);
    return error;
  }
}

export async function getProjectMemberIds(projectId: string): Promise<string[]> {
  const res = await commsApi.getProjectRecipients(projectId);
  return res.memberIds || [];
}

export async function getAdminManagerIds(excludeUserId?: string): Promise<string[]> {
  const res = await commsApi.getAdminRecipients({ scope: "admin", excludeUserId });
  return res.userIds || [];
}

/**
 * Returns active Admin user IDs + Project Manager user IDs who are assigned to `projectId`.
 */
export async function getProjectAdminManagerIds(
  projectId: string,
  excludeUserId?: string
): Promise<string[]> {
  const res = await commsApi.getAdminRecipients({
    scope: "project",
    projectId,
    excludeUserId,
  });
  return res.userIds || [];
}

/**
 * Returns active Admin user IDs + HR Manager user IDs for Leave / WFH requests.
 */
export async function getLeaveAdminIds(excludeUserId?: string): Promise<string[]> {
  const res = await commsApi.getAdminRecipients({ scope: "leave", excludeUserId });
  return res.userIds || [];
}

export async function createProjectRelatedNotifications({
  createdByUserId,
  projectId,
  type,
  title,
  message,
  recipientUserIds = [],
  includeAllProjectMembers = false,
  requiresClientAction = false,
}: {
  createdByUserId: string;
  projectId: string;
  type: NotificationType;
  title: string;
  message: string;
  recipientUserIds?: (string | null | undefined)[];
  includeAllProjectMembers?: boolean;
  requiresClientAction?: boolean;
}) {
  try {
    await commsApi.fanoutProjectNotifications({
      created_by_user_id: createdByUserId,
      project_id: projectId,
      type,
      title,
      message,
      recipient_user_ids: recipientUserIds,
      include_all_project_members: includeAllProjectMembers,
      requires_client_action: requiresClientAction,
    });
    return null;
  } catch (error) {
    console.error("createProjectRelatedNotifications error:", error);
    return error;
  }
}

export async function getClientMemberIds(projectId: string): Promise<string[]> {
  const res = await commsApi.getProjectRecipients(projectId);
  return res.clientMemberIds || [];
}

/** In-app notify assignee (on assign); if client member, also email their login address. */
export async function notifyTaskAssigned({
  assigneeUserId,
  assignedByUserId,
  taskTitle,
  projectId,
  projectName,
  assignedByName,
  dueDate,
  priority,
  event = "assigned",
  appUrl = typeof window !== "undefined" ? window.location.origin : undefined,
}: {
  assigneeUserId: string;
  assignedByUserId?: string;
  taskTitle: string;
  projectId: string;
  projectName: string;
  assignedByName?: string;
  dueDate?: string | null;
  priority?: string | null;
  /** assigned = new assignment; updated = task edit while still assigned */
  event?: "assigned" | "updated";
  appUrl?: string;
}) {
  try {
    await commsApi.notifyTaskAssigned({
      assignee_user_id: assigneeUserId,
      assigned_by_user_id: assignedByUserId,
      task_title: taskTitle,
      project_id: projectId,
      project_name: projectName,
      assigned_by_name: assignedByName,
      due_date: dueDate || null,
      priority: priority || null,
      event,
      app_url: appUrl,
    });
  } catch (err) {
    console.error("notifyTaskAssigned error:", err);
  }
}
