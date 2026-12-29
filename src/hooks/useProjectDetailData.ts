import { useState, useMemo, useEffect, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clientsApi } from "@/lib/api/clients";
import { projectsApi } from "@/lib/api/projects";
import { tasksApi } from "@/lib/api/tasks";
import { useAuth } from "@/contexts/AuthContext";
import {
  getStatusColor,
  getDoneStatusIds,
  getInitialStatus,
  isProjectVisibleToClientPortal,
} from "@/lib/workflow";

export function useProjectDetailData() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = profile?.role === "admin" || profile?.role === "project_manager";
  const isClient = profile?.role === "client" || profile?.role === "client member";

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "overview";

  const [viewTaskData, setViewTaskData] = useState<any>(null);
  const [expandedActionItemId, setExpandedActionItemId] = useState<string | null>(null);

  // 1. Resolve project slug to project ID
  const { data: resolvedId } = useQuery({
    queryKey: ["resolve-project-slug", slug],
    queryFn: async () => {
      const res = await projectsApi.resolveSlug(slug!);
      return res.project?.id || null;
    },
    enabled: !!slug,
  });

  const id = resolvedId;

  // 2. Project metadata
  const { data: project, isLoading } = useQuery({
    queryKey: ["project", id],
    queryFn: async () => {
      const res = await tasksApi.getProjectDetail(id!);
      return res.project;
    },
    enabled: !!id,
  });

  useEffect(() => {
    // Archived projects are admin-only (also enforced by RLS).
    if (profile?.role === "admin" || isLoading || !project) return;
    if (!isProjectVisibleToClientPortal(project)) {
      navigate("/projects", { replace: true });
    }
  }, [profile?.role, isLoading, project, navigate]);

  // 3. Project members + current user's role on this project
  const { data: membersBundle } = useQuery({
    queryKey: ["project-members", id],
    queryFn: async () => tasksApi.getProjectMembers(id!),
    enabled: !!id,
  });

  const members = membersBundle?.members;
  const currentUserProjectRoleId = membersBundle?.currentUserProjectRoleId ?? null;

  const isPlatformUserDesignation = (des?: string | null) => {
    if (!des) return false;
    const lower = des.toLowerCase();
    return lower.includes("ssa") || lower.includes("platform master") || lower.includes("super admin");
  };

  const resourceMembers = useMemo(
    () =>
      (members || []).filter((m: any) => {
        const des = (m.users as any)?.designation;
        if (["Client", "Client Member"].includes(des)) return false;
        if (isPlatformUserDesignation(des)) return false;
        return true;
      }),
    [members]
  );
  const clientMembers = useMemo(
    () =>
      (members || []).filter((m: any) => {
        const des = (m.users as any)?.designation;
        if (!["Client", "Client Member"].includes(des)) return false;
        if (isPlatformUserDesignation(des)) return false;
        return true;
      }),
    [members]
  );

  // 4 & 5. All Employees + Employee active projects map (for admin assignment)
  const { data: adminAssignees } = useQuery({
    queryKey: ["all-employees"],
    queryFn: async () => tasksApi.getAdminAssignees(),
    enabled: isAdmin,
  });

  const allEmployees = adminAssignees?.allEmployees;
  const employeeProjects = adminAssignees?.employeeProjects;

  // 6. Daily logs
  const { data: logs } = useQuery({
    queryKey: ["project-logs", id],
    queryFn: async () => {
      const res = await tasksApi.getProjectLogs(id!);
      return res.logs || [];
    },
    enabled: !!id,
  });

  // 7. Project tasks + schedule snapshots (15s polling replaces legacy Realtime channel)
  const { data: tasksBundle } = useQuery({
    queryKey: ["project-tasks", id],
    queryFn: async () => tasksApi.getProjectTasks(id!),
    enabled: !!id,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  const tasks = tasksBundle?.tasks;
  const scheduleSnapshots = tasksBundle?.scheduleSnapshots || [];

  const criticalTaskIds = useMemo(() => {
    return new Set(scheduleSnapshots.filter((s: any) => s.is_critical).map((s: any) => s.task_id));
  }, [scheduleSnapshots]);

  // Auto-open task modal when taskId is present in searchParams
  useEffect(() => {
    const taskId = searchParams.get("taskId");
    if (taskId && tasks && tasks.length > 0) {
      const target = tasks.find((t: any) => t.id === taskId);
      if (target) {
        setViewTaskData(target);
        const newParams = new URLSearchParams(searchParams);
        newParams.delete("taskId");
        setSearchParams(newParams, { replace: true });
      }
    }
  }, [searchParams, tasks, setSearchParams]);

  // 8. Project phases
  const { data: phases = [] } = useQuery({
    queryKey: ["project-phases", id],
    queryFn: async () => {
      const res = await tasksApi.getProjectPhases(id!);
      return res.phases || [];
    },
    enabled: !!id,
  });

  // 9. Workflow template, statuses & transitions
  const { data: workflowBundle } = useQuery({
    queryKey: ["project-workflow", id],
    queryFn: async () => tasksApi.getProjectWorkflow(id!),
    enabled: !!id && !!project?.workflow_template_id,
  });

  const workflowStatuses = workflowBundle?.workflowStatuses;
  const workflowTransitions = workflowBundle?.workflowTransitions;
  const workflowTemplate = workflowBundle?.workflowTemplate ?? null;

  const doneStatusIds = useMemo(() => getDoneStatusIds(workflowStatuses || []), [workflowStatuses]);
  const initialStatus = useMemo(() => getInitialStatus(workflowStatuses || []), [workflowStatuses]);
  const statusColor = useCallback(
    (statusId: string | null) => getStatusColor(workflowStatuses || [], statusId),
    [workflowStatuses]
  );

  // 10. Active task view queries
  const activeViewId = viewTaskData?.id;

  const { data: viewComments = [], isLoading: viewCommentsLoading } = useQuery({
    queryKey: ["task-comments-view", activeViewId],
    queryFn: async () => {
      if (!activeViewId) return [];
      const res = await tasksApi.listComments(activeViewId);
      return res.comments || [];
    },
    enabled: !!activeViewId,
  });

  const { data: viewBlockers = [], isLoading: viewBlockersLoading } = useQuery({
    queryKey: ["task-blockers-view", activeViewId],
    queryFn: async () => {
      if (!activeViewId) return [];
      const res = await tasksApi.listBlockers(activeViewId);
      return res.blockers || [];
    },
    enabled: !!activeViewId,
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  const { data: viewDeps = [], isLoading: viewDepsLoading } = useQuery({
    queryKey: ["task-deps-view", activeViewId],
    queryFn: async () => {
      if (!activeViewId) return [];
      const res = await tasksApi.listDependencies(activeViewId);
      return res.dependencies || [];
    },
    enabled: !!activeViewId,
  });

  // 12. Roles, health & settings
  const { data: projectRoles = [] } = useQuery({
    queryKey: ["project-roles", id],
    queryFn: async () => {
      if (!id) return [];
      const res = await projectsApi.listRoles(id);
      return res.roles || [];
    },
    enabled: !!id,
  });

  const { data: healthBundle } = useQuery({
    queryKey: ["project-health-latest", id],
    queryFn: async () => tasksApi.getProjectHealth(id!),
    enabled: !!id,
  });

  const latestHealth = healthBundle?.latestHealth ?? null;
  const healthTrend = healthBundle?.healthTrend || [];

  const { data: projectSettings } = useQuery({
    queryKey: ["project-settings", id],
    queryFn: async () => {
      if (!id) return null;
      const res = await tasksApi.getProjectSettings(id);
      return res.settings ?? null;
    },
    enabled: !!id,
  });

  // 13. Status updates
  const { data: statusUpdates = [], isLoading: statusUpdatesLoading } = useQuery({
    queryKey: ["project-status-updates", id],
    queryFn: async () => {
      if (!id) return [];
      const res = await tasksApi.getProjectStatusUpdates(id);
      return res.statusUpdates || [];
    },
    enabled: !!id,
  });

  // 14. Action items, blockers, automations & messaging (polling replaces Realtime)
  const { data: actionItems = [] } = useQuery({
    queryKey: ["project-action-items", id],
    queryFn: async () => {
      if (!id) return [];
      const res = await clientsApi.listActionItems(id);
      return res.actionItems;
    },
    enabled: !!id,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  const { data: actionItemMessages = [] } = useQuery({
    queryKey: ["action-item-messages", expandedActionItemId],
    queryFn: async () => {
      if (!expandedActionItemId) return [];
      const res = await clientsApi.listActionItemMessages(expandedActionItemId);
      return res.messages;
    },
    enabled: !!expandedActionItemId,
    refetchInterval: 10000,
    refetchOnWindowFocus: true,
  });

  const { data: blockersBundle } = useQuery({
    queryKey: ["project-blockers-all", id],
    queryFn: async () => tasksApi.getProjectBlockers(id!),
    enabled: !!id,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  const projectBlockers = blockersBundle?.projectBlockers || [];
  const eligibleBlockers = isAdmin ? blockersBundle?.eligibleBlockers || [] : [];

  const { data: portalMessages = [] } = useQuery({
    queryKey: ["project-portal-messages", id],
    queryFn: async () => {
      if (!id) return [];
      const res = await clientsApi.listPortalMessages(id);
      return res.messages;
    },
    enabled: !!id,
  });

  const { data: automationsBundle } = useQuery({
    queryKey: ["project-automation-rules", id],
    queryFn: async () => tasksApi.getProjectAutomations(id!),
    enabled: !!id,
  });

  const automationRules = automationsBundle?.automationRules || [];
  const automationRuleRuns = isAdmin ? automationsBundle?.automationRuleRuns || [] : [];

  // 15. Sprints & memoized summaries
  const { data: sprints = [] } = useQuery({
    queryKey: ["project-sprints", id],
    queryFn: async () => {
      if (!id) return [];
      const res = await tasksApi.getProjectSprints(id);
      return res.sprints || [];
    },
    enabled: !!id,
  });

  const sprintTaskCount = useMemo(() => {
    const counts: Record<string, number> = {};
    (tasks || []).forEach((t: any) => {
      if (t.sprint_id) counts[t.sprint_id] = (counts[t.sprint_id] || 0) + 1;
    });
    return counts;
  }, [tasks]);

  const sprintMap = useMemo(() => {
    const m: Record<string, string> = {};
    (sprints || []).forEach((s: any) => {
      m[s.id] = s.name;
    });
    return m;
  }, [sprints]);

  const sprintProgress = useMemo(() => {
    const progress: Record<string, number> = {};
    (sprints || []).forEach((s: any) => {
      const sprintTasks = (tasks || []).filter((t: any) => t.sprint_id === s.id);
      if (sprintTasks.length === 0) {
        progress[s.id] = 0;
      } else {
        const completed = sprintTasks.filter((t: any) => doneStatusIds.has(t.status_id)).length;
        progress[s.id] = Math.round((completed / sprintTasks.length) * 100);
      }
    });
    return progress;
  }, [sprints, tasks, doneStatusIds]);

  const phaseProgress = useMemo(() => {
    const progress: Record<string, number> = {};
    (phases || []).forEach((p: any) => {
      const phaseSprints = (sprints || []).filter((s: any) => s.phase_id === p.id);
      if (phaseSprints.length === 0) {
        progress[p.id] = 0;
      } else {
        const completed = phaseSprints.filter((s: any) => s.status === "completed").length;
        progress[p.id] = Math.round((completed / phaseSprints.length) * 100);
      }
    });
    return progress;
  }, [phases, sprints]);

  return {
    slug,
    id,
    navigate,
    profile,
    queryClient,
    isAdmin,
    isClient,
    activeTab,
    setSearchParams,
    project,
    isLoading,
    members,
    resourceMembers,
    clientMembers,
    allEmployees,
    employeeProjects,
    logs,
    tasks,
    phases,
    workflowStatuses,
    doneStatusIds,
    initialStatus,
    statusColor,
    workflowTransitions,
    workflowTemplate,
    currentUserProjectRoleId,
    viewTaskData,
    setViewTaskData,
    viewComments,
    viewCommentsLoading,
    viewBlockers,
    viewBlockersLoading,
    viewDeps,
    viewDepsLoading,
    scheduleSnapshots,
    criticalTaskIds,
    projectRoles,
    latestHealth,
    healthTrend,
    projectSettings,
    statusUpdates,
    statusUpdatesLoading,
    actionItems,
    expandedActionItemId,
    setExpandedActionItemId,
    actionItemMessages,
    eligibleBlockers,
    portalMessages,
    automationRules,
    automationRuleRuns,
    projectBlockers,
    sprints,
    sprintTaskCount,
    sprintMap,
    sprintProgress,
    phaseProgress,
  };
}
