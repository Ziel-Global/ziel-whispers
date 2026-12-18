"use client";
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber, formatRelativeTime } from "@/lib/formatters";
import { translateNotificationTitle, translateNotificationMessage } from "@/lib/notificationTranslator";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/lib/notifications";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { LayoutGrid, Calendar, Home, Check, AlertTriangle, Bell, ChevronLeft, ChevronRight } from "lucide-react";
import { EmployeeNotificationsView } from "@/components/employee/notifications/EmployeeNotificationsView";

const getNotificationBadge = (type: string, isBulk?: boolean) => {
  if (isBulk || type === "task_created_bulk" || type === "action_item_created" || type === "project_update") {
    return {
      bg: "bg-[#FDECE3]",
      color: "text-[#EB5A1E]",
      icon: <LayoutGrid className="h-4.5 w-4.5 text-[#EB5A1E]" />,
    };
  }
  if (type.includes("leave")) {
    return {
      bg: "bg-[#EAF3FF]",
      color: "text-[#1C6FC9]",
      icon: <Calendar className="h-4.5 w-4.5 text-[#1C6FC9]" />,
    };
  }
  if (type.includes("remote") || type.includes("wfh")) {
    return {
      bg: "bg-[#F6E6FF]",
      color: "text-[#9333EA]",
      icon: <Home className="h-4.5 w-4.5 text-[#9333EA]" />,
    };
  }
  if (type.includes("completed") || type.includes("resolved")) {
    return {
      bg: "bg-[#DFF6E4]",
      color: "text-[#1FAA59]",
      icon: <Check className="h-4.5 w-4.5 text-[#1FAA59]" />,
    };
  }
  if (type.includes("blocker")) {
    return {
      bg: "bg-[#FDECEC]",
      color: "text-[#C23A3A]",
      icon: <AlertTriangle className="h-4.5 w-4.5 text-[#C23A3A]" />,
    };
  }
  return {
    bg: "bg-[#EAF3FF]",
    color: "text-[#1C6FC9]",
    icon: <Bell className="h-4.5 w-4.5 text-[#1C6FC9]" />,
  };
};

const ITEMS_PER_PAGE = 20;

