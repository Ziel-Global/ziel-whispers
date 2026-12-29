import { apiGet, apiPost, apiPatch, apiDelete } from "./client";
import type { TranslationsMap } from "@/lib/localizedContent";

export interface NotificationDto {
  id: string;
  user_id: string;
  type: string;
  channel: string;
  status: string;
  retry_count: number;
  triggered_at: string;
  sent_at: string | null;
  metadata: any;
  read: boolean;
}

export interface AnnouncementPayload {
  title: string;
  body: string;
  priority: string;
  audience: string;
  publish_at: string;
  translations?: TranslationsMap | null;
}

export interface AnnouncementsListResponse {
  announcements: any[];
  activeUsers: Array<{ id: string; department: string | null }>;
}

export const commsApi = {
  listNotifications: () =>
    apiGet<{ notifications: NotificationDto[]; unreadCount: number }>("/api-comms/notifications"),

  setNotificationRead: (id: string, read: boolean) =>
    apiPatch<{ id: string; read: boolean }>(`/api-comms/notifications/${id}/read`, { read }),

  markAllNotificationsRead: () =>
    apiPost<{ updated: boolean }>("/api-comms/notifications/mark-all-read", {}),

  listAnnouncements: () => apiGet<AnnouncementsListResponse>("/api-comms/announcements"),

  createAnnouncement: (payload: AnnouncementPayload) =>
    apiPost<{ id: string }>("/api-comms/announcements", payload),

  updateAnnouncement: (id: string, payload: AnnouncementPayload) =>
    apiPatch<{ id: string }>(`/api-comms/announcements/${id}`, payload),

  deleteAnnouncement: (id: string) =>
    apiDelete<{ deleted: boolean }>(`/api-comms/announcements/${id}`),

  markAnnouncementsRead: (announcementIds: string[]) =>
    apiPost<{ marked: number }>("/api-comms/announcements/mark-read", {
      announcement_ids: announcementIds,
    }),

  // Notification dispatch & recipient resolution
  createNotification: (payload: {
    user_id: string;
    type: string;
    title: string;
    message: string;
    project_id?: string;
  }) => apiPost<{ created: boolean }>("/api-comms/notifications", payload),

  fanoutProjectNotifications: (payload: {
    created_by_user_id: string;
    project_id: string;
    type: string;
    title: string;
    message: string;
    recipient_user_ids?: Array<string | null | undefined>;
    include_all_project_members?: boolean;
    requires_client_action?: boolean;
  }) => apiPost<{ sentCount: number }>("/api-comms/notifications/project-fanout", payload),

  notifyTaskAssigned: (payload: {
    assignee_user_id: string;
    assigned_by_user_id?: string;
    task_title: string;
    project_id: string;
    project_name: string;
    assigned_by_name?: string;
    due_date?: string | null;
    priority?: string | null;
    event?: "assigned" | "updated";
    app_url?: string;
  }) => apiPost<{ notified: boolean }>("/api-comms/notifications/task-assigned", payload),

  getProjectRecipients: (projectId: string) =>
    apiGet<{ memberIds: string[]; clientMemberIds: string[] }>(
      `/api-comms/recipients/project-members/${projectId}`
    ),

  getAdminRecipients: (params: {
    scope: "admin" | "leave" | "project";
    projectId?: string;
    excludeUserId?: string;
  }) => apiGet<{ userIds: string[] }>("/api-comms/recipients/admins", params),

  // Sidebar & Shell Badges
  getSidebarBadges: (params: {
    includeAnnouncements?: boolean;
    includePendingLeave?: boolean;
    includeEmployeeUnseen?: boolean;
    lastSeen?: string;
  }) =>
    apiGet<{
      unreadAnnouncements: number;
      pendingLeaveCount: number;
      employeeUnseenCount: number;
    }>("/api-comms/sidebar/badges", {
      includeAnnouncements: params.includeAnnouncements ? "true" : undefined,
      includePendingLeave: params.includePendingLeave ? "true" : undefined,
      includeEmployeeUnseen: params.includeEmployeeUnseen ? "true" : undefined,
      lastSeen: params.lastSeen || undefined,
    }),

  getClientSidebarProjects: () =>
    apiGet<{ projects: any[]; myMemberships: any[] }>("/api-comms/sidebar/client-projects"),

  getClientNavCounts: (projectId: string) =>
    apiGet<{ tasks: number; blockers: number; actionItems: number; resources: number }>(
      `/api-comms/sidebar/client-nav-counts/${projectId}`
    ),
};
