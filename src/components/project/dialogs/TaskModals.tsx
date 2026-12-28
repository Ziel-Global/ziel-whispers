import { TaskCollaboratorsSection } from "@/components/TaskCollaboratorsSection";
import { StageOutcomeSelector } from "@/components/StageOutcomeSelector";
import { TaskTimerControl } from "@/components/task-timer/TaskTimerControl";
import {
  getStatusDisplay,
  getStatusColor,
  getAllowedTransitions,
  taskKanbanProgressPercent,
  declareStageOutcome,
  getInitialStatus,
  getDisplayWorkflowStatuses,
} from "@/lib/workflow";
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DurationInput } from "@/components/ui/duration-input";
import { parseDurationToDecimalHours } from "@/lib/taskTimer";
import { FileInput } from "@/components/ui/file-input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Flag, Paperclip, Send, Trash2, Download, CheckCircle2, Clock, AlertCircle, Calendar as CalendarIcon, MessageSquare, Plus, Search, Eye, EyeOff, XCircle, Pencil, ArrowRightCircle, Info, List, Link2, LayoutGrid } from "lucide-react";
import { format } from "date-fns";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { truncateWords, cn, getInitials, stripHtml, hasRichContent } from "@/lib/utils";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { PRIORITY_PILL_CLASS } from "@/lib/clientTaskBuckets";
import { createProjectRelatedNotifications } from "@/lib/notification-helpers";
import { buildTaskCommentInsert } from "@/lib/taskComments";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  buildTranslationsPayload,
  getLanguageMeta,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { LocalizedInput, LocalizedTextarea } from "@/components/ui/localized-field";
import { Btn, Drawer, tx, useAdminUi } from "@/components/admin/kit";
import { TaskPage } from "@/components/admin/TaskPage";

export interface TaskModalsProps {
  addTaskOpen: boolean;
  setAddTaskOpen: (open: boolean) => void;
  bulkTaskOpen: boolean;
  setBulkTaskOpen: (open: boolean) => void;
  editTaskOpen: boolean;
  setEditTaskOpen: (open: boolean) => void;
  viewTaskData: any;
  setViewTaskData: (task: any) => void;

  taskTitle: string; setTaskTitle: (v: string) => void;
  taskTitleLoc?: string; setTaskTitleLoc?: (v: string) => void;
  taskDescription: string; setTaskDescription: (v: string) => void;
  taskDescriptionLoc?: string; setTaskDescriptionLoc?: (v: string) => void;
  taskPriority: string; setTaskPriority: (v: string) => void;
  taskAssignedTo: string; setTaskAssignedTo: (v: string) => void;
  taskSprintId: string; setTaskSprintId: (v: string) => void;
  taskEstimatedHours: string; setTaskEstimatedHours: (v: string) => void;
  taskDueDate: string; setTaskDueDate: (v: string) => void;
  taskClientVisible: boolean; setTaskClientVisible: (v: boolean) => void;
  taskPhaseId?: string; setTaskPhaseId?: (v: string) => void;
  taskStatusId?: string; setTaskStatusId?: (v: string) => void;
  taskStartDate?: string; setTaskStartDate?: (v: string) => void;

  editTaskTitle: string; setEditTaskTitle: (v: string) => void;
  editTaskTitleLoc?: string; setEditTaskTitleLoc?: (v: string) => void;
  editTaskDescription: string; setEditTaskDescription: (v: string) => void;
  editTaskDescriptionLoc?: string; setEditTaskDescriptionLoc?: (v: string) => void;
  editTaskPriority: string; setEditTaskPriority: (v: string) => void;
  editTaskStatusId?: string; setEditTaskStatusId?: (v: string) => void;
  editTaskOriginalStatusId?: string;
  workflowTransitions?: any[];
  editTaskAssignedTo: string; setEditTaskAssignedTo: (v: string) => void;
  editTaskSprintId: string; setEditTaskSprintId: (v: string) => void;
  editTaskEstimatedHours: string; setEditTaskEstimatedHours: (v: string) => void;
  editTaskDueDate: string; setEditTaskDueDate: (v: string) => void;
  editTaskClientVisible: boolean; setEditTaskClientVisible: (v: boolean) => void;
  editTaskIsContainer?: boolean;

  descExpanded: boolean; setDescExpanded: (v: boolean) => void;
  csvRows: any[]; setCsvRows: (rows: any[]) => void;
  csvFileName: string; setCsvFileName: (name: string) => void;
  uploading: boolean; setUploading: (u: boolean) => void;
  replaceDuplicates: boolean; setReplaceDuplicates: (r: boolean) => void;

  handleCreateTask: (e: React.FormEvent) => void;
  handleEditTaskSave: (e: React.FormEvent) => void;
  handleBulkUpload: () => void;
  handleCSVUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  toggleFlag?: (taskId: string, current: boolean) => void;
  openEditTask: (task: any) => void;

  members: any[];
  sprints: any[];
  phases: any[];
  taskTypes?: any[];
  workflowStatuses: any[];
  profile: any;
  isAdmin: boolean;
  isClient: boolean;
  PRIORITY_COLORS: Record<string, string>;
  doneStatusIds: Set<string> | string[];
  tasks?: any[];
  project?: any;
  viewCommentsData?: any[];
  viewCommentsLoadingData?: boolean;
  viewDepsData?: any[];
  viewDepsLoadingData?: boolean;
  viewBlockersData?: any[];
  viewBlockersLoadingData?: boolean;
  queryClient?: { invalidateQueries: (arg: any) => void };
  checkAndTriggerBlockerAlert?: (
    taskId: string,
    title: string,
    actionType?: "status" | "assignee" | "drag" | "log"
  ) => Promise<boolean>;
  onAddSubtasks?: (parentTask: any) => void;
  /** For the admin task page, which takes the place of the popup. */
  logs?: any[];
  /** Filled here so the admin board can move a dragged card. */
  moveTaskRef?: { current?: (task: any, statusId: string) => void };
  patchTask?: (task: any, updates: Record<string, any>) => Promise<boolean>;
  onDeleteTask?: (id: string) => void;
  /** Shown first in the add form when it is opened outside a project page. */
  projectPicker?: React.ReactNode;
}

const FormSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section><h3>{tx(title)}</h3><div className="z1-grid">{children}</div></section>
);

