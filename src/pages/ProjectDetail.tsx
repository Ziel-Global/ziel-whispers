import { useState, useMemo, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { translateError } from "@/lib/errorTranslator";
import { formatNumber } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getLocalizedText,
  getFieldTranslation,
  validateLocalizedField,
  buildTranslationsPayload,
} from "@/lib/localizedContent";
import { createProjectRelatedNotifications, getProjectAdminManagerIds, notifyTaskAssigned } from "@/lib/notification-helpers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ArrowLeft } from "lucide-react";
import { format } from "date-fns";
import { getAvatarUrl, parseCSVLine, hasRichContent } from "@/lib/utils";
import { createTask } from "@/lib/createTask";
import { parseDurationToDecimalHours } from "@/lib/taskTimer";

import {
  PROJECT_STATUS_OPTIONS as STATUS_OPTIONS,
  PROJECT_STATUS_COLORS as STATUS_COLORS,
  changeTaskStatus,
  getStatusDisplay,
  ESTIMATE_REQUIRED_MESSAGE,
} from "@/lib/workflow";
import { BlockerAlertModal, BlockerDetail } from "@/components/BlockerAlertModal";
import { useProjectDetailData } from "@/hooks/useProjectDetailData";
import { AdminProjectDetailChrome } from "@/components/project/AdminProjectDetailChrome";
import { ProjectTimelineTab } from "@/components/project/timeline/ProjectTimelineTab";
import { toIso } from "@/lib/projectTimeline";
import { useProjectSchedule, useScheduleEvents } from "@/hooks/useProjectSchedule";
import {
  DEFAULT_ADMIN_WORK_FILTERS,
  filterAdminWorkTasks,
  type AdminWorkFilterState,
} from "@/components/project/AdminWorkFilters";
import { ProjectOverviewTab } from "@/components/project/ProjectOverviewTab";
import { ProjectTasksTab } from "@/components/project/ProjectTasksTab";
import { ProjectSprintsTab } from "@/components/project/ProjectSprintsTab";
import { ProjectKanbanTab } from "@/components/project/ProjectKanbanTab";
import { AdminAutomationRulesPanel } from "@/components/project/AdminAutomationRulesPanel";
import { AdminAutomationTemplatesPanel } from "@/components/project/AdminAutomationTemplatesPanel";
import { AdminAutomationRunHistoryPanel } from "@/components/project/AdminAutomationRunHistoryPanel";
import { ProjectStatsTab } from "@/components/project/ProjectStatsTab";
import { AdminProgressPanel } from "@/components/project/AdminProgressPanel";
import { AdminTimePanel } from "@/components/project/AdminTimePanel";
import { AdminWorkloadPanel } from "@/components/project/AdminWorkloadPanel";
import { AdminDeliveryPanel } from "@/components/project/AdminDeliveryPanel";
import { ProjectMembersSheet } from "@/components/project/sheets/ProjectMembersSheet";
import { ProjectActionItemsTab } from "@/components/project/tabs/ProjectActionItemsTab";
import { ProjectResourcesTab } from "@/components/project/tabs/ProjectResourcesTab";
import { AdminProjectActivityPanel } from "@/components/project/AdminProjectActivityPanel";
import { ProjectPhasesTab } from "@/components/project/tabs/ProjectPhasesTab";
import { ProjectSkillsTab } from "@/components/project/tabs/ProjectSkillsTab";
import { ProjectBlockersTab } from "@/components/project/tabs/ProjectBlockersTab";
import { ProjectStatusUpdatesTab } from "@/components/project/tabs/ProjectStatusUpdatesTab";

import { TaskModals } from "@/components/project/dialogs/TaskModals";
import { ParentTaskModal } from "@/components/project/dialogs/ParentTaskModal";
import { AutomationRuleModal } from "@/components/project/dialogs/AutomationRuleModal";
import { PhaseModals } from "@/components/project/dialogs/PhaseModals";
import { SprintModals } from "@/components/project/dialogs/SprintModals";
import { ProjectSettingsModal } from "@/components/project/dialogs/ProjectSettingsModal";
import { AutomationView, BoardView, InsightsView, PlanningView, ProjectPeopleView, TasksView } from "@/components/admin/ProjectViews";
import { AutomationBuilder } from "@/components/admin/AutomationBuilder";
import { useAdminUi, useForms } from "@/components/admin/kit";

const PRIORITY_COLORS: Record<string, string> = {
  high: "bg-red-100 text-red-800",
  medium: "bg-yellow-100 text-yellow-800",
  low: "bg-green-100 text-green-800",
};

