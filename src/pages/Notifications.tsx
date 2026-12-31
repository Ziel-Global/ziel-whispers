import { Fragment, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Home,
  LayoutGrid,
  Mail,
  Search,
  Settings,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { EmployeeNotificationsView } from "@/components/employee/notifications/EmployeeNotificationsView";
import { useAuth } from "@/contexts/AuthContext";
import { sessionNotificationPath } from "@/components/exceptions/exceptionUtils";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { useNotifications } from "@/lib/notifications";
import {
  formatDate,
  formatNumber,
  formatRelativeTime,
} from "@/lib/formatters";
import {
  translateNotificationMessage,
  translateNotificationTitle,
} from "@/lib/notificationTranslator";
import { NotificationsView } from "@/components/admin/NotificationsView";
import { useAdminUi } from "@/components/admin/kit";
import "@/styles/zielRedesign.css";

type NotificationFilter = "All" | "Unread" | "Action required";
type NotificationCategory =
  | "All categories"
  | "Tasks"
  | "Leave"
  | "Attendance"
  | "Projects"
  | "System";

interface NormalizedNotification {
  id: string;
  title: string;
  message: string;
  category: Exclude<NotificationCategory, "All categories">;
  read: boolean;
  triggeredAt: string;
  dateKey: string;
  dateGroupLabel: string;
  relativeTime: string;
  tone: "orange" | "blue" | "green" | "red" | "purple";
  type: string;
  projectId?: string;
  path?: string | null;
}

const ITEMS_PER_PAGE = 20;

function inferCategory(
  type: string,
  isBulk?: boolean
): Exclude<NotificationCategory, "All categories"> {
  const t = (type || "").toLowerCase();
  if (t.includes("leave") || t.includes("remote") || t.includes("wfh")) return "Leave";
  if (/^(timer|session|exception)\./.test(t)) return "Attendance";
  if (t.includes("attendance") || t.includes("clock") || t.includes("log")) return "Attendance";
  if (isBulk || t.includes("task") || t.includes("blocker") || t.includes("action_item")) {
    return "Tasks";
  }
  if (t.includes("project")) return "Projects";
  return "System";
}

function getCategoryTone(
  type: string,
  category: Exclude<NotificationCategory, "All categories">
): "orange" | "blue" | "green" | "red" | "purple" {
  const t = (type || "").toLowerCase();
  if (t.includes("blocker") || t.includes("rejected") || t.includes("exhausted")) return "red";
  if (t.includes("completed") || t.includes("resolved") || t.includes("approved")) return "green";
  if (t.includes("remote") || t.includes("wfh")) return "purple";
  if (category === "Leave" || category === "Attendance") return "blue";
  return "orange";
}

function CategoryIcon({ type, category }: { type: string; category: string }) {
  const t = (type || "").toLowerCase();
  if (t.includes("blocker")) return <AlertTriangle className="h-4 w-4" />;
  if (t.includes("completed") || t.includes("resolved")) return <Check className="h-4 w-4" />;
  if (t.includes("remote") || t.includes("wfh")) return <Home className="h-4 w-4" />;
  if (category === "Leave") return <Calendar className="h-4 w-4" />;
  if (category === "Tasks" || category === "Projects") return <LayoutGrid className="h-4 w-4" />;
  return <Bell className="h-4 w-4" />;
}

export default function NotificationsPage() {
  const { t } = useTranslation(["communication", "common"]);
  const { profile } = useAuth();
  const adminUi = useAdminUi();
  const navigate = useNavigate();
  const { notifications, isLoading, unreadCount, markAsRead, markAsUnread, markAllAsRead } =
    useNotifications();

  const [filterMode, setFilterMode] = useState<NotificationFilter>("All");
  const [categoryFilter, setCategoryFilter] =
    useState<NotificationCategory>("All categories");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [activeNotif, setActiveNotif] = useState<NormalizedNotification | null>(
    null
  );

  const todayPKT = getPKTDateString();
  const yesterdayPKT = useMemo(() => {
    const ms = Date.parse(`${todayPKT}T00:00:00Z`) - 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }, [todayPKT]);

  const normalized = useMemo<NormalizedNotification[]>(() => {
    return (notifications || []).map((n) => {
      const meta = (n.metadata || {}) as {
        title?: string;
        message?: string;
        project_id?: string;
        is_bulk?: boolean;
        leave_type?: string;
        days?: number;
      };
      const fallbackTitle =
        n.type === "leave.approved"
          ? t("communication:notifications.leaveApprovedTitle")
          : n.type === "leave.rejected"
          ? t("communication:notifications.leaveRejectedTitle")
          : n.type === "leave.balance_exhausted"
          ? t("communication:notifications.leaveExhaustedTitle")
          : n.type;
      const daysPart = meta?.days
        ? meta.days === 1
          ? t("communication:notifications.leaveDaysPart", {
              count: formatNumber(meta.days),
            })
          : t("communication:notifications.leaveDaysPartPlural", {
              count: formatNumber(meta.days),
            })
        : "";
      const message =
        !meta?.message &&
        (n.type === "leave.approved" || n.type === "leave.rejected")
          ? t("communication:notifications.leaveFallbackMessage", {
              type: meta?.leave_type || t("communication:notifications.leaveTypeDefault"),
              daysPart,
              outcome: n.type.endsWith("approved")
                ? t("communication:notifications.approved")
                : t("communication:notifications.rejected"),
            })
          : translateNotificationMessage(meta?.message) || "";
      const title = translateNotificationTitle(
        meta?.title || fallbackTitle,
        n.type
      );

      const category = inferCategory(n.type, meta?.is_bulk);
      const tone = getCategoryTone(n.type, category);
      const ts = n.triggered_at ? Date.parse(n.triggered_at) : Date.now();
      const dateKey = Number.isFinite(ts)
        ? new Date(ts + 5 * 3600000).toISOString().slice(0, 10)
        : todayPKT;
      const dateGroupLabel =
        dateKey === todayPKT
          ? "Today"
          : dateKey === yesterdayPKT
          ? "Yesterday"
          : formatDate(dateKey, "d MMM yyyy");

      return {
        id: n.id,
        title,
        message,
        category,
        read: Boolean(n.read),
        triggeredAt: n.triggered_at,
        dateKey,
        dateGroupLabel,
        relativeTime: formatRelativeTime(n.triggered_at),
        tone,
        type: n.type,
        projectId: meta?.project_id,
        path: sessionNotificationPath(n.type, meta, profile?.role),
      };
    });
  }, [notifications, t, todayPKT, yesterdayPKT, profile?.role]);

  // Keep Employee Portal view untouched for employee role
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

  const actionRequiredCount = normalized.filter(
    (n) => !n.read && (n.category === "Leave" || n.category === "Tasks")
  ).length;

  const filtered = normalized.filter((n) => {
    if (filterMode === "Unread" && n.read) return false;
    if (
      filterMode === "Action required" &&
      !(n.category === "Leave" || n.category === "Tasks")
    ) {
      return false;
    }
    if (categoryFilter !== "All categories" && n.category !== categoryFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (q && !`${n.title} ${n.message} ${n.category}`.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const pageItems = filtered.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  const pageNums = Array.from(
    new Set(
      [1, totalPages, safePage - 1, safePage, safePage + 1].filter(
        (p) => p >= 1 && p <= totalPages
      )
    )
  ).sort((a, b) => a - b);

  const getDestination = (item: NormalizedNotification) => {
    if (item.path) {
      return { label: item.path.startsWith("/exceptions") ? "Open Review" : "Open", path: item.path };
    }
    if (item.projectId) {
      return { label: "Open Project", path: `/projects/${item.projectId}` };
    }
    if (item.category === "Leave") {
      return { label: "Open Leave Approvals", path: "/leave/requests" };
    }
    if (item.category === "Attendance") {
      return { label: "Open Daily Logs", path: "/logs/all" };
    }
    if (item.category === "Tasks" || item.category === "Projects") {
      return { label: "Open Projects", path: "/projects" };
    }
    return { label: "Open Announcements", path: "/announcements" };
  };

  if (adminUi) {
    return (
      <NotificationsView
        notes={normalized}
        loading={isLoading}
        setRead={(id, read) => (read ? markAsRead(id) : markAsUnread(id))}
        readAll={() => markAllAsRead()}
        target={getDestination}
      />
    );
  }

  const handleOpenNotification = (item: NormalizedNotification) => {
    if (!item.read) markAsRead(item.id);
    setActiveNotif({ ...item, read: true });
  };

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML notificationPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Notifications</h1>
          <p>Updates, reminders and actions across your workspace.</p>
        </div>

        <div className="zr-head-actions">
          <button
            type="button"
            className="zr-btn"
            disabled={unreadCount === 0}
            onClick={() => markAllAsRead()}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Mark all as read
          </button>

          {profile?.role === "admin" && (
            <button
              type="button"
              className="zr-btn"
              onClick={() => navigate("/settings?section=notifications")}
            >
              <Settings className="h-3.5 w-3.5" />
              Preferences
            </button>
          )}
        </div>
      </div>

      {/* 2. 3-Column KPI Strip */}
      <div className="zr-grid3">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Total notifications</span>
            <span className="zr-stat-icon blue">
              <Bell className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(normalized.length)}</div>
          <div className="zr-stat-bottom">
            <span>All records</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Unread</span>
            <span className="zr-stat-icon orange">
              <Mail className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(unreadCount)}</div>
          <div className="zr-stat-bottom">
            <span>Requires review</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Action required</span>
            <span className="zr-stat-icon red">
              <Flag className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(actionRequiredCount)}</div>
          <div className="zr-stat-bottom">
            <span>Unread approval or task alerts</span>
          </div>
        </div>
      </div>

      {/* 3. Main Notifications Card */}
      <section className="zr-card zr-section-gap overflow-hidden">
        <div className="zr-table-toolbar">
          <div className="zr-seg" role="group" aria-label="Filter notifications">
            {(["All", "Unread", "Action required"] as NotificationFilter[]).map(
              (mode) => (
                <button
                  key={mode}
                  type="button"
                  className={filterMode === mode ? "active" : ""}
                  onClick={() => {
                    setFilterMode(mode);
                    setCurrentPage(1);
                  }}
                >
                  {mode}
                </button>
              )
            )}
          </div>

          <span className="zr-spacer" />

          <div className="zr-searchbox">
            <Search className="h-3.5 w-3.5" />
            <input
              type="search"
              aria-label="Search notifications"
              placeholder="Search notifications..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <select
            aria-label="Category"
            className="zr-select"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as NotificationCategory);
              setCurrentPage(1);
            }}
          >
            {(
              [
                "All categories",
                "Tasks",
                "Leave",
                "Attendance",
                "Projects",
                "System",
              ] as NotificationCategory[]
            ).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <div className="p-4 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : pageItems.length > 0 ? (
          <div>
            {pageItems.map((item, idx) => {
              const prev = pageItems[idx - 1];
              const showDateHeader = !prev || prev.dateGroupLabel !== item.dateGroupLabel;
              return (
                <Fragment key={item.id}>
                  {showDateHeader && (
                    <div className="zr-notification-date">
                      {item.dateGroupLabel}
                    </div>
                  )}
                  <div
                    className={`zr-notification-row ${!item.read ? "unread" : ""}`}
                    onClick={() => handleOpenNotification(item)}
                  >
                    <div className={`zr-ico-box ${item.tone}`}>
                      <CategoryIcon type={item.type} category={item.category} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <h4>{item.title}</h4>
                      {item.message && <p>{item.message}</p>}
                      <small>
                        {item.category} · {item.relativeTime}
                      </small>
                    </div>

                    {!item.read && <span className="zr-notice-dot" />}

                    {!item.read && (
                      <button
                        type="button"
                        className="zr-icon-btn"
                        title="Mark as read"
                        aria-label="Mark as read"
                        onClick={(e) => {
                          e.stopPropagation();
                          markAsRead(item.id);
                        }}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </Fragment>
              );
            })}
          </div>
        ) : (
          <div className="py-12 text-center">
            <Bell className="h-6 w-6 text-[#9a9ca2] mx-auto mb-2" />
            <p className="text-[13px] font-semibold text-[#222225]">
              You are all caught up
            </p>
            <p className="text-[11.5px] text-[#737579] mt-1">
              No notifications match these filters.
            </p>
          </div>
        )}

        <div className="zr-table-footer">
          <span>
            Showing {filtered.length ? startIdx + 1 : 0}–
            {Math.min(startIdx + ITEMS_PER_PAGE, filtered.length)} of{" "}
            {formatNumber(filtered.length)} notifications
          </span>

          <div className="zr-pager">
            <button
              type="button"
              className="zr-page-num"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            {pageNums.map((n, idx) => (
              <span key={n} className="inline-flex items-center gap-1">
                {idx > 0 && n - pageNums[idx - 1] > 1 && (
                  <span className="px-1 text-[#9a9ca2]">…</span>
                )}
                <button
                  type="button"
                  className={`zr-page-num ${n === safePage ? "active" : ""}`}
                  onClick={() => setCurrentPage(n)}
                >
                  {n}
                </button>
              </span>
            ))}
            <button
              type="button"
              className="zr-page-num"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Notification Detail Modal */}
      <Dialog
        open={!!activeNotif}
        onOpenChange={(open) => !open && setActiveNotif(null)}
      >
        <DialogContent className="zr-page max-w-md p-0 overflow-hidden">
          {activeNotif && (() => {
            const dest = getDestination(activeNotif);
            return (
              <>
                <DialogHeader className="px-5 py-4 border-b border-[#e9e8e5]">
                  <DialogTitle className="text-base font-semibold text-[#1a1b1e]">
                    {activeNotif.title}
                  </DialogTitle>
                </DialogHeader>

                <div className="px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <span className="zr-pill">{activeNotif.category}</span>
                    <span className="text-[11px] text-[#737579]">
                      {activeNotif.relativeTime}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#393b3e] mt-4 leading-relaxed">
                    {activeNotif.message || "No additional message details."}
                  </p>
                </div>

                <div className="px-5 py-3 border-t border-[#e9e8e5] flex items-center justify-end gap-2 bg-[#fbfaf8]">
                  <button
                    type="button"
                    className="zr-btn"
                    onClick={() => setActiveNotif(null)}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className="zr-btn primary"
                    onClick={() => {
                      setActiveNotif(null);
                      navigate(dest.path);
                    }}
                  >
                    {dest.label}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
