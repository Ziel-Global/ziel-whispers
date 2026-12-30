import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  AlertTriangle,
  Bell,
  Clock,
  Calendar,
  CheckCircle2,
  FolderKanban,
  Home,
  MessageSquare,
  RefreshCw,
  User,
  Wrench,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { sessionNotificationPath } from "@/components/exceptions/exceptionUtils";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/lib/notifications";
import { toArabicDigits } from "@/lib/formatters";
import { translateNotificationMessage, translateNotificationTitle } from "@/lib/notificationTranslator";

function getCompactIcon(type: string, hasProject?: boolean) {
  if (/^(timer|session|attendance|log|exception)\./.test(type)) {
    if (type === "log.approved" || type === "exception.decided") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
    if (type.startsWith("exception.") || type === "log.rejected") return <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />;
    return <Clock className="h-3.5 w-3.5 text-primary" />;
  }
  if (hasProject || type === "project_update" || type.startsWith("task_")) {
    if (type === "task_completed") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
    if (type === "task_returned") return <RefreshCw className="h-3.5 w-3.5 text-amber-600" />;
    if (type === "task_assigned") return <User className="h-3.5 w-3.5 text-primary" />;
    return <FolderKanban className="h-3.5 w-3.5 text-primary" />;
  }
  if (type === "blocker_created") return <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />;
  if (type === "blocker_resolved") return <Wrench className="h-3.5 w-3.5 text-emerald-600" />;
  if (type.includes("leave")) return <Calendar className="h-3.5 w-3.5 text-primary" />;
  if (type.includes("remote") || type.includes("wfh")) return <Home className="h-3.5 w-3.5 text-indigo-600" />;
  return <MessageSquare className="h-3.5 w-3.5 text-[#66666d]" />;
}

export function EmployeeNotificationBell() {
  const { notifications, isLoading, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { t } = useTranslation("shell");

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            unreadCount > 0
              ? `${t("notifications.title")} (${unreadCount} unread)`
              : t("notifications.title")
          }
          className="relative h-[42px] w-[42px] rounded-[10px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] dark:hover:bg-muted grid place-items-center text-[#17171a] dark:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <Bell className="h-[18px] w-[18px]" />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute top-[5px] end-[5px] min-w-[15px] h-[15px] px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-semibold grid place-items-center leading-none tabular-nums"
            >
              {unreadCount > 9 ? toArabicDigits("9+") : toArabicDigits(unreadCount)}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(365px,calc(100vw-24px))] p-0 rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card shadow-[0_2px_6px_rgba(0,0,0,0.04),0_16px_46px_-18px_rgba(0,0,0,0.22)] overflow-hidden"
      >
        {/* Popover Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-[#ebebeb] dark:border-border">
          <h3 className="text-[14.5px] font-semibold tracking-[-0.015em]">
            {t("notifications.title")}
          </h3>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markAllAsRead()}
              className="text-[12px] font-medium text-primary hover:underline"
            >
              {t("notifications.markAllRead")}
            </button>
          )}
        </div>

        {/* Compact Notification Rows */}
        <div className="max-h-[340px] overflow-y-auto p-1">
          {isLoading ? (
            <div className="py-8 text-center text-[12.5px] text-[#66666d]">
              {t("notifications.loading")}
            </div>
          ) : notifications && notifications.length > 0 ? (
            <ul className="divide-y divide-[#ebebeb] dark:divide-border">
              {notifications.slice(0, 6).map((notification) => {
                const meta = notification.metadata as {
                  title?: string;
                  message?: string;
                  project_id?: string;
                  leave_type?: string;
                  days?: number;
                };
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
                  !meta?.message &&
                  (notification.type === "leave.approved" || notification.type === "leave.rejected")
                    ? t("notifications.leaveFallback", {
                        type: meta?.leave_type || "leave",
                        daysPart,
                        outcome: notification.type.endsWith("approved")
                          ? t("notifications.approved")
                          : t("notifications.rejected"),
                      })
                    : translateNotificationMessage(meta?.message || "");
                const displayTitle = translateNotificationTitle(
                  meta?.title || fallbackTitle,
                  notification.type
                );
                const isUnread = !notification.read;

                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isUnread) markAsRead(notification.id);
                        const path =
                          sessionNotificationPath(notification.type, meta, profile?.role) ||
                          (meta?.project_id ? `/projects/${meta.project_id}` : null);
                        if (path) {
                          setIsOpen(false);
                          navigate(path);
                        }
                      }}
                      className={`w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[8px] text-start transition-colors ${
                        isUnread
                          ? "bg-[#f9f9f8] dark:bg-muted/50 hover:bg-[#f2f1ef] dark:hover:bg-muted"
                          : "bg-white dark:bg-card hover:bg-[#f6f5f3] dark:hover:bg-muted/40"
                      }`}
                    >
                      <span className="w-7 h-7 rounded-[7px] bg-primary/10 dark:bg-primary/15 grid place-items-center shrink-0 mt-0.5">
                        {getCompactIcon(notification.type, Boolean(meta?.project_id))}
                      </span>

                      <span className="flex-1 min-w-0">
                        <strong className="block text-[12.5px] font-semibold text-[#17171a] dark:text-foreground leading-[1.35] truncate">
                          {displayTitle}
                        </strong>
                        {fallbackMessage && (
                          <span className="block text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.45] line-clamp-2 mt-0.5 break-words">
                            {fallbackMessage}
                          </span>
                        )}
                        {meta?.project_id && (
                          <small className="block text-[11px] font-medium text-primary mt-1">
                            {t("notifications.projectNotification")}
                          </small>
                        )}
                      </span>

                      {isUnread && (
                        <i
                          aria-label="Unread"
                          className="w-[6px] h-[6px] rounded-full bg-primary shrink-0 mt-1.5"
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="py-8 text-center text-[12.5px] text-[#66666d]">
              {t("notifications.empty")}
            </div>
          )}
        </div>

        {/* Popover Footer */}
        <div className="border-t border-[#ebebeb] dark:border-border px-3 py-2 flex justify-center bg-white dark:bg-card">
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              navigate("/notifications");
            }}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline py-1"
          >
            <span>{t("notifications.showAll")}</span>
            <ArrowRight className="h-3.5 w-3.5 rtl-flip" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