export function TaskModals(props: TaskModalsProps) {
  const { t } = useTranslation(["projectModals", "common"]);
  const { language } = useLanguage();
  const adminUi = useAdminUi();
  const activeMeta = getLanguageMeta(language);
  const statusColor = (statusId: string | null) => {
    if (!statusId) return "";
    return getStatusColor(props.workflowStatuses || [], statusId);
  };
  const getAvatarUrl = (name: string) => name ? `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name)}` : "";

  // Task Detail Dialog States
  const [viewCommentsLoading, setViewCommentsLoading] = useState(false);
  const [viewComments, setViewComments] = useState<any[]>([]);
  const [newViewComment, setNewViewComment] = useState("");
  const [newViewCommentLoc, setNewViewCommentLoc] = useState("");

  const [viewDepsLoading, setViewDepsLoading] = useState(false);
  const [viewDeps, setViewDeps] = useState<any[]>([]);
  const [viewAddDepOpen, setViewAddDepOpen] = useState(false);
  const [viewAddDepTaskId, setViewAddDepTaskId] = useState("");
  const [viewAddDepType, setViewAddDepType] = useState("finish_to_start");
  const [confirmDepDelId, setConfirmDepDelId] = useState<string | null>(null);
  const [confirmDepDelTaskId, setConfirmDepDelTaskId] = useState<string | null>(null);
  const [savingDep, setSavingDep] = useState(false);
  const [deletingDep, setDeletingDep] = useState(false);

  const [viewBlockersLoading, setViewBlockersLoading] = useState(false);
  const [viewBlockers, setViewBlockers] = useState<any[]>([]);
  const [showViewAddBlocker, setShowViewAddBlocker] = useState(false);
  const [newViewBlockerDescription, setNewViewBlockerDescription] = useState("");
  const [newViewBlockerDescriptionLoc, setNewViewBlockerDescriptionLoc] = useState("");
  const [newBlockerVisibility, setNewBlockerVisibility] = useState<"all" | "team">("all");
  const [newBlockerAssignType, setNewBlockerAssignType] = useState<"employee" | "client">("employee");
  const [newBlockerAssignUserId, setNewBlockerAssignUserId] = useState("");

  const [workflowTransitions, setWorkflowTransitions] = useState<any[]>([]);
  const [viewDependencyWarning, setViewDependencyWarning] = useState("");
  const [currentUserProjectRoleId, setCurrentUserProjectRoleId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!props.viewTaskData) return;
    let isMounted = true;
    const loadTransitions = async () => {
      const projId = props.viewTaskData.project_id;
      let templateId: string | null = null;
      if (projId) {
        const { data: proj } = await supabase
          .from("projects")
          .select("workflow_template_id")
          .eq("id", projId)
          .maybeSingle();
        templateId = proj?.workflow_template_id || null;
      }

      let query = supabase.from("workflow_transitions").select("*");
      if (templateId) {
        query = query.eq("workflow_template_id", templateId);
      }
      const { data: trans } = await query;
      if (isMounted && trans) {
        setWorkflowTransitions(trans);
      }
    };
    loadTransitions();
    return () => {
      isMounted = false;
    };
  }, [props.viewTaskData?.id, props.viewTaskData?.project_id]);

  React.useEffect(() => {
    if (props.viewCommentsData !== undefined) setViewComments(props.viewCommentsData);
    if (props.viewCommentsLoadingData !== undefined) setViewCommentsLoading(props.viewCommentsLoadingData);
  }, [props.viewTaskData?.id, props.viewCommentsData, props.viewCommentsLoadingData]);

  React.useEffect(() => {
    if (props.viewDepsData !== undefined) setViewDeps(props.viewDepsData);
    if (props.viewDepsLoadingData !== undefined) setViewDepsLoading(props.viewDepsLoadingData);
  }, [props.viewTaskData?.id, props.viewDepsData, props.viewDepsLoadingData]);

  React.useEffect(() => {
    if (props.viewBlockersData !== undefined) setViewBlockers(props.viewBlockersData);
    if (props.viewBlockersLoadingData !== undefined) setViewBlockersLoading(props.viewBlockersLoadingData);
  }, [props.viewTaskData?.id, props.viewBlockersData, props.viewBlockersLoadingData]);

  const assignableMembers = (props.members || []).filter(
    (m: any) => m.users && (m.users.role === "employee" || m.users.role === "project_manager")
  );
  const resourceMembers = assignableMembers.map((m: any) => m.users).filter(Boolean);

  const addViewComment = async () => {
    const enCheck = hasRichContent(newViewComment) ? stripHtml(newViewComment) || "[media]" : "";
    const locCheck = hasRichContent(newViewCommentLoc) ? stripHtml(newViewCommentLoc) || "[media]" : "";
    const validation = validateLocalizedField(enCheck, locCheck, language, { required: true });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const row = buildTaskCommentInsert(props.viewTaskData?.id, props.profile?.id, newViewComment);
    if (!row) return;
    const translations = buildTranslationsPayload(null, language, {
      body: hasRichContent(newViewCommentLoc) ? newViewCommentLoc : "",
    });
    const { error } = await supabase.from("task_comments").insert({ ...row, translations } as any);
    if (error) {
      toast.error(translateError(error, "projectModals:task.toasts.commentFailed"));
      return;
    }
    setViewComments([...viewComments, { id: Date.now().toString(), body: row.body, translations, created_at: new Date().toISOString(), author: props.profile }]);
    setNewViewComment("");
    setNewViewCommentLoc("");
    queryClient.invalidateQueries({ queryKey: ["task-comments-view", row.task_id] });
    queryClient.invalidateQueries({ queryKey: ["project-comment-counts"] });
  };

  const addViewDependency = async () => {
    const taskId = props.viewTaskData?.id;
    if (!viewAddDepTaskId || !taskId) return;
    if (viewDeps.some((d: any) => d.depends_on_task_id === viewAddDepTaskId || d.depends_on?.id === viewAddDepTaskId)) {
      toast.error("This dependency is already linked to the task.");
      return;
    }
    setSavingDep(true);
    try {
      const { data: inserted, error } = await supabase
        .from("task_dependencies")
        .insert({
          task_id: taskId,
          depends_on_task_id: viewAddDepTaskId,
          dependency_type: viewAddDepType,
          created_by: props.profile?.id || null,
        })
        .select("*, depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, translations)")
        .single();

      if (error || !inserted) {
        toast.error(translateError(error));
        return;
      }

      setViewDeps((prev) => [...prev, inserted]);
      setViewAddDepOpen(false);
      setViewAddDepTaskId("");
      setViewAddDepType("finish_to_start");
      queryClient.invalidateQueries({ queryKey: ["task-deps-view", taskId] });
      toast.success("Dependency added");
    } finally {
      setSavingDep(false);
    }
  };

  const handleConfirmDeleteDependency = async () => {
    if (!confirmDepDelId) return;
    setDeletingDep(true);
    try {
      const { error } = await supabase
        .from("task_dependencies")
        .delete()
        .eq("id", confirmDepDelId);
      if (error) {
        toast.error(translateError(error));
        return;
      }
      setViewDeps((prev) => prev.filter((d: any) => d.id !== confirmDepDelId));
      if (confirmDepDelTaskId) {
        queryClient.invalidateQueries({ queryKey: ["task-deps-view", confirmDepDelTaskId] });
      }
      setConfirmDepDelId(null);
      setConfirmDepDelTaskId(null);
      toast.success("Dependency removed");
    } finally {
      setDeletingDep(false);
    }
  };

  const queryClient = props.queryClient || { invalidateQueries: (_arg: any) => { } };

  const addViewBlocker = async () => {
    const task = props.viewTaskData;
    const profile = props.profile;
    if (!task?.id || !profile?.id) return;
    const enCheck = hasRichContent(newViewBlockerDescription) ? stripHtml(newViewBlockerDescription) || "[media]" : "";
    const locCheck = hasRichContent(newViewBlockerDescriptionLoc) ? stripHtml(newViewBlockerDescriptionLoc) || "[media]" : "";
    const validation = validateLocalizedField(enCheck, locCheck, language, { required: true });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const projectId = task.project_id || props.project?.id;
    if (!projectId) {
      toast.error(t("task.toasts.missingProject"));
      return;
    }

    const clientVisible = newBlockerVisibility === "all";
    const description = newViewBlockerDescription.trim();
    const descriptionLoc = hasRichContent(newViewBlockerDescriptionLoc) ? newViewBlockerDescriptionLoc.trim() : "";
    const plainSummary = truncateWords(description, 10) || "Blocker";
    const plainSummaryLoc = descriptionLoc ? truncateWords(descriptionLoc, 10) : "";
    const blockerTranslations = buildTranslationsPayload(null, language, {
      description: descriptionLoc,
    });

    // Columns must match live task_blockers schema (no title / requires_client_action).
    const { data: blocker, error } = await supabase
      .from("task_blockers")
      .insert({
        project_id: projectId,
        task_id: task.id,
        description,
        raised_by: profile.id,
        client_visible: clientVisible,
        translations: blockerTranslations,
      } as any)
      .select("*, raiser:users!task_blockers_raised_by_fkey(full_name)")
      .single();

    if (error || !blocker) {
      toast.error(translateError(error, "projectModals:task.toasts.blockerCreateFailed"));
      return;
    }

    if (newBlockerAssignUserId) {
      const actionTranslations = buildTranslationsPayload(null, language, {
        title: plainSummaryLoc ? `Resolve Blocker: ${plainSummaryLoc}` : "",
        description: descriptionLoc,
      });
      const { error: actionError } = await supabase.from("client_action_items").insert({
        project_id: projectId,
        title: `Resolve Blocker: ${plainSummary}`,
        description,
        status: "pending",
        priority: "medium",
        requested_by: profile.id,
        assigned_to: newBlockerAssignUserId,
        blocker_id: blocker.id,
        visible_to_client: clientVisible,
        due_date: task.due_date || null,
        translations: actionTranslations,
      } as any);

      if (actionError) {
        toast.error(translateError(actionError));
      } else {
        toast.success(t("task.toasts.blockerReported"));
      }
    } else {
      toast.success(t("task.toasts.blockerReported"));
    }

    const assignedBlockerUserId = newBlockerAssignUserId || null;

    setViewBlockers([blocker, ...viewBlockers]);
    setShowViewAddBlocker(false);
    setNewViewBlockerDescription("");
    setNewViewBlockerDescriptionLoc("");
    setNewBlockerVisibility("all");
    setNewBlockerAssignType("employee");
    setNewBlockerAssignUserId("");

    queryClient.invalidateQueries({ queryKey: ["task-blockers-view", task.id] });
    queryClient.invalidateQueries({ queryKey: ["project-blockers-all", projectId] });
    queryClient.invalidateQueries({ queryKey: ["client-sidebar-nav-counts", projectId] });
    queryClient.invalidateQueries({ queryKey: ["project-action-items", projectId] });
    queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });

    await createProjectRelatedNotifications({
      createdByUserId: profile.id,
      projectId,
      type: "blocker_created",
      title: "Blocker Reported",
      message: `${profile.full_name || "A team member"} reported a blocker on task "${task.title || "Task"}": "${stripHtml(description)}"`,
      recipientUserIds: [assignedBlockerUserId, task.assigned_to],
    });
  };

  const resolveBlocker = async (blockerId: string, taskId?: string) => {
    const profile = props.profile;
    if (!profile?.id) return;
    const projectId = props.viewTaskData?.project_id || props.project?.id || "";
    const existingBlocker = viewBlockers.find((b: any) => b.id === blockerId);

    const { data: linkedItems } = await supabase
      .from("client_action_items")
      .select("assigned_to, requested_by")
      .eq("blocker_id", blockerId);

    const { error: rpcErr } = await supabase.rpc("resolve_blocker_cascade", {
      p_blocker_id: blockerId,
      p_resolved_by: profile.id,
    });

    if (rpcErr) {
      const { error } = await supabase
        .from("task_blockers")
        .update({
          status: "resolved",
          resolved_at: new Date().toISOString(),
          resolved_by: profile.id,
        })
        .eq("id", blockerId);
      if (error) {
        toast.error(translateError(error));
        return;
      }
    }

    toast.success(t("task.toasts.blockerResolved"));
    setViewBlockers(
      viewBlockers.map((b: any) =>
        b.id === blockerId
          ? { ...b, status: "resolved", resolved_at: new Date().toISOString(), resolver: profile }
          : b
      )
    );

    if (taskId) {
      queryClient.invalidateQueries({ queryKey: ["task-blockers-view", taskId] });
    }
    if (projectId) {
      queryClient.invalidateQueries({ queryKey: ["project-blockers-all", projectId] });
      queryClient.invalidateQueries({ queryKey: ["client-sidebar-nav-counts", projectId] });
      queryClient.invalidateQueries({ queryKey: ["project-action-items", projectId] });
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });

      const linkedUsers = (linkedItems || []).flatMap((item: any) => [item.assigned_to, item.requested_by]);
      const blockerDesc = stripHtml(existingBlocker?.description) || "Blocker";
      await createProjectRelatedNotifications({
        createdByUserId: profile.id,
        projectId,
        type: "blocker_resolved",
        title: "Blocker Resolved",
        message: `${profile.full_name || "A team member"} resolved blocker "${blockerDesc}" on task "${props.viewTaskData?.title || "Task"}"`,
        recipientUserIds: [existingBlocker?.raised_by, props.viewTaskData?.assigned_to, ...linkedUsers],
      });
    }
  };

  const checkAndTriggerBlockerAlert =
    props.checkAndTriggerBlockerAlert ||
    (async (_taskId: string, _title: string, _type?: string) => false);
  const isDependencyWarnTarget = (category: string) =>
    category === "in_progress" || category === "done";
  const getUnfinishedDependencies = async (taskId: string, statuses: any[]) => {
    if (!taskId) return [] as { id: string; title: string }[];
    const { data } = await supabase
      .from("task_dependencies")
      .select("depends_on:tasks!task_dependencies_depends_on_task_id_fkey(id, title, translations, status_id, completed_at)")
      .eq("task_id", taskId);
    const doneIds = new Set(
      (statuses || []).filter((s: any) => s.category === "done").map((s: any) => s.id)
    );
    return (data || [])
      .map((row: any) => row.depends_on)
      .filter(
        (dep: any) =>
          dep &&
          !dep.completed_at &&
          !(dep.status_id && doneIds.has(dep.status_id))
      )
      .map((dep: any) => ({
        id: dep.id,
        title: getLocalizedText(dep.title, dep.translations, "title", language) || "Untitled task",
      }));
  };
  const id = props.viewTaskData?.project_id || props.project?.id || "";

  const {
    addTaskOpen, setAddTaskOpen,
    bulkTaskOpen, setBulkTaskOpen,
    editTaskOpen, setEditTaskOpen,
    viewTaskData, setViewTaskData,
    taskTitle, setTaskTitle,
    taskTitleLoc, setTaskTitleLoc,
    taskDescription, setTaskDescription,
    taskDescriptionLoc, setTaskDescriptionLoc,
    taskPriority, setTaskPriority,
    taskAssignedTo, setTaskAssignedTo,
    taskSprintId, setTaskSprintId,
    taskEstimatedHours, setTaskEstimatedHours,
    taskDueDate, setTaskDueDate,
    taskClientVisible, setTaskClientVisible,
    taskPhaseId, setTaskPhaseId,
    taskStatusId, setTaskStatusId,
    taskStartDate, setTaskStartDate,
    editTaskTitle, setEditTaskTitle,
    editTaskTitleLoc, setEditTaskTitleLoc,
    editTaskDescription, setEditTaskDescription,
    editTaskDescriptionLoc, setEditTaskDescriptionLoc,
    editTaskPriority, setEditTaskPriority,
    editTaskStatusId, setEditTaskStatusId,
    editTaskAssignedTo, setEditTaskAssignedTo,
    editTaskSprintId, setEditTaskSprintId,
    editTaskEstimatedHours, setEditTaskEstimatedHours,
    editTaskDueDate, setEditTaskDueDate,
    editTaskClientVisible, setEditTaskClientVisible,
    editTaskIsContainer,
    descExpanded, setDescExpanded,
    csvRows, setCsvRows,
    csvFileName, setCsvFileName,
    uploading, setUploading,
    replaceDuplicates, setReplaceDuplicates,
    handleCreateTask, handleEditTaskSave, handleBulkUpload, handleCSVUpload,
    toggleFlag, openEditTask,
    members, sprints, phases, taskTypes, workflowStatuses,
    profile, isAdmin, isClient, PRIORITY_COLORS, doneStatusIds, tasks, project
  } = props;
  const [taskDateOpen, setTaskDateOpen] = useState(false);
  const [editTaskDateOpen, setEditTaskDateOpen] = useState(false);

  const clientStatusInfo = viewTaskData?.status_id
    ? getStatusDisplay(workflowStatuses || [], viewTaskData.status_id)
    : undefined;
  const clientWorkflowStatus = (workflowStatuses || []).find(
    (s: any) => s.id === viewTaskData?.status_id
  );
  const clientProgress = taskKanbanProgressPercent(viewTaskData || {}, clientWorkflowStatus);
  const clientOwnerName = viewTaskData?.users?.full_name || t("common.unassigned");
  const matchedClientSprint = viewTaskData?.sprint_id
    ? sprints.find((sp: any) => sp.id === viewTaskData.sprint_id)
    : undefined;
  const hasClientSprint = Boolean(matchedClientSprint?.name);
  const clientSprintName = matchedClientSprint?.name
    ? getLocalizedText(matchedClientSprint.name, matchedClientSprint.translations, "name", language)
    : t("common.unassigned");
  const clientShortId = (viewTaskData?.id || "").replace(/-/g, "").slice(0, 6).toUpperCase() || "???";
  const clientActivity = (() => {
    if (!viewTaskData) return [] as { text: string; time: string; primary?: boolean }[];
    const items: { text: string; time: string; primary?: boolean }[] = [];
    if (viewTaskData.created_at) {
      items.push({
        text: t("task.activity.created"),
        time: formatDate(viewTaskData.created_at, "MMM d, h:mm a"),
        primary: true,
      });
    }
    if (viewTaskData.status_id) {
      items.push({
        text: t("task.activity.statusSet", { status: clientStatusInfo?.name || t("common.unknown") }),
        time: viewTaskData.updated_at
          ? formatDate(viewTaskData.updated_at, "MMM d, h:mm a")
          : "",
      });
    }
    viewComments.forEach((c: any) => {
      items.push({
        text: t("task.activity.commented", {
          author: c.author?.full_name || (c.author_type === "ai" ? t("common.ai") : t("common.someone")),
        }),
        time: c.created_at ? formatDate(c.created_at, "MMM d, h:mm a") : "",
      });
    });
    return items;
  })();

  /** Moves a task to another workflow stage and tells the people concerned. */
  const moveTask = async (task: any, toStatusId: string) => {
    const isBlocked = await checkAndTriggerBlockerAlert(task.id, task.title, "status");
    if (isBlocked) return;
    const { error } = await declareStageOutcome(task.id, toStatusId, isAdmin ? "admin" : "employee");
    if (error) {
      toast.error(translateError(error));
      if (error.message.toLowerCase().includes("blocker")) {
        await checkAndTriggerBlockerAlert(task.id, task.title, "status");
      }
      return;
    }
    toast.success(t("task.toasts.statusUpdated"));
    const prevStatusId = task.status_id;
    const { data: updated } = await supabase.from("tasks").select("*").eq("id", task.id).single();
    if (updated && viewTaskData?.id === task.id) setViewTaskData(updated);
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
    queryClient.invalidateQueries({ queryKey: ["project-automation-rule-runs", id] });
    queryClient.invalidateQueries({ queryKey: ["task-comments-view", task.id] });
    queryClient.invalidateQueries({ queryKey: ["task-history", task.id] });

    const projectId = task.project_id || props.project?.id || id;
    if (projectId && profile?.id) {
      const doneSet = doneStatusIds instanceof Set ? doneStatusIds : new Set(doneStatusIds || []);
      const wasDone = prevStatusId ? doneSet.has(prevStatusId) : false;
      const isNowDone = doneSet.has(toStatusId);
      if (!wasDone && isNowDone) {
        await createProjectRelatedNotifications({
          createdByUserId: profile.id,
          projectId,
          type: "task_completed",
          title: "Task Completed",
          message: `${profile.full_name || "A user"} completed task "${task.title}"`,
          recipientUserIds: [task.assigned_to],
        });
      } else if (wasDone && !isNowDone) {
        await createProjectRelatedNotifications({
          createdByUserId: profile.id,
          projectId,
          type: "task_returned",
          title: "Task Returned",
          message: `${profile.full_name || "A user"} moved task "${task.title}" back from completed`,
          recipientUserIds: [task.assigned_to],
        });
      }
    }
  };

  /** Stage move of the admin task page and board: warns about unfinished dependencies first. */
  const adminMove = async (task: any, to: string) => {
    if (!getAllowedTransitions(workflowStatuses, props.workflowTransitions || [], task.status_id, null, true).some((s) => s.id === to)) {
      toast.error(tx("The workflow does not allow this step from here"));
      return;
    }
    if (isDependencyWarnTarget(workflowStatuses.find((s: any) => s.id === to)?.category)) {
      const deps = await getUnfinishedDependencies(task.id, workflowStatuses);
      if (deps.length) toast.warning(t("task.details.unfinishedDeps", { deps: deps.map((d) => d.title).join(", ") }));
    }
    await moveTask(task, to);
  };
  if (props.moveTaskRef) props.moveTaskRef.current = adminMove;

  // Small forms used by the task popup and by the admin task page.
  const commentForm = (
    <div className="space-y-2">
      {language === "en" ? (
        <ClassicEditor
          value={newViewComment}
          onChange={setNewViewComment}
          placeholder={t("task.details.commentPlaceholder")}
          variant="compact"
          rows={2}
        />
      ) : (
        <div className="space-y-2">
          <div className="space-y-1" dir="ltr">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
              <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
            </div>
            <ClassicEditor
              value={newViewComment}
              onChange={setNewViewComment}
              placeholder={t("task.details.commentPlaceholder")}
              variant="compact"
              rows={2}
            />
          </div>
          <div className="space-y-1" dir={activeMeta.dir}>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
              <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
            </div>
            <ClassicEditor
              value={newViewCommentLoc}
              onChange={setNewViewCommentLoc}
              placeholder={t("task.details.commentPlaceholder")}
              variant="compact"
              rows={2}
            />
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={addViewComment} disabled={language === "en" ? !hasRichContent(newViewComment) : (!hasRichContent(newViewComment) && !hasRichContent(newViewCommentLoc))} className="shrink-0">{t("task.details.commentButton")}</Button>
      </div>
    </div>
  );
  const dependencyForm = (
    <div className="space-y-2 border rounded-md p-3">
      <div className="space-y-2">
        <label className="text-xs font-medium">{t("task.details.dependsOn")}</label>
        <Select value={viewAddDepTaskId} onValueChange={setViewAddDepTaskId}>
          <SelectTrigger><SelectValue placeholder={t("task.details.selectTaskPlaceholder")} /></SelectTrigger>
          <SelectContent>
            {(tasks || [])
              .filter((tk: any) => {
                if (tk.id === viewTaskData?.id) return false;
                const isDone = tk.status_id && (doneStatusIds instanceof Set ? doneStatusIds.has(tk.status_id) : (doneStatusIds || []).includes(tk.status_id));
                if (isDone) return false;
                const alreadyLinked = viewDeps.some((d: any) => d.depends_on_task_id === tk.id || d.depends_on?.id === tk.id);
                return !alreadyLinked;
              })
              .map((tk: any) => (
                <SelectItem key={tk.id} value={tk.id}>
                  <div className="flex items-center gap-2">
                    <span>{getLocalizedText(tk.title, tk.translations, "title", language)}</span>
                    <span className="text-xs text-muted-foreground">— {tk.users?.full_name || t("common.unassigned")}</span>
                    <Badge className={`text-[10px] ${statusColor(tk.status_id) || ""}`}>{getStatusDisplay(workflowStatuses || [], tk.status_id).name}</Badge>
                  </div>
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <label className="text-xs font-medium">{t("task.details.dependencyType")}</label>
        <Select value={viewAddDepType} onValueChange={setViewAddDepType}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="finish_to_start">{t("task.dependencyTypes.finish_to_start")}</SelectItem>
            <SelectItem value="start_to_start">{t("task.dependencyTypes.start_to_start")}</SelectItem>
            <SelectItem value="finish_to_finish">{t("task.dependencyTypes.finish_to_finish")}</SelectItem>
            <SelectItem value="start_to_finish">{t("task.dependencyTypes.start_to_finish")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={addViewDependency} disabled={!viewAddDepTaskId || savingDep}>
          {savingDep ? t("common:saving", { defaultValue: "Saving..." }) : t("common:add")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={savingDep} onClick={() => { setViewAddDepOpen(false); setViewAddDepTaskId(""); }}>{t("common:cancel")}</Button>
      </div>
    </div>
  );
  const blockerForm = (
    <div className="space-y-3 border rounded-md p-3">
      {language === "en" ? (
        <ClassicEditor
          value={newViewBlockerDescription}
          onChange={setNewViewBlockerDescription}
          placeholder={t("task.details.describeBlockerPlaceholder")}
          variant="compact"
          rows={2}
        />
      ) : (
        <div className="space-y-2">
          <div className="space-y-1" dir="ltr">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
              <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
            </div>
            <ClassicEditor
              value={newViewBlockerDescription}
              onChange={setNewViewBlockerDescription}
              placeholder={t("task.details.describeBlockerPlaceholder")}
              variant="compact"
              rows={2}
            />
          </div>
          <div className="space-y-1" dir={activeMeta.dir}>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
              <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
            </div>
            <ClassicEditor
              value={newViewBlockerDescriptionLoc}
              onChange={setNewViewBlockerDescriptionLoc}
              placeholder={t("task.details.describeBlockerPlaceholder")}
              variant="compact"
              rows={2}
            />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <label className="text-xs font-medium">{t("task.details.visibility")}</label>
        <Select value={newBlockerVisibility} onValueChange={(v: "all" | "team") => setNewBlockerVisibility(v)}>
          <SelectTrigger className="w-full h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("task.details.viewToAll")}</SelectItem>
            <SelectItem value="team">{t("task.details.viewToTeam")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium">{t("task.details.assignTo")}</label>
        <Select value={newBlockerAssignType} onValueChange={(v: "employee" | "client") => { setNewBlockerAssignType(v); setNewBlockerAssignUserId(""); }}>
          <SelectTrigger className="w-full h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="employee">{t("task.details.employee")}</SelectItem>
            <SelectItem value="client">{t("task.details.client")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium">{newBlockerAssignType === "employee" ? t("task.details.selectEmployee") : t("task.details.selectClientMember")}</label>
        <Select value={newBlockerAssignUserId} onValueChange={setNewBlockerAssignUserId}>
          <SelectTrigger className="w-full h-8 text-sm"><SelectValue placeholder={t("task.details.choosePlaceholder")} /></SelectTrigger>
          <SelectContent>
            {(members || [])
              .filter((m: any) => {
                if (newBlockerAssignType === "employee") return m.users?.role === "employee" || m.users?.role === "project_manager";
                return m.users?.role === "client" || m.users?.role === "client member";
              })
              .map((m: any) => (
                <SelectItem key={m.user_id} value={m.user_id}>{m.users?.full_name}</SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={addViewBlocker} disabled={(language === "en" ? !hasRichContent(newViewBlockerDescription) : (!hasRichContent(newViewBlockerDescription) && !hasRichContent(newViewBlockerDescriptionLoc))) || !newBlockerAssignUserId}>{t("common:add")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => { setShowViewAddBlocker(false); setNewViewBlockerDescription(""); setNewViewBlockerDescriptionLoc(""); setNewBlockerVisibility("all"); setNewBlockerAssignType("employee"); setNewBlockerAssignUserId(""); }}>{t("common:cancel")}</Button>
      </div>
    </div>
  );

  // The same three forms in the admin look, over the same state and actions.
  const closeDependency = () => { setViewAddDepOpen(false); setViewAddDepTaskId(""); };
  const adminDependencyForm = (
    <Drawer center t="Link dependency" onClose={closeDependency} foot={<><Btn l="Cancel" on={closeDependency} /><Btn l="Link task" c="primary" on={addViewDependency} disabled={!viewAddDepTaskId || savingDep} /></>}>
      <div className="form-grid">
        <div className="field full">
          <label htmlFor="dep-task">{tx("Related task")}</label>
          <select id="dep-task" className="select" value={viewAddDepTaskId} onChange={(e) => setViewAddDepTaskId(e.target.value)}>
            <option value="">{t("task.details.selectTaskPlaceholder")}</option>
            {(tasks || [])
              .filter((tk: any) => tk.id !== viewTaskData?.id && ![...doneStatusIds].includes(tk.status_id) && !viewDeps.some((d: any) => d.depends_on_task_id === tk.id || d.depends_on?.id === tk.id))
              .map((tk: any) => <option key={tk.id} value={tk.id}>{getLocalizedText(tk.title, tk.translations, "title", language)}</option>)}
          </select>
        </div>
        <div className="field full">
          <label htmlFor="dep-type">{t("task.details.dependencyType")}</label>
          <select id="dep-type" className="select" value={viewAddDepType} onChange={(e) => setViewAddDepType(e.target.value)}>
            {["finish_to_start", "start_to_start", "finish_to_finish", "start_to_finish"].map((k) => <option key={k} value={k}>{t(`task.dependencyTypes.${k}`)}</option>)}
          </select>
        </div>
      </div>
    </Drawer>
  );
  const blockerPeople = (members || []).filter((m: any) => (newBlockerAssignType === "employee" ? ["employee", "project_manager"] : ["client", "client member"]).includes(m.users?.role));
  const adminBlockerForm = (
    <Drawer center t="Add blocker" onClose={() => setShowViewAddBlocker(false)} foot={<><Btn l="Cancel" on={() => setShowViewAddBlocker(false)} /><Btn l="Add blocker" c="primary" on={addViewBlocker} disabled={!hasRichContent(newViewBlockerDescription) || !newBlockerAssignUserId} /></>}>
      <div className="form-grid">
        <div className="field full">
          <label htmlFor="blocker-text">{tx("Blocker")} <span className="required">*</span></label>
          <LocalizedTextarea id="blocker-text" value={newViewBlockerDescription} onChange={setNewViewBlockerDescription} translatedValue={newViewBlockerDescriptionLoc} onTranslatedChange={setNewViewBlockerDescriptionLoc} placeholder={t("task.details.describeBlockerPlaceholder")} />
        </div>
        <div className="field">
          <label htmlFor="blocker-type">{t("task.details.assignTo")}</label>
          <select id="blocker-type" className="select" value={newBlockerAssignType} onChange={(e) => { setNewBlockerAssignType(e.target.value as "employee" | "client"); setNewBlockerAssignUserId(""); }}>
            <option value="employee">{t("task.details.employee")}</option>
            <option value="client">{t("task.details.client")}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="blocker-user">{newBlockerAssignType === "employee" ? t("task.details.selectEmployee") : t("task.details.selectClientMember")} <span className="required">*</span></label>
          <select id="blocker-user" className="select" value={newBlockerAssignUserId} onChange={(e) => setNewBlockerAssignUserId(e.target.value)}>
            <option value="">{t("task.details.choosePlaceholder")}</option>
            {blockerPeople.map((m: any) => <option key={m.user_id} value={m.user_id}>{m.users?.full_name}</option>)}
          </select>
        </div>
        <div className="field full">
          <label htmlFor="blocker-view">{t("task.details.visibility")}</label>
          <select id="blocker-view" className="select" value={newBlockerVisibility} onChange={(e) => setNewBlockerVisibility(e.target.value as "all" | "team")}>
            <option value="all">{t("task.details.viewToAll")}</option>
            <option value="team">{t("task.details.viewToTeam")}</option>
          </select>
        </div>
      </div>
    </Drawer>
  );
  const adminCommentForm = (
    <div className="comment-box">
      <LocalizedTextarea aria-label={tx("Write a task comment")} placeholder={tx("Write a comment or share an update...")} value={newViewComment} onChange={setNewViewComment} translatedValue={newViewCommentLoc} onTranslatedChange={setNewViewCommentLoc} />
      <div className="comment-actions"><span /><Btn l="Post comment" i="message" c="sm primary" on={addViewComment} disabled={!hasRichContent(newViewComment)} /></div>
    </div>
  );

  // The fields of both task forms. The admin slider groups them in sections, the other portals list them.
  const addField = {
    title: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? <>{tx("Task title")} <span className="text-destructive">*</span></> : t("task.fields.title")}</label>
        {setTaskTitleLoc ? (
          <LocalizedInput
            value={taskTitle}
            onChange={setTaskTitle}
            translatedValue={taskTitleLoc ?? ""}
            onTranslatedChange={setTaskTitleLoc}
            aria-label={adminUi ? tx("Task title") : undefined}
            placeholder={adminUi ? "" : t("task.fields.titlePlaceholder")}
            required
          />
        ) : (
          <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder={t("task.fields.titlePlaceholder")} required />
        )}
      </div>
    ),
    description: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{t("task.fields.description")}</label>
        {language === "en" || !setTaskDescriptionLoc ? (
          <ClassicEditor value={taskDescription} onChange={setTaskDescription} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
        ) : (
          <div className="space-y-2.5">
            <div className="space-y-1" dir="ltr">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
                <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
              </div>
              <ClassicEditor value={taskDescription} onChange={setTaskDescription} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
            </div>
            <div className="space-y-1" dir={activeMeta.dir}>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
                <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
              </div>
              <ClassicEditor value={taskDescriptionLoc ?? ""} onChange={setTaskDescriptionLoc} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
            </div>
          </div>
        )}
        {adminUi && <p className="z1-help">{tx("Describe what needs to be delivered and how it will be accepted.")}</p>}
      </div>
    ),
    priority: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Priority") : t("task.fields.priority")}</label>
        <Select value={taskPriority} onValueChange={setTaskPriority}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="high">{t("common:priorities.high")}</SelectItem>
            <SelectItem value="medium">{t("common:priorities.medium")}</SelectItem>
            <SelectItem value="low">{t("common:priorities.low")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    ),
    time: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Estimated time") : t("task.fields.estimatedTime")}</label>
        <DurationInput
          value={taskEstimatedHours ? Number(taskEstimatedHours) || 0 : 0}
          onChange={(val) => setTaskEstimatedHours(val > 0 ? String(val) : "")}
          maxHours={9999}
        />
      </div>
    ),
    due: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Due date") : t("task.fields.dueDate")}</label>
        <Popover open={taskDateOpen} onOpenChange={setTaskDateOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className={cn("w-full justify-start text-start font-normal", !taskDueDate && "text-muted-foreground")}>
              {taskDueDate ? formatDate(new Date(taskDueDate + "T00:00:00"), "PPP") : <span>{t("common.pickDate")}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={taskDueDate ? new Date(taskDueDate + "T00:00:00") : undefined} onSelect={(d) => { setTaskDueDate(d ? format(d, "yyyy-MM-dd") : ""); setTaskDateOpen(false); }} initialFocus />
          </PopoverContent>
        </Popover>
        {taskDueDate && <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setTaskDueDate("")}>{t("common.clear")}</button>}
      </div>
    ),
    visible: (
      <div className="flex items-center gap-2">
        <Checkbox id="task-client-visible" checked={taskClientVisible} onCheckedChange={(v) => setTaskClientVisible(v === true)} />
        <label htmlFor="task-client-visible" className="text-sm font-medium cursor-pointer">{adminUi ? tx("Share this task with client members") : t("task.fields.visibleToClient")}</label>
      </div>
    ),
    assign: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Assignee") : t("task.fields.assignTo")}</label>
        <Select value={taskAssignedTo} onValueChange={setTaskAssignedTo}>
          <SelectTrigger><SelectValue placeholder={t("common.unassigned")} /></SelectTrigger>
          <SelectContent>
            {assignableMembers.map((m: any) => (
              <SelectItem key={m.user_id} value={m.user_id}>
                {(m as any).users?.full_name || t("common.unknown")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    ),
    sprint: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{t("task.fields.sprint")}</label>
        <Select value={taskSprintId || "__backlog__"} onValueChange={(v) => setTaskSprintId(v === "__backlog__" ? "" : v)}>
          <SelectTrigger><SelectValue placeholder={t("common.backlog")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__backlog__">{t("common.backlog")}</SelectItem>
            {sprints.filter((s: any) => s.status !== "completed" && (!taskPhaseId || s.phase_id === taskPhaseId)).map((s: any) => (
              <SelectItem key={s.id} value={s.id}>
                {getLocalizedText(s.name, s.translations, "name", language)} ({t(`sprint.statuses.${s.status}`, { defaultValue: s.status })})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    ),
    // The rest is in the admin slider only.
    phase: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{tx("Phase")}</label>
        <Select
          value={taskPhaseId || "__none__"}
          onValueChange={(v) => {
            const next = v === "__none__" ? "" : v;
            setTaskPhaseId?.(next);
            // The database refuses a task whose sprint belongs to another phase.
            if (next && sprints.find((s: any) => s.id === taskSprintId)?.phase_id !== next) setTaskSprintId("");
          }}
        >
          <SelectTrigger aria-label={tx("Phase")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{tx("No phase")}</SelectItem>
            {(phases || []).map((p: any) => <SelectItem key={p.id} value={p.id}>{getLocalizedText(p.title, p.translations, "title", language)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    ),
    status: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{tx("Status")}</label>
        <Select value={taskStatusId || getInitialStatus(workflowStatuses || [])?.id || ""} onValueChange={(v) => setTaskStatusId?.(v)} disabled={!workflowStatuses?.length}>
          <SelectTrigger aria-label={tx("Status")}><SelectValue placeholder="—" /></SelectTrigger>
          <SelectContent>{getDisplayWorkflowStatuses(workflowStatuses).map((s) => <SelectItem key={s.id} value={s.id}>{getStatusDisplay(workflowStatuses, s.id).name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    ),
    dates: (
      <>
        <div className="space-y-2">
          <label htmlFor="task-start-date" className="text-sm font-medium">{tx("Start date")}</label>
          <Input id="task-start-date" type="date" value={taskStartDate || ""} onChange={(e) => setTaskStartDate?.(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label htmlFor="task-due-date" className="text-sm font-medium">{tx("Due date")}</label>
          <Input id="task-due-date" type="date" min={taskStartDate || undefined} value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} />
        </div>
      </>
    ),
    hours: (
      <div className="space-y-2">
        <label htmlFor="task-hours" className="text-sm font-medium">{tx("Estimated hours")}</label>
        <Input id="task-hours" type="number" min={0} max={9999} step="any" value={taskEstimatedHours} onChange={(e) => setTaskEstimatedHours(e.target.value)} />
        <p className="z1-help">{tx("Optional; blank means no estimate.")}</p>
      </div>
    ),
  };
  const editField = {
    title: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? `${tx("Task title")} *` : t("task.fields.title")}</label>
        {setEditTaskTitleLoc ? (
          <LocalizedInput
            value={editTaskTitle}
            onChange={setEditTaskTitle}
            translatedValue={editTaskTitleLoc ?? ""}
            onTranslatedChange={setEditTaskTitleLoc}
            placeholder={t("task.fields.titlePlaceholder")}
            required
          />
        ) : (
          <Input value={editTaskTitle} onChange={(e) => setEditTaskTitle(e.target.value)} placeholder={t("task.fields.titlePlaceholder")} required />
        )}
      </div>
    ),
    description: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{t("task.fields.description")}</label>
        {language === "en" || !setEditTaskDescriptionLoc ? (
          <ClassicEditor value={editTaskDescription} onChange={setEditTaskDescription} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
        ) : (
          <div className="space-y-2.5">
            <div className="space-y-1" dir="ltr">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
                <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
              </div>
              <ClassicEditor value={editTaskDescription} onChange={setEditTaskDescription} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
            </div>
            <div className="space-y-1" dir={activeMeta.dir}>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
                <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
              </div>
              <ClassicEditor value={editTaskDescriptionLoc ?? ""} onChange={setEditTaskDescriptionLoc} placeholder={t("task.fields.descriptionPlaceholder")} variant="full" rows={3} />
            </div>
          </div>
        )}
      </div>
    ),
    priority: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Priority") : t("task.fields.priority")}</label>
        <Select value={editTaskPriority} onValueChange={setEditTaskPriority}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="high">{t("common:priorities.high")}</SelectItem>
            <SelectItem value="medium">{t("common:priorities.medium")}</SelectItem>
            <SelectItem value="low">{t("common:priorities.low")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    ),
    status: (
      !editTaskIsContainer && setEditTaskStatusId && (workflowStatuses || []).length > 0 && (() => {
        const baseStatusId = props.editTaskOriginalStatusId || editTaskStatusId || null;
        const allowedNext = getAllowedTransitions(
          workflowStatuses || [],
          props.workflowTransitions || [],
          baseStatusId,
          currentUserProjectRoleId ?? null,
          isAdmin
        );
        const currentStatusObj = (workflowStatuses || []).find((s: any) => s.id === baseStatusId);
        const selectableStatuses = [
          ...(currentStatusObj ? [currentStatusObj] : []),
          ...allowedNext.filter((s: any) => s.id !== baseStatusId),
        ];
        return (
          <div className="space-y-1.5">
            <label className="text-sm font-medium">{t("common:status")}</label>
            <Select
              value={editTaskStatusId || undefined}
              onValueChange={setEditTaskStatusId}
              disabled={allowedNext.length === 0}
            >
              <SelectTrigger><SelectValue placeholder={t("common:status")} /></SelectTrigger>
              <SelectContent>
                {selectableStatuses.map((s: any) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {allowedNext.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No outgoing workflow transitions are available from this stage.
              </p>
            )}
          </div>
        );
      })()
    ),
    time: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Estimated time") : t("task.fields.estimatedTime")}</label>
        {editTaskIsContainer ? (
          <>
            <Input
              type="text"
              value={editTaskEstimatedHours ? formatHours(Number(editTaskEstimatedHours) || 0) : "—"}
              readOnly
              disabled
              className="bg-muted"
            />
            <p className="text-xs text-muted-foreground">{t("task.fields.subtaskEstimateNote")}</p>
          </>
        ) : (
          <DurationInput
            value={editTaskEstimatedHours ? Number(editTaskEstimatedHours) || 0 : 0}
            onChange={(val) => setEditTaskEstimatedHours(val > 0 ? String(val) : "")}
            maxHours={9999}
          />
        )}
      </div>
    ),
    due: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{adminUi ? tx("Due date") : t("task.fields.dueDate")}</label>
        <Popover open={editTaskDateOpen} onOpenChange={setEditTaskDateOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className={cn("w-full justify-start text-start font-normal", !editTaskDueDate && "text-muted-foreground")}>
              {editTaskDueDate ? formatDate(new Date(editTaskDueDate + "T00:00:00"), "PPP") : <span>{t("common.pickDate")}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={editTaskDueDate ? new Date(editTaskDueDate + "T00:00:00") : undefined} onSelect={(d) => { setEditTaskDueDate(d ? format(d, "yyyy-MM-dd") : ""); setEditTaskDateOpen(false); }} initialFocus />
          </PopoverContent>
        </Popover>
        {editTaskDueDate && <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setEditTaskDueDate("")}>{t("common.clear")}</button>}
      </div>
    ),
    visible: (
      <div className="flex items-center gap-2">
        <Checkbox id="edit-task-client-visible" checked={editTaskClientVisible} onCheckedChange={(v) => setEditTaskClientVisible(v === true)} />
        <label htmlFor="edit-task-client-visible" className="text-sm font-medium cursor-pointer">{adminUi ? tx("Share this task with client members") : t("task.fields.visibleToClient")}</label>
      </div>
    ),
    people: (
      !editTaskIsContainer && (
        <>
          <div className="space-y-2">
            <label className="text-sm font-medium">{adminUi ? tx("Assignee") : t("task.fields.assignTo")}</label>
            <Select value={editTaskAssignedTo} onValueChange={setEditTaskAssignedTo}>
              <SelectTrigger><SelectValue placeholder={t("common.unassigned")} /></SelectTrigger>
              <SelectContent>
                {assignableMembers.map((m: any) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {(m as any).users?.full_name || t("common.unknown")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("task.fields.sprint")}</label>
            <Select value={editTaskSprintId || "__backlog__"} onValueChange={(v) => setEditTaskSprintId(v === "__backlog__" ? "" : v)}>
              <SelectTrigger><SelectValue placeholder={t("common.backlog")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__backlog__">{t("common.backlog")}</SelectItem>
                {sprints.filter((s: any) => s.status !== "completed").map((s: any) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({t(`sprint.statuses.${s.status}`, { defaultValue: s.status })})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )
    ),
  };

  return (
    <>
      {/* Add Task Dialog */}
      <Dialog open={addTaskOpen} onOpenChange={setAddTaskOpen}>
        <DialogContent className="z1-drawer wide sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{adminUi ? tx("Create new task") : t("task.addTitle")}</DialogTitle>{adminUi && <p className="text-xs text-muted-foreground">{tx("Set clear expectations, ownership and delivery dates.")}</p>}</DialogHeader>
          <form onSubmit={handleCreateTask} className="space-y-4">
            {adminUi ? (
              <>
                <FormSection title="Task information">
                  <div className="z1-full">{addField.title}</div>
                  {props.projectPicker}{addField.phase}
                  <div className="z1-full">{addField.description}</div>
                </FormSection>
                <FormSection title="Assignment and schedule">{addField.assign}{addField.priority}{addField.status}{addField.sprint}{addField.dates}{addField.hours}</FormSection>
                <FormSection title="Visibility"><div className="z1-full">{addField.visible}<p className="z1-help">{tx("Internal by default. Only enable external visibility when appropriate.")}</p></div></FormSection>
              </>
            ) : (
              <>{props.projectPicker}{addField.title}{addField.description}{addField.priority}{addField.time}{addField.due}{addField.visible}{addField.assign}{addField.sprint}</>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddTaskOpen(false)}>{t("common:cancel")}</Button>
              <Button type="submit">{adminUi ? tx("Create task") : t("task.createButton")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Add Tasks Dialog */}
      <Dialog open={bulkTaskOpen} onOpenChange={(open) => { if (!uploading) setBulkTaskOpen(open); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("task.bulk.title")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Card className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">{t("task.bulk.csvFormat")}</p>
                <Button type="button" variant="outline" size="sm" className="rounded-button" onClick={() => {
                  const sample = "title,description,priority,estimated_hours,due_date,client_visible,assigned_to\nDesign login page,Create mockups for the login screen,high,8h,2025-09-01,true,\nAPI integration,Integrate REST API endpoints,medium,1h 20m,2025-09-15,false,John Doe\nBug fix,Fix sidebar rendering issue,low,45m,2025-08-20,true,";
                  const blob = new Blob([sample], { type: "text/csv" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a"); a.href = url; a.download = "task-import-template.csv"; a.click(); URL.revokeObjectURL(url);
                }}><Download className="h-4 w-4 me-1" />{t("task.bulk.downloadTemplate")}</Button>
              </div>
              <p className="text-xs text-muted-foreground">{t("task.bulk.headersIntro")}</p>
              <div dir="ltr" className="bg-muted rounded p-2 text-xs font-mono text-start">title,description,priority,estimated_hours,due_date,client_visible,assigned_to</div>
              <ul className="text-xs text-muted-foreground list-disc list-inside space-y-0.5">
                <li><strong>title</strong> — {t("task.bulk.colTitle")}</li>
                <li><strong>description</strong> — {t("task.bulk.colDescription")}</li>
                <li><strong>priority</strong> — {t("task.bulk.colPriority")}</li>
                <li><strong>estimated_hours</strong> — {t("task.bulk.colEstimatedHours")}</li>
                <li><strong>due_date</strong> — {t("task.bulk.colDueDate")}</li>
                <li><strong>client_visible</strong> — {t("task.bulk.colClientVisible")}</li>
                <li><strong>assigned_to</strong> — {t("task.bulk.colAssignedTo")}</li>
              </ul>
              <p className="text-xs text-muted-foreground pt-1">
                {t("task.bulk.unlinkedNoteBefore")} <strong>{t("task.bulk.unlinkedStatus")}</strong> {t("task.bulk.unlinkedNoteAfter")}
              </p>
            </Card>

            <div className="space-y-2">
              <label className="text-sm font-medium">{t("task.bulk.uploadCsv")}</label>
              <FileInput
                accept=".csv"
                onChange={handleCSVUpload}
                fileName={csvFileName}
                buttonLabel={t("task.bulk.chooseFile", { defaultValue: "Choose File" })}
                placeholder={t("task.bulk.noFileChosen", { defaultValue: "No file chosen" })}
              />
            </div>

            {csvRows.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("task.bulk.preview", { count: formatNumber(csvRows.length) })}</p>
                  <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                    <input type="checkbox" checked={replaceDuplicates} onChange={(e) => setReplaceDuplicates(e.target.checked)} className="rounded" />
                    {t("task.bulk.replaceDuplicates")}
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  {(() => {
                    const dupCount = csvRows.filter(r => r.isDuplicate).length;
                    const validNew = csvRows.filter(r => !r.isDuplicate && r.errors.length === 0).length;
                    const parts = [t("task.bulk.summaryNew", { count: formatNumber(validNew) })];
                    if (dupCount > 0) {
                      parts.push(
                        t("task.bulk.summaryDuplicates", {
                          count: formatNumber(dupCount),
                          action: replaceDuplicates ? t("task.bulk.willReplace") : t("task.bulk.skipped"),
                        })
                      );
                    }
                    return parts.join(", ");
                  })()}
                </p>
                <div className="max-h-60 overflow-y-auto border rounded-md">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50">
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.row")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.title")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.description")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.priority")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.estHours")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.dueDate")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.visible")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.assignedTo")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.status")}</th>
                        <th className="text-start p-2 font-medium">{t("task.bulk.columns.errors")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {csvRows.map((r) => (
                        <tr key={r.rowNum} className={r.isDuplicate ? "bg-orange-50" : r.errors.length > 0 ? "bg-red-50" : "border-t"}>
                          <td className="p-2 break-words text-muted-foreground">{formatNumber(r.rowNum)}</td>
                          <td className={`p-2 break-words font-medium ${!r.title ? "text-red-500" : ""}`}>{r.title || <span className="italic text-red-400">{t("task.bulk.empty")}</span>}</td>
                          <td className="p-2 break-words text-muted-foreground">{truncateWords(r.description, 4) || "—"}</td>
                          <td className="p-2 break-words">
                            <Badge className={PRIORITY_COLORS[r.priority] || ""}>{t(`common:priorities.${r.priority}`, { defaultValue: r.priority })}</Badge>
                          </td>
                          <td className="p-2 break-words text-muted-foreground">
                            {(() => {
                              if (!r.estimated_hours) return "—";
                              const parsed = parseDurationToDecimalHours(r.estimated_hours);
                              return parsed !== null ? formatHours(parsed) : toArabicDigits(r.estimated_hours);
                            })()}
                          </td>
                          <td className="p-2 break-words text-muted-foreground">{r.due_date ? toArabicDigits(r.due_date) : "—"}</td>
                          <td className="p-2 break-words">{r.client_visible && !["false", "no", "0"].includes(r.client_visible) ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}</td>
                          <td className="p-2 break-words">
                            {r.assigned_to ? (
                              r.resolvedId ? (
                                <span className="text-green-600 flex items-center gap-1"><CheckCircle2 className="h-3 w-3" />{r.assigned_to}</span>
                              ) : (
                                <span className="text-red-500 flex items-center gap-1"><XCircle className="h-3 w-3" />{r.assigned_to}</span>
                              )
                            ) : "—"}
                          </td>
                          <td className="p-2 break-words">
                            {r.isDuplicate && <Badge className="bg-orange-100 text-orange-800 text-[10px]">{t("task.bulk.duplicate")}</Badge>}
                          </td>
                          <td className="p-2 break-words">
                            {r.errors.length > 0 ? (
                              <span className="text-red-500 text-[10px]">{r.errors.join("; ")}</span>
                            ) : (
                              <span className="text-green-500">{t("task.bulk.ok")}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setBulkTaskOpen(false); setCsvRows([]); setCsvFileName(""); setReplaceDuplicates(false); }} disabled={uploading}>{t("common:cancel")}</Button>
            <Button type="button" onClick={handleBulkUpload} disabled={csvRows.length === 0 || uploading}>
              {uploading
                ? t("task.bulk.uploading")
                : csvRows.length > 0
                ? t("task.bulk.confirmUploadWithCount", {
                    count: formatNumber(
                      csvRows.filter((r) => r.errors.length === 0 || r.errors.every((err: string) => err.startsWith("Invalid priority") || err.startsWith("Duplicate"))).length
                    ),
                  })
                : t("task.bulk.confirmUpload")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Task Dialog */}
      <Dialog open={editTaskOpen} onOpenChange={setEditTaskOpen}>
        <DialogContent className="z1-drawer wide sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{adminUi ? tx("Edit task") : t("task.editTitle")}</DialogTitle>{adminUi && <p className="text-xs text-muted-foreground">{tx("Set clear expectations, ownership and delivery dates.")}</p>}</DialogHeader>
          <form onSubmit={handleEditTaskSave} className="space-y-4">
            {adminUi ? (
              <>
                <FormSection title="Task information">
                  <div className="z1-full">{editField.title}</div>
                  <div className="z1-full">{editField.description}</div>
                </FormSection>
                <FormSection title="Assignment and schedule">{editField.people}{editField.priority}{editField.status}{editField.due}{editField.time}</FormSection>
                <FormSection title="Visibility">{editField.visible}</FormSection>
              </>
            ) : (
              <>{editField.title}{editField.description}{editField.priority}{editField.status}{editField.time}{editField.due}{editField.visible}{editField.people}</>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTaskOpen(false)}>{t("common:cancel")}</Button>
              <Button type="submit">{adminUi ? tx("Save task") : t("common:save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Task Details Dialog */}
      {adminUi && viewTaskData && (
        <TaskPage
          task={viewTaskData} tasks={tasks || []} statuses={workflowStatuses || []} transitions={workflowTransitions} sprints={sprints || []} phases={phases || []} members={assignableMembers}
          project={project} logs={props.logs || []} comments={viewComments} deps={viewDeps} blockers={viewBlockers}
          commentForm={adminCommentForm} popup={viewAddDepOpen ? adminDependencyForm : showViewAddBlocker ? adminBlockerForm : null} addDep={() => setViewAddDepOpen(true)} addBlocker={() => setShowViewAddBlocker(true)}
          on={{
            open: setViewTaskData, edit: openEditTask, del: (id) => props.onDeleteTask?.(id), patch: props.patchTask!, resolve: (id) => resolveBlocker(id, viewTaskData.id), importSubtasks: () => props.onAddSubtasks?.(viewTaskData),
            removeDep: (id) => { setConfirmDepDelId(id); setConfirmDepDelTaskId(viewTaskData.id); },
            move: adminMove,
          }}
        />
      )}

      <Dialog open={!!viewTaskData && !adminUi} onOpenChange={(open) => {
        if (!open) {
          setViewTaskData(null);
          setDescExpanded(false);
          setNewViewComment("");
          setNewViewCommentLoc("");
          setShowViewAddBlocker(false);
          setNewViewBlockerDescription("");
          setNewViewBlockerDescriptionLoc("");
          setNewBlockerVisibility("all");
          setNewBlockerAssignType("employee");
          setNewBlockerAssignUserId("");
          setViewAddDepOpen(false);
          setViewAddDepTaskId("");
          setViewAddDepType("finish_to_start");
        }
      }}>
        <DialogContent
          className={cn(
            isClient &&
            "flex flex-col !w-[min(1100px,calc(100vw-36px))] sm:!w-[min(1100px,calc(100vw-36px))] h-[min(860px,calc(100vh-36px))] max-w-none max-h-none p-0 gap-0 overflow-hidden rounded-2xl border-[#DCDCE1] shadow-[0_24px_72px_rgba(20,20,24,0.22)] [&>button.absolute]:hidden"
          )}
        >
          {isClient ? (
            <>
              <header className="flex-none px-[26px] pt-[22px] pb-0 bg-white border-b border-[#E8E8EB]">
                <div className="flex items-start gap-3.5">
                  <div className="w-[38px] h-[38px] rounded-[12px] bg-gradient-to-br from-[#FF7638] to-[#EB5A1E] text-white flex items-center justify-center shadow-[0_8px_18px_rgba(235,90,30,0.20)] shrink-0">
                    <Info className="h-4 w-4 text-white" strokeWidth={2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold tracking-[0.055em] uppercase text-[#929299]">
                      {t("task.details.taskIdPrefix", { id: clientShortId })} · {project?.name ? getLocalizedText(project.name, project.translations, "name", language) : t("common.project")}
                    </div>
                    <DialogTitle className="mt-1 pe-10 text-[23px] leading-[1.3] tracking-[-0.55px] font-bold text-[#17171A]">
                      {viewTaskData?.title ? getLocalizedText(viewTaskData.title, viewTaskData.translations, "title", language) : t("task.details.title")}
                    </DialogTitle>
                    <div className="flex flex-wrap gap-[7px] mt-[11px] pb-0">
                      {clientStatusInfo && (
                        <Badge
                          className={cn(
                            "text-[8.5px] font-semibold",
                            getStatusColor(workflowStatuses || [], viewTaskData?.status_id)
                          )}
                        >
                          {clientStatusInfo.name}
                        </Badge>
                      )}
                      {viewTaskData?.priority && (
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2.5 py-0.5 text-[8.5px] font-semibold capitalize",
                            PRIORITY_PILL_CLASS[viewTaskData.priority] || "bg-[#F0F0F2] text-[#55555B]"
                          )}
                        >
                          {t(`common:priorities.${viewTaskData.priority}`, { defaultValue: viewTaskData.priority })}
                        </span>
                      )}
                      {hasClientSprint && (
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 bg-[#DDEBFF] text-[#3873C9] text-[8px] font-semibold">
                          {clientSprintName}
                        </span>
                      )}
                      {viewTaskData?.is_flagged && (
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 bg-[#FDE1E1] text-[#D04A4A] text-[8.5px] font-semibold">
                          {t("task.details.flagged")}
                        </span>
                      )}
                      {(viewTaskData?.client_visible !== false) && (
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 bg-[#EAF1FF] text-[#3B68B5] text-[8.5px] font-semibold">
                          {t("task.details.clientVisible")}
                        </span>
                      )}
                    </div>
                  </div>
                  <DialogClose asChild>
                    <button
                      type="button"
                      aria-label={t("task.details.closeAria")}
                      className="w-[34px] h-[34px] border border-[#E2E2E6] rounded-[9px] bg-white text-[#64646B] text-[20px] leading-none hover:bg-[#F5F5F7] hover:text-[#17171A] shrink-0 flex items-center justify-center"
                    >
                      ×
                    </button>
                  </DialogClose>
                </div>

                <div className="mt-5 grid grid-cols-2 lg:grid-cols-[1.2fr_1.35fr_1fr_1fr_1.3fr] border-t border-[#ECECEF]">
                  <div className="py-3.5 pe-[18px] min-w-0 border-t border-[#ECECEF] lg:border-t-0 first:border-t-0">
                    <div className="text-[8.5px] font-semibold text-[#97979E] mb-[5px]">{t("task.details.owner")}</div>
                    <div className="flex items-center gap-[7px] text-[11px] font-semibold text-[#2B2B30] truncate">
                      <span className="w-[25px] h-[25px] rounded-[7px] bg-[#F0F0F2] text-[#4B4B52] flex items-center justify-center text-[7.5px] font-bold shrink-0">
                        {getInitials(clientOwnerName)}
                      </span>
                      <span className="truncate">{clientOwnerName}</span>
                    </div>
                  </div>
                  <div className="py-3.5 px-0 lg:ps-[18px] lg:pe-[18px] min-w-0 border-t border-[#ECECEF] lg:border-t-0 lg:border-s lg:border-[#ECECEF]">
                    <div className="text-[8.5px] font-semibold text-[#97979E] mb-[5px]">{t("task.details.sprint")}</div>
                    <div className="text-[11px] font-semibold text-[#2B2B30] truncate">{clientSprintName}</div>
                  </div>
                  <div className="py-3.5 px-0 lg:ps-[18px] lg:pe-[18px] min-w-0 border-t border-[#ECECEF] lg:border-t-0 lg:border-s lg:border-[#ECECEF]">
                    <div className="text-[8.5px] font-semibold text-[#97979E] mb-[5px]">{t("task.details.dueDate")}</div>
                    <div className="text-[11px] font-semibold text-[#2B2B30] truncate">
                      {viewTaskData?.due_date
                        ? formatDate(new Date(viewTaskData.due_date + "T00:00:00"), "MMM d, yyyy")
                        : t("task.details.notSet")}
                    </div>
                  </div>
                  <div className="py-3.5 px-0 lg:ps-[18px] lg:pe-[18px] min-w-0 border-t border-[#ECECEF] lg:border-t-0 lg:border-s lg:border-[#ECECEF]">
                    <div className="text-[8.5px] font-semibold text-[#97979E] mb-[5px]">{t("task.details.estimate")}</div>
                    <div className="text-[11px] font-semibold text-[#2B2B30] truncate">
                      {viewTaskData?.estimated_hours ? formatHours(Number(viewTaskData.estimated_hours)) : "—"}
                    </div>
                  </div>
                  <div className="py-3.5 px-0 lg:ps-[18px] min-w-0 border-t border-[#ECECEF] lg:border-t-0 lg:border-s lg:border-[#ECECEF] col-span-2 lg:col-span-1">
                    <div className="text-[8.5px] font-semibold text-[#97979E] mb-[5px]">{t("task.details.progress")}</div>
                    <div className="flex items-center gap-2">
                      <div className="w-[78px] h-1.5 rounded-full bg-[#ECECEF] overflow-hidden shrink-0">
                        <div
                          className="h-full rounded-full bg-[#EB5A1E]"
                          style={{ width: `${clientProgress}%` }}
                        />
                      </div>
                      <div className="text-[11px] font-semibold text-[#2B2B30]">{formatPercent(clientProgress)}</div>
                    </div>
                  </div>
                </div>
              </header>

              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px]">
                <main className="min-w-0 min-h-0 overflow-y-auto px-8 py-[25px] pb-[34px]">
                  {/* Overview */}
                  <section className="pb-[25px] mb-[25px] border-b border-[#ECECEF]">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-[9px] text-[12px] font-bold text-[#242428]">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF1EA] text-[#C95627] flex items-center justify-center shrink-0">
                          <MessageSquare className="h-3.5 w-3.5" />
                        </span>
                        {t("task.details.overview")}
                      </div>
                    </div>
                    <div className="px-4 py-[15px] border border-[#E9E9EC] bg-[#FCFCFD] rounded-[11px] text-[11px] leading-[1.75] text-[#5E5E65]">
                      <RichTextDisplay content={getLocalizedText(viewTaskData?.description, viewTaskData?.translations, "description", language)} emptyText={t("task.details.noDescription")} />
                    </div>
                  </section>

                  {/* Acceptance criteria */}
                  <section className="pb-[25px] mb-[25px] border-b border-[#ECECEF]">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-[9px] text-[12px] font-bold text-[#242428]">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF1EA] text-[#C95627] flex items-center justify-center shrink-0">
                          <Info className="h-3.5 w-3.5" />
                        </span>
                        {t("task.details.acceptanceCriteria")}
                      </div>
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#F1F1F3] text-[#6C6C73] text-[8px] font-bold inline-flex items-center justify-center">
                        {formatNumber(0)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#9A9AA0] leading-relaxed">
                      {t("task.details.noAcceptanceCriteria")}
                    </p>
                  </section>

                  {/* Delivery */}
                  <section className="pb-[25px] mb-[25px] border-b border-[#ECECEF]">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-[9px] text-[12px] font-bold text-[#242428]">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF1EA] text-[#C95627] flex items-center justify-center shrink-0">
                          <List className="h-3.5 w-3.5" />
                        </span>
                        {t("task.details.delivery")}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="border border-[#E8E8EB] rounded-[11px] bg-white p-[13px] min-w-0">
                        <div className="flex items-center gap-2 text-[9.5px] font-bold text-[#414147] mb-2.5">
                          <List className="h-[13px] w-[13px] text-[#77777E]" /> {t("task.details.checklist")}
                        </div>
                        <p className="text-[9px] text-[#9A9AA0] leading-relaxed">
                          {t("task.details.noChecklist")}
                        </p>
                      </div>
                      <div className="border border-[#E8E8EB] rounded-[11px] bg-white p-[13px] min-w-0">
                        <div className="flex items-center gap-2 text-[9.5px] font-bold text-[#414147] mb-2.5">
                          <Link2 className="h-[13px] w-[13px] text-[#77777E]" /> {t("task.details.dependencies")}
                        </div>
                        {viewDepsLoading ? (
                          <p className="text-[9px] text-[#9A9AA0]">{t("common:loading")}</p>
                        ) : viewDeps.length === 0 ? (
                          <p className="text-[9px] text-[#9A9AA0] leading-relaxed">
                            {t("task.details.noDependenciesLinked")}
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {viewDeps.map((d: any) => (
                              <div key={d.id} className="flex items-start gap-2 min-w-0">
                                <span className="w-[7px] h-[7px] rounded-full bg-[#E1A52D] mt-1 shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-[9px] font-semibold text-[#4C4C53] leading-snug">
                                    {d.depends_on?.title ? getLocalizedText(d.depends_on.title, d.depends_on.translations, "title", language) : t("common.unknown")}
                                  </div>
                                  <div className="text-[8px] text-[#98989F] mt-0.5 leading-snug">
                                    {t(`task.dependencyTypes.${d.dependency_type}`, {
                                      defaultValue: (d.dependency_type || "").replace(/_/g, " "),
                                    })}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Discussion */}
                  <section className="pb-[25px] mb-[25px] border-b border-[#ECECEF]">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-[9px] text-[12px] font-bold text-[#242428]">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF1EA] text-[#C95627] flex items-center justify-center shrink-0">
                          <MessageSquare className="h-3.5 w-3.5" />
                        </span>
                        {t("task.details.discussion")}
                      </div>
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#F1F1F3] text-[#6C6C73] text-[8px] font-bold inline-flex items-center justify-center">
                        {formatNumber(viewComments.length)}
                      </span>
                    </div>
                    <div className="border border-[#E8E8EB] rounded-[11px] overflow-hidden bg-white">
                      <div className="px-3.5">
                        {viewCommentsLoading ? (
                          <p className="text-[9px] text-[#9A9AA0] py-3.5">{t("common:loading")}</p>
                        ) : viewComments.length === 0 ? (
                          <p className="text-[9px] text-[#9A9AA0] py-3.5">{t("task.details.noComments")}</p>
                        ) : (
                          viewComments.map((c: any) => {
                            const authorName =
                              c.author?.full_name ||
                              (c.author_type === "ai" ? t("common.ai") : c.author_type === "system" ? t("common.system") : t("common.unknown"));
                            return (
                              <div
                                key={c.id}
                                className="grid grid-cols-[30px_minmax(0,1fr)] gap-2.5 py-3.5 border-b border-[#EFEFF1] last:border-0"
                              >
                                <div className="w-[30px] h-[30px] rounded-lg bg-[#F0F0F2] text-[#4C4C53] flex items-center justify-center text-[8px] font-bold">
                                  {getInitials(authorName)}
                                </div>
                                <div>
                                  <div className="flex items-center gap-[7px]">
                                    <span className="text-[9.5px] font-bold text-[#333338]">{authorName}</span>
                                    <span className="text-[8px] text-[#9A9AA1]">
                                      {c.created_at ? formatDate(c.created_at, "MMM d, h:mm a") : ""}
                                    </span>
                                  </div>
                                  <RichTextDisplay
                                    content={getLocalizedText(c.body, c.translations, "body", language)}
                                    className="text-[9.5px] text-[#64646B] leading-[1.6] mt-[5px]"
                                  />
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                      <div className="grid grid-cols-[30px_minmax(0,1fr)] gap-2.5 px-3.5 py-3 bg-[#FAFAFB] border-t border-[#E9E9EC]">
                        <div className="w-[30px] h-[30px] rounded-lg bg-[#F0F0F2] text-[#4C4C53] flex items-center justify-center text-[8px] font-bold">
                          {getInitials(profile?.full_name || "CT")}
                        </div>
                        <div>
                          {language === "en" ? (
                            <ClassicEditor
                              value={newViewComment}
                              onChange={setNewViewComment}
                              placeholder={t("task.details.clientCommentPlaceholder")}
                              variant="compact"
                              rows={2}
                            />
                          ) : (
                            <div className="space-y-2">
                              <div className="space-y-1" dir="ltr">
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
                                  <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
                                </div>
                                <ClassicEditor
                                  value={newViewComment}
                                  onChange={setNewViewComment}
                                  placeholder={t("task.details.clientCommentPlaceholder")}
                                  variant="compact"
                                  rows={2}
                                />
                              </div>
                              <div className="space-y-1" dir={activeMeta.dir}>
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
                                  <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
                                </div>
                                <ClassicEditor
                                  value={newViewCommentLoc}
                                  onChange={setNewViewCommentLoc}
                                  placeholder={t("task.details.clientCommentPlaceholder")}
                                  variant="compact"
                                  rows={2}
                                />
                              </div>
                            </div>
                          )}
                          <div className="flex justify-end mt-[7px]">
                            <button
                              type="button"
                              disabled={language === "en" ? !hasRichContent(newViewComment) : (!hasRichContent(newViewComment) && !hasRichContent(newViewCommentLoc))}
                              onClick={addViewComment}
                              className="h-[30px] px-3 rounded-[7px] bg-[#17171A] text-white text-[8.5px] font-semibold disabled:bg-[#D7D7DC] disabled:cursor-not-allowed"
                            >
                              {t("task.details.sendComment")}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Activity */}
                  <section>
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-[9px] text-[12px] font-bold text-[#242428]">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF1EA] text-[#C95627] flex items-center justify-center shrink-0">
                          <LayoutGrid className="h-3.5 w-3.5" />
                        </span>
                        {t("task.details.activity")}
                      </div>
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#F1F1F3] text-[#6C6C73] text-[8px] font-bold inline-flex items-center justify-center">
                        {formatNumber(clientActivity.length)}
                      </span>
                    </div>
                    {clientActivity.length === 0 ? (
                      <p className="text-[9px] text-[#9A9AA0]">{t("task.details.noActivity")}</p>
                    ) : (
                      <div className="relative ps-0.5">
                        {clientActivity.map((a, idx) => (
                          <div
                            key={`${a.text}-${idx}`}
                            className={cn(
                              "grid grid-cols-[18px_minmax(0,1fr)_auto] gap-[9px] py-2 relative",
                              a.primary && "primary"
                            )}
                          >
                            {idx < clientActivity.length - 1 && (
                              <span className="absolute start-[6px] top-[19px] bottom-[-8px] w-px bg-[#E5E5E8]" />
                            )}
                            <span
                              className={cn(
                                "w-[13px] h-[13px] rounded-full bg-white border-2 border-[#C9C9CF] box-border z-[1] mt-0.5",
                                a.primary && "border-[#EB5A1E] bg-[#FFF1EA]"
                              )}
                            />
                            <span className="text-[9px] text-[#606067] leading-[1.5]">{a.text}</span>
                            <span className="text-[8px] text-[#A0A0A7] whitespace-nowrap">{a.time}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </main>

                <aside className="min-w-0 min-h-0 overflow-y-auto px-5 py-[22px] pb-[30px] bg-[#FAFAFB] border-t lg:border-t-0 lg:border-s border-[#E8E8EB]">
                  {/* Properties */}
                  <section className="mb-[21px] pb-5 border-b border-[#E7E7EA]">
                    <div className="text-[8px] font-extrabold tracking-[0.075em] uppercase text-[#96969D] mb-[9px]">
                      {t("task.details.properties")}
                    </div>
                    <div className="border border-[#E5E5E8] rounded-[10px] overflow-hidden bg-white">
                      {[
                        { label: t("task.details.propStatus"), value: clientStatusInfo?.name || "—" },
                        {
                          label: t("task.details.propPriority"),
                          value: viewTaskData?.priority
                            ? t(`common:priorities.${viewTaskData.priority}`, { defaultValue: viewTaskData.priority })
                            : "—",
                        },
                        { label: t("task.details.propTaskType"), value: "—" },
                        { label: t("task.details.propComponent"), value: "—" },
                        { label: t("task.details.propMilestone"), value: "—" },
                        { label: t("task.details.propReference"), value: "—" },
                        {
                          label: t("task.details.propCreated"),
                          value: viewTaskData?.created_at
                            ? formatDate(viewTaskData.created_at, "MMM d, yyyy")
                            : "—",
                        },
                        {
                          label: t("task.details.propUpdated"),
                          value: viewTaskData?.updated_at
                            ? formatDate(viewTaskData.updated_at, "MMM d, yyyy")
                            : "—",
                        },
                      ].map((row) => (
                        <div
                          key={row.label}
                          className="grid grid-cols-[92px_minmax(0,1fr)] gap-2.5 items-center min-h-[38px] px-2.5 py-[7px] border-b border-[#EFEFF1] last:border-0"
                        >
                          <span className="text-[8px] text-[#96969D]">{row.label}</span>
                          <span className="text-[8.8px] font-semibold text-[#404046] truncate" title={row.value}>
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* People */}
                  <section className="mb-[21px] pb-5 border-b border-[#E7E7EA]">
                    <div className="text-[8px] font-extrabold tracking-[0.075em] uppercase text-[#96969D] mb-[9px]">
                      {t("task.details.people")}
                    </div>
                    <div className="flex flex-col gap-2">
                      {viewTaskData?.users?.full_name ? (
                        <div className="flex items-center gap-[9px] p-[9px] border border-[#E7E7EA] rounded-[9px] bg-white">
                          <div className="w-7 h-7 rounded-lg bg-[#F0F0F2] text-[#48484F] flex items-center justify-center text-[7.5px] font-bold shrink-0">
                            {getInitials(viewTaskData.users.full_name)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[8.8px] font-bold text-[#414147] truncate">
                              {viewTaskData.users.full_name}
                            </div>
                            <div className="text-[7.8px] text-[#9999A0] mt-px">{t("task.details.owner")}</div>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[9px] text-[#9A9AA0]">{t("task.details.noOwnerAssigned")}</p>
                      )}
                    </div>
                  </section>

                  {/* Blockers */}
                  <section className="mb-[21px] pb-5 border-b border-[#E7E7EA]">
                    <div className="text-[8px] font-extrabold tracking-[0.075em] uppercase text-[#96969D] mb-[9px]">
                      {t("task.details.blockers")}
                    </div>
                    {viewBlockersLoading ? (
                      <p className="text-[9px] text-[#9A9AA0]">{t("common:loading")}</p>
                    ) : viewBlockers.length === 0 ? (
                      <div className="p-[9px] border border-[#E7E7EA] rounded-[9px] bg-white">
                        <div className="text-[8.5px] font-semibold text-[#48484F] leading-snug">
                          {t("task.details.noActiveBlockers")}
                        </div>
                        <div className="text-[7.6px] text-[#9999A0] mt-[3px]">
                          {t("task.details.noActiveBlockersDesc")}
                        </div>
                      </div>
                    ) : (
                      viewBlockers.map((b: any) => (
                        <div
                          key={b.id}
                          className="p-[9px] border border-[#E7E7EA] rounded-[9px] bg-white mb-[7px] last:mb-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <RichTextDisplay
                              content={getLocalizedText(b.description, b.translations, "description", language)}
                              className="text-[8.5px] font-semibold text-[#48484F] leading-snug"
                            />
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full px-2 py-0.5 text-[7.5px] font-semibold shrink-0",
                                b.status === "resolved"
                                  ? "bg-[#E5F7EA] text-[#188344]"
                                  : "bg-[#FFF4D8] text-[#8F6811]"
                              )}
                            >
                              {b.status === "resolved" ? t("task.details.resolved") : t("task.details.open")}
                            </span>
                          </div>
                          <div className="text-[7.6px] text-[#9999A0] mt-[3px]">
                            {t("task.details.byAuthor", { name: b.raiser?.full_name || t("common.unknown") })}
                            {b.raised_at ? ` · ${formatDate(b.raised_at, "MMM d")}` : ""}
                          </div>
                        </div>
                      ))
                    )}
                  </section>

                  {/* Attachments */}
                  <section className="mb-[21px] pb-5 border-b border-[#E7E7EA]">
                    <div className="text-[8px] font-extrabold tracking-[0.075em] uppercase text-[#96969D] mb-[9px]">
                      {t("task.details.attachments")}
                    </div>
                    <p className="text-[9px] text-[#9A9AA0]">{t("task.details.noAttachments")}</p>
                  </section>

                  {/* Labels */}
                  <section>
                    <div className="text-[8px] font-extrabold tracking-[0.075em] uppercase text-[#96969D] mb-[9px]">
                      {t("task.details.labels")}
                    </div>
                    <p className="text-[9px] text-[#9A9AA0]">{t("task.details.noLabels")}</p>
                  </section>
                </aside>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {viewTaskData?.title ? getLocalizedText(viewTaskData.title, viewTaskData.translations, "title", language) : t("task.details.title")}
                  {viewTaskData?.is_flagged && <Flag className="h-4 w-4 text-red-500 shrink-0" />}
                </DialogTitle>
                {viewTaskData?.description && (
                  <div className="mt-1">
                    <RichTextDisplay
                      content={getLocalizedText(viewTaskData.description, viewTaskData.translations, "description", language)}
                      collapsible
                      collapseWords={8}
                      expanded={descExpanded}
                      onExpandedChange={setDescExpanded}
                      className="text-sm text-muted-foreground"
                    />
                  </div>
                )}
              </DialogHeader>

              <div className="flex flex-wrap gap-2 mt-2">
                {viewTaskData?.priority && <Badge className={PRIORITY_COLORS[viewTaskData.priority] || ""}>{t(`common:priorities.${viewTaskData.priority}`, { defaultValue: viewTaskData.priority })}</Badge>}
                {viewTaskData?.status_id && <Badge className={statusColor(viewTaskData.status_id) || ""}>{getStatusDisplay(workflowStatuses || [], viewTaskData.status_id).name}</Badge>}
                {viewTaskData?.parent_id && <Badge variant="outline">{t("task.details.subtask")}</Badge>}
                {viewTaskData?.estimated_hours && <span className="text-xs text-muted-foreground">{t("task.details.estHours", { hours: formatHours(Number(viewTaskData.estimated_hours)) })}</span>}
                {viewTaskData?.due_date && <span className="text-xs text-muted-foreground">{t("task.details.dueDateShort", { date: formatDate(new Date(viewTaskData.due_date + "T00:00:00"), "MMM d") })}</span>}
                {viewTaskData?.sprint_id && (() => { const s = sprints.find((sp: any) => sp.id === viewTaskData.sprint_id); return s ? <Badge className="bg-blue-100 text-blue-800 text-[10px]">{getLocalizedText(s.name, s.translations, "name", language)}</Badge> : null; })()}
              </div>

              {viewTaskData?.id && !isClient && (
                <TaskTimerControl
                  taskId={viewTaskData.id}
                  taskTitle={getLocalizedText(viewTaskData.title, viewTaskData.translations, "title", language)}
                  assignedTo={viewTaskData.assigned_to}
                  isDoneStatus={
                    doneStatusIds instanceof Set
                      ? doneStatusIds.has(viewTaskData.status_id)
                      : Boolean(viewTaskData.completed_at)
                  }
                  mode="inline"
                  className="mt-2"
                />
              )}

              {(viewTaskData?.assigned_to === profile?.id || isAdmin || viewTaskData?.created_by === profile?.id) && viewTaskData?.status_id && workflowStatuses && !isClient && (
                <div className="mt-3 rounded-lg border bg-muted/20 p-3 space-y-2.5">
                  <h4 className="text-sm font-semibold flex items-center gap-2">
                    <ArrowRightCircle className="h-4 w-4 text-primary rtl-flip" /> {t("task.details.stageAndWorkflow")}
                  </h4>
                  <StageOutcomeSelector
                    taskId={viewTaskData.id}
                    currentStatusId={viewTaskData.status_id}
                    workflowStatuses={workflowStatuses}
                    transitions={workflowTransitions}
                    onDeclare={(toStatusId) => moveTask(viewTaskData, toStatusId)}
                    onTargetChange={(toStatusId) => {
                      if (!toStatusId) {
                        setViewDependencyWarning("");
                        return;
                      }
                      const target = workflowStatuses.find((s: any) => s.id === toStatusId);
                      if (!target || !isDependencyWarnTarget(target.category)) {
                        setViewDependencyWarning("");
                        return;
                      }
                      getUnfinishedDependencies(viewTaskData.id, workflowStatuses).then((deps) => {
                        setViewDependencyWarning(
                          deps.length > 0 ? t("task.details.unfinishedDeps", { deps: deps.map((d) => d.title).join(", ") }) : ""
                        );
                      });
                    }}
                    compact
                    userRoleId={currentUserProjectRoleId ?? null}
                    isSystemAdmin={isAdmin}
                  />
                  {viewDependencyWarning && (
                    <div className="mt-2 bg-yellow-50 border border-yellow-200 rounded-md p-3 text-sm text-yellow-800 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-yellow-700 shrink-0" />
                      <span className="font-medium">{viewDependencyWarning}</span>
                    </div>
                  )}
                </div>
              )}

              {viewTaskData?.parent_id && (
                <p className="text-xs text-muted-foreground mt-2">
                  {t("task.details.subtaskOf")}{" "}
                  <button
                    type="button"
                    className="underline font-medium text-foreground"
                    onClick={() => {
                      const parent = (tasks || []).find((tk: any) => tk.id === viewTaskData.parent_id);
                      if (parent) setViewTaskData(parent);
                    }}
                  >
                    {(() => {
                      const parent = (tasks || []).find((tk: any) => tk.id === viewTaskData.parent_id);
                      return parent ? getLocalizedText(parent.title, parent.translations, "title", language) : t("task.details.parentTaskFallback");
                    })()}
                  </button>
                </p>
              )}

              {!viewTaskData?.parent_id && viewTaskData?.id && (
                <>
                  <Separator className="my-4" />
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-sm font-semibold">{t("task.details.subtasks")}</h4>
                      {isAdmin && props.onAddSubtasks && (
                        <Button type="button" size="sm" variant="outline" onClick={() => props.onAddSubtasks?.(viewTaskData)}>
                          {t("task.details.addSubtasksCsv")}
                        </Button>
                      )}
                    </div>
                    {(() => {
                      const children = (tasks || []).filter((tk: any) => tk.parent_id === viewTaskData.id);
                      const doneSet = doneStatusIds instanceof Set ? doneStatusIds : new Set(doneStatusIds || []);
                      const doneN = children.filter((tk: any) => (tk.status_id && doneSet.has(tk.status_id)) || !!tk.completed_at).length;
                      return (
                        <>
                          <p className="text-xs text-muted-foreground">
                            {children.length === 0
                              ? t("task.details.noSubtasks")
                              : t("task.details.subtasksProgress", { done: formatNumber(doneN), total: formatNumber(children.length) })}
                          </p>
                          {isAdmin && (
                            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                              <div>
                                <p className="text-sm font-medium">{t("task.details.requireSubtasksTitle")}</p>
                                <p className="text-xs text-muted-foreground">{t("task.details.requireSubtasksDesc")}</p>
                              </div>
                              <Switch
                                checked={!!viewTaskData.require_subtasks_done}
                                onCheckedChange={async (checked) => {
                                  const { error } = await supabase
                                    .from("tasks")
                                    .update({ require_subtasks_done: checked })
                                    .eq("id", viewTaskData.id);
                                  if (error) {
                                    toast.error(translateError(error));
                                    return;
                                  }
                                  setViewTaskData({ ...viewTaskData, require_subtasks_done: checked });
                                  props.queryClient?.invalidateQueries({ queryKey: ["project-tasks"] });
                                  toast.success(checked ? t("task.toasts.closeGateEnabled") : t("task.toasts.closeGateDisabled"));
                                }}
                              />
                            </div>
                          )}
                          {children.length > 0 && (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto">
                              {children.map((c: any) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  className="w-full text-start flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-sm hover:bg-muted/40"
                                  onClick={() => setViewTaskData(c)}
                                >
                                  <TruncatedTitle text={getLocalizedText(c.title, c.translations, "title", language)} className="truncate font-medium" />
                                  <span className="text-xs text-muted-foreground shrink-0">
                                    {c.users?.full_name || t("common.unassigned")} · {getStatusDisplay(workflowStatuses || [], c.status_id).name}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </>
              )}

              <Separator className="my-4" />

              {/* Collaborators */}
              {viewTaskData?.id && (
                <>
                  <TaskCollaboratorsSection
                    taskId={viewTaskData.id}
                    projectMembers={resourceMembers}
                    primaryOwnerId={viewTaskData.assigned_to}
                    readOnly={isClient}
                  />
                  <Separator className="my-4" />
                </>
              )}

              {/* Comments */}
              <div className="space-y-3">
                <h4 className="text-sm font-semibold flex items-center gap-2"><MessageSquare className="h-4 w-4" /> {t("task.details.comments")}</h4>
                {viewCommentsLoading ? (
                  <p className="text-xs text-muted-foreground">{t("common:loading")}</p>
                ) : viewComments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("task.details.noComments")}</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {viewComments.map((c: any) => (
                      <div key={c.id} className="flex gap-2 bg-muted/30 rounded-md p-2.5">
                        <Avatar className="h-6 w-6 shrink-0 mt-0.5">
                          <AvatarImage src={getAvatarUrl(c.author?.full_name)} />
                          <AvatarFallback className="text-[10px]">{c.author?.full_name?.charAt(0) || "?"}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold">{c.author?.full_name || (c.author_type === "ai" ? t("common.ai") : c.author_type === "system" ? t("common.system") : t("common.unknown"))}</span>
                            <span className="text-[10px] text-muted-foreground">{formatDate(c.created_at, "MMM d, h:mm a")}</span>
                          </div>
                          <RichTextDisplay content={getLocalizedText(c.body, c.translations, "body", language)} className="text-sm mt-0.5" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!isClient && (
                  commentForm
                )}
              </div>

              <Separator className="my-4" />

              {/* Dependencies */}
              <div className="space-y-3">
                <h4 className="text-sm font-semibold flex items-center gap-2"><svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg> {t("task.details.dependencies")}</h4>
                {viewDepsLoading ? (
                  <p className="text-xs text-muted-foreground">{t("common:loading")}</p>
                ) : viewDeps.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("task.details.noDependencies")}</p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {viewDeps.map((d: any) => (
                      <div key={d.id} className="flex items-center justify-between bg-muted/30 rounded-md p-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <TruncatedTitle text={d.depends_on?.title ? getLocalizedText(d.depends_on.title, d.depends_on.translations, "title", language) : t("common.unknown")} className="text-sm truncate" />
                          <Badge variant="outline" className="text-[10px]">
                            {t(`task.dependencyTypes.${d.dependency_type}`, {
                              defaultValue: (d.dependency_type || "").replace(/_/g, " "),
                            })}
                          </Badge>
                        </div>
                        {!isClient && (
                          <button
                            type="button"
                            onClick={() => { setConfirmDepDelId(d.id); setConfirmDepDelTaskId(viewTaskData?.id); }}
                            className="shrink-0 p-1 rounded hover:bg-red-100 transition-colors text-muted-foreground hover:text-red-600"
                            title={t("task.details.removeDependency")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {!isClient && (viewAddDepOpen ? (
                  dependencyForm
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => setViewAddDepOpen(true)} className="w-full">
                    <Plus className="h-3.5 w-3.5 me-1" /> {t("task.details.addDependency")}
                  </Button>
                ))}
              </div>

              <Separator className="my-4" />

              {/* Blockers */}
              <div className="space-y-3">
                <h4 className="text-sm font-semibold flex items-center gap-2"><AlertCircle className="h-4 w-4" /> {t("task.details.blockers")}</h4>
                {viewBlockersLoading ? (
                  <p className="text-xs text-muted-foreground">{t("common:loading")}</p>
                ) : viewBlockers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("task.details.noBlockersReported")}</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {viewBlockers.map((b: any) => (
                      <div key={b.id} className="flex items-start justify-between gap-2 bg-muted/30 rounded-md p-2.5">
                        <div className="min-w-0">
                          <div className="flex items-start gap-2">
                            <RichTextDisplay content={getLocalizedText(b.description, b.translations, "description", language)} className="text-sm font-medium" />
                            {b.status === "resolved" ? (
                              <Badge className="bg-green-100 text-green-700 text-[10px] shrink-0">{t("task.details.resolved")}</Badge>
                            ) : (
                              <Badge className="bg-red-100 text-red-700 text-[10px] shrink-0">{t("task.details.open")}</Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] text-muted-foreground">{t("task.details.byAuthor", { name: b.raiser?.full_name || t("common.unknown") })}</span>
                            <span className="text-[10px] text-muted-foreground">{formatDate(b.raised_at, "MMM d")}</span>
                            {b.status === "resolved" && b.resolver && (
                              <span className="text-[10px] text-muted-foreground">· {t("task.details.resolvedBy", { name: b.resolver.full_name })}</span>
                            )}
                          </div>
                        </div>
                        {b.status !== "resolved" && !isClient && (
                          <Button type="button" size="sm" variant="ghost" onClick={() => resolveBlocker(b.id, viewTaskData?.id)} className="shrink-0 h-7 px-2" title={t("task.details.resolveTitle")}>
                            <CheckCircle2 className="h-4 w-4 text-green-600" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {!isClient && (showViewAddBlocker ? (
                  blockerForm
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowViewAddBlocker(true)} className="w-full">
                    <Plus className="h-3.5 w-3.5 me-1" /> {t("task.details.reportBlocker")}
                  </Button>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Dependency Removal */}
      <ConfirmDialog
        open={Boolean(confirmDepDelId)}
        onOpenChange={(open) => {
          if (!open && !deletingDep) {
            setConfirmDepDelId(null);
            setConfirmDepDelTaskId(null);
          }
        }}
        variant="destructive"
        loading={deletingDep}
        title={t("task.details.removeDependency", { defaultValue: "Remove dependency?" })}
        description="This will unlink the prerequisite task dependency from this task."
        confirmLabel={t("common:remove", { defaultValue: "Remove" })}
        onConfirm={handleConfirmDeleteDependency}
      />
    </>
  );
}
