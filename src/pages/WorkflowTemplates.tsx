import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  GitBranch,
  GripVertical,
  Info,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatDate, formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLocalizedText,
  validateLocalizedField,
  type TranslationsMap,
} from "@/lib/localizedContent";
import { exportWorkflowPdf } from "@/lib/exportWorkflowPdf";
import { LocalizedInput, LocalizedTextarea } from "@/components/ui/localized-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { WorkflowPathPreview } from "@/components/workflow/WorkflowPathPreview";
import { ZrWorkflowCanvas } from "@/components/workflow/ZrWorkflowCanvas";
import {
  ZrStageConfigCard,
  type StageColorOption,
} from "@/components/workflow/ZrStageConfigCard";
import "@/styles/zielRedesign.css";

type Template = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  translations?: TranslationsMap | null;
};

type WorkflowStatus = {
  id: string;
  workflow_template_id: string;
  name: string;
  category: string;
  color: string;
  sort_order: number;
  is_initial: boolean;
  retired: boolean;
  translations?: TranslationsMap | null;
};

type WorkflowTransition = {
  id: string;
  workflow_template_id: string;
  from_status_id: string | null;
  to_status_id: string;
  allowed_role_ids?: string[] | null;
};

const COLOR_OPTIONS: StageColorOption[] = [
  { value: "bg-gray-100 text-gray-800", label: "Gray", dot: "#6b7280" },
  { value: "bg-blue-100 text-blue-800", label: "Blue", dot: "#5f7ee2" },
  { value: "bg-yellow-100 text-yellow-800", label: "Yellow", dot: "#d4a017" },
  { value: "bg-green-100 text-green-800", label: "Green", dot: "#4cab74" },
  { value: "bg-red-100 text-red-800", label: "Red", dot: "#d96a6a" },
  { value: "bg-purple-100 text-purple-800", label: "Purple", dot: "#9b6ac8" },
  { value: "bg-pink-100 text-pink-800", label: "Pink", dot: "#db5a8c" },
  { value: "bg-indigo-100 text-indigo-800", label: "Indigo", dot: "#4f46e5" },
  { value: "bg-orange-100 text-orange-800", label: "Orange", dot: "#f47a2a" },
  { value: "bg-teal-100 text-teal-800", label: "Teal", dot: "#1aa39a" },
];

const DOT_HEX_BY_BG: Record<string, string> = {
  "bg-gray-100": "#6b7280",
  "bg-gray-500": "#6b7280",
  "bg-blue-100": "#5f7ee2",
  "bg-blue-500": "#5f7ee2",
  "bg-yellow-100": "#d4a017",
  "bg-yellow-500": "#d4a017",
  "bg-green-100": "#4cab74",
  "bg-green-500": "#4cab74",
  "bg-red-100": "#d96a6a",
  "bg-red-500": "#d96a6a",
  "bg-purple-100": "#9b6ac8",
  "bg-purple-500": "#9b6ac8",
  "bg-pink-100": "#db5a8c",
  "bg-pink-500": "#db5a8c",
  "bg-indigo-100": "#4f46e5",
  "bg-indigo-500": "#4f46e5",
  "bg-orange-100": "#f47a2a",
  "bg-orange-500": "#f47a2a",
  "bg-teal-100": "#1aa39a",
  "bg-teal-500": "#1aa39a",
};

function statusDotHex(color: string) {
  const match = COLOR_OPTIONS.find((c) => c.value === color);
  if (match) return match.dot;
  const bg = (color || "").split(" ")[0];
  return DOT_HEX_BY_BG[bg] || "#6b7280";
}

function normalizeStatusColor(color: string) {
  if (COLOR_OPTIONS.some((c) => c.value === color)) return color;
  const hex = statusDotHex(color);
  return COLOR_OPTIONS.find((c) => c.dot === hex)?.value || COLOR_OPTIONS[0].value;
}

