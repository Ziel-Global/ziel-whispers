import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  Clock,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Home,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { sessionNotificationPath } from "@/components/exceptions/exceptionUtils";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { formatNumber, formatRelativeTime } from "@/lib/formatters";
import { translateNotificationMessage, translateNotificationTitle } from "@/lib/notificationTranslator";

const ITEMS_PER_PAGE = 20;

export interface EmployeeNotificationsViewProps {
  notifications: any[] | undefined;
  isLoading: boolean;
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

function getRowIcon(type: string, isBulk?: boolean, hasProject?: boolean) {
  if (/^(timer|session|attendance|log|exception)\./.test(type)) {
    if (type.startsWith("exception.") || type === "log.rejected") return <AlertTriangle className="h-4 w-4 text-amber-600" />;
    return <Clock className="h-4 w-4 text-primary" />;
  }
  if (hasProject || isBulk || type === "task_created_bulk" || type === "action_item_created" || type === "project_update") {
    return <FolderKanban className="h-4 w-4 text-primary" />;
  }
  if (type.includes("leave")) return <Calendar className="h-4 w-4 text-primary" />;
  if (type.includes("remote") || type.includes("wfh")) return <Home className="h-4 w-4 text-indigo-600" />;
  if (type.includes("completed") || type.includes("resolved")) return <Check className="h-4 w-4 text-emerald-600" />;
  if (type.includes("blocker")) return <AlertTriangle className="h-4 w-4 text-rose-600" />;
  return <MessageSquare className="h-4 w-4 text-[#66666d]" />;
}

export function EmployeeNotificationsView({
  notifications,
  isLoading,
  unreadCount,
  markAsRead,
  markAllAsRead,
}: EmployeeNotificationsViewProps) {
  const { t } = useTranslation(["communication", "common"]);
  const navigate = useNavigate();
  const [currentPage, setCurrentPage] = useState(1);

  const list = notifications || [];
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + ITEMS_PER_PAGE, totalItems);
  const paginated = list.slice(startIndex, endIndex);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
            {t("communication:notifications.title")}
          </h1>
          <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
            {unreadCount > 0
              ? t("communication:notifications.unreadCount", { count: formatNumber(unreadCount) })
              : t("communication:notifications.allCaughtUp")}
          </p>
        </div>

        {unreadCount > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => markAllAsRead()}
            className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-medium border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] text-[#17171a] dark:text-foreground shrink-0"
          >
            {t("communication:notifications.markAllAsRead")}
          </Button>
        )}
      </div>

      {/* Unified Card List */}
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card overflow-hidden">
        {isLoading ? (
          <div className="py-12 text-center text-[13px] text-[#66666d]">
            {t("communication:notifications.loading")}
          </div>
        ) : totalItems === 0 ? (
          <div className="py-14 px-6 flex flex-col items-center justify-center text-center gap-2.5">
            <PortalFeatureIcon tone="brand" size="md">
              <Bell className="h-[18px] w-[18px]" />
            </PortalFeatureIcon>
            <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] mt-1">
              {t("communication:notifications.emptyTitle")}
            </h2>
            <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground max-w-sm">
              {t("communication:notifications.emptyDescription")}
            </p>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-[#ebebeb] dark:divide-border p-1.5">
              {paginated.map((notification) => {
                const meta = notification.metadata as {
                  title?: string;
                  message?: string;
                  project_id?: string;
                  is_bulk?: boolean;
                  leave_type?: string;
                  days?: number;
                };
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
                    : t("communication:notifications.leaveDaysPartPlural", {
                        count: formatNumber(meta.days),
                      })
                  : "";
                const displayMessage =
                  !meta?.message &&
                  (notification.type === "leave.approved" || notification.type === "leave.rejected")
                    ? t("communication:notifications.leaveFallbackMessage", {
                        type: meta?.leave_type || t("communication:notifications.leaveTypeDefault"),
                        daysPart,
                        outcome: notification.type.endsWith("approved")
                          ? t("communication:notifications.approved")
                          : t("communication:notifications.rejected"),
                      })
                    : translateNotificationMessage(meta?.message);
                const displayTitle = translateNotificationTitle(
                  meta?.title || fallbackTitle,
                  notification.type
                );

                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isUnread) markAsRead(notification.id);
                        const path = sessionNotificationPath(notification.type, meta, "employee") || (meta?.project_id ? `/projects/${meta.project_id}` : null);
                        if (path) navigate(path);
                      }}
                      className={`w-full flex items-start gap-3 px-3.5 py-3.5 rounded-[9px] text-start transition-colors ${
                        isUnread
                          ? "bg-[#f9f9f8] dark:bg-muted/50 hover:bg-[#f2f1ef] dark:hover:bg-muted"
                          : "bg-white dark:bg-card hover:bg-[#f6f5f3] dark:hover:bg-muted/40"
                      }`}
                    >
                      <span className="w-9 h-9 rounded-[9px] bg-primary/10 dark:bg-primary/15 grid place-items-center shrink-0 mt-0.5">
                        {getRowIcon(notification.type, meta?.is_bulk, Boolean(meta?.project_id))}
                      </span>

                      <span className="flex-1 min-w-0 space-y-0.5">
                        <strong className="block text-[13.5px] font-semibold text-[#17171a] dark:text-foreground leading-[1.35]">
                          {displayTitle}
                        </strong>
                        {displayMessage && (
                          <span className="block text-[12.5px] text-[#66666d] dark:text-muted-foreground leading-[1.5]">
                            {displayMessage}
                          </span>
                        )}
                        {meta?.project_id && (
                          <small className="block text-[11.5px] font-medium text-primary pt-0.5">
                            {t("communication:notifications.projectNotification")}
                          </small>
                        )}
                      </span>

                      <span className="flex items-center gap-2 shrink-0 pt-0.5">
                        <time className="text-[11.5px] text-[#66666d] dark:text-muted-foreground whitespace-nowrap">
                          {formatRelativeTime(notification.triggered_at)}
                        </time>
                        {isUnread && (
                          <i
                            aria-label="Unread"
                            className="w-[6px] h-[6px] rounded-full bg-primary shrink-0"
                          />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#ebebeb] dark:border-border text-[12px] text-[#66666d] dark:text-muted-foreground">
                <span className="tabular-nums">
                  {t("communication:notifications.showingRange", {
                    start: formatNumber(startIndex + 1),
                    end: formatNumber(endIndex),
                    total: formatNumber(totalItems),
                  })}
                </span>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="h-[34px] rounded-[8px] border-[#ebebeb] dark:border-border text-[12px]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 me-1 rtl-flip" />
                    {t("communication:notifications.previous")}
                  </Button>
                  <span className="px-2 tabular-nums">
                    Page {formatNumber(safePage)} of {formatNumber(totalPages)}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="h-[34px] rounded-[8px] border-[#ebebeb] dark:border-border text-[12px]"
                  >
                    {t("communication:notifications.next")}
                    <ChevronRight className="h-3.5 w-3.5 ms-1 rtl-flip" />
                  </Button>
                </div>
              </footer>
            )}
          </>
        )}
      </section>
    </div>
  );
}