export default function ProjectDetailPage() {
  const {
    slug,
    id,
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
    workflowTransitions,
    doneStatusIds,
    initialStatus,
    statusColor,
    workflowTemplate,
    viewTaskData,
    setViewTaskData,
    viewComments,
    viewCommentsLoading,
    viewBlockers,
    viewBlockersLoading,
    viewDeps,
    viewDepsLoading,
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
    portalMessages,
    automationRules,
    automationRuleRuns,
    projectBlockers,
    sprints,
    sprintTaskCount,
    sprintProgress,
    phaseProgress,
  } = useProjectDetailData();

  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const navigate = useNavigate();
  const adminUi = useAdminUi();
  const [urlParams] = useSearchParams();

  // Deep-link: auto-open a specific task detail modal when ?task=<id> is provided
  useEffect(() => {
    const deepTaskId = urlParams.get("task");
    if (!deepTaskId || !tasks || tasks.length === 0) return;
    if (adminUi && urlParams.get("tab") === "timeline") return; // "View in timeline": the timeline marks the task itself
    const matchedTask = tasks.find((t: any) => t.id === deepTaskId);
    if (!matchedTask) return;
    const nextParams = new URLSearchParams(urlParams);
    nextParams.delete("task");
    if (adminUi) nextParams.set("view", matchedTask.id);
    else setViewTaskData(matchedTask);
    setSearchParams(nextParams, { replace: true });
  }, [adminUi, urlParams, tasks, setViewTaskData, setSearchParams]);

  // Admins see a task as a full page. The open task is in the address (?view=), so Back and refresh work.
  const viewId = adminUi ? urlParams.get("view") : null;
  useEffect(() => {
    if (adminUi) setViewTaskData((viewId && (tasks || []).find((t: any) => t.id === viewId)) || null);
  }, [adminUi, viewId, tasks, setViewTaskData]);
  const openTask = (task: any) => {
    if (!adminUi) { setViewTaskData(task); return; }
    if ((task?.id || null) === viewId) return;
    const next = new URLSearchParams(urlParams);
    if (task) next.set("view", task.id);
    else next.delete("view");
    setSearchParams(next);
  };
  const taskPage = adminUi && !!viewTaskData;
  const forms = useForms();
  // One schedule model for header, Overview and Timeline (spec 1.3).
  const schedule = useProjectSchedule({
    projectId: id,
    tasks: tasks || [],
    sprints: sprints || [],
    phases: phases || [],
    workflowStatuses: workflowStatuses || [],
    doneStatusIds,
  });
  const { data: scheduleEvents = [] } = useScheduleEvents(isClient ? null : id);

  // Local UI Modal/Form states
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addMemberMode, setAddMemberMode] = useState<"resource" | "client">("resource");
  const [statusNote, setStatusNote] = useState("");
  const [statusNoteTranslated, setStatusNoteTranslated] = useState("");
  const [completionWarning, setCompletionWarning] = useState(false);
  const [pendingStatus, setPendingStatus] = useState("");
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskTitleLoc, setTaskTitleLoc] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDescriptionLoc, setTaskDescriptionLoc] = useState("");
  const [taskPriority, setTaskPriority] = useState("medium");
  const [taskEstimatedHours, setTaskEstimatedHours] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskClientVisible, setTaskClientVisible] = useState(true);
  const [taskAssignedTo, setTaskAssignedTo] = useState("");
  const [taskSprintId, setTaskSprintId] = useState("");

  const [editTaskOpen, setEditTaskOpen] = useState(false);
  const [editTaskId, setEditTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState("");
  const [editTaskTitleLoc, setEditTaskTitleLoc] = useState("");
  const [editTaskDescription, setEditTaskDescription] = useState("");
  const [editTaskDescriptionLoc, setEditTaskDescriptionLoc] = useState("");
  const [editTaskExistingTranslations, setEditTaskExistingTranslations] = useState<any>(null);
  const [editTaskPriority, setEditTaskPriority] = useState("medium");
  const [editTaskStatusId, setEditTaskStatusId] = useState("");
  const [editTaskOriginalStatusId, setEditTaskOriginalStatusId] = useState("");
  const [editTaskEstimatedHours, setEditTaskEstimatedHours] = useState("");
  const [editTaskDueDate, setEditTaskDueDate] = useState("");
  const [editTaskClientVisible, setEditTaskClientVisible] = useState(true);
  const [editTaskAssignedTo, setEditTaskAssignedTo] = useState("");
  const [editTaskSprintId, setEditTaskSprintId] = useState("");
  const [editTaskParentId, setEditTaskParentId] = useState<string | null>(null);
  const [editTaskIsContainer, setEditTaskIsContainer] = useState(false);

  const [bulkTaskOpen, setBulkTaskOpen] = useState(false);
  const [parentTaskOpen, setParentTaskOpen] = useState(false);
  const [addSubtasksParent, setAddSubtasksParent] = useState<any>(null);
  const [csvRows, setCsvRows] = useState<any[]>([]);
  const [csvFileName, setCsvFileName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [replaceDuplicates, setReplaceDuplicates] = useState(false);

  const [addPhaseOpen, setAddPhaseOpen] = useState(false);
  const [phaseTitle, setPhaseTitle] = useState("");
  const [phaseTitleLoc, setPhaseTitleLoc] = useState("");
  const [phaseDueDate, setPhaseDueDate] = useState("");
  const [selectedPhase, setSelectedPhase] = useState<any>(null);
  const [phaseTasksOpen, setPhaseTasksOpen] = useState(false);

  const [addSprintOpen, setAddSprintOpen] = useState(false);
  const [sprintName, setSprintName] = useState("");
  const [sprintNameLoc, setSprintNameLoc] = useState("");
  const [sprintStartDate, setSprintStartDate] = useState("");
  const [sprintEndDate, setSprintEndDate] = useState("");
  const [sprintPhaseId, setSprintPhaseId] = useState("");
  const [sprintTaskIds, setSprintTaskIds] = useState<string[]>([]);
  const [sprintTaskSearch, setSprintTaskSearch] = useState("");

  const [editSprintOpen, setEditSprintOpen] = useState(false);
  const [editSprintId, setEditSprintId] = useState<string | null>(null);
  const [editSprintName, setEditSprintName] = useState("");
  const [editSprintNameLoc, setEditSprintNameLoc] = useState("");
  const [editSprintExistingTranslations, setEditSprintExistingTranslations] = useState<any>(null);
  const [editSprintStartDate, setEditSprintStartDate] = useState("");
  const [editSprintEndDate, setEditSprintEndDate] = useState("");
  const [editSprintStatus, setEditSprintStatus] = useState("");
  const [editSprintPhaseId, setEditSprintPhaseId] = useState("");
  const [editSprintTaskIds, setEditSprintTaskIds] = useState<string[]>([]);

  const [sprintTasksOpen, setSprintTasksOpen] = useState(false);
  const [selectedSprint, setSelectedSprint] = useState<any>(null);

  const [automationRulesOpen, setAutomationRulesOpen] = useState(false);
  const [editRuleId, setEditRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState("");
  const [ruleDescription, setRuleDescription] = useState("");
  const [ruleStatus, setRuleStatus] = useState("draft");
  const [ruleTriggerType, setRuleTriggerType] = useState("status_change");
  const [rulePriority, setRulePriority] = useState(0);
  const [ruleAllowTriggering, setRuleAllowTriggering] = useState(false);
  const [ruleConditions, setRuleConditions] = useState<{ field: string; operator: string; value: string }[]>([]);
  const [ruleActions, setRuleActions] = useState<{ type: string; params: Record<string, string> }[]>([]);
  const [deleteRuleConfirmId, setDeleteRuleConfirmId] = useState<string | null>(null);

  const [deleteTaskConfirmId, setDeleteTaskConfirmId] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [bulkTaskDeleteOpen, setBulkTaskDeleteOpen] = useState(false);

  const [blockerAlertOpen, setBlockerAlertOpen] = useState(false);
  const [blockerAlertTaskTitle, setBlockerAlertTaskTitle] = useState("");
  const [blockerAlertBlockers, setBlockerAlertBlockers] = useState<BlockerDetail[]>([]);
  const [blockerAlertAction, setBlockerAlertAction] = useState<"status" | "assignee" | "drag" | "log">("status");

  const [descExpanded, setDescExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newStatusUpdate, setNewStatusUpdate] = useState("");
  const [newStatusUpdateTranslated, setNewStatusUpdateTranslated] = useState("");
  const [newStatusUpdateVisible, setNewStatusUpdateVisible] = useState(false);
  const [burndownScope, setBurndownScope] = useState<string>("project");

  const [taskStatusFilter, setTaskStatusFilter] = useState<string>("all");
  const [kanbanSprintFilter, setKanbanSprintFilter] = useState<string>("all");
  const [kanbanPriorityFilter, setKanbanPriorityFilter] = useState<string>("all");
  const [taskFilters, setTaskFilters] = useState<AdminWorkFilterState>(DEFAULT_ADMIN_WORK_FILTERS);

  const baseTasks = useMemo(() => {
    if (isAdmin) return tasks || [];
    return (tasks || []).filter(
      (t: any) => t.assigned_to === profile?.id || t.created_by === profile?.id
    );
  }, [isAdmin, tasks, profile?.id]);

  const filteredTasksCount = useMemo(() => {
    return filterAdminWorkTasks(baseTasks, sprints || [], taskFilters).length;
  }, [baseTasks, sprints, taskFilters]);

  // Actions & Handlers
  const changeStatus = async (newStatus: string) => {
    if (newStatus === "completed") {
      setPendingStatus(newStatus);
      setCompletionWarning(true);
      return;
    }
    if (newStatus === "archived") {
      setArchiveConfirmOpen(true);
      return;
    }
    await doStatusChange(newStatus);
  };

  const doStatusChange = async (newStatus: string) => {
    if (!id) return;
    setCompletionWarning(false);
    await supabase.from("projects").update({ status: newStatus, status_note: statusNote || null }).eq("id", id);
    await supabase.from("audit_logs").insert({
      actor_id: profile?.id,
      action: "project.status_changed",
      target_entity: "projects",
      target_id: id,
      metadata: { new_status: newStatus },
    });
    toast.success(
      t("page.statusChanged", {
        status: t(`common:statuses.${newStatus}`, newStatus),
      })
    );
    queryClient.invalidateQueries({ queryKey: ["project", id] });
  };

  const saveStatusNote = async () => {
    if (!id) return;
    const validation = validateLocalizedField(statusNote, statusNoteTranslated, language, { required: false });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const translations = buildTranslationsPayload((project as any)?.translations, language, {
      status_note: statusNoteTranslated,
    });
    await supabase
      .from("projects")
      .update({ status_note: statusNote.trim() || null, translations } as any)
      .eq("id", id);
    toast.success(t("page.noteSaved"));
    queryClient.invalidateQueries({ queryKey: ["project", id] });
  };

  const addStatusUpdate = async () => {
    if (!profile || !id) return;
    const validation = validateLocalizedField(newStatusUpdate, newStatusUpdateTranslated, language, { required: true });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const translations = buildTranslationsPayload(null, language, {
      summary: newStatusUpdateTranslated,
    });
    const visibleToClient = newStatusUpdateVisible;
    const { error } = await supabase.from("project_status_updates").insert({
      project_id: id,
      author_id: profile.id,
      author_type: "human",
      summary: newStatusUpdate.trim(),
      translations,
      visible_to_client: visibleToClient,
    } as any);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setNewStatusUpdate("");
    setNewStatusUpdateTranslated("");
    setNewStatusUpdateVisible(false);
    toast.success(t("page.statusUpdatePosted"));
    queryClient.invalidateQueries({ queryKey: ["project-status-updates", id] });

    await createProjectRelatedNotifications({
      createdByUserId: profile.id,
      projectId: id,
      type: "project_update",
      title: "New Project Update",
      message: `${profile.full_name} posted a project update`,
      includeAllProjectMembers: true,
      requiresClientAction: visibleToClient,
    });
  };

  const checkAndTriggerBlockerAlert = async (
    taskId: string,
    title: string,
    actionType: "status" | "assignee" | "drag" | "log" = "status"
  ): Promise<boolean> => {
    if (!taskId) return false;

    const { data: taskRow } = await supabase.from("tasks").select("is_flagged, title, translations").eq("id", taskId).maybeSingle();
    const { data: openBlockers } = await supabase
      .from("task_blockers")
      .select("id, description, translations, created_at, raised_by, status, client_visible")
      .eq("task_id", taskId)
      .eq("status", "open");

    const isTaskFlagged = taskRow?.is_flagged === true;
    const hasOpenBlockers = !!(openBlockers && openBlockers.length > 0);

    if (isTaskFlagged || hasOpenBlockers) {
      let mapped: BlockerDetail[] = [];
      if (openBlockers && openBlockers.length > 0) {
        const raiserIds = Array.from(new Set(openBlockers.map((b: any) => b.raised_by).filter(Boolean)));
        const userNameMap: Record<string, string> = {};
        if (raiserIds.length > 0) {
          const { data: usersData } = await supabase.from("users").select("id, full_name").in("id", raiserIds);
          (usersData || []).forEach((u: any) => {
            userNameMap[u.id] = u.full_name;
          });
        }
        mapped = openBlockers.map((b: any) => ({
          id: b.id,
          description: getLocalizedText(b.description, (b as any).translations, "description", language),
          created_at: b.created_at,
          raised_by_name: userNameMap[b.raised_by] || t("common.teamMember"),
          status: b.status,
          client_visible: b.client_visible,
        }));
      } else {
        mapped = [
          {
            id: "flagged-task",
            description: t("page.flaggedBlockedDesc"),
            created_at: new Date().toISOString(),
            raised_by_name: t("common.teamMember"),
            status: "open",
          },
        ];
      }

      setBlockerAlertTaskTitle(
        title ||
        getLocalizedText(taskRow?.title, (taskRow as any)?.translations, "title", language) ||
        t("page.taskFallback")
      );
      setBlockerAlertBlockers(mapped);
      setBlockerAlertAction(actionType);
      setBlockerAlertOpen(true);
      return true;
    }
    return false;
  };

  const openAddTask = () => (adminUi ? forms.open("task", id) : setAddTaskOpen(true));
  const moveTaskRef = useRef<(task: any, statusId: string) => void>();

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const titleCheck = validateLocalizedField(taskTitle, taskTitleLoc, language, { required: true });
    if (!titleCheck.valid) {
      toast.error(titleCheck.error);
      return;
    }
    const descEnPlain = hasRichContent(taskDescription) ? taskDescription.trim() : "";
    const descLocPlain = hasRichContent(taskDescriptionLoc) ? taskDescriptionLoc.trim() : "";
    const descCheck = validateLocalizedField(descEnPlain, descLocPlain, language, { required: false });
    if (!descCheck.valid) {
      toast.error(descCheck.error);
      return;
    }
    const translations = buildTranslationsPayload(null, language, {
      title: taskTitleLoc,
      description: descLocPlain,
    });
    try {
      await createTask(
        { id, name: project?.name },
        profile,
        {
          title: taskTitle.trim(),
          description: descEnPlain || null,
          priority: taskPriority,
          estimated_hours: taskEstimatedHours ? parseFloat(taskEstimatedHours) : null,
          due_date: taskDueDate || null,
          client_visible: taskClientVisible,
          assigned_to: taskAssignedTo || null,
          sprint_id: taskSprintId || null,
          status_id: initialStatus?.id || null,
          translations,
        },
        () => {
          toast.success(t("page.taskCreated"));
          setAddTaskOpen(false);
          setTaskTitle("");
          setTaskTitleLoc("");
          setTaskDescription("");
          setTaskDescriptionLoc("");
          setTaskPriority("medium");
          setTaskEstimatedHours("");
          setTaskDueDate("");
          setTaskClientVisible(true);
          setTaskAssignedTo("");
          queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
        }
      );
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const openEditTask = (task: any) => {
    if (task.status_id && doneStatusIds.has(task.status_id)) {
      toast.error(t("page.cannotEditCompleted"));
      return;
    }
    if (!adminUi) setViewTaskData(null);
    setEditTaskId(task.id);
    setEditTaskTitle(task.title);
    setEditTaskTitleLoc(getFieldTranslation((task as any).translations, "title", language));
    setEditTaskDescription(task.description || "");
    setEditTaskDescriptionLoc(getFieldTranslation((task as any).translations, "description", language));
    setEditTaskExistingTranslations((task as any).translations || null);
    setEditTaskPriority(task.priority);
    setEditTaskStatusId(task.status_id || "");
    setEditTaskOriginalStatusId(task.status_id || "");
    const isContainer =
      !task.parent_id && (tasks || []).some((t: any) => t.parent_id === task.id);
    const childSum = isContainer
      ? (tasks || [])
        .filter((t: any) => t.parent_id === task.id)
        .reduce((acc: number, t: any) => acc + (Number(t.estimated_hours) || 0), 0)
      : null;
    setEditTaskEstimatedHours(
      isContainer
        ? childSum && childSum > 0
          ? String(childSum)
          : ""
        : task.estimated_hours
          ? String(task.estimated_hours)
          : ""
    );
    setEditTaskDueDate(task.due_date || "");
    setEditTaskClientVisible(task.client_visible !== false);
    setEditTaskAssignedTo(isContainer ? "" : task.assigned_to || "");
    setEditTaskSprintId(isContainer ? "" : task.sprint_id || "");
    setEditTaskParentId(task.parent_id || null);
    setEditTaskIsContainer(isContainer);
    setEditTaskOpen(true);
  };

  const handleEditTaskSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTaskId || !id) return;
    const titleCheck = validateLocalizedField(editTaskTitle, editTaskTitleLoc, language, { required: true });
    if (!titleCheck.valid) {
      toast.error(titleCheck.error);
      return;
    }
    const descEnPlain = hasRichContent(editTaskDescription) ? editTaskDescription.trim() : "";
    const descLocPlain = hasRichContent(editTaskDescriptionLoc) ? editTaskDescriptionLoc.trim() : "";
    const descCheck = validateLocalizedField(descEnPlain, descLocPlain, language, { required: false });
    if (!descCheck.valid) {
      toast.error(descCheck.error);
      return;
    }
    const translations = buildTranslationsPayload(editTaskExistingTranslations, language, {
      title: editTaskTitleLoc,
      description: descLocPlain,
    });
    try {
      const { data: oldTask } = await supabase
        .from("tasks")
        .select("assigned_to, completed_at, status_id, parent_id")
        .eq("id", editTaskId)
        .single();

      const updates: any = {
        title: editTaskTitle.trim(),
        description: descEnPlain || null,
        priority: editTaskPriority,
        due_date: editTaskDueDate || null,
        client_visible: editTaskClientVisible,
        translations,
      };

      if (editTaskIsContainer) {
        const childSum = (tasks || [])
          .filter((t: any) => t.parent_id === editTaskId)
          .reduce((acc: number, t: any) => acc + (Number(t.estimated_hours) || 0), 0);
        updates.estimated_hours = childSum > 0 ? childSum : null;
        updates.assigned_to = null;
        updates.sprint_id = null;
      } else {
        updates.estimated_hours = editTaskEstimatedHours ? parseFloat(editTaskEstimatedHours) : null;
        updates.assigned_to = editTaskAssignedTo || null;
        updates.sprint_id = editTaskSprintId || null;
      }

      const oldAssignedTo = oldTask?.assigned_to;
      const wasCompleted = !!oldTask?.completed_at;

      if (wasCompleted) {
        toast.error(t("page.cannotEditCompleted"));
        return;
      }

      if (!editTaskIsContainer && oldAssignedTo !== editTaskAssignedTo) {
        const isBlocked = await checkAndTriggerBlockerAlert(editTaskId, editTaskTitle.trim(), "assignee");
        if (isBlocked) return;
      }

      const { error } = await supabase.from("tasks").update(updates).eq("id", editTaskId);
      if (error) {
        if (error.message.toLowerCase().includes("blocker")) {
          await checkAndTriggerBlockerAlert(editTaskId, editTaskTitle.trim(), "assignee");
          return;
        }
        throw error;
      }

      // Apply workflow status change via RPC so history and automation triggers fire
      if (!editTaskIsContainer && editTaskStatusId && editTaskStatusId !== oldTask?.status_id) {
        const isStatusBlocked = await checkAndTriggerBlockerAlert(editTaskId, editTaskTitle.trim(), "status");
        if (isStatusBlocked) return;
        const targetStatus = (workflowStatuses || []).find((s: any) => s.id === editTaskStatusId);
        if (targetStatus?.category === "in_progress" && !(Number(updates.estimated_hours) > 0)) {
          toast.error(ESTIMATE_REQUIRED_MESSAGE);
          return;
        }
        try {
          await changeTaskStatus(editTaskId, editTaskStatusId, isAdmin ? "admin" : "system");
          queryClient.invalidateQueries({ queryKey: ["project-automation-rule-runs", id] });
          queryClient.invalidateQueries({ queryKey: ["task-comments-view", editTaskId] });
        } catch (statusErr: any) {
          const msg = String(statusErr?.message || "");
          if (msg.toLowerCase().includes("invalid task status transition") || msg.toLowerCase().includes("invalid stage outcome")) {
            const fromName = getStatusDisplay(workflowStatuses || [], oldTask?.status_id || null).name;
            const toName = getStatusDisplay(workflowStatuses || [], editTaskStatusId).name;
            toast.error(`Cannot move directly from "${fromName}" to "${toName}". Please follow the configured workflow stages.`);
            return;
          }
          throw statusErr;
        }
      }

      // Keep parent estimate in sync when a subtask's hours change
      const parentId = editTaskParentId || oldTask?.parent_id;
      if (parentId && !editTaskIsContainer) {
        const { data: siblings } = await supabase
          .from("tasks")
          .select("estimated_hours")
          .eq("parent_id", parentId);
        const sum = (siblings || []).reduce(
          (acc: number, c: any) => acc + (Number(c.estimated_hours) || 0),
          0
        );
        await supabase
          .from("tasks")
          .update({ estimated_hours: sum > 0 ? sum : null })
          .eq("id", parentId);
      }

      toast.success(t("page.taskUpdated"));

      const newAssignedTo = updates.assigned_to;
      const assigneeChanged = oldAssignedTo !== newAssignedTo;
      if (newAssignedTo) {
        await notifyTaskAssigned({
          assigneeUserId: newAssignedTo,
          assignedByUserId: profile?.id,
          taskTitle: editTaskTitle.trim(),
          projectId: id,
          projectName: project?.name || "Project",
          assignedByName: profile?.full_name || "an administrator",
          dueDate: editTaskDueDate || null,
          priority: editTaskPriority || null,
          event: assigneeChanged ? "assigned" : "updated",
        });
      }

      if (wasCompleted) {
        const adminIds = await getProjectAdminManagerIds(id, profile?.id);
        const notifyIds = new Set(adminIds);
        if (oldAssignedTo && oldAssignedTo !== profile?.id) notifyIds.add(oldAssignedTo);
        const notifications = Array.from(notifyIds).map((userId) => ({
          user_id: userId,
          type: "task_returned",
          channel: "in_app",
          metadata: {
            title: "Task Returned",
            message: `${profile.full_name} moved task "${editTaskTitle.trim()}" back from completed in project "${project?.name}"`,
            project_id: id,
          },
          read: false,
        }));
        if (notifications.length > 0) await supabase.from("notifications").insert(notifications);
      }

      await createProjectRelatedNotifications({
        createdByUserId: profile?.id || "",
        projectId: id,
        type: "task_edited",
        title: "Task Updated",
        message: `${profile?.full_name || "A user"} updated task "${editTaskTitle.trim()}" in project "${project?.name}"`,
        recipientUserIds: [assigneeChanged ? oldAssignedTo : newAssignedTo],
      });

      setEditTaskOpen(false);
      setEditTaskId(null);
      setEditTaskStatusId("");
      setEditTaskOriginalStatusId("");
      setEditTaskDueDate("");
      setEditTaskClientVisible(true);
      setEditTaskAssignedTo("");
      setEditTaskSprintId("");
      setEditTaskParentId(null);
      setEditTaskIsContainer(false);
      if (!adminUi) setViewTaskData(null);
      queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  /** Saves properties changed on the admin task page, under the edit form's rules. */
  const patchTask = async (task: any, updates: Record<string, any>) => {
    if (task.completed_at || doneStatusIds.has(task.status_id)) {
      toast.error(t("page.cannotEditCompleted"));
      return false;
    }
    const newOwner = "assigned_to" in updates && updates.assigned_to !== task.assigned_to;
    if (newOwner && (await checkAndTriggerBlockerAlert(task.id, task.title, "assignee"))) return false;
    const { error } = await supabase.from("tasks").update(updates as any).eq("id", task.id);
    if (error) {
      toast.error(translateError(error));
      return false;
    }
    toast.success(t("page.taskUpdated"));
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
    const saved = { ...task, ...updates };
    if (saved.assigned_to) {
      await notifyTaskAssigned({
        assigneeUserId: saved.assigned_to,
        assignedByUserId: profile?.id,
        taskTitle: saved.title,
        projectId: id!,
        projectName: project?.name || "Project",
        assignedByName: profile?.full_name || "an administrator",
        dueDate: saved.due_date || null,
        priority: saved.priority || null,
        event: newOwner ? "assigned" : "updated",
      });
    }
    await createProjectRelatedNotifications({
      createdByUserId: profile?.id || "",
      projectId: id!,
      type: "task_edited",
      title: "Task Updated",
      message: `${profile?.full_name || "A user"} updated task "${saved.title}" in project "${project?.name}"`,
      recipientUserIds: [task.assigned_to],
    });
    return true;
  };

  const deleteTask = async () => {
    if (!deleteTaskConfirmId || !id) return;
    const { data: delTask } = await supabase
      .from("tasks")
      .select("status_id, title, parent_id, assigned_to")
      .eq("id", deleteTaskConfirmId)
      .single();
    if (delTask?.status_id && doneStatusIds.has(delTask.status_id)) {
      toast.warning(t("page.deletingCompletedWarning"));
    }
    const parentId = delTask?.parent_id || null;
    const { error } = await supabase.from("tasks").delete().eq("id", deleteTaskConfirmId);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    if (parentId) {
      const { data: siblings } = await supabase
        .from("tasks")
        .select("estimated_hours")
        .eq("parent_id", parentId);
      const sum = (siblings || []).reduce(
        (acc: number, c: any) => acc + (Number(c.estimated_hours) || 0),
        0
      );
      await supabase
        .from("tasks")
        .update({ estimated_hours: sum > 0 ? sum : null })
        .eq("id", parentId);
    }
    setDeleteTaskConfirmId(null);
    toast.success(t("page.taskDeleted"));
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });

    await createProjectRelatedNotifications({
      createdByUserId: profile?.id || "",
      projectId: id,
      type: "task_deleted",
      title: "Task Deleted",
      message: `${profile?.full_name || "A user"} deleted task "${delTask?.title || "(untitled)"}" in project "${project?.name}"`,
      recipientUserIds: [delTask?.assigned_to],
    });
  };

  const bulkDeleteTasks = async () => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0 || !id) return;
    const { error } = await supabase.from("tasks").delete().in("id", ids);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setSelectedTaskIds(new Set());
    setBulkTaskDeleteOpen(false);
    toast.success(t("page.bulkTasksDeleted", { count: formatNumber(ids.length) }));
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
  };

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);

    const parseDateFlexible = (dateStr: string): string | null => {
      const trimmed = dateStr.trim();
      if (!trimmed) return null;
      const native = Date.parse(trimmed);
      if (!isNaN(native)) return new Date(native).toISOString().split("T")[0];
      return null;
    };

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        toast.error(t("page.csvHeaderRequired"));
        return;
      }
      const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase().trim());
      const titleIdx = headers.indexOf("title");
      const descIdx = headers.indexOf("description");
      const prioIdx = headers.indexOf("priority");
      const estIdx = headers.indexOf("estimated_hours");
      const dueDateIdx = headers.indexOf("due_date");
      const clientVisIdx = headers.indexOf("client_visible");
      const assignedToIdx = headers.indexOf("assigned_to");

      if (titleIdx === -1) {
        toast.error(t("page.csvTitleRequired"));
        return;
      }

      const rows: any[] = [];
      const projectMemberNameToId: Record<string, string> = {};
      (resourceMembers || []).forEach((m: any) => {
        const fullName = (m.users?.full_name || m.full_name || "").trim().toLowerCase();
        const userId = m.user_id || m.users?.id;
        if (fullName && userId) projectMemberNameToId[fullName] = userId;
      });
      const allEmployeeNames = new Set(
        (allEmployees || [])
          .map((e: any) => (e.full_name || "").trim().toLowerCase())
          .filter(Boolean)
      );

      const existingTaskTitles = new Map((tasks || []).map((t: any) => [t.title.trim().toLowerCase(), t]));

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        const title = cols[titleIdx]?.trim() || "";
        const description = descIdx !== -1 ? cols[descIdx]?.trim() || "" : "";
        let priority = prioIdx !== -1 ? cols[prioIdx]?.trim().toLowerCase() || "" : "";
        const estimated_hours = estIdx !== -1 ? cols[estIdx]?.trim() || "" : "";
        const due_date = dueDateIdx !== -1 ? cols[dueDateIdx]?.trim() || "" : "";
        const client_visible = clientVisIdx !== -1 ? cols[clientVisIdx]?.trim().toLowerCase() || "" : "";
        const assigned_to = assignedToIdx !== -1 ? cols[assignedToIdx]?.trim() || "" : "";
        const errors: string[] = [];

        if (!title) errors.push(t("page.csvErrTitleRequired"));
        if (!priority) priority = "medium";
        const parsedEstHours = estimated_hours ? parseDurationToDecimalHours(estimated_hours) : null;
        if (estimated_hours && parsedEstHours === null) errors.push(t("page.csvErrInvalidHours"));

        const parsedDueDate = parseDateFlexible(due_date);
        const normalizedAssignedTo = assigned_to.trim().toLowerCase();
        const resolvedId = normalizedAssignedTo ? projectMemberNameToId[normalizedAssignedTo] || null : null;
        if (assigned_to && !resolvedId) {
          if (allEmployeeNames.has(normalizedAssignedTo)) {
            errors.push(t("page.csvErrNotProjectMember", { name: assigned_to }));
          } else {
            errors.push(t("page.csvErrEmployeeNotFound", { name: assigned_to }));
          }
        }

        const isDuplicate = title ? existingTaskTitles.has(title.trim().toLowerCase()) : false;
        const existingTask = isDuplicate ? existingTaskTitles.get(title.trim().toLowerCase()) : null;

        rows.push({
          rowNum: i,
          title,
          description,
          priority,
          estimated_hours,
          due_date: parsedDueDate || due_date,
          client_visible,
          assigned_to,
          resolvedId,
          isDuplicate,
          existingTaskId: existingTask?.id || null,
          errors,
        });
      }
      setCsvRows(rows);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleBulkUpload = async () => {
    const activeProjectMemberIds = new Set(
      (resourceMembers || []).map((m: any) => m.user_id || m.users?.id).filter(Boolean)
    );
    const validRows = csvRows.filter(
      (r) => r.errors.length === 0 && (!r.resolvedId || activeProjectMemberIds.has(r.resolvedId))
    );
    if (validRows.length === 0 || !id) {
      toast.error(t("page.noValidRows"));
      return;
    }
    setUploading(true);
    try {
      const inserts = validRows
        .filter((r) => !r.isDuplicate)
        .map((r) => ({
          project_id: id,
          title: r.title,
          description: r.description || null,
          priority: r.priority,
          estimated_hours: r.estimated_hours ? parseDurationToDecimalHours(r.estimated_hours) : null,
          due_date: r.due_date || null,
          client_visible: !["false", "no", "0"].includes(r.client_visible),
          status_id: initialStatus?.id || null,
          created_by: profile?.id,
          assigned_to: r.resolvedId || null,
        }));

      if (inserts.length > 0) {
        const { error } = await supabase.from("tasks").insert(inserts);
        if (error) throw error;
      }
      toast.success(t("page.tasksAdded", { count: formatNumber(inserts.length) }));
      setBulkTaskOpen(false);
      setCsvRows([]);
      setCsvFileName("");
      queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setUploading(false);
    }
  };

  const handleCreatePhase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const titleCheck = validateLocalizedField(phaseTitle, phaseTitleLoc, language, { required: true });
    if (!titleCheck.valid) {
      toast.error(titleCheck.error);
      return;
    }
    const translations = buildTranslationsPayload(null, language, { title: phaseTitleLoc });
    try {
      const { error } = await supabase.from("project_phases").insert({
        project_id: id,
        title: phaseTitle.trim(),
        due_date: phaseDueDate || null,
        translations,
      } as any);
      if (error) throw error;
      toast.success(t("page.phaseCreated"));
      setAddPhaseOpen(false);
      setPhaseTitle("");
      setPhaseTitleLoc("");
      setPhaseDueDate("");
      queryClient.invalidateQueries({ queryKey: ["project-phases", id] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const createSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintStartDate || !sprintEndDate || !id) return;
    const nameCheck = validateLocalizedField(sprintName, sprintNameLoc, language, { required: true });
    if (!nameCheck.valid) {
      toast.error(nameCheck.error);
      return;
    }
    const translations = buildTranslationsPayload(null, language, { name: sprintNameLoc });
    const { data: newSprint, error } = await supabase
      .from("sprints")
      .insert({
        project_id: id,
        phase_id: sprintPhaseId || null,
        name: sprintName.trim(),
        start_date: sprintStartDate,
        end_date: sprintEndDate,
        translations,
      } as any)
      .select("id")
      .single();

    if (error) {
      toast.error(translateError(error));
      return;
    }
    if (sprintTaskIds.length > 0 && newSprint) {
      await supabase.from("tasks").update({ sprint_id: newSprint.id }).in("id", sprintTaskIds);
    }
    toast.success(t("page.sprintCreated"));
    setAddSprintOpen(false);
    setSprintName("");
    setSprintNameLoc("");
    setSprintStartDate("");
    setSprintEndDate("");
    setSprintPhaseId("");
    setSprintTaskIds([]);
    queryClient.invalidateQueries({ queryKey: ["project-sprints", id] });
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
  };

  const openEditSprint = (sprint: any) => {
    setEditSprintId(sprint.id);
    setEditSprintName(sprint.name);
    setEditSprintNameLoc(getFieldTranslation((sprint as any).translations, "name", language));
    setEditSprintExistingTranslations((sprint as any).translations || null);
    setEditSprintStartDate(sprint.start_date);
    setEditSprintEndDate(sprint.end_date);
    setEditSprintStatus(sprint.status);
    setEditSprintPhaseId(sprint.phase_id || "");
    setEditSprintTaskIds((tasks || []).filter((t: any) => t.sprint_id === sprint.id).map((t: any) => t.id));
    setEditSprintOpen(true);
  };

  const handleEditSprintSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintStartDate && !editSprintStartDate) return;
    if (!editSprintStartDate || !editSprintEndDate || !editSprintId || !id) return;
    const nameCheck = validateLocalizedField(editSprintName, editSprintNameLoc, language, { required: true });
    if (!nameCheck.valid) {
      toast.error(nameCheck.error);
      return;
    }
    const translations = buildTranslationsPayload(editSprintExistingTranslations, language, {
      name: editSprintNameLoc,
    });
    const updates: any = {
      name: editSprintName.trim(),
      start_date: editSprintStartDate,
      end_date: editSprintEndDate,
      phase_id: editSprintPhaseId || null,
      translations,
    };
    if (editSprintStatus) updates.status = editSprintStatus;

    const { error } = await supabase.from("sprints").update(updates).eq("id", editSprintId);
    if (error) {
      toast.error(translateError(error));
      return;
    }

    const previouslyAssigned = (tasks || []).filter((t: any) => t.sprint_id === editSprintId);
    const toUnassign = previouslyAssigned.filter((t: any) => !editSprintTaskIds.includes(t.id));
    const toUnassignIds = toUnassign.map((t: any) => t.id);
    if (toUnassignIds.length > 0) {
      const { error: unassignErr } = await supabase.from("tasks").update({
        sprint_id: null,
      }).in("id", toUnassignIds);
      if (unassignErr) { toast.error(translateError(unassignErr)); return; }
    }
    if (editSprintTaskIds.length > 0) {
      const assignTasks = (tasks || []).filter((t: any) => editSprintTaskIds.includes(t.id));

      if (assignTasks.length > 0) {
        const { error: assignErr } = await supabase.from("tasks").update({
          sprint_id: editSprintId,
        }).in("id", assignTasks.map((t: any) => t.id));
        if (assignErr) { toast.error(translateError(assignErr)); return; }
      }
    }

    toast.success(t("page.sprintUpdated"));
    setEditSprintOpen(false);
    setEditSprintId(null);
    setEditSprintTaskIds([]);
    queryClient.invalidateQueries({ queryKey: ["project-sprints", id] });
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
  };

  const deleteSprint = async (sprintId: string) => {
    if (!confirm(t("page.confirmDeleteSprint")) || !id) return;
    const { error } = await supabase.from("sprints").delete().eq("id", sprintId);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    toast.success(t("page.sprintDeleted"));
    queryClient.invalidateQueries({ queryKey: ["project-sprints", id] });
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
  };

  const openSprintTasks = (sprint: any) => {
    setSelectedSprint(sprint);
    setSprintTasksOpen(true);
  };

  const openPhaseTasks = (phase: any) => {
    setSelectedPhase(phase);
    setPhaseTasksOpen(true);
  };

  const resetRuleForm = () => {
    setEditRuleId(null);
    setRuleName("");
    setRuleDescription("");
    setRuleStatus("draft");
    setRuleTriggerType("status_change");
    setRulePriority(0);
    setRuleAllowTriggering(false);
    setRuleConditions([]);
    setRuleActions([]);
  };
  const rule = {
    name: ruleName,
    description: ruleDescription,
    status: ruleStatus,
    trigger_type: ruleTriggerType,
    conditions: ruleConditions,
    actions: ruleActions,
    priority: rulePriority,
    allow_triggering_other_rules: ruleAllowTriggering,
  };

  const saveAutomationRule = (e: React.FormEvent) => {
    e.preventDefault();
    return saveRule(rule);
  };

  const saveRule = async (values: typeof rule) => {
    if (!values.name.trim() || !values.description.trim() || !id || !profile) {
      toast.error(t("page.ruleNameDescRequired"));
      return;
    }
    const payload = { ...values, name: values.name.trim(), description: values.description.trim() };

    if (editRuleId) {
      const { error } = await supabase.from("automation_rules").update(payload).eq("id", editRuleId);
      if (error) {
        toast.error(translateError(error));
        return;
      }
      toast.success(t("page.ruleUpdated"));
    } else {
      const { error } = await supabase.from("automation_rules").insert({
        ...payload,
        project_id: id,
        created_by: profile.id,
      });
      if (error) {
        toast.error(translateError(error));
        return;
      }
      toast.success(t("page.ruleCreated"));
    }
    setAutomationRulesOpen(false);
    resetRuleForm();
    queryClient.invalidateQueries({ queryKey: ["project-automation-rules", id] });
    queryClient.invalidateQueries({ queryKey: ["project-automation-rule-runs", id] });
  };

  const toggleRuleStatus = async (ruleId: string, enabled: boolean) => {
    if (!id) return;
    const { error } = await supabase
      .from("automation_rules")
      .update({ status: enabled ? "enabled" : "disabled" })
      .eq("id", ruleId);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["project-automation-rules", id] });
  };

  const deleteAutomationRule = async () => {
    if (!deleteRuleConfirmId || !id) return;
    const { error } = await supabase.from("automation_rules").delete().eq("id", deleteRuleConfirmId);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setDeleteRuleConfirmId(null);
    toast.success(t("page.ruleDeleted"));
    queryClient.invalidateQueries({ queryKey: ["project-automation-rules", id] });
    queryClient.invalidateQueries({ queryKey: ["project-automation-rule-runs", id] });
  };

  const updateProjectCommercials = async (vals: any) => {
    if (!id) return;
    try {
      const { error } = await supabase.from("projects").update(vals).eq("id", id);
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["project", id] });
      queryClient.invalidateQueries({ queryKey: ["module5-projects"] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const saveProjectSettings = async (vals: any) => {
    if (!id) return;
    try {
      const { error } = await supabase.from("project_settings").update(vals).eq("project_id", id);
      if (error) throw error;
      toast.success(t("page.settingsSaved"));
      setSettingsOpen(false);
      queryClient.invalidateQueries({ queryKey: ["project-settings", id] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const exportCSV = (rows: any[], filename: string) => {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const csv = [keys.join(","), ...rows.map((r) => keys.map((k) => `"${String(r[k] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const CHART_COLORS = ["hsl(82,100%,72%)", "#60a5fa", "#f59e0b", "#ef4444", "#8b5cf6", "#14b8a6", "#f97316", "#ec4899"];

  const hoursByMember = Object.values(
    (logs || []).reduce((acc: Record<string, { name: string; hours: number }>, l: any) => {
      const name = (l.users as any)?.full_name || t("common.unknown");
      acc[name] = acc[name] || { name, hours: 0 };
      acc[name].hours += Number(l.hours);
      return acc;
    }, {})
  ).sort((a: any, b: any) => b.hours - a.hours);

  const categoryBreakdown = Object.values(
    (logs || []).reduce((acc: Record<string, { name: string; value: number }>, l: any) => {
      acc[l.category] = acc[l.category] || { name: l.category, value: 0 };
      acc[l.category].value += Number(l.hours);
      return acc;
    }, {})
  );

  const weeklyLogs = Object.entries(
    (logs || []).reduce((acc: Record<string, number>, l: any) => {
      const week = format(new Date(l.log_date), "yyyy-'W'II");
      acc[week] = (acc[week] || 0) + Number(l.hours);
      return acc;
    }, {})
  ).sort().map(([week, hours]) => ({ week, hours }));

  if (isLoading) return <div className="flex items-center justify-center py-12 text-muted-foreground">{t("common:loading")}</div>;
  if (!project) return <div className="text-center py-12 text-muted-foreground">{t("page.notFound")}</div>;

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate("/projects");
  };
  const setTab = (tab: string, params?: Record<string, string>) => setSearchParams({ tab, ...params });
  const openInTimeline = (taskId: string) => setTab("timeline", { task: taskId });
  const peopleView = (
    <ProjectPeopleView
      project={project} team={resourceMembers || []} clients={clientMembers || []}
      on={{ member: () => { setAddMemberMode("resource"); setAddMemberOpen(true); }, client: () => { setAddMemberMode("client"); setAddMemberOpen(true); } }}
    />
  );
  const tabBodyClass =
    "mt-0 w-full min-w-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden focus-visible:outline-none";

  const openEditRuleForm = (rule: any) => {
    setEditRuleId(rule.id);
    setRuleName(rule.name);
    setRuleDescription(rule.description || "");
    setRuleStatus(rule.status);
    setRuleTriggerType(rule.trigger_type);
    setRulePriority(rule.priority);
    setRuleAllowTriggering(rule.allow_triggering_other_rules);
    setRuleConditions(rule.conditions || []);
    setRuleActions(rule.actions || []);
    setAutomationRulesOpen(true);
  };
  const insights = (tab: string, panel: JSX.Element) =>
    adminUi ? (
      <InsightsView tab={tab} onTab={setTab} tasks={tasks || []} statuses={workflowStatuses || []} logs={logs || []} team={resourceMembers || []} />
    ) : panel;
  const automation = (tab: string) => (
    <AutomationView tab={tab} onTab={setTab} rules={automationRules || []} runs={automationRuleRuns || []}
      on={{ add: () => setAutomationRulesOpen(true), edit: openEditRuleForm, del: setDeleteRuleConfirmId, toggle: toggleRuleStatus }} />
  );

  return (
    <div className={isClient ? "client-page w-full min-w-0 flex flex-col flex-1 h-full min-h-0 overflow-hidden gap-4" : `flex flex-col flex-1 h-full min-h-0 overflow-hidden ${adminUi ? "gap-0" : "gap-4"}`}>
      <div className={taskPage ? "hidden" : "shrink-0"}>
        {!isClient ? (
          <AdminProjectDetailChrome
            isAdmin={isAdmin}
            project={project}
            latestHealth={latestHealth}
            liveHealth={schedule.health}
            scheduleRange={schedule.range ? { first: toIso(schedule.range.first), last: toIso(schedule.range.last) } : null}
            activeTab={activeTab}
            onTabChange={setTab}
            onBack={goBack}
            statusOptions={STATUS_OPTIONS}
            changeStatus={changeStatus}
            onOpenSettings={() => setSettingsOpen(true)}
            onAddTask={openAddTask}
            onAddPhase={() => setAddPhaseOpen(true)}
            onAddSprint={() => setAddSprintOpen(true)}
            onAddTeamMember={() => {
              setAddMemberMode("resource");
              setAddMemberOpen(true);
            }}
            onAddClientMember={() => {
              setAddMemberMode("client");
              setAddMemberOpen(true);
            }}
            onAddActionItem={() => setTab("action-items")}
            onArchive={() => changeStatus("archived")}
            counts={{
              tasks: filteredTasksCount,
              actionItems: isAdmin
                ? actionItems?.length ?? 0
                : actionItems.filter((a: any) => a.assigned_to === profile?.id || a.requested_by === profile?.id).length,
              sprints: sprints?.length ?? 0,
              resources: resourceMembers?.length ?? 0,
              clients: clientMembers?.length ?? 0,
              automation: automationRules?.length ?? 0,
            }}
            onExport={() =>
              exportCSV(
                (tasks || []).map((t: any) => ({
                  title: getLocalizedText(t.title, (t as any).translations, "title", language),
                  status: t.status_id,
                  priority: t.priority,
                  due_date: t.due_date,
                  assigned_to: t.users?.full_name || t.assigned_to,
                })),
                `${getLocalizedText(project.name, (project as any).translations, "name", language)}-tasks.csv`
              )
            }
          />
        ) : (
          <div className={`flex items-center gap-3 ${isClient ? "items-start mb-1" : ""}`}>
            <Button
              variant="ghost"
              size="icon"
              onClick={goBack}
              className={
                isClient
                  ? "h-[34px] w-[34px] rounded-lg bg-transparent border-0 shadow-none hover:bg-[#F6F6F7] -ms-2 mt-1 shrink-0"
                  : ""
              }
            >
              <ArrowLeft className={isClient ? "h-4 w-4 text-[#17171A] rtl-flip" : "h-4 w-4 rtl-flip"} />
            </Button>
            <div className="flex-1 min-w-0">
              <h1
                className={
                  isClient
                    ? "text-[22px] font-bold tracking-[-0.55px] text-[#17171A] leading-tight m-0"
                    : "text-2xl font-bold tracking-tight"
                }
              >
                {getLocalizedText(project.name, (project as any).translations, "name", language)}
              </h1>
              <div className={`flex items-center gap-2 ${isClient ? "mt-[5px] flex-wrap gap-2.5" : "mt-1"}`}>
                <Badge
                  className={
                    isClient
                      ? project.status === "active"
                        ? "bg-[#DFF6E4] text-[#168744] hover:bg-[#DFF6E4] border-0 shadow-none text-[9px] font-semibold px-2.5 py-[3px] rounded-full capitalize"
                        : project.status === "on_hold"
                          ? "bg-[#FFF1B8] text-[#A9720B] hover:bg-[#FFF1B8] text-[9px] font-semibold px-2.5 py-[3px] rounded-full border-0 shadow-none capitalize"
                          : project.status === "completed"
                            ? "bg-[#EAF3FF] text-[#1C6FC9] hover:bg-[#EAF3FF] text-[9px] font-semibold px-2.5 py-[3px] rounded-full border-0 shadow-none capitalize"
                            : "bg-[#F5F5F6] text-[#8B8B92] hover:bg-[#F5F5F6] text-[9px] font-semibold px-2.5 py-[3px] rounded-full border-0 shadow-none capitalize"
                      : STATUS_COLORS[project.status] || ""
                  }
                >
                  {t(`common:statuses.${project.status}`, project.status)}
                </Badge>
                <span className={isClient ? "text-[12px] text-[#8B8B92] font-medium" : "text-muted-foreground text-sm"}>
                  {getLocalizedText((project.clients as any)?.name, (project.clients as any)?.translations, "name", language)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setTab} className={taskPage ? "hidden" : "flex flex-col flex-1 min-h-0 overflow-hidden"}>

        <TabsContent value="overview" className={tabBodyClass}>
          <ProjectOverviewTab
            project={project}
            latestHealth={latestHealth}
            workflowTemplate={workflowTemplate}
            workflowStatuses={workflowStatuses}
            isAdmin={isAdmin}
            isClient={isClient}
            STATUS_OPTIONS={STATUS_OPTIONS}
            changeStatus={changeStatus}
            statusNote={statusNote}
            setStatusNote={setStatusNote}
            statusNoteTranslated={statusNoteTranslated}
            setStatusNoteTranslated={setStatusNoteTranslated}
            saveStatusNote={saveStatusNote}
            portalMessages={portalMessages}
            burndownScope={burndownScope}
            setBurndownScope={setBurndownScope}
            phases={phases}
            tasks={tasks}
            sprints={sprints}
            logs={logs}
            statusUpdatesLoading={statusUpdatesLoading}
            statusUpdates={statusUpdates}
            getAvatarUrl={getAvatarUrl}
            newStatusUpdate={newStatusUpdate}
            setNewStatusUpdate={setNewStatusUpdate}
            newStatusUpdateTranslated={newStatusUpdateTranslated}
            setNewStatusUpdateTranslated={setNewStatusUpdateTranslated}
            newStatusUpdateVisible={newStatusUpdateVisible}
            setNewStatusUpdateVisible={setNewStatusUpdateVisible}
            addStatusUpdate={addStatusUpdate}
            blockerCount={
              (projectBlockers || []).filter((b: any) => {
                if (b.status === "resolved") return false;
                if (isClient && b.client_visible === false) return false;
                return true;
              }).length
            }
            openBlockers={(projectBlockers || []).filter((b: any) => {
              if (b.status === "resolved") return false;
              if (isClient && b.client_visible === false) return false;
              return true;
            })}
            resourceCount={resourceMembers.length}
            resourceMembers={resourceMembers}
            actionItems={actionItems}
            onNavigateTab={setTab}
            schedule={{
              overdue: schedule.model.overdue,
              conflicts: schedule.model.conflicts,
              health: schedule.health,
              lastDue: schedule.range ? toIso(schedule.range.last) : null,
            }}
            progressPct={
              phases.length > 0
                ? Math.round(
                  phases.reduce((sum: number, p: any) => sum + (phaseProgress[p.id] || 0), 0) / phases.length
                )
                : 0
            }
            inDevelopmentCount={(tasks || []).filter((t: any) => {
              const st = (workflowStatuses || []).find((s: any) => s.id === t.status_id);
              return st?.category === "in_progress";
            }).length}
          />
        </TabsContent>

        <TabsContent value="resources" className={tabBodyClass}>
          {adminUi ? (
            peopleView
          ) : (
            <ProjectResourcesTab
            id={id!}
            type="resource"
            members={resourceMembers}
            isAdmin={isAdmin}
            isClient={isClient}
            profile={profile}
            queryClient={queryClient}
            setAddMemberMode={setAddMemberMode}
            setAddMemberOpen={setAddMemberOpen}
            employeeProjects={employeeProjects}
            projectName={getLocalizedText(project?.name, (project as any)?.translations, "name", language)}
          />
          )}
        </TabsContent>

        <TabsContent value="skills" className={tabBodyClass}>
          {!isAdmin && (
            <ProjectSkillsTab
              projectId={project.id}
              projectName={getLocalizedText(project.name, (project as any).translations, "name", language)}
              isAdmin={isAdmin}
              onAssignCandidate={async (candidateUserId) => {
                const emp = (allEmployees || []).find((e: any) => e.id === candidateUserId);
                const roleName = emp?.designation || "Member";
                let roleId: string | null = null;
                const { data: existingRole } = await supabase
                  .from("project_roles")
                  .select("id")
                  .eq("project_id", project.id)
                  .eq("name", roleName)
                  .maybeSingle();

                if (existingRole) {
                  roleId = existingRole.id;
                } else {
                  const { data: newRole } = await supabase
                    .from("project_roles")
                    .insert({ project_id: project.id, name: roleName })
                    .select("id")
                    .single();
                  roleId = newRole?.id || null;
                }

                const { data: existingMember } = await supabase
                  .from("project_members")
                  .select("id, removed_at")
                  .eq("project_id", project.id)
                  .eq("user_id", candidateUserId)
                  .maybeSingle();

                if (existingMember) {
                  if (existingMember.removed_at) {
                    await supabase
                      .from("project_members")
                      .update({ removed_at: null, project_role_id: roleId } as any)
                      .eq("id", existingMember.id);
                  } else {
                    toast.info(
                      t("page.alreadyAssigned", {
                        name: emp?.full_name || t("page.employeeFallback"),
                      })
                    );
                    return;
                  }
                } else {
                  await supabase.from("project_members").insert({
                    project_id: project.id,
                    user_id: candidateUserId,
                    project_role_id: roleId,
                  });
                }

                await supabase.from("audit_logs").insert({
                  actor_id: profile?.id,
                  action: "project.member_added",
                  target_entity: "project_members",
                  target_id: project.id,
                  metadata: { user_id: candidateUserId },
                });

                toast.success(
                  t("page.candidateAssigned", {
                    name: emp?.full_name || t("page.candidateFallback"),
                  })
                );
                queryClient.invalidateQueries({ queryKey: ["project-members", project.id] });
                queryClient.invalidateQueries({ queryKey: ["resource-recommendations"] });
              }}
            />
          )}
        </TabsContent>

        {isAdmin && (
          <>
            <TabsContent value="workload" className={tabBodyClass}>
              {insights("workload", <AdminWorkloadPanel
                resourceMembers={resourceMembers || []}
                hoursByMember={hoursByMember as { name: string; hours: number }[]}
              />)}
            </TabsContent>
            <TabsContent value="time" className={tabBodyClass}>
              {insights("time", <AdminTimePanel
                categoryBreakdown={categoryBreakdown as { name: string; value: number }[]}
                weeklyLogs={weeklyLogs as { week: string; hours: number }[]}
              />)}
            </TabsContent>
            <TabsContent value="delivery" className={tabBodyClass}>
              {insights("delivery", <AdminDeliveryPanel
                project={project}
                burndownScope={burndownScope}
                setBurndownScope={setBurndownScope}
                sprints={sprints || []}
                tasks={tasks || []}
                logs={logs || []}
                phases={phases || []}
                workflowStatuses={workflowStatuses || []}
                projectBlockers={projectBlockers || []}
                PRIORITY_COLORS={PRIORITY_COLORS}
              />)}
            </TabsContent>
          </>
        )}

        <TabsContent value="clients" className={tabBodyClass}>
          {adminUi ? (
            peopleView
          ) : (
            <ProjectResourcesTab
            id={id!}
            type="client"
            members={clientMembers}
            isAdmin={isAdmin}
            profile={profile}
            queryClient={queryClient}
            setAddMemberMode={setAddMemberMode}
            setAddMemberOpen={setAddMemberOpen}
          />
          )}
        </TabsContent>

        <TabsContent value="stats" className={`${tabBodyClass} space-y-6`}>
          {!isClient ? (
            insights("stats", <AdminProgressPanel
              latestHealth={latestHealth}
              hoursByMember={hoursByMember as { name: string; hours: number }[]}
              healthTrend={healthTrend || []}
              progressPct={
                phases.length > 0
                  ? Math.round(
                    phases.reduce((sum: number, p: any) => sum + (phaseProgress[p.id] || 0), 0) /
                    phases.length
                  )
                  : latestHealth?.tasks_total
                    ? Math.round(
                      (100 * Number(latestHealth.tasks_complete || 0)) /
                      Math.max(1, Number(latestHealth.tasks_total))
                    )
                    : 0
              }
            />)
          ) : (
            <ProjectStatsTab
              latestHealth={latestHealth}
              logs={logs}
              tasks={tasks}
              project={project}
              workflowStatuses={workflowStatuses}
              healthTrend={healthTrend}
              projectBlockers={projectBlockers}
              phases={phases}
              sprints={sprints}
              burndownScope={burndownScope}
              setBurndownScope={setBurndownScope}
              isAdmin={isAdmin}
              hoursByMember={hoursByMember}
              categoryBreakdown={categoryBreakdown}
              weeklyLogs={weeklyLogs}
              CHART_COLORS={CHART_COLORS}
              PRIORITY_COLORS={PRIORITY_COLORS}
            />
          )}
        </TabsContent>

        {!isClient && (
          <TabsContent value="timeline" className={tabBodyClass}>
            {activeTab === "timeline" && (
              <ProjectTimelineTab
                projectId={id}
                rawTasks={tasks || []}
                schedule={schedule}
                workflowStatuses={workflowStatuses || []}
                sprints={sprints || []}
                phases={phases || []}
                members={resourceMembers || []}
                canEdit={isAdmin}
                onAddTask={openAddTask}
                onEditTask={openEditTask}
                initialSelection={urlParams.get("task")}
                initialFilter={urlParams.get("filter") || "all"}
              />
            )}
          </TabsContent>
        )}

        <TabsContent value="tasks" className={`${tabBodyClass} space-y-4`}>
          {adminUi ? (
            <TasksView
              tasks={tasks || []} statuses={workflowStatuses || []} sprints={sprints || []} phases={phases || []} logs={logs || []}
              sel={{ ids: selectedTaskIds, set: setSelectedTaskIds, del: () => setBulkTaskDeleteOpen(true) }}
              action={actionItems?.length ?? 0}
              on={{ view: openTask, edit: openEditTask, del: setDeleteTaskConfirmId, timeline: openInTimeline, bulk: () => setBulkTaskOpen(true), parent: () => setParentTaskOpen(true), items: () => setTab("action-items") }}
            />
          ) : (
            <ProjectTasksTab
            tasks={tasks}
            sprints={sprints}
            phases={phases}
            isAdmin={isAdmin}
            viewTaskData={viewTaskData}
            setViewTaskData={openTask}
            PRIORITY_COLORS={PRIORITY_COLORS}
            taskStatusFilter={taskStatusFilter}
            setTaskStatusFilter={setTaskStatusFilter}
            workflowStatuses={workflowStatuses}
            setBulkTaskOpen={setBulkTaskOpen}
            setAddTaskOpen={setAddTaskOpen}
            setParentTaskOpen={setParentTaskOpen}
            profile={profile}
            selectedTaskIds={selectedTaskIds}
            setSelectedTaskIds={setSelectedTaskIds}
            setBulkTaskDeleteOpen={setBulkTaskDeleteOpen}
            criticalTaskIds={criticalTaskIds}
            openEditTask={openEditTask}
            setDeleteTaskConfirmId={setDeleteTaskConfirmId}
            openInTimeline={isClient ? undefined : openInTimeline}
            isClient={isClient}
            doneStatusIds={doneStatusIds}
            statusColor={statusColor}
            taskFilters={taskFilters}
            setTaskFilters={setTaskFilters}
          />
          )}
        </TabsContent>

        <TabsContent value="kanban" className={`${tabBodyClass} space-y-4`}>
          {adminUi ? (
            <BoardView id={id!} tasks={tasks || []} statuses={workflowStatuses || []} phases={phases || []} logs={logs || []} onAdd={(statusId) => forms.open("task", id, statusId)} onView={openTask} onMove={(task, statusId) => moveTaskRef.current?.(task, statusId)} />
          ) : (
            <ProjectKanbanTab
            tasks={tasks}
            sprints={sprints}
            phases={phases}
            workflowStatuses={workflowStatuses}
            isAdmin={isAdmin}
            isClient={isClient}
            profileId={profile?.id}
            setViewTaskData={openTask}
            PRIORITY_COLORS={PRIORITY_COLORS}
            setAddTaskOpen={setAddTaskOpen}
            kanbanSprintFilter={kanbanSprintFilter}
            setKanbanSprintFilter={setKanbanSprintFilter}
            kanbanPriorityFilter={kanbanPriorityFilter}
            setKanbanPriorityFilter={setKanbanPriorityFilter}
          />
          )}
        </TabsContent>

        <TabsContent value="phase-progress" className={tabBodyClass}>
          <ProjectPhasesTab
            id={id!}
            slug={slug}
            phases={phases}
            sprints={sprints}
            phaseProgress={phaseProgress}
            isAdmin={false}
            setAddPhaseOpen={setAddPhaseOpen}
            openPhaseTasks={openPhaseTasks}
            queryClient={queryClient}
            tasks={tasks}
            sprintTaskCount={sprintTaskCount}
          />
        </TabsContent>

        <TabsContent value="blockers" className={`${tabBodyClass} space-y-4`}>
          <ProjectBlockersTab blockers={projectBlockers} tasks={tasks || []} />
        </TabsContent>

        <TabsContent value="status-updates" className={`${tabBodyClass} space-y-4`}>
          {!isClient ? (
            <AdminProjectActivityPanel
              tasks={tasks || []}
              workflowStatuses={workflowStatuses || []}
              openBlockers={(projectBlockers || []).filter((b: any) => b.status !== "resolved")}
              statusUpdates={statusUpdates || []}
              sprints={sprints || []}
              resourceMembers={resourceMembers || []}
              scheduleEvents={scheduleEvents}
            />
          ) : (
            <ProjectStatusUpdatesTab
              statusUpdates={statusUpdates}
              statusUpdatesLoading={statusUpdatesLoading}
              getAvatarUrl={getAvatarUrl}
            />
          )}
        </TabsContent>

        {!isClient && (
          <TabsContent value="phases" className={tabBodyClass}>
            {adminUi ? (
              <PlanningView
                id={id!} slug={slug}
                tasks={tasks || []} statuses={workflowStatuses || []} sprints={sprints || []} phases={phases || []}
                on={{ phase: () => setAddPhaseOpen(true), sprint: () => setAddSprintOpen(true), phaseTasks: openPhaseTasks, sprintTasks: openSprintTasks, editSprint: openEditSprint, deleteSprint, sprints: () => setTab("sprints") }}
              />
            ) : (
              <ProjectPhasesTab
              id={id!}
              slug={slug}
              phases={phases}
              sprints={sprints}
              phaseProgress={phaseProgress}
              isAdmin={isAdmin}
              isClient={isClient}
              setAddPhaseOpen={setAddPhaseOpen}
              openPhaseTasks={openPhaseTasks}
              queryClient={queryClient}
            />
            )}
          </TabsContent>
        )}

        <TabsContent value="sprints" className={`${tabBodyClass} space-y-4`}>
          <ProjectSprintsTab
            phases={phases}
            sprints={sprints}
            tasks={tasks}
            isAdmin={isAdmin}
            sprintTaskCount={sprintTaskCount}
            sprintProgress={sprintProgress}
            openEditSprint={openEditSprint}
            deleteSprint={deleteSprint}
            openSprintTasks={openSprintTasks}
            setAddSprintOpen={setAddSprintOpen}
          />
        </TabsContent>

        <TabsContent value="action-items" className={`${tabBodyClass} space-y-4`}>
          <ProjectActionItemsTab
            id={id!}
            actionItems={actionItems}
            tasks={tasks}
            profile={profile}
            isAdmin={isAdmin}
            isClient={isClient}
            queryClient={queryClient}
            expandedActionItemId={expandedActionItemId}
            setExpandedActionItemId={setExpandedActionItemId}
            actionItemMessages={actionItemMessages}
            PRIORITY_COLORS={PRIORITY_COLORS}
            project={project}
            setAddTaskOpen={setAddTaskOpen}
            setTaskTitle={setTaskTitle}
          />
        </TabsContent>

        {isAdmin && (
          <>
            <TabsContent value="automation-rules" className={`${tabBodyClass} space-y-4`}>
              {adminUi ? automation("automation-rules") : <AdminAutomationRulesPanel
                automationRules={automationRules}
                openAddRule={() => setAutomationRulesOpen(true)}
                openEditRule={openEditRuleForm}
                toggleRuleStatus={toggleRuleStatus}
                setDeleteRuleConfirmId={setDeleteRuleConfirmId}
              />}
            </TabsContent>
            <TabsContent value="automation-templates" className={tabBodyClass}>
              {adminUi ? automation("automation-templates") : <AdminAutomationTemplatesPanel />}
            </TabsContent>
            <TabsContent value="automation-run-history" className={tabBodyClass}>
              {adminUi ? automation("automation-run-history") : <AdminAutomationRunHistoryPanel runs={automationRuleRuns || []} />}
            </TabsContent>
          </>
        )}
      </Tabs>

      {/* Sheets & Dialogs */}
      <ProjectMembersSheet
        id={id!}
        addMemberOpen={addMemberOpen}
        setAddMemberOpen={setAddMemberOpen}
        addMemberMode={addMemberMode}
        allEmployees={allEmployees}
        members={members}
        employeeProjects={employeeProjects}
        profile={profile}
        queryClient={queryClient}
      />

      {adminUi && automationRulesOpen && (
        <AutomationBuilder
          project={project}
          initial={rule}
          editing={!!editRuleId}
          statuses={workflowStatuses || []}
          members={members || []}
          roles={projectRoles || []}
          onClose={() => { setAutomationRulesOpen(false); resetRuleForm(); }}
          onSave={saveRule}
        />
      )}
      <AutomationRuleModal
        automationRulesOpen={automationRulesOpen && !adminUi}
        setAutomationRulesOpen={setAutomationRulesOpen}
        editRuleId={editRuleId}
        ruleName={ruleName}
        setRuleName={setRuleName}
        ruleDescription={ruleDescription}
        setRuleDescription={setRuleDescription}
        ruleStatus={ruleStatus}
        setRuleStatus={setRuleStatus}
        ruleTriggerType={ruleTriggerType}
        setRuleTriggerType={setRuleTriggerType}
        rulePriority={rulePriority}
        setRulePriority={setRulePriority}
        ruleAllowTriggering={ruleAllowTriggering}
        setRuleAllowTriggering={setRuleAllowTriggering}
        ruleConditions={ruleConditions}
        setRuleConditions={setRuleConditions}
        ruleActions={ruleActions}
        setRuleActions={setRuleActions}
        saveAutomationRule={saveAutomationRule}
        resetRuleForm={resetRuleForm}
        workflowStatuses={workflowStatuses}
        members={members}
        projectRoles={projectRoles}
      />

      <AlertDialog open={!!deleteRuleConfirmId} onOpenChange={(o) => !o && setDeleteRuleConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("page.deleteRuleTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("page.cannotBeUndone")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteRuleConfirmId(null)}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={deleteAutomationRule}>{t("common:delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTaskConfirmId} onOpenChange={(o) => !o && setDeleteTaskConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("page.deleteTaskTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("page.deleteTaskDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteTaskConfirmId(null)}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={deleteTask} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkTaskDeleteOpen} onOpenChange={setBulkTaskDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("page.bulkDeleteTitle", { count: formatNumber(selectedTaskIds.size) })}</AlertDialogTitle>
            <AlertDialogDescription>{t("page.bulkDeleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={bulkDeleteTasks} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TaskModals
        addTaskOpen={addTaskOpen}
        setAddTaskOpen={setAddTaskOpen}
        bulkTaskOpen={bulkTaskOpen}
        setBulkTaskOpen={setBulkTaskOpen}
        editTaskOpen={editTaskOpen}
        setEditTaskOpen={setEditTaskOpen}
        viewTaskData={viewTaskData}
        setViewTaskData={openTask}
        taskTitle={taskTitle}
        setTaskTitle={setTaskTitle}
        taskTitleLoc={taskTitleLoc}
        setTaskTitleLoc={setTaskTitleLoc}
        taskDescription={taskDescription}
        setTaskDescription={setTaskDescription}
        taskDescriptionLoc={taskDescriptionLoc}
        setTaskDescriptionLoc={setTaskDescriptionLoc}
        taskPriority={taskPriority}
        setTaskPriority={setTaskPriority}
        taskAssignedTo={taskAssignedTo}
        setTaskAssignedTo={setTaskAssignedTo}
        taskSprintId={taskSprintId}
        setTaskSprintId={setTaskSprintId}
        taskEstimatedHours={taskEstimatedHours}
        setTaskEstimatedHours={setTaskEstimatedHours}
        taskDueDate={taskDueDate}
        setTaskDueDate={setTaskDueDate}
        taskClientVisible={taskClientVisible}
        setTaskClientVisible={setTaskClientVisible}
        editTaskTitle={editTaskTitle}
        setEditTaskTitle={setEditTaskTitle}
        editTaskTitleLoc={editTaskTitleLoc}
        setEditTaskTitleLoc={setEditTaskTitleLoc}
        editTaskDescription={editTaskDescription}
        setEditTaskDescription={setEditTaskDescription}
        editTaskDescriptionLoc={editTaskDescriptionLoc}
        setEditTaskDescriptionLoc={setEditTaskDescriptionLoc}
        editTaskPriority={editTaskPriority}
        setEditTaskPriority={setEditTaskPriority}
        editTaskStatusId={editTaskStatusId}
        setEditTaskStatusId={setEditTaskStatusId}
        editTaskOriginalStatusId={editTaskOriginalStatusId}
        workflowTransitions={workflowTransitions || []}
        editTaskAssignedTo={editTaskAssignedTo}
        setEditTaskAssignedTo={setEditTaskAssignedTo}
        editTaskSprintId={editTaskSprintId}
        setEditTaskSprintId={setEditTaskSprintId}
        editTaskEstimatedHours={editTaskEstimatedHours}
        setEditTaskEstimatedHours={setEditTaskEstimatedHours}
        editTaskDueDate={editTaskDueDate}
        setEditTaskDueDate={setEditTaskDueDate}
        editTaskClientVisible={editTaskClientVisible}
        setEditTaskClientVisible={setEditTaskClientVisible}
        editTaskIsContainer={editTaskIsContainer}
        descExpanded={descExpanded}
        setDescExpanded={setDescExpanded}
        csvRows={csvRows}
        setCsvRows={setCsvRows}
        csvFileName={csvFileName}
        setCsvFileName={setCsvFileName}
        uploading={uploading}
        setUploading={setUploading}
        replaceDuplicates={replaceDuplicates}
        setReplaceDuplicates={setReplaceDuplicates}
        handleCreateTask={handleCreateTask}
        handleEditTaskSave={handleEditTaskSave}
        handleBulkUpload={handleBulkUpload}
        handleCSVUpload={handleCSVUpload}
        openEditTask={openEditTask}
        members={members}
        sprints={sprints}
        phases={phases}
        workflowStatuses={workflowStatuses}
        profile={profile}
        isAdmin={isAdmin}
        isClient={isClient}
        PRIORITY_COLORS={PRIORITY_COLORS}
        doneStatusIds={doneStatusIds}
        tasks={tasks}
        logs={logs}
        patchTask={patchTask}
        moveTaskRef={moveTaskRef}
        onDeleteTask={setDeleteTaskConfirmId}
        project={project}
        viewCommentsData={viewComments}
        viewCommentsLoadingData={viewCommentsLoading}
        viewDepsData={viewDeps}
        viewDepsLoadingData={viewDepsLoading}
        viewBlockersData={viewBlockers}
        viewBlockersLoadingData={viewBlockersLoading}
        queryClient={queryClient}
        checkAndTriggerBlockerAlert={checkAndTriggerBlockerAlert}
        onAddSubtasks={(parent) => {
          if (!adminUi) setViewTaskData(null);
          setAddSubtasksParent(parent);
        }}
      />

      <ParentTaskModal
        open={parentTaskOpen || !!addSubtasksParent}
        onOpenChange={(open) => {
          if (!open) {
            setParentTaskOpen(false);
            setAddSubtasksParent(null);
          }
        }}
        projectId={id!}
        profileId={profile?.id}
        allEmployees={allEmployees || []}
        initialStatusId={initialStatus?.id || null}
        existingParentId={addSubtasksParent?.id || null}
        existingParentTitle={
          addSubtasksParent
            ? getLocalizedText(addSubtasksParent.title, (addSubtasksParent as any).translations, "title", language)
            : null
        }
        defaultClientVisible={addSubtasksParent?.client_visible !== false}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
        }}
      />

      <PhaseModals
        addPhaseOpen={addPhaseOpen}
        setAddPhaseOpen={setAddPhaseOpen}
        phaseTasksOpen={phaseTasksOpen}
        setPhaseTasksOpen={setPhaseTasksOpen}
        selectedPhase={selectedPhase}
        phaseTitle={phaseTitle}
        setPhaseTitle={setPhaseTitle}
        phaseTitleLoc={phaseTitleLoc}
        setPhaseTitleLoc={setPhaseTitleLoc}
        phaseDueDate={phaseDueDate}
        setPhaseDueDate={setPhaseDueDate}
        handleCreatePhase={handleCreatePhase}
        tasks={tasks}
        sprints={sprints}
        openEditTask={openEditTask}
        setViewTaskData={openTask}
        PRIORITY_COLORS={PRIORITY_COLORS}
      />

      <SprintModals
        addSprintOpen={addSprintOpen}
        setAddSprintOpen={setAddSprintOpen}
        editSprintOpen={editSprintOpen}
        setEditSprintOpen={setEditSprintOpen}
        sprintTasksOpen={sprintTasksOpen}
        setSprintTasksOpen={setSprintTasksOpen}
        selectedSprint={selectedSprint}
        sprintName={sprintName}
        setSprintName={setSprintName}
        sprintNameLoc={sprintNameLoc}
        setSprintNameLoc={setSprintNameLoc}
        sprintStartDate={sprintStartDate}
        setSprintStartDate={setSprintStartDate}
        sprintEndDate={sprintEndDate}
        setSprintEndDate={setSprintEndDate}
        sprintPhaseId={sprintPhaseId}
        setSprintPhaseId={setSprintPhaseId}
        sprintTaskIds={sprintTaskIds}
        setSprintTaskIds={setSprintTaskIds}
        sprintTaskSearch={sprintTaskSearch}
        setSprintTaskSearch={setSprintTaskSearch}
        editSprintId={editSprintId}
        setEditSprintId={setEditSprintId}
        editSprintName={editSprintName}
        setEditSprintName={setEditSprintName}
        editSprintNameLoc={editSprintNameLoc}
        setEditSprintNameLoc={setEditSprintNameLoc}
        editSprintStartDate={editSprintStartDate}
        setEditSprintStartDate={setEditSprintStartDate}
        editSprintEndDate={editSprintEndDate}
        setEditSprintEndDate={setEditSprintEndDate}
        editSprintStatus={editSprintStatus}
        setEditSprintStatus={setEditSprintStatus}
        editSprintPhaseId={editSprintPhaseId}
        setEditSprintPhaseId={setEditSprintPhaseId}
        editSprintTaskIds={editSprintTaskIds}
        setEditSprintTaskIds={setEditSprintTaskIds}
        createSprint={createSprint}
        handleEditSprintSave={handleEditSprintSave}
        tasks={tasks}
        phases={phases}
        openEditTask={openEditTask}
        setViewTaskData={openTask}
        PRIORITY_COLORS={PRIORITY_COLORS}
        sprintTaskCount={sprintTaskCount}
        workflowStatuses={workflowStatuses}
        doneStatusIds={doneStatusIds}
      />

      <ProjectSettingsModal
        settingsOpen={settingsOpen}
        setSettingsOpen={setSettingsOpen}
        projectSettings={projectSettings}
        project={project}
        saveProjectSettings={saveProjectSettings}
        updateProjectCommercials={updateProjectCommercials}
      />

      <AlertDialog open={completionWarning} onOpenChange={setCompletionWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("page.completeProjectTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("page.completeProjectDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setCompletionWarning(false)}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => doStatusChange(pendingStatus)}>
              {t("page.markCompleted")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDialog
        open={archiveConfirmOpen}
        onOpenChange={setArchiveConfirmOpen}
        title={t("page.archiveTitle")}
        description={t("page.archiveDesc")}
        confirmLabel={t("page.archiveConfirm")}
        loading={archiving}
        onConfirm={async () => {
          setArchiving(true);
          try {
            await doStatusChange("archived");
          } finally {
            setArchiving(false);
            setArchiveConfirmOpen(false);
          }
        }}
      />

      <BlockerAlertModal
        isOpen={blockerAlertOpen}
        onClose={() => setBlockerAlertOpen(false)}
        taskTitle={blockerAlertTaskTitle}
        blockers={blockerAlertBlockers}
        actionAttempted={blockerAlertAction}
      />
    </div>
  );
}
