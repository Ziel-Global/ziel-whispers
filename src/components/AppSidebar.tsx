import { TruncatedTitle } from "@/components/ui/truncated-title";
import {
  LayoutDashboard,
  Users,
  FileText,
  Clock,
  Calendar,
  FolderKanban,
  BarChart3,
  Megaphone,
  Settings,
  ClipboardList,
  GitBranch,
  Briefcase,
  Send,
  CalendarCheck,
  Shield,
  User,
  Bell,
  ChevronDown,
  LayoutGrid,
  TrendingUp,
  ListChecks,
  AlertCircle,
  CheckSquare,
  MessageSquare,
  ShieldCheck,
  Building2,
  Network,
} from "lucide-react";
import { useLocation, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { NavLink } from "@/components/NavLink";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toArabicDigits } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { toSlug } from "@/lib/utils";
import { isProjectVisibleToClientPortal } from "@/lib/workflow";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

interface NavSection {
  label: string;
  items: {
    title: string;
    url: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}

const CLIENT_NAV_GROUPS: {
  labelKey: string;
  items: {
    labelKey: string;
    value: string;
    icon: React.ComponentType<{ className?: string }>;
    countKey?: string;
  }[];
}[] = [
  {
    labelKey: "sidebar.clientGroups.project",
    items: [
      { labelKey: "sidebar.clientGroups.overview", value: "overview", icon: LayoutGrid },
      { labelKey: "sidebar.clientGroups.phaseProgress", value: "phase-progress", icon: TrendingUp },
    ],
  },
  {
    labelKey: "sidebar.clientGroups.work",
    items: [
      { labelKey: "sidebar.clientGroups.tasks", value: "tasks", icon: ListChecks, countKey: "tasks" },
      { labelKey: "sidebar.clientGroups.blockers", value: "blockers", icon: AlertCircle, countKey: "blockers" },
      { labelKey: "sidebar.clientGroups.actionItems", value: "action-items", icon: CheckSquare, countKey: "actionItems" },
    ],
  },
  {
    labelKey: "sidebar.clientGroups.collaboration",
    items: [
      { labelKey: "sidebar.clientGroups.projectUpdates", value: "status-updates", icon: MessageSquare },
      { labelKey: "sidebar.clientGroups.resources", value: "resources", icon: Users, countKey: "resources" },
    ],
  },
];

export function AppSidebar() {
  const { profile, user, tenant, branding, isSSA, platformRole } = useAuth();
  const { isRtl } = useLanguage();
  const { t } = useTranslation("shell");
  const features = useTenantFeatures();
  const { state, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const navigate = useNavigate();
  const switcherRef = useRef<HTMLDivElement>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  useEffect(() => {
    setOpenMobile(false);
  }, [location.pathname, setOpenMobile]);

  const role = profile?.role;
  const isClient = profile?.designation === "Client" || profile?.designation === "Client Member";
  const isAdminOrManager = role === "admin" || role === "hr_manager" || role === "project_manager";

  const sections = useMemo<NavSection[]>(() => {
    // Dedicated Super Super Admin (Platform Owner) Navigation:
    // Completely replaces tenant-internal HR, leave, attendance, and project administration
    if (isSSA) {
      return [
        {
          label: "PLATFORM MANAGEMENT",
          items: [
            { title: "Dashboard", url: "/super-admin/dashboard", icon: LayoutDashboard },
            { title: "Tenants", url: "/super-admin/tenants", icon: Building2 },
            { title: "SSA Sub-Admins", url: "/super-admin/admins", icon: ShieldCheck },
            { title: "Analytics & Reports", url: "/super-admin/analytics", icon: BarChart3 },
          ],
        },
        {
          label: "SYSTEM",
          items: [
            { title: "Settings", url: "/super-admin/settings", icon: Settings },
          ],
        },
      ];
    }

    const getBase = (): NavSection[] => {
      if (isClient) {
        return [
          {
            label: t("sidebar.sections.portal"),
            items: [
              { title: t("sidebar.items.myProjects"), url: "/projects", icon: FolderKanban },
              { title: t("sidebar.items.announcements"), url: "/announcements", icon: Megaphone },
              { title: t("sidebar.items.notifications"), url: "/notifications", icon: Bell },
            ],
          },
        ];
      }

      if (features.isAttendanceOnly) {
        if (role === "admin") {
          return [
            {
              label: t("sidebar.sections.overview"),
              items: [
                { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
              ],
            },
            {
              label: t("sidebar.sections.management"),
              items: [
                { title: t("sidebar.items.activeUsers"), url: "/employees", icon: Users },
                { title: t("sidebar.items.attendanceAdmin"), url: "/attendance", icon: Clock },
              ],
            },
            {
              label: t("sidebar.sections.tools"),
              items: [
                { title: t("sidebar.items.reports"), url: "/reports", icon: BarChart3 },
                { title: t("sidebar.items.profile"), url: "/profile", icon: User },
              ],
            },
            {
              label: t("sidebar.sections.system"),
              items: [
                { title: t("sidebar.items.settings"), url: "/settings", icon: Settings },
              ],
            },
          ];
        }

        if (role === "hr_manager") {
          return [
            {
              label: t("sidebar.sections.overview"),
              items: [
                { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
              ],
            },
            {
              label: t("sidebar.sections.management"),
              items: [
                { title: t("sidebar.items.attendanceAdmin"), url: "/attendance", icon: Clock },
              ],
            },
            {
              label: t("sidebar.sections.myWorkspace"),
              items: [
                { title: t("sidebar.items.myAttendance"), url: "/attendance/my", icon: Clock },
              ],
            },
            {
              label: t("sidebar.sections.tools"),
              items: [
                { title: t("sidebar.items.reports"), url: "/reports", icon: BarChart3 },
                { title: t("sidebar.items.profile"), url: "/profile", icon: User },
              ],
            },
          ];
        }

        return [
          {
            label: t("sidebar.sections.overview"),
            items: [
              { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
            ],
          },
          {
            label: t("sidebar.sections.myWorkspace"),
            items: [
              { title: t("sidebar.items.myAttendance"), url: "/attendance/my", icon: Clock },
            ],
          },
          {
            label: t("sidebar.sections.tools"),
            items: [
              { title: t("sidebar.items.profile"), url: "/profile", icon: User },
            ],
          },
        ];
      }

    if (role === "admin") {
      return [
        {
          label: t("sidebar.sections.overview"),
          items: [
            { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
          ],
        },
        {
          label: t("sidebar.sections.management"),
          items: [
            { title: t("sidebar.items.activeUsers"), url: "/employees", icon: Users },
            { title: t("sidebar.items.attendanceAdmin"), url: "/attendance", icon: Clock },
            { title: t("sidebar.items.employeesDailyLog"), url: "/logs/all", icon: FileText },
            { title: t("sidebar.items.teamActivity"), url: "/team-activity", icon: Network },
            { title: t("sidebar.items.leaveApprovals"), url: "/leave/requests", icon: Calendar },
            { title: t("sidebar.items.projects"), url: "/projects", icon: FolderKanban },
            { title: t("sidebar.items.clients"), url: "/clients", icon: Briefcase },
          ],
        },
        {
          label: t("sidebar.sections.analyticsBi"),
          items: [
            { title: t("sidebar.items.executiveControlRoom"), url: "/analytics", icon: BarChart3 },
            { title: t("sidebar.items.departmentHub"), url: "/analytics/department", icon: LayoutGrid },
            { title: t("sidebar.items.teamOperationsDeck"), url: "/analytics/team", icon: Users },
          ],
        },
        {
          label: t("sidebar.sections.tools"),
          items: [
            { title: t("sidebar.items.reports"), url: "/reports", icon: BarChart3 },
            { title: t("sidebar.items.announcements"), url: "/announcements", icon: Megaphone },
            { title: t("sidebar.items.notifications"), url: "/notifications", icon: Bell },
          ],
        },
        {
          label: t("sidebar.sections.system"),
          items: [
            { title: t("sidebar.items.settings"), url: "/settings", icon: Settings },
            { title: t("sidebar.items.workflow"), url: "/workflow-templates", icon: GitBranch },
            { title: t("sidebar.items.auditLog"), url: "/audit", icon: Shield },
          ],
        },
      ];
    }

    if (role === "hr_manager") {
      return [
        {
          label: t("sidebar.sections.overview"),
          items: [
            { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
          ],
        },
        {
          label: t("sidebar.sections.management"),
          items: [
            { title: t("sidebar.items.attendanceAdmin"), url: "/attendance", icon: Clock },
            { title: t("sidebar.items.employeesDailyLog"), url: "/logs/all", icon: FileText },
            { title: t("sidebar.items.teamActivity"), url: "/team-activity", icon: Network },
            { title: t("sidebar.items.leaveApprovals"), url: "/leave/requests", icon: Calendar },
          ],
        },
        {
          label: t("sidebar.sections.myWorkspace"),
          items: [
            { title: t("sidebar.items.clockInOut"), url: "/attendance/my", icon: Clock },
            { title: t("sidebar.items.submitLog"), url: "/logs/submit", icon: Send },
            { title: t("sidebar.items.myLogs"), url: "/logs/my", icon: ClipboardList },
            { title: t("sidebar.items.myAttendance"), url: "/attendance/my", icon: Clock },
            { title: t("sidebar.items.leaveAndRequests"), url: "/leave/my", icon: CalendarCheck },
          ],
        },
        {
          label: t("sidebar.sections.tools"),
          items: [
            { title: t("sidebar.items.analytics"), url: "/analytics", icon: BarChart3 },
            { title: t("sidebar.items.reports"), url: "/reports", icon: BarChart3 },
            { title: t("sidebar.items.announcements"), url: "/announcements", icon: Megaphone },
            { title: t("sidebar.items.notifications"), url: "/notifications", icon: Bell },
          ],
        },
      ];
    }

    if (role === "project_manager") {
      return [
        {
          label: t("sidebar.sections.overview"),
          items: [
            { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
          ],
        },
        {
          label: t("sidebar.sections.management"),
          items: [
            { title: t("sidebar.items.projects"), url: "/projects", icon: FolderKanban },
            { title: t("sidebar.items.logsReview"), url: "/logs/all", icon: FileText },
            { title: t("sidebar.items.teamActivity"), url: "/team-activity", icon: Network },
            { title: t("sidebar.items.clients"), url: "/clients", icon: Briefcase },
            { title: t("sidebar.items.workflow"), url: "/workflow-templates", icon: GitBranch },
          ],
        },
        {
          label: t("sidebar.sections.myWorkspace"),
          items: [
            { title: t("sidebar.items.clockInOut"), url: "/attendance/my", icon: Clock },
            { title: t("sidebar.items.submitLog"), url: "/logs/submit", icon: Send },
            { title: t("sidebar.items.myLogs"), url: "/logs/my", icon: ClipboardList },
            { title: t("sidebar.items.myAttendance"), url: "/attendance/my", icon: Clock },
            { title: t("sidebar.items.leaveAndRequests"), url: "/leave/my", icon: CalendarCheck },
          ],
        },
        {
          label: t("sidebar.sections.tools"),
          items: [
            { title: t("sidebar.items.analytics"), url: "/analytics", icon: BarChart3 },
            { title: t("sidebar.items.reports"), url: "/reports", icon: BarChart3 },
            { title: t("sidebar.items.announcements"), url: "/announcements", icon: Megaphone },
            { title: t("sidebar.items.notifications"), url: "/notifications", icon: Bell },
          ],
        },
      ];
    }

    return [
      {
        label: t("sidebar.sections.overview"),
        items: [
          { title: t("sidebar.items.dashboard"), url: "/", icon: LayoutDashboard },
        ],
      },
      {
        label: t("sidebar.sections.myWorkspace"),
        items: [
          { title: t("sidebar.items.clockInOut"), url: "/attendance/my", icon: Clock },
          { title: t("sidebar.items.submitLog"), url: "/logs/submit", icon: Send },
          { title: t("sidebar.items.myLogs"), url: "/logs/my", icon: ClipboardList },
          { title: t("sidebar.items.myAttendance"), url: "/attendance/my", icon: Clock },
          { title: t("sidebar.items.leaveAndRequests"), url: "/leave/my", icon: CalendarCheck },
          { title: t("sidebar.items.myProjects"), url: "/my-projects", icon: FolderKanban },
        ],
      },
      {
        label: t("sidebar.sections.tools"),
        items: [
          { title: t("sidebar.items.notifications"), url: "/notifications", icon: Bell },
          { title: t("sidebar.items.announcements"), url: "/announcements", icon: Megaphone },
          { title: t("sidebar.items.profile"), url: "/profile", icon: User },
        ],
      },
    ];
  };

    return getBase();
  }, [role, isClient, isSSA, features.isAttendanceOnly, t]);

  const portalSubtitle = useMemo(() => {
    if (isSSA) return "Multi-Tenant Console";
    if (isClient) return t("sidebar.portals.client");
    if (role === "admin") return t("sidebar.portals.admin");
    if (role === "hr_manager") return t("sidebar.portals.hr");
    if (role === "project_manager") return t("sidebar.portals.pm");
    return t("sidebar.portals.employee");
  }, [role, isClient, isSSA, t]);

  const projectMatch = location.pathname.match(/^\/projects\/([^/]+)/);
  const currentProjectSlug = projectMatch?.[1] || null;
  const isOnProjectDetail = isClient && !!currentProjectSlug;
  const currentTab = new URLSearchParams(location.search).get("tab") || "overview";
  const isProjectsList = location.pathname === "/projects" || location.pathname === "/projects/";

  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("*, clients(name)")
        .order("name", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: isClient && !!user?.id,
  });

  const { data: myMemberships } = useQuery({
    queryKey: ["my-project-memberships", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("project_members")
        .select("project_id, project_role_id, project_roles(name)")
        .eq("user_id", user!.id)
        .is("removed_at", null);
      return data || [];
    },
    enabled: isClient && !!user?.id,
  });

  const clientProjects = useMemo(() => {
    if (!projects) return [];
    if (!myMemberships) return projects.filter(isProjectVisibleToClientPortal);
    const myProjectIds = new Set(myMemberships.map((m) => m.project_id));
    const userClientId = (profile as any)?.client_id;
    const filtered = projects.filter(
      (p) =>
        (myProjectIds.has(p.id) ||
          (userClientId && p.client_id === userClientId) ||
          p.client_visible === true) &&
        isProjectVisibleToClientPortal(p)
    );
    return filtered;
  }, [projects, myMemberships, profile]);

  const currentProject = useMemo(() => {
    if (!currentProjectSlug || !clientProjects.length) return null;
    return clientProjects.find((p) => toSlug(p.name) === currentProjectSlug) || null;
  }, [clientProjects, currentProjectSlug]);

  const [switcherRect, setSwitcherRect] = useState<{ top: number; left: number; width: number } | null>(null);

  const openSwitcher = () => {
    const el = switcherRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setSwitcherRect({ top: r.bottom + 6, left: r.left, width: Math.max(r.width, 220) });
    }
    setSwitcherOpen((o) => !o);
  };

  useEffect(() => {
    if (!switcherOpen) return;
    const updateRect = () => {
      const el = switcherRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setSwitcherRect({ top: r.bottom + 6, left: r.left, width: Math.max(r.width, 220) });
    };
    updateRect();
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [switcherOpen]);

  const { data: navCounts } = useQuery({
    queryKey: ["client-sidebar-nav-counts", currentProject?.id],
    queryFn: async () => {
      const pid = currentProject!.id;
      const [tasksRes, blockersRes, actionRes, membersRes] = await Promise.all([
        supabase.from("tasks").select("id", { count: "exact", head: true }).eq("project_id", pid),
        supabase
          .from("task_blockers")
          .select("id", { count: "exact", head: true })
          .eq("project_id", pid),
        supabase
          .from("client_action_items")
          .select("id", { count: "exact", head: true })
          .eq("project_id", pid),
        supabase
          .from("project_members")
          .select("id, users(designation)")
          .eq("project_id", pid)
          .is("removed_at", null),
      ]);
      const resources = (membersRes.data || []).filter(
        (m: any) => !["Client", "Client Member"].includes(m.users?.designation)
      ).length;
      return {
        tasks: tasksRes.count ?? 0,
        blockers: blockersRes.count ?? 0,
        actionItems: actionRes.count ?? 0,
        resources,
      };
    },
    enabled: isOnProjectDetail && !!currentProject?.id,
  });

  useEffect(() => {
    setSwitcherOpen(false);
  }, [currentProjectSlug]);

  useEffect(() => {
    if (!switcherOpen) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (switcherRef.current?.contains(target)) return;
      const menu = document.getElementById("client-project-switcher-menu");
      if (menu?.contains(target)) return;
      setSwitcherOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [switcherOpen]);

  const { data: unreadCount } = useQuery({
    queryKey: ["unread-announcements", user?.id],
    queryFn: async () => {
      const { data: announcements } = await supabase
        .from("announcements")
        .select("id")
        .lte("publish_at", new Date().toISOString());
      if (!announcements?.length) return 0;

      const { data: reads } = await supabase
        .from("announcement_reads")
        .select("announcement_id")
        .eq("user_id", user!.id);

      const readIds = new Set(reads?.map((r) => r.announcement_id) || []);
      return announcements.filter((a) => !readIds.has(a.id)).length;
    },
    enabled: !!user?.id && !!profile?.id && !isSSA && features.announcements,
    refetchInterval: 60000,
  });

  const { data: pendingLeaveCount } = useQuery({
    queryKey: ["pending-leave-count"],
    queryFn: async () => {
      const { count: leaveCount, error: leaveError } = await supabase
        .from("leave_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (leaveError) throw leaveError;

      const { count: wfhCount, error: wfhError } = await supabase
        .from("remote_work_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (wfhError) throw wfhError;

      return (leaveCount || 0) + (wfhCount || 0);
    },
    enabled: isAdminOrManager && !isSSA && features.leave,
    refetchInterval: 30000,
  });

  const { data: employeeUnseenCount } = useQuery({
    queryKey: ["employee-unseen-requests", user?.id],
    queryFn: async () => {
      const lastSeen = localStorage.getItem(`leave_last_seen_${user!.id}`) || "2000-01-01T00:00:00Z";

      const { data: leaves } = await supabase
        .from("leave_requests")
        .select("id")
        .eq("user_id", user!.id)
        .in("status", ["approved", "rejected"])
        .gt("reviewed_at", lastSeen);

      const { data: wfh } = await supabase
        .from("remote_work_requests")
        .select("id")
        .eq("user_id", user!.id)
        .in("status", ["approved", "rejected"])
        .gt("reviewed_at", lastSeen);

      return (leaves?.length || 0) + (wfh?.length || 0);
    },
    enabled: !isAdminOrManager && !isClient && !isSSA && !!user?.id && features.leave,
    refetchInterval: 30000,
  });

  const getBadgeCount = (url: string): number => {
    if (url === "/announcements") return unreadCount || 0;
    if (url === "/leave/requests" && isAdminOrManager) return pendingLeaveCount || 0;
    if (url === "/leave/my" && !isAdminOrManager) return employeeUnseenCount || 0;
    return 0;
  };

  const getNavCount = (countKey?: string): number | null => {
    if (!countKey || !navCounts) return null;
    const val = (navCounts as Record<string, number>)[countKey];
    return typeof val === "number" ? val : null;
  };

  return (
    <Sidebar side={isRtl ? "right" : "left"} collapsible="icon" className="border-e border-black/10 bg-white">
      <div className="flex items-center justify-between p-4 pb-3 border-b border-black/5">
        <Link
          to={isSSA ? "/super-admin/dashboard" : isClient ? "/projects" : "/"}
          className="flex items-center gap-2.5 min-w-0 rounded-[9px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          {branding?.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.appName || "Logo"}
              className="w-[34px] h-[34px] rounded-[9px] object-contain shrink-0 bg-white border border-black/5"
            />
          ) : (
            <div className="w-[34px] h-[34px] rounded-[9px] bg-[#17171A] flex items-center justify-center shrink-0">
              <span className="text-primary font-extrabold text-[15px] tracking-tight">
                {(branding?.appName || tenant?.name || "Zi").slice(0, 2)}
              </span>
            </div>
          )}
          {!collapsed && (
            <div>
              <div className="font-bold text-[15px] leading-tight text-[#17171A]">
                {branding?.appName || tenant?.name || "Ziel"}
              </div>
              <div className="text-[11.5px] text-[#8B8B92] font-medium">{portalSubtitle}</div>
            </div>
          )}
        </Link>
      </div>

      <SidebarContent className="px-4 py-3 space-y-4">
        {isClient ? (
          <>
            <SidebarGroup className="p-0 space-y-1">
              {!collapsed && (
                <SidebarGroupLabel className="px-2 text-[9px] font-semibold text-[#A1A1A8] tracking-[0.03em] uppercase mb-1">
                  {t("sidebar.sections.mainMenu")}
                </SidebarGroupLabel>
              )}
              <SidebarGroupContent>
                <SidebarMenu className="space-y-1">
                  <SidebarMenuItem className="relative">
                    {(isProjectsList || isOnProjectDetail) && (
                      <div className="absolute -start-3 top-1.5 bottom-1.5 w-[3px] rounded-e-[3px] bg-[#EB5A1E] z-10" />
                    )}
                    <SidebarMenuButton
                      asChild
                      isActive={isProjectsList || isOnProjectDetail}
                      onClick={() => setOpenMobile(false)}
                    >
                      <NavLink
                        to="/projects"
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-[11px] text-[13.5px] font-medium transition-all ${
                          isProjectsList || isOnProjectDetail
                            ? "!bg-white !border !border-black/10 text-[#17171A] font-bold shadow-xs"
                            : "text-[#4B4B52] hover:bg-[#F6F5F3] hover:text-[#17171A]"
                        }`}
                      >
                        <FolderKanban
                          className={`h-[18px] w-[18px] shrink-0 ${
                            isProjectsList || isOnProjectDetail ? "text-[#17171A]" : "text-[#8B8B92]"
                          }`}
                        />
                        {!collapsed && <span>{t("sidebar.items.myProjects")}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            {isOnProjectDetail && !collapsed && (
              <>
                <div ref={switcherRef} className="relative px-0.5">
                  <button
                    type="button"
                    onClick={openSwitcher}
                    className="w-full border border-[#E6E6E9] rounded-[11px] bg-gradient-to-b from-white to-[#FBFBFC] px-2.5 py-2 flex items-center gap-2.5 text-start hover:border-[#E7C6B8] transition-colors shadow-[0_4px_14px_rgba(20,20,23,0.03)]"
                  >
                    <span className="w-[29px] h-[29px] rounded-[8px] bg-gradient-to-br from-[#FF7638] to-[#EB5A1E] text-white flex items-center justify-center shrink-0 shadow-[0_7px_16px_rgba(235,90,30,0.16)]">
                      <FolderKanban className="h-3.5 w-3.5 text-white" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className="block text-[10.5px] font-bold text-[#17171A] truncate"
                        title={currentProject?.name || currentProjectSlug || ""}
                      >
                        {currentProject?.name || currentProjectSlug}
                      </span>
                      <span className="block text-[8.5px] text-[#8B8B92] mt-px truncate">
                        {(currentProject?.clients as any)?.name || t("sidebar.clientGroups.projectFallback")}
                      </span>
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 text-[#9A9AA0] shrink-0 transition-transform ${
                        switcherOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {switcherOpen &&
                    switcherRect &&
                    createPortal(
                      <div
                        id="client-project-switcher-menu"
                        style={{
                          position: "fixed",
                          top: switcherRect.top,
                          left: switcherRect.left,
                          width: switcherRect.width,
                          zIndex: 100,
                        }}
                        className="bg-white border border-[#E0E0E4] rounded-[13px] shadow-[0_18px_45px_rgba(20,20,25,0.14)] p-1.5 max-h-64 overflow-y-auto"
                      >
                        {clientProjects.length === 0 ? (
                          <div className="px-2 py-3 text-[10px] text-[#8B8B92] text-center">{t("sidebar.clientGroups.noProjects")}</div>
                        ) : (
                          clientProjects.map((p) => {
                            const active = toSlug(p.name) === currentProjectSlug;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSwitcherOpen(false);
                                  setOpenMobile(false);
                                  navigate(`/projects/${toSlug(p.name)}?tab=${currentTab}`);
                                }}
                                className={`w-full flex items-center gap-2 px-2 py-2 rounded-[7px] text-start transition-colors ${
                                  active ? "bg-[#FFF4EE]" : "hover:bg-[#F7F7F8]"
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    active ? "bg-[#EB5A1E]" : "bg-[#D0D0D5]"
                                  }`}
                                />
                                <span className="min-w-0 flex-1">
                                  <span
                                    className="block text-[9.5px] font-semibold text-[#17171A] truncate"
                                    title={p.name}
                                  >
                                    {p.name}
                                  </span>
                                  <span className="block text-[8px] text-[#909097] mt-px truncate">
                                    {(p.clients as any)?.name || t("sidebar.clientGroups.noClient")}
                                  </span>
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>,
                      document.body
                    )}
                </div>

                {CLIENT_NAV_GROUPS.map((group) => (
                  <div key={group.labelKey} className="space-y-1 pt-1">
                    <div className="px-2 text-[9px] font-semibold text-[#A1A1A8] tracking-[0.03em] uppercase">
                      {t(group.labelKey)}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const active = currentTab === item.value;
                        const count = getNavCount(item.countKey);
                        const Icon = item.icon;
                        const itemLabel = t(item.labelKey);
                        return (
                          <div key={item.value} className="relative">
                            {active && (
                              <div className="absolute -start-[7px] top-1.5 bottom-1.5 w-0.5 rounded-full bg-[#EB5A1E]" />
                            )}
                            <NavLink
                              to={`/projects/${currentProjectSlug}?tab=${item.value}`}
                              onClick={() => setOpenMobile(false)}
                              className={`flex items-center gap-2 h-[34px] px-2.5 rounded-[9px] text-[10.5px] transition-colors ${
                                active
                                  ? "text-[#EB5A1E] font-semibold bg-[#FFF4EE]"
                                  : "text-[#74747B] hover:text-[#4A4A50] hover:bg-[#FAFAFA]"
                              }`}
                            >
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  active ? "text-[#EB5A1E]" : "text-[#9A9AA0]"
                                }`}
                              />
                              <TruncatedTitle text={itemLabel} className="truncate flex-1" side={isRtl ? "left" : "right"} />
                              {count != null && (
                                <span
                                  className={`text-[9px] font-semibold rounded-full min-w-[18px] h-[16px] px-1 flex items-center justify-center ${
                                    active
                                      ? "bg-[#EB5A1E]/15 text-[#EB5A1E]"
                                      : "bg-[#F3F3F5] text-[#8B8B92]"
                                  }`}
                                >
                                  {toArabicDigits(count)}
                                </span>
                              )}
                            </NavLink>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        ) : (
          sections.map((sec) => (
            <SidebarGroup key={sec.label} className="p-0 space-y-1">
              {!collapsed && (
                <SidebarGroupLabel className="px-2 text-[10.5px] font-bold text-[#B0B0B6] tracking-wider uppercase mb-1">
                  {sec.label}
                </SidebarGroupLabel>
              )}
              <SidebarGroupContent>
                <SidebarMenu className="space-y-1">
                  {sec.items.map((item) => {
                    const isDashboard = item.url === "/" || item.url === "/dashboard" || item.url === "/super-admin/dashboard";
                    const isAnalyticsRoot = item.url === "/analytics";
                    const isActive = isDashboard
                      ? location.pathname === "/" || location.pathname === "/dashboard" || location.pathname === "/super-admin" || location.pathname === "/super-admin/dashboard"
                      : isAnalyticsRoot
                      ? location.pathname === "/analytics" || location.pathname === "/analytics/"
                      : location.pathname === item.url || (item.url !== "/" && location.pathname.startsWith(item.url + "/"));
                    const badgeCount = getBadgeCount(item.url);
                    const showBadge = badgeCount > 0;

                    return (
                      <SidebarMenuItem key={`${item.url}-${item.title}`} className="relative">
                        {isActive && (
                          <div className="absolute -start-3 top-1.5 bottom-1.5 w-[3px] rounded-e-[3px] bg-[#EB5A1E] z-10" />
                        )}
                        <SidebarMenuButton asChild isActive={isActive} onClick={() => setOpenMobile(false)}>
                          <NavLink
                            to={item.url}
                            className={`flex items-center gap-2.5 px-3 py-2 rounded-[11px] text-[13.5px] font-medium transition-all ${
                              isActive
                                ? "!bg-white !border !border-black/10 text-[#17171A] font-bold shadow-xs"
                                : "text-[#4B4B52] hover:bg-[#F6F5F3] hover:text-[#17171A]"
                            }`}
                          >
                            <item.icon
                              className={`h-[18px] w-[18px] shrink-0 ${
                                isActive ? "text-[#17171A]" : "text-[#8B8B92]"
                              }`}
                            />
                            {!collapsed && (
                              <span className="flex items-center justify-between flex-1 min-w-0">
                                <TruncatedTitle text={item.title} className="truncate" side={isRtl ? "left" : "right"} />
                                {showBadge && (
                                  <span className="bg-[#EB5A1E] text-white text-[10px] font-bold rounded-full h-4 min-w-[18px] flex items-center justify-center px-1 shrink-0">
                                    {badgeCount > 99 ? toArabicDigits("99+") : toArabicDigits(badgeCount)}
                                  </span>
                                )}
                              </span>
                            )}
                          </NavLink>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))
        )}
      </SidebarContent>
    </Sidebar>
  );
}
