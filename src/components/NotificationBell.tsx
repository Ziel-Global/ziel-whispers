import { sessionNotificationPath } from "@/components/exceptions/exceptionUtils";
"use client";
import {
  Bell,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Calendar,
  Home,
  RefreshCw,
  User,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatRelativeTime, toArabicDigits } from "@/lib/formatters";
import { translateNotificationTitle, translateNotificationMessage } from "@/lib/notificationTranslator";

export function NotificationBell() {
  const { profile } = useAuth();
  const { notifications, isLoading, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const { t } = useTranslation("shell");

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case "project_update":
      case "task_created":
      case "task_edited":
      case "task_deleted":
        return <FileText className="h-5 w-5 text-blue-500" />;
      case "action_item_created":
      case "action_item_completed":
      case "task_completed":
        return <CheckCircle2 className="h-5 w-5 text-emerald-500" />;
      case "blocker_created":
        return <AlertTriangle className="h-5 w-5 text-rose-500" />;
      case "blocker_resolved":
        return <Wrench className="h-5 w-5 text-emerald-500" />;
      case "leave_request":
      case "leave.approved":
      case "leave.rejected":
      case "leave.balance_exhausted":
        return <Calendar className="h-5 w-5 text-amber-500" />;
      case "remote_work_request":
      case "remote_work.approved":
      case "remote_work.rejected":
        return <Home className="h-5 w-5 text-indigo-500" />;
      case "task_returned":
        return <RefreshCw className="h-5 w-5 text-amber-500" />;
      case "task_assigned":
        return <User className="h-5 w-5 text-primary" />;
      default:
        return <Bell className="h-5 w-5 text-muted-foreground" />;
    }
  };

  const formatMessage = (msg: string) => {
    if (msg.length > 100) {
      return msg.substring(0, 100) + "...";
    }
    return msg;
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -end-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs font-medium text-white">
              {unreadCount > 8 ? toArabicDigits("8+") : toArabicDigits(unreadCount)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0" sideOffset={5}>
        <div className="flex items-center justify-between border-b p-4">
          <h3 className="font-semibold">{t("notifications.title")}</h3>
          {notifications && notifications.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => markAllAsRead()}
              className="h-auto p-0 text-sm font-normal text-muted-foreground hover:text-foreground"
            >
              {t("notifications.markAllRead")}
            </Button>
          )}
        </div>
        <div className="max-h-[300px] overflow-y-auto divide-y">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">{t("notifications.loading")}</div>
          ) : notifications && notifications.length > 0 ? (
            (notifications.slice(0, 7)).map((notification) => {
              const meta = notification.metadata as { title?: string; message?: string; project_id?: string; leave_type?: string; days?: number };
              const fallbackTitle =
                notification.type === "leave.approved"
                  ? t("notifications.leaveApprovedTitle")
                  : notification.type === "leave.rejected"
                  ? t("notifications.leaveRejectedTitle")
                  : notification.type === "leave.balance_exhausted"
                  ? t("notifications.leaveExhaustedTitle")
                  : notification.type;
              const daysPart = meta?.days
                ? t(meta.days === 1 ? "notifications.daysPart" : "notifications.daysPartPlural", {
                    count: toArabicDigits(meta.days) as any,
                  })
                : "";
              const fallbackMessage =
                !meta?.message && (notification.type === "leave.approved" || notification.type === "leave.rejected")
                  ? t("notifications.leaveFallback", {
                      type: meta?.leave_type || "leave",
                      daysPart,
                      outcome: notification.type.endsWith("approved")
                        ? t("notifications.approved")
                        : t("notifications.rejected"),
                    })
                  : translateNotificationMessage(meta?.message || "");
              const displayTitle = translateNotificationTitle(meta?.title || fallbackTitle, notification.type);
              return (
                <div
                  key={notification.id}
                  className={`p-4 hover:bg-accent/50 cursor-pointer transition-colors ${!notification.read ? "bg-blue-50" : ""}`}
                  onClick={() => {
                    if (!notification.read) markAsRead(notification.id);
                    const path = sessionNotificationPath(notification.type, meta, profile?.role) || (meta?.project_id ? `/projects/${meta.project_id}` : null);
                    if (path) { setIsOpen(false); navigate(path); }
                  }}
                >
                  <div className="flex gap-3">
                    <div className="mt-0.5 shrink-0">{getNotificationIcon(notification.type)}</div>
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <TruncatedTitle
                          as="p"
                          text={displayTitle}
                          className={`text-sm font-medium truncate ${!notification.read ? "text-foreground" : "text-muted-foreground"}`}
                        />
                        <p className="text-xs text-muted-foreground whitespace-nowrap ms-2">
                          {formatRelativeTime(notification.triggered_at)}
                        </p>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2 break-words">{formatMessage(fallbackMessage)}</p>
                      {meta?.project_id && (
                        <span className="text-xs text-blue-600">{t("notifications.projectNotification")}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-sm text-muted-foreground">{t("notifications.empty")}</div>
          )}
        </div>
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-center text-sm"
            onClick={() => { setIsOpen(false); navigate("/notifications"); }}
          >
            {t("notifications.showAll")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