export default function WorkflowTemplatesPage() {
  const { t } = useTranslation(["projects", "common"]);
  const { profile } = useAuth();
  const { language } = useLanguage();
  const queryClient = useQueryClient();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedStatusId, setSelectedStatusId] = useState<string | null>(null);

  function invalidateWorkflowConsumers() {
    queryClient.invalidateQueries({ queryKey: ["workflow-templates"] });
    queryClient.invalidateQueries({ queryKey: ["workflow-statuses"] });
    queryClient.invalidateQueries({ queryKey: ["workflow-transitions"] });
    queryClient.invalidateQueries({ queryKey: ["project-workflow"] });
    queryClient.invalidateQueries({ queryKey: ["project-workflow-transitions"] });
    queryClient.invalidateQueries({ queryKey: ["logsubmit-workflow"] });
  }

  // Template create/edit modal state
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [editTemplateId, setEditTemplateId] = useState<string | null>(null);
  const [editTemplateTranslations, setEditTemplateTranslations] =
    useState<TranslationsMap | null>(null);
  const [templateName, setTemplateName] = useState("");
  const [templateNameTranslated, setTemplateNameTranslated] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [templateDescTranslated, setTemplateDescTranslated] = useState("");

  // Add new stage modal state
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [newStageName, setNewStageName] = useState("");
  const [newStageNameTranslated, setNewStageNameTranslated] = useState("");
  const [newStageCategory, setNewStageCategory] = useState("in_progress");
  const [newStageColor, setNewStageColor] = useState(COLOR_OPTIONS[8].value);
  const [newStageOrder, setNewStageOrder] = useState("");
  const [newStageInitial, setNewStageInitial] = useState(false);

  // Action loading states
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [savingNewStage, setSavingNewStage] = useState(false);
  const [savingSelectedStage, setSavingSelectedStage] = useState(false);
  const [savingChanges, setSavingChanges] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [deletingStatusId, setDeletingStatusId] = useState<string | null>(null);

  // Delete confirmations
  const [confirmDelTemplateId, setConfirmDelTemplateId] = useState<string | null>(
    null
  );
  const [confirmDelStatusId, setConfirmDelStatusId] = useState<string | null>(
    null
  );

  // Drag-and-drop reorder state
  const [localOrderIds, setLocalOrderIds] = useState<string[] | null>(null);
  const [draggingStatusId, setDraggingStatusId] = useState<string | null>(null);
  const [dragOverStatusId, setDragOverStatusId] = useState<string | null>(null);
  const dragFromHandleRef = useRef(false);
  const dragOrderRef = useRef<string[] | null>(null);
  const pathSvgRef = useRef<SVGSVGElement | null>(null);

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ["workflow-templates"],
    queryFn: async () => {
      const { data } = await supabase
        .from("workflow_templates")
        .select("*")
        .order("name");
      return (data || []) as Template[];
    },
  });

  const { data: statusesMap = {} } = useQuery({
    queryKey: ["workflow-statuses"],
    queryFn: async () => {
      const { data } = await supabase
        .from("workflow_statuses")
        .select("*")
        .order("sort_order");
      const map: Record<string, WorkflowStatus[]> = {};
      (data || []).forEach((s) => {
        const ws = s as WorkflowStatus;
        if (!map[ws.workflow_template_id]) map[ws.workflow_template_id] = [];
        map[ws.workflow_template_id].push(ws);
      });
      return map;
    },
  });

  const { data: transitionsMap = {} } = useQuery({
    queryKey: ["workflow-transitions"],
    queryFn: async () => {
      const { data } = await supabase.from("workflow_transitions").select("*");
      const map: Record<string, WorkflowTransition[]> = {};
      (data || []).forEach((tr) => {
        const wt = tr as WorkflowTransition;
        if (!map[wt.workflow_template_id]) map[wt.workflow_template_id] = [];
        map[wt.workflow_template_id].push(wt);
      });
      return map;
    },
  });

  // Auto-select first template on load (matching HTML workflowPage())
  useEffect(() => {
    if (!templates.length) {
      setExpandedId(null);
      return;
    }
    if (!expandedId || !templates.some((tpl) => tpl.id === expandedId)) {
      setExpandedId(templates[0].id);
    }
  }, [templates, expandedId]);

  const expandedStatuses = useMemo(
    () => (expandedId ? statusesMap[expandedId] || [] : []),
    [expandedId, statusesMap]
  );
  const expandedTransitions = useMemo(
    () => (expandedId ? transitionsMap[expandedId] || [] : []),
    [expandedId, transitionsMap]
  );

  const displayStatuses = useMemo(() => {
    if (!localOrderIds) return expandedStatuses;
    const byId = new Map(expandedStatuses.map((s) => [s.id, s]));
    const ordered: WorkflowStatus[] = [];
    localOrderIds.forEach((id) => {
      const status = byId.get(id);
      if (status) ordered.push(status);
    });
    expandedStatuses.forEach((s) => {
      if (!localOrderIds.includes(s.id)) ordered.push(s);
    });
    return ordered.map((s, i) => ({ ...s, sort_order: i }));
  }, [expandedStatuses, localOrderIds]);

  const localizedDisplayStatuses = useMemo(
    () =>
      displayStatuses.map((s) => ({
        ...s,
        name: getLocalizedText(s.name, s.translations, "name", language),
      })),
    [displayStatuses, language]
  );

  // Sync selected stage when switching templates or adding/removing stages
  useEffect(() => {
    setLocalOrderIds(null);
    setDraggingStatusId(null);
    setDragOverStatusId(null);
  }, [expandedId]);

  useEffect(() => {
    if (!displayStatuses.length) {
      setSelectedStatusId(null);
      return;
    }
    if (!selectedStatusId || !displayStatuses.some((s) => s.id === selectedStatusId)) {
      setSelectedStatusId(displayStatuses[0].id);
    }
  }, [displayStatuses, selectedStatusId]);

  useEffect(() => {
    if (!localOrderIds) return;
    const serverIds = expandedStatuses.map((s) => s.id);
    if (serverIds.join() === localOrderIds.join()) setLocalOrderIds(null);
  }, [expandedStatuses, localOrderIds]);

  const selectedTemplate = templates.find((tpl) => tpl.id === expandedId) || null;
  const selectedStatusIndex = displayStatuses.findIndex(
    (s) => s.id === selectedStatusId
  );
  const selectedStatus =
    selectedStatusIndex >= 0 ? displayStatuses[selectedStatusIndex] : null;

  function openNewTemplate() {
    setEditTemplateId(null);
    setEditTemplateTranslations(null);
    setTemplateName("");
    setTemplateNameTranslated("");
    setTemplateDesc("");
    setTemplateDescTranslated("");
    setTemplateDialogOpen(true);
  }

  function openEditTemplate(tpl: Template) {
    const existingTranslations = tpl.translations ?? null;
    setEditTemplateId(tpl.id);
    setEditTemplateTranslations(existingTranslations);
    setTemplateName(tpl.name);
    setTemplateNameTranslated(
      getFieldTranslation(existingTranslations, "name", language)
    );
    setTemplateDesc(tpl.description || "");
    setTemplateDescTranslated(
      getFieldTranslation(existingTranslations, "description", language)
    );
    setTemplateDialogOpen(true);
  }

  async function saveTemplate(e?: React.FormEvent) {
    e?.preventDefault();
    const nameValidation = validateLocalizedField(
      templateName,
      templateNameTranslated,
      language,
      {
        required: true,
        fieldLabel: t("projects:workflow.templateDialog.name"),
      }
    );
    if (!nameValidation.valid) {
      toast.error(
        nameValidation.error || t("projects:workflow.toasts.nameRequired")
      );
      return;
    }
    const descValidation = validateLocalizedField(
      templateDesc,
      templateDescTranslated,
      language,
      {
        required: false,
        fieldLabel: t("projects:workflow.templateDialog.description"),
      }
    );
    if (!descValidation.valid) {
      toast.error(descValidation.error);
      return;
    }

    setSavingTemplate(true);
    try {
      const translations = buildTranslationsPayload(
        editTemplateTranslations,
        language,
        {
          name: templateNameTranslated,
          description: templateDescTranslated,
        }
      );

      if (editTemplateId) {
        const { error } = await supabase
          .from("workflow_templates")
          .update({
            name: templateName.trim(),
            description: templateDesc.trim() || null,
            translations,
          } as any)
          .eq("id", editTemplateId);
        if (error) {
          toast.error(translateError(error));
          return;
        }
      } else {
        const { data: newT, error } = await supabase
          .from("workflow_templates")
          .insert({
            name: templateName.trim(),
            description: templateDesc.trim() || null,
            created_by: profile?.id,
            translations,
          } as any)
          .select("id")
          .single();
        if (error) {
          toast.error(translateError(error));
          return;
        }
        if (newT?.id) {
          await supabase.from("workflow_statuses").insert({
            workflow_template_id: newT.id,
            name: "Backlog",
            category: "todo",
            color: "bg-gray-100 text-gray-800",
            sort_order: 0,
            is_initial: true,
          });
          setExpandedId(newT.id);
        }
      }

      invalidateWorkflowConsumers();
      setTemplateDialogOpen(false);
      toast.success(
        editTemplateId
          ? t("projects:workflow.toasts.templateUpdated")
          : t("projects:workflow.toasts.templateCreated")
      );
    } finally {
      setSavingTemplate(false);
    }
  }

  async function deleteTemplate(id: string) {
    const { error } = await supabase
      .from("workflow_templates")
      .delete()
      .eq("id", id);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    invalidateWorkflowConsumers();
    toast.success(t("projects:workflow.toasts.templateDeleted"));
  }

  function openNewStageModal() {
    setNewStageName("");
    setNewStageNameTranslated("");
    setNewStageCategory(displayStatuses.length === 0 ? "todo" : "in_progress");
    setNewStageColor(
      displayStatuses.length === 0
        ? COLOR_OPTIONS[0].value
        : COLOR_OPTIONS[8].value
    );
    setNewStageOrder(String(displayStatuses.length + 1));
    setNewStageInitial(displayStatuses.length === 0);
    setStatusDialogOpen(true);
  }

  async function persistStatusOrder(ids: string[]) {
    if (!expandedId || !ids.length) return;
    const maxOrder = expandedStatuses.reduce(
      (max, s) => Math.max(max, s.sort_order),
      0
    );
    const parkBase = maxOrder + ids.length + 100;
    for (let i = 0; i < ids.length; i++) {
      const { error } = await supabase
        .from("workflow_statuses")
        .update({ sort_order: parkBase + i })
        .eq("id", ids[i]);
      if (error) {
        toast.error(translateError(error));
        invalidateWorkflowConsumers();
        return;
      }
    }
    for (let i = 0; i < ids.length; i++) {
      const { error } = await supabase
        .from("workflow_statuses")
        .update({ sort_order: i })
        .eq("id", ids[i]);
      if (error) {
        toast.error(translateError(error));
        invalidateWorkflowConsumers();
        return;
      }
    }
    invalidateWorkflowConsumers();
  }

  async function createStage(e: React.FormEvent) {
    e.preventDefault();
    if (!expandedId) return;
    const nameValidation = validateLocalizedField(
      newStageName,
      newStageNameTranslated,
      language,
      {
        required: true,
        fieldLabel: t("projects:workflow.statusDialog.name"),
      }
    );
    if (!nameValidation.valid) {
      toast.error(
        nameValidation.error || t("projects:workflow.toasts.nameRequired")
      );
      return;
    }
    const parsed = parseInt(newStageOrder, 10);
    if (Number.isNaN(parsed)) {
      toast.error(t("projects:workflow.toasts.orderNumber"));
      return;
    }

    setSavingNewStage(true);
    try {
      const translations = buildTranslationsPayload(null, language, {
        name: newStageNameTranslated,
      });
      const n = displayStatuses.length;
      const position = Math.min(n + 1, Math.max(1, parsed));
      const maxOrder = expandedStatuses.reduce(
        (max, s) => Math.max(max, s.sort_order),
        0
      );

      const { data: created, error: insertError } = await supabase
        .from("workflow_statuses")
        .insert({
          workflow_template_id: expandedId,
          name: newStageName.trim(),
          category: newStageCategory,
          color: newStageColor,
          sort_order: maxOrder + 100,
          is_initial: newStageInitial,
          retired: false,
          translations,
        } as any)
        .select("id")
        .single();

      if (insertError || !created?.id) {
        toast.error(translateError(insertError));
        return;
      }

      const ids = displayStatuses.map((s) => s.id);
      ids.splice(position - 1, 0, created.id);
      await persistStatusOrder(ids);

      // Auto-seed sequential transitions for the newly added stage
      const newTransitions: Array<{
        workflow_template_id: string;
        from_status_id: string;
        to_status_id: string;
        allowed_role_ids: null;
      }> = [];
      const prevId = position - 2 >= 0 ? ids[position - 2] : null;
      const nextId = position < ids.length ? ids[position] : null;
      if (
        prevId &&
        !expandedTransitions.some(
          (tr) => tr.from_status_id === prevId && tr.to_status_id === created.id
        )
      ) {
        newTransitions.push({
          workflow_template_id: expandedId,
          from_status_id: prevId,
          to_status_id: created.id,
          allowed_role_ids: null,
        });
      }
      if (
        nextId &&
        !expandedTransitions.some(
          (tr) => tr.from_status_id === created.id && tr.to_status_id === nextId
        )
      ) {
        newTransitions.push({
          workflow_template_id: expandedId,
          from_status_id: created.id,
          to_status_id: nextId,
          allowed_role_ids: null,
        });
      }
      if (newTransitions.length > 0) {
        await supabase.from("workflow_transitions").insert(newTransitions as any);
      }

      invalidateWorkflowConsumers();
      setSelectedStatusId(created.id);
      setStatusDialogOpen(false);
      toast.success(t("projects:workflow.toasts.statusCreated"));
    } finally {
      setSavingNewStage(false);
    }
  }

  async function saveSelectedStage(payload: {
    id: string;
    name: string;
    nameTranslated: string;
    category: string;
    color: string;
    orderPosition: number;
    isInitial: boolean;
    retired: boolean;
    existingTranslations: TranslationsMap | null;
  }) {
    if (!expandedId) return;
    const nameValidation = validateLocalizedField(
      payload.name,
      payload.nameTranslated,
      language,
      {
        required: true,
        fieldLabel: t("projects:workflow.statusDialog.name"),
      }
    );
    if (!nameValidation.valid) {
      toast.error(
        nameValidation.error || t("projects:workflow.toasts.nameRequired")
      );
      return;
    }

    setSavingSelectedStage(true);
    try {
      const translations = buildTranslationsPayload(
        payload.existingTranslations,
        language,
        { name: payload.nameTranslated }
      );

      const { error: updateError } = await supabase
        .from("workflow_statuses")
        .update({
          name: payload.name.trim(),
          category: payload.category,
          color: payload.color,
          is_initial: payload.isInitial,
          retired: payload.retired,
          translations,
        } as any)
        .eq("id", payload.id);

      if (updateError) {
        toast.error(translateError(updateError));
        return;
      }

      const ids = displayStatuses
        .map((s) => s.id)
        .filter((id) => id !== payload.id);
      ids.splice(payload.orderPosition - 1, 0, payload.id);
      const original = displayStatuses.map((s) => s.id);
      if (ids.join() !== original.join()) {
        await persistStatusOrder(ids);
      } else {
        invalidateWorkflowConsumers();
      }
      toast.success(t("projects:workflow.toasts.statusUpdated"));
    } finally {
      setSavingSelectedStage(false);
    }
  }

  async function deleteStatus(id: string) {
    setDeletingStatusId(id);
    const { data: deletedRows, error: deleteError } = await supabase
      .from("workflow_statuses")
      .delete()
      .eq("id", id)
      .select();

    if (deleteError) {
      toast.error(translateError(deleteError));
      setDeletingStatusId(null);
      return;
    }
    if (!deletedRows || deletedRows.length === 0) {
      toast.error(t("projects:workflow.toasts.statusDeleteNoPermission"));
      setDeletingStatusId(null);
      return;
    }

    if (expandedId) {
      const remaining = expandedStatuses
        .filter((s) => s.id !== id)
        .sort((a, b) => a.sort_order - b.sort_order);
      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].sort_order !== i) {
          const { error: renumberError } = await supabase
            .from("workflow_statuses")
            .update({ sort_order: i })
            .eq("id", remaining[i].id);
          if (renumberError) {
            toast.error(translateError(renumberError));
            break;
          }
        }
      }
    }

    invalidateWorkflowConsumers();
    setDeletingStatusId(null);
    toast.success(t("projects:workflow.toasts.statusDeleted"));
  }

  async function toggleTransition(fromId: string, toId: string) {
    if (!expandedId) return;
    const existing = expandedTransitions.find(
      (tr) => tr.from_status_id === fromId && tr.to_status_id === toId
    );
    if (existing) {
      const { error } = await supabase
        .from("workflow_transitions")
        .delete()
        .eq("id", existing.id);
      if (error) {
        toast.error(translateError(error));
        return;
      }
    } else {
      const { error } = await supabase.from("workflow_transitions").insert({
        workflow_template_id: expandedId,
        from_status_id: fromId,
        to_status_id: toId,
        allowed_role_ids: null,
      } as any);
      if (error) {
        toast.error(translateError(error));
        return;
      }
    }
    invalidateWorkflowConsumers();
  }

  async function seedSequentialTransitions() {
    if (!expandedId || displayStatuses.length < 2) return;
    const active = displayStatuses.filter((s) => !s.retired);
    const toInsert: Array<{
      workflow_template_id: string;
      from_status_id: string;
      to_status_id: string;
      allowed_role_ids: null;
    }> = [];
    for (let i = 0; i < active.length - 1; i++) {
      const fromId = active[i].id;
      const toId = active[i + 1].id;
      const exists = expandedTransitions.some(
        (tr) => tr.from_status_id === fromId && tr.to_status_id === toId
      );
      if (!exists) {
        toInsert.push({
          workflow_template_id: expandedId,
          from_status_id: fromId,
          to_status_id: toId,
          allowed_role_ids: null,
        });
      }
    }
    if (toInsert.length === 0) return;
    const { error } = await supabase
      .from("workflow_transitions")
      .insert(toInsert as any);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    invalidateWorkflowConsumers();
    toast.success("Sequential transitions connected");
  }

  function validateWorkflow() {
    if (!selectedTemplate) return;
    const active = displayStatuses.filter((s) => !s.retired);
    const lowerNames = active.map((s) => s.name.trim().toLowerCase());
    if (new Set(lowerNames).size !== lowerNames.length) {
      toast.error("Duplicate stage names found. Use unique names for each stage.");
      return;
    }
    if (active.length === 0) {
      toast.error("Workflow must have at least one active stage.");
      return;
    }
    if (!active.some((s) => s.is_initial)) {
      toast.warning("No initial entry stage is set. Mark one stage as initial.");
      return;
    }
    if (!active.some((s) => s.category === "done")) {
      toast.warning("No completion ('Done') stage is configured.");
      return;
    }
    if (active.length > 1 && expandedTransitions.length === 0) {
      toast.warning("No transitions configured yet. Use 'Auto-connect stages' or the Transition Rules matrix.");
      return;
    }
    toast.success(
      `Workflow validated · ${active.length} stages, ${expandedTransitions.length} transitions ready.`
    );
  }

  function currentStatusIds() {
    return displayStatuses.map((s) => s.id);
  }

  function moveStatusId(
    ids: string[],
    fromId: string,
    toId: string,
    after: boolean
  ) {
    if (fromId === toId) return ids;
    const next = ids.filter((id) => id !== fromId);
    const toIndex = next.indexOf(toId);
    if (toIndex === -1) return ids;
    next.splice(after ? toIndex + 1 : toIndex, 0, fromId);
    return next;
  }

  async function downloadWorkflowPdf() {
    if (!selectedTemplate || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportWorkflowPdf({
        name: getLocalizedText(
          selectedTemplate.name,
          selectedTemplate.translations,
          "name",
          language
        ),
        description: selectedTemplate.description
          ? getLocalizedText(
              selectedTemplate.description,
              selectedTemplate.translations,
              "description",
              language
            )
          : null,
        statuses: localizedDisplayStatuses,
        transitions: expandedTransitions,
        svg: pathSvgRef.current,
      });
    } catch (err) {
      toast.error(
        err instanceof Error
          ? translateError(err)
          : t("projects:workflow.toasts.pdfFailed")
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function saveChanges() {
    if (!selectedTemplate || savingChanges) return;
    setSavingChanges(true);
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["workflow-templates"] }),
        queryClient.refetchQueries({ queryKey: ["workflow-statuses"] }),
        queryClient.refetchQueries({ queryKey: ["workflow-transitions"] }),
      ]);
      toast.success("Workflow saved and synchronized");
    } catch (err) {
      toast.error(
        err instanceof Error
          ? translateError(err)
          : t("projects:workflow.toasts.saveChangesFailed")
      );
    } finally {
      setSavingChanges(false);
    }
  }

  const activeStageCount = displayStatuses.filter((s) => !s.retired).length;
  const missingTransitions =
    activeStageCount > 1 && expandedTransitions.length === 0;

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML workflowPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Workflow Builder</h1>
          <p>Design and manage reusable workflow templates.</p>
        </div>

        <div className="zr-head-actions">
          <button type="button" className="zr-btn" onClick={openNewTemplate}>
            <Plus className="h-3.5 w-3.5" />
            New workflow
          </button>

          {selectedTemplate && (
            <button
              type="button"
              className="zr-btn"
              disabled={exportingPdf}
              onClick={downloadWorkflowPdf}
              title={t("projects:workflow.downloadPdf")}
            >
              {exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Export PDF
            </button>
          )}

          {selectedTemplate && (
            <button
              type="button"
              className="zr-btn primary"
              disabled={savingChanges}
              onClick={saveChanges}
            >
              {savingChanges ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {savingChanges ? "Saving..." : "Save workflow"}
            </button>
          )}
        </div>
      </div>

      {/* 2. Two-Column Builder Workspace */}
      {isLoading ? (
        <div className="zr-workflow-layout">
          <Skeleton className="h-[360px] rounded-xl" />
          <div className="space-y-4">
            <Skeleton className="h-[460px] rounded-xl" />
            <Skeleton className="h-[240px] rounded-xl" />
          </div>
        </div>
      ) : (
        <div className="zr-workflow-layout">
          {/* Left Sidebar — Templates List */}
          <section className="zr-card p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-[14px] font-semibold text-[#222225]">
                Templates
              </h3>
              <button
                type="button"
                className="zr-icon-btn"
                title="New workflow"
                aria-label="New workflow"
                onClick={openNewTemplate}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {templates.length > 0 ? (
              <div>
                {templates.map((tpl) => {
                  const isActive = tpl.id === expandedId;
                  const stageCount = (statusesMap[tpl.id] || []).length;
                  const title = getLocalizedText(
                    tpl.name,
                    tpl.translations,
                    "name",
                    language
                  );
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`zr-wf-template ${isActive ? "active" : ""}`}
                      onClick={() => setExpandedId(tpl.id)}
                    >
                      <span
                        className={`zr-stat-icon ${isActive ? "orange" : ""}`}
                        style={{ width: 32, height: 32, flexShrink: 0 }}
                      >
                        <GitBranch className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h4 className="truncate" title={title}>
                          {title}
                        </h4>
                        <small>
                          {formatNumber(stageCount)}{" "}
                          {stageCount === 1 ? "stage" : "stages"}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-6 text-center text-[12px] text-[#737579]">
                No workflow templates yet.
              </div>
            )}

            <div className="zr-wf-notice mt-3">
              <Info />
              <span>
                Select a stage on the canvas to edit its properties.
              </span>
            </div>
          </section>

          {/* Right Workspace Stack */}
          {selectedTemplate ? (
            <div className="space-y-4 min-w-0">
              {/* Canvas Card */}
              <section className="zr-card overflow-hidden">
                <div className="zr-card-head flex-wrap">
                  <div className="min-w-0">
                    <h2 className="truncate">
                      {getLocalizedText(
                        selectedTemplate.name,
                        selectedTemplate.translations,
                        "name",
                        language
                      )}
                    </h2>
                    <p className="truncate">
                      {selectedTemplate.description
                        ? getLocalizedText(
                            selectedTemplate.description,
                            selectedTemplate.translations,
                            "description",
                            language
                          )
                        : `${formatNumber(displayStatuses.length)} stages · Updated ${formatDate(selectedTemplate.created_at)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`zr-pill ${
                        missingTransitions ? "amber" : "green"
                      }`}
                    >
                      <span className="zr-pill-dot" />
                      {missingTransitions ? "No transitions" : "Active"}
                    </span>

                    <button
                      type="button"
                      className="zr-btn sm"
                      onClick={openNewStageModal}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add stage
                    </button>

                    <button
                      type="button"
                      className="zr-btn sm"
                      onClick={validateWorkflow}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Validate
                    </button>

                    <button
                      type="button"
                      className="zr-icon-btn"
                      title="Rename workflow"
                      aria-label="Rename workflow"
                      onClick={() => openEditTemplate(selectedTemplate)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      className="zr-icon-btn"
                      title="Delete workflow"
                      aria-label="Delete workflow"
                      onClick={() => setConfirmDelTemplateId(selectedTemplate.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#c93b3b]" />
                    </button>
                  </div>
                </div>

                {missingTransitions && (
                  <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#f2d7b6] bg-[#fff8ee] px-3.5 py-2.5 text-[12px] text-[#8a5216]">
                    <span>
                      This workflow has no transitions configured yet. Connect
                      stages so tasks can move through the workflow.
                    </span>
                    <button
                      type="button"
                      className="zr-btn sm"
                      onClick={seedSequentialTransitions}
                    >
                      Auto-connect stages
                    </button>
                  </div>
                )}

                <div className="h-px bg-[#eeece9]" />

                <ZrWorkflowCanvas
                  statuses={localizedDisplayStatuses}
                  transitions={expandedTransitions}
                  selectedStatusId={selectedStatusId}
                  onSelectStatus={setSelectedStatusId}
                />
              </section>

              {/* Stage Configuration Card — Exact HTML Stage configuration */}
              <ZrStageConfigCard
                status={selectedStatus}
                statusIndex={selectedStatusIndex}
                totalStatuses={displayStatuses.length}
                language={language}
                colorOptions={COLOR_OPTIONS}
                normalizeColor={normalizeStatusColor}
                statusDotHex={statusDotHex}
                saving={savingSelectedStage}
                deleting={deletingStatusId === selectedStatus?.id}
                onSave={saveSelectedStage}
                onRequestDelete={(id) => setConfirmDelStatusId(id)}
              />

              {/* Reorderable Stages List (Collapsible) */}
              <section className="zr-card overflow-hidden">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
                    <div>
                      <h2 className="text-[14px] font-semibold text-[#222225]">
                        Stage order &amp; directory
                      </h2>
                      <p className="text-[11.5px] text-[#737579] mt-0.5">
                        Drag rows to reorder stages or click any stage to edit it
                        above.
                      </p>
                    </div>
                    <ChevronDown className="h-4 w-4 text-[#8c8e94] transition-transform duration-150 group-open:rotate-180" />
                  </summary>

                  <div className="border-t border-[#eeece9] px-5 py-4">
                    <div className="border border-[#ebe7e4] rounded-xl overflow-hidden bg-white">
                      <div className="grid grid-cols-[30px_1fr_115px_75px_55px_70px] gap-3 px-3.5 py-2.5 bg-[#faf9f8] border-b border-[#ebe7e4] text-[10.5px] font-semibold text-[#7b7d84] uppercase tracking-wider items-center">
                        <div />
                        <div>Stage</div>
                        <div>Type</div>
                        <div>Initial</div>
                        <div>Order</div>
                        <div className="text-right">Action</div>
                      </div>
                      <div className="divide-y divide-[#f2f0ee]">
                        {displayStatuses.map((s, index) => {
                          const isSelected = s.id === selectedStatusId;
                          return (
                            <div
                              key={s.id}
                              draggable
                              onClick={() => setSelectedStatusId(s.id)}
                              onDragStart={(e) => {
                                if (!dragFromHandleRef.current) {
                                  e.preventDefault();
                                  return;
                                }
                                setDraggingStatusId(s.id);
                                const ids = currentStatusIds();
                                dragOrderRef.current = ids;
                                setLocalOrderIds(ids);
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", s.id);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                if (
                                  !draggingStatusId ||
                                  draggingStatusId === s.id
                                )
                                  return;
                                setDragOverStatusId(s.id);
                                const rect = (
                                  e.currentTarget as HTMLElement
                                ).getBoundingClientRect();
                                const after =
                                  e.clientY > rect.top + rect.height / 2;
                                const next = moveStatusId(
                                  currentStatusIds(),
                                  draggingStatusId,
                                  s.id,
                                  after
                                );
                                dragOrderRef.current = next;
                                setLocalOrderIds(next);
                              }}
                              onDragLeave={() => {
                                if (dragOverStatusId === s.id)
                                  setDragOverStatusId(null);
                              }}
                              onDragEnd={async () => {
                                dragFromHandleRef.current = false;
                                setDraggingStatusId(null);
                                setDragOverStatusId(null);
                                const next = dragOrderRef.current;
                                const original = expandedStatuses.map(
                                  (st) => st.id
                                );
                                if (next && next.join() !== original.join()) {
                                  await persistStatusOrder(next);
                                }
                              }}
                              className={`grid grid-cols-[30px_1fr_115px_75px_55px_70px] gap-3 px-3.5 py-2.5 items-center cursor-pointer transition-colors ${
                                draggingStatusId === s.id
                                  ? "opacity-45 bg-[#fff8f3]"
                                  : dragOverStatusId === s.id
                                    ? "shadow-[inset_0_2px_0_#ec581f]"
                                    : isSelected
                                      ? "bg-[#fff8f4]"
                                      : "hover:bg-[#faf9f8]"
                              }`}
                            >
                              <div
                                title="Drag to reorder"
                                className="text-[#9a9ca2] cursor-grab active:cursor-grabbing flex justify-center"
                                onMouseDown={() => {
                                  dragFromHandleRef.current = true;
                                }}
                                onMouseUp={() => {
                                  dragFromHandleRef.current = false;
                                }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <GripVertical className="h-4 w-4" />
                              </div>

                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: statusDotHex(s.color) }}
                                />
                                <span
                                  className={`text-[12.5px] font-semibold text-[#222225] truncate ${
                                    s.retired ? "line-through opacity-55" : ""
                                  }`}
                                >
                                  {getLocalizedText(
                                    s.name,
                                    s.translations,
                                    "name",
                                    language
                                  )}
                                </span>
                              </div>

                              <div>
                                <span
                                  className={`zr-pill ${
                                    s.category === "done"
                                      ? "green"
                                      : s.category === "in_progress"
                                        ? "blue"
                                        : ""
                                  }`}
                                >
                                  {t(`common:statuses.${s.category}`, {
                                    defaultValue: s.category.replace("_", " "),
                                  })}
                                </span>
                              </div>

                              <div>
                                {s.is_initial ? (
                                  <span className="zr-pill green">Yes</span>
                                ) : (
                                  <span className="text-[11.5px] text-[#9a9ca2]">
                                    No
                                  </span>
                                )}
                              </div>

                              <div className="text-[12px] text-[#6d7076] tabular-nums">
                                {formatNumber(index + 1)}
                              </div>

                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  className="zr-icon-btn"
                                  title="Delete stage"
                                  aria-label="Delete stage"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDelStatusId(s.id);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-[#c93b3b]" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </details>
              </section>

              {/* Transition Rules Matrix (Collapsible) */}
              <section className="zr-card overflow-hidden">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
                    <div>
                      <h2 className="text-[14px] font-semibold text-[#222225]">
                        Transition rules
                      </h2>
                      <p className="text-[11.5px] text-[#737579] mt-0.5">
                        Control allowed transitions between stages. Changes update
                        the canvas arrows immediately.
                      </p>
                    </div>
                    <ChevronDown className="h-4 w-4 text-[#8c8e94] transition-transform duration-150 group-open:rotate-180" />
                  </summary>

                  <div className="border-t border-[#eeece9] bg-[#faf9f8] p-4">
                    <div className="overflow-auto rounded-xl border border-[#ebe7e4] bg-white">
                      <table className="w-full min-w-[680px] border-separate border-spacing-0 text-center text-[11.5px]">
                        <thead>
                          <tr>
                            <th className="sticky start-0 top-0 z-[3] min-w-[160px] border-b border-e border-[#ebe7e4] bg-[#faf9f8] px-3 py-2.5 text-start font-semibold text-[#697180]">
                              From \ To
                            </th>
                            {displayStatuses.map((s, i) => (
                              <th
                                key={s.id}
                                className={`sticky top-0 z-[2] min-w-24 border-b border-[#ebe7e4] bg-[#faf9f8] px-3 py-2.5 font-semibold text-[#697180] ${
                                  i === displayStatuses.length - 1
                                    ? "border-e-0"
                                    : "border-e"
                                }`}
                              >
                                {getLocalizedText(
                                  s.name,
                                  s.translations,
                                  "name",
                                  language
                                )}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {displayStatuses.map((from) => (
                            <tr key={from.id}>
                              <td className="sticky start-0 z-[1] min-w-[160px] border-b border-e border-[#ebe7e4] bg-white px-3 py-2.5 text-start font-semibold text-[#222225]">
                                {getLocalizedText(
                                  from.name,
                                  from.translations,
                                  "name",
                                  language
                                )}
                              </td>
                              {displayStatuses.map((to, i) => {
                                const isSame = from.id === to.id;
                                const hasTransition = expandedTransitions.some(
                                  (tr) =>
                                    tr.from_status_id === from.id &&
                                    tr.to_status_id === to.id
                                );
                                return (
                                  <td
                                    key={to.id}
                                    className={`min-w-24 border-b border-[#ebe7e4] px-3 py-2.5 ${
                                      i === displayStatuses.length - 1
                                        ? "border-e-0"
                                        : "border-e"
                                    } ${
                                      isSame
                                        ? "bg-[#faf9f8] text-[#c2c8d0]"
                                        : "bg-white"
                                    }`}
                                  >
                                    {isSame ? (
                                      "—"
                                    ) : (
                                      <input
                                        type="checkbox"
                                        checked={hasTransition}
                                        onChange={() =>
                                          toggleTransition(from.id, to.id)
                                        }
                                        className="m-0 inline-grid size-[17px] cursor-pointer appearance-none place-content-center rounded-[4px] border-[1.5px] border-[#c4c6cc] bg-white checked:border-[#ec581f] checked:bg-[#ec581f] checked:after:text-[11px] checked:after:font-extrabold checked:after:leading-none checked:after:text-white checked:after:content-['✓'] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ec581f]/30"
                                      />
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              </section>
            </div>
          ) : (
            <section className="zr-card py-16 px-6 text-center flex flex-col items-center justify-center">
              <span
                className="zr-stat-icon orange mb-3"
                style={{ width: 44, height: 44 }}
              >
                <GitBranch className="h-5 w-5" />
              </span>
              <h3 className="text-[14px] font-semibold text-[#222225]">
                No workflow template selected
              </h3>
              <p className="text-[12px] text-[#737579] mt-1 max-w-sm">
                Create your first reusable workflow template to design stages and
                transition rules.
              </p>
              <button
                type="button"
                className="zr-btn primary mt-4"
                onClick={openNewTemplate}
              >
                <Plus className="h-3.5 w-3.5" />
                New workflow
              </button>
            </section>
          )}
        </div>
      )}

      {/* Offscreen SVG kept mounted for Export PDF fidelity */}
      {selectedTemplate && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            left: -14000,
            top: 0,
            width: 1200,
            pointerEvents: "none",
            opacity: 0,
          }}
        >
          <WorkflowPathPreview
            statuses={localizedDisplayStatuses}
            transitions={expandedTransitions}
            svgRef={pathSvgRef}
          />
        </div>
      )}

      {/* New / Edit Workflow Modal */}
      <Dialog
        open={templateDialogOpen}
        onOpenChange={(open) => {
          if (!savingTemplate) setTemplateDialogOpen(open);
        }}
      >
        <DialogContent
          overlayClassName="zr-dialog-overlay"
          className="zr-page max-w-[480px] w-[92vw] p-0 overflow-hidden bg-white border border-[#ebe7e4]"
        >
          <DialogHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
            <DialogTitle className="text-[16px] font-semibold text-[#222225]">
              {editTemplateId ? "Edit workflow" : "New workflow"}
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#737579]">
              {editTemplateId
                ? "Update the template name and description."
                : "Create a reusable workflow template for projects."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={saveTemplate}>
            <div className="px-6 py-5 space-y-4">
              <div className="zr-field">
                <label>
                  Workflow name <span className="text-[#ec581f]">*</span>
                </label>
                <LocalizedInput
                  value={templateName}
                  onChange={setTemplateName}
                  translatedValue={templateNameTranslated}
                  onTranslatedChange={setTemplateNameTranslated}
                  placeholder="e.g. Standard delivery"
                />
              </div>

              <div className="zr-field">
                <label>Description</label>
                <LocalizedTextarea
                  value={templateDesc}
                  onChange={setTemplateDesc}
                  translatedValue={templateDescTranslated}
                  onTranslatedChange={setTemplateDescTranslated}
                  placeholder="Briefly describe where this workflow is used"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[#f0ece9] flex justify-end gap-2 bg-[#fbfaf8]">
              <button
                type="button"
                className="zr-btn"
                disabled={savingTemplate}
                onClick={() => setTemplateDialogOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="zr-btn primary"
                disabled={savingTemplate}
              >
                {savingTemplate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {editTemplateId ? "Save workflow" : "Create workflow"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Stage Modal */}
      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          if (!savingNewStage) setStatusDialogOpen(open);
        }}
      >
        <DialogContent
          overlayClassName="zr-dialog-overlay"
          className="zr-page max-w-[480px] w-[92vw] p-0 overflow-hidden bg-white border border-[#ebe7e4]"
        >
          <DialogHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
            <DialogTitle className="text-[16px] font-semibold text-[#222225]">
              Add workflow stage
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#737579]">
              Add a new stage and automatically link sequential transitions.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={createStage}>
            <div className="px-6 py-5 space-y-4">
              <div className="zr-field">
                <label>
                  Stage name <span className="text-[#ec581f]">*</span>
                </label>
                <LocalizedInput
                  value={newStageName}
                  onChange={setNewStageName}
                  translatedValue={newStageNameTranslated}
                  onTranslatedChange={setNewStageNameTranslated}
                  placeholder="e.g. QA / Review"
                />
              </div>

              <div className="zr-form-grid">
                <div className="zr-field">
                  <label htmlFor="zr-new-stage-type">Stage type</label>
                  <select
                    id="zr-new-stage-type"
                    className="zr-select w-full"
                    value={newStageCategory}
                    onChange={(e) => setNewStageCategory(e.target.value)}
                  >
                    <option value="todo">Entry / To Do</option>
                    <option value="in_progress">Active / In Progress</option>
                    <option value="done">Completed / Done</option>
                  </select>
                </div>

                <div className="zr-field">
                  <label htmlFor="zr-new-stage-color">Color tag</label>
                  <select
                    id="zr-new-stage-color"
                    className="zr-select w-full"
                    value={newStageColor}
                    onChange={(e) => setNewStageColor(e.target.value)}
                  >
                    {COLOR_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="zr-field">
                <label htmlFor="zr-new-stage-order">Position</label>
                <input
                  id="zr-new-stage-order"
                  type="number"
                  min={1}
                  max={displayStatuses.length + 1}
                  className="zr-input w-full"
                  value={newStageOrder}
                  onChange={(e) => setNewStageOrder(e.target.value)}
                />
              </div>

              <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#f0eeec]">
                <div>
                  <div className="text-[12.5px] font-semibold text-[#222225]">
                    Set as initial stage
                  </div>
                  <div className="text-[11.5px] text-[#737579]">
                    New tasks start in this stage by default.
                  </div>
                </div>
                <Switch
                  checked={newStageInitial}
                  onCheckedChange={setNewStageInitial}
                />
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[#f0ece9] flex justify-end gap-2 bg-[#fbfaf8]">
              <button
                type="button"
                className="zr-btn"
                disabled={savingNewStage}
                onClick={() => setStatusDialogOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="zr-btn primary"
                disabled={savingNewStage}
              >
                {savingNewStage ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Add stage
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Template Confirmation */}
      <AlertDialog
        open={!!confirmDelTemplateId}
        onOpenChange={(open) => !open && setConfirmDelTemplateId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("projects:workflow.deleteTemplateDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("projects:workflow.deleteTemplateDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelTemplateId) deleteTemplate(confirmDelTemplateId);
                setConfirmDelTemplateId(null);
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Stage Confirmation */}
      <AlertDialog
        open={!!confirmDelStatusId}
        onOpenChange={(open) => !open && setConfirmDelStatusId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("projects:workflow.deleteStatusDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("projects:workflow.deleteStatusDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelStatusId) deleteStatus(confirmDelStatusId);
                setConfirmDelStatusId(null);
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