export default function NotificationsPage() {
  const { t } = useTranslation(["communication", "common"]);
  const { profile } = useAuth();
  const { notifications, isLoading, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const navigate = useNavigate();

  const [currentPage, setCurrentPage] = useState(1);

  if (profile?.role === "employee") {
    return (
      <EmployeeNotificationsView
        notifications={notifications}
        isLoading={isLoading}
        unreadCount={unreadCount}
        markAsRead={markAsRead}
        markAllAsRead={markAllAsRead}
      />
    );
  }

  const totalItems = notifications?.length || 0;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + ITEMS_PER_PAGE, totalItems);

  const paginatedNotifications = notifications?.slice(startIndex, endIndex) || [];

  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden">
      {/* Page Header */}
      <PageHeader
        title={t("communication:notifications.title")}
        subtitle={unreadCount > 0 ? t("communication:notifications.unreadCount", { count: formatNumber(unreadCount) }) : t("communication:notifications.allCaughtUp")}
        actions={
          notifications && notifications.length > 0 && (
            <button
              type="button"
              onClick={() => markAllAsRead()}
              className="flex items-center gap-2 bg-white border border-black/[0.08] hover:bg-[#F6F5F3] text-[#4B4B52] font-semibold rounded-[10px] px-4 py-2 text-[13px] transition-colors shadow-sm whitespace-nowrap"
            >
              {t("communication:notifications.markAllAsRead")}
            </button>
          )
        }
      />

      {/* Notifications List */}
      {isLoading ? (
        <EmptyState isLoading message={t("communication:notifications.loading")} />
      ) : totalItems > 0 ? (
        <div className="flex flex-col flex-1 min-h-0 gap-3 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pe-0.5">
          {paginatedNotifications.map((notification) => {
            const meta = notification.metadata as { title?: string; message?: string; project_id?: string; is_bulk?: boolean; leave_type?: string; days?: number };
            const badge = getNotificationBadge(notification.type, meta?.is_bulk);
            const isUnread = !notification.read;
            const fallbackTitle =
              notification.type === "leave.approved"
                ? t("communication:notifications.leaveApprovedTitle")
                : notification.type === "leave.rejected"
                ? t("communication:notifications.leaveRejectedTitle")
                : notification.type === "leave.balance_exhausted"
                ? t("communication:notifications.leaveExhaustedTitle")
                : notification.type;
            const daysPart = meta?.days
              ? meta.days === 1
                ? t("communication:notifications.leaveDaysPart", { count: formatNumber(meta.days) })
                : t("communication:notifications.leaveDaysPartPlural", { count: formatNumber(meta.days) })
              : "";
            const displayMessage =
              !meta?.message && (notification.type === "leave.approved" || notification.type === "leave.rejected")
                ? t("communication:notifications.leaveFallbackMessage", {
                    type: meta?.leave_type || t("communication:notifications.leaveTypeDefault"),
                    daysPart,
                    outcome: notification.type.endsWith("approved")
                      ? t("communication:notifications.approved")
                      : t("communication:notifications.rejected"),
                  })
                : translateNotificationMessage(meta?.message);
            const displayTitle = translateNotificationTitle(meta?.title || fallbackTitle, notification.type);

            return (
              <div
                key={notification.id}
                onClick={() => {
                  if (isUnread) markAsRead(notification.id);
                  if (meta?.project_id) navigate(`/projects/${meta.project_id}`);
                }}
                className={`p-4 sm:p-5 rounded-[12px] cursor-pointer transition-all flex items-start gap-4 shadow-sm ${
                  isUnread
                    ? "bg-[#EAF3FF]/40 border border-[#1C6FC9]/25 hover:bg-[#EAF3FF]/60"
                    : "bg-white border border-black/[0.08] hover:bg-[#F6F5F3]/60"
                }`}
              >
                {/* Icon Box */}
                <div className={`w-[38px] h-[38px] rounded-[10px] ${badge.bg} flex items-center justify-center shrink-0`}>
                  {badge.icon}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <p className={`text-[14px] font-bold ${isUnread ? "text-[#17171A]" : "text-[#4B4B52]"}`}>
                      {displayTitle}
                    </p>
                    <span className="text-[12px] text-[#8B8B92] whitespace-nowrap shrink-0">
                      {formatRelativeTime(notification.triggered_at)}
                    </span>
                  </div>

                  {displayMessage && (
                    <p className="text-[13px] text-[#4B4B52] leading-relaxed">{displayMessage}</p>
                  )}

                  {meta?.project_id && (
                    <span className="text-[12.5px] text-[#1C6FC9] font-semibold hover:underline mt-1.5 inline-block">
                      {t("communication:notifications.projectNotification")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          </div>

          {/* Pagination Toolbar */}
          {totalPages > 1 && (
            <div className="shrink-0 flex items-center justify-between bg-white border border-black/[0.08] rounded-[14px] px-5 py-3 shadow-sm text-[13px] text-[#4B4B52]">
              <span className="text-[#8B8B92]">
                {t("communication:notifications.showingRange", {
                  start: formatNumber(startIndex + 1),
                  end: formatNumber(endIndex),
                  total: formatNumber(totalItems),
                })}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={currentPage === 1}
                  className="flex items-center gap-1 bg-white border border-black/[0.08] hover:bg-[#F6F5F3] disabled:opacity-40 text-[#4B4B52] font-semibold rounded-[8px] px-3 py-1.5 text-[12.5px] transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-3.5 w-3.5 rtl-flip" /> {t("communication:notifications.previous")}
                </button>

                {Array.from({ length: totalPages }).map((_, idx) => {
                  const pageNum = idx + 1;
                  const isActive = pageNum === currentPage;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-8 w-8 rounded-[8px] text-[12.5px] font-bold transition-all shadow-sm ${
                        isActive
                          ? "bg-[#17171A] text-white"
                          : "bg-white border border-black/[0.08] text-[#4B4B52] hover:bg-[#F6F5F3]"
                      }`}
                    >
                      {formatNumber(pageNum)}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="flex items-center gap-1 bg-white border border-black/[0.08] hover:bg-[#F6F5F3] disabled:opacity-40 text-[#4B4B52] font-semibold rounded-[8px] px-3 py-1.5 text-[12.5px] transition-colors shadow-sm"
                >
                  {t("communication:notifications.next")} <ChevronRight className="h-3.5 w-3.5 rtl-flip" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={<Bell className="h-6 w-6 text-[#8B8B92]" />}
          title={t("communication:notifications.emptyTitle")}
          description={t("communication:notifications.emptyDescription")}
          className="p-16"
        />
      )}
    </div>
  );
}

