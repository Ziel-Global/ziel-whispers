"use client";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import i18n from "@/i18n";
import { commsApi } from "@/lib/api";
import type { NotificationDto } from "@/lib/api/comms";

type Notification = NotificationDto;

const NOTIFICATIONS_POLL_MS = 30_000;

export function useNotifications() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const { data: notifications, isLoading } = useQuery({
    queryKey: ["notifications", profile?.id],
    queryFn: async (): Promise<Notification[]> => {
      if (!profile?.id) return [];
      const res = await commsApi.listNotifications();
      return res.notifications;
    },
    enabled: !!profile?.id,
    refetchInterval: NOTIFICATIONS_POLL_MS,
    refetchOnWindowFocus: true,
  });

  const { mutate: markAsRead } = useMutation({
    mutationFn: async (notificationId: string) => {
      await commsApi.setNotificationRead(notificationId, true);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications", profile?.id] });
    },
  });

  const { mutate: markAsUnread } = useMutation({
    mutationFn: async (notificationId: string) => {
      await commsApi.setNotificationRead(notificationId, false);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications", profile?.id] });
    },
  });

  const { mutate: markAllAsRead } = useMutation({
    mutationFn: async () => {
      await commsApi.markAllNotificationsRead();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications", profile?.id] });
      toast.success(
        i18n.t("communication:notifications.allMarkedRead", {
          defaultValue: "All notifications marked as read",
        })
      );
    },
  });

  const unreadCount = notifications?.filter((n) => !n.read).length || 0;

  return { notifications, isLoading, unreadCount, markAsRead, markAsUnread, markAllAsRead };
}
