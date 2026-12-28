import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toSlug, hasRichContent, stripHtml } from "@/lib/utils";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLanguageMeta,
  getLocalizedText,
  validateLocalizedField,
  type TranslationsMap,
} from "@/lib/localizedContent";
import { LocalizedInput } from "@/components/ui/localized-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/empty-state";
import { Plus, Search, FolderKanban, Pencil, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { toast } from "sonner";
import { getDoneStatusIds, isClientRole, isProjectVisibleToClientPortal } from "@/lib/workflow";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { formatDate, formatNumber, formatPercent } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { EmployeeProjectsTableView } from "@/components/employee/projects/EmployeeProjectsTableView";
import { ProjectsView } from "@/components/admin/ProjectViews";
import { tx, useAdminUi } from "@/components/admin/kit";

export default function ProjectsPage() {
  const { t } = useTranslation(["projects", "common"]);
  const { language } = useLanguage();
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isAdmin = profile?.role === "admin" || profile?.role === "project_manager";
  const adminUi = useAdminUi();
  const isClient = isClientRole(profile);
  const isEmployeePortal = !isAdmin && !isClient && profile?.role === "employee";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editProjectId, setEditProjectId] = useState<string | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationsMap | null>(null);
  const [editNameLoc, setEditNameLoc] = useState("");
  const [editDescriptionLoc, setEditDescriptionLoc] = useState("");
  const [editForm, setEditForm] = useState({ name: "", description: "", client_id: "", start_date: "", end_date: "", document_link: "", workflow_template_id: "", status: "" });
  const activeMeta = getLanguageMeta(language);

  const { data: projects, isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("*, clients(name, translations)").order("name", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const { data: clients } = useQuery({
    queryKey: ["clients-list"],
    queryFn: async () => {
      const { data } = await supabase.from("clients").select("id, name, translations").eq("status", "active").order("name");
      return data || [];
    },
    enabled: isAdmin,
  });

  const { data: templates } = useQuery({
    queryKey: ["workflow-templates-list"],
    queryFn: async () => {
      const { data } = await supabase.from("workflow_templates").select("id, name, translations").order("name");
      return data || [];
    },
    enabled: isAdmin,
  });
  const { data: myMemberships } = useQuery({
    queryKey: ["my-project-memberships", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("project_members").select("project_id, project_role_id, project_roles(name)").eq("user_id", user!.id).is("removed_at", null);
      return data || [];
    },
    enabled: !isAdmin && !!user?.id,
  });

  const clientProjectIds = useMemo(() => {
    if (isAdmin || !projects) return [] as string[];
    let list = projects;
    if (myMemberships) {
      const myProjectIds = new Set(myMemberships.map((m) => m.project_id));
      const userClientId = (profile as any)?.client_id;
      list = list.filter((p) => myProjectIds.has(p.id) || (userClientId && p.client_id === userClientId) || p.client_visible === true);
    }
    if (profile?.role !== "admin") {
      list = list.filter(isProjectVisibleToClientPortal); // archived = admin only
    }
    return list.map((p) => p.id);
  }, [isAdmin, isClient, projects, myMemberships, profile]);

  const { data: clientTaskProgress } = useQuery({
    queryKey: ["client-project-task-progress", clientProjectIds.join(",")],
    queryFn: async () => {
      if (clientProjectIds.length === 0) return {} as Record<string, number>;
      const [{ data: tasks }, { data: statuses }] = await Promise.all([
        supabase
          .from("tasks")
          .select("id, project_id, status_id, completed_at")
          .in("project_id", clientProjectIds),
        supabase.from("workflow_statuses").select("id, category"),
      ]);
      const doneIds = getDoneStatusIds((statuses || []) as any);
      const byProject: Record<string, { total: number; done: number }> = {};
      for (const id of clientProjectIds) {
        byProject[id] = { total: 0, done: 0 };
      }
      (tasks || []).forEach((t: any) => {
        if (!t.project_id || !byProject[t.project_id]) return;
        byProject[t.project_id].total += 1;
        if ((t.status_id && doneIds.has(t.status_id)) || t.completed_at) {
          byProject[t.project_id].done += 1;
        }
      });
      const progress: Record<string, number> = {};
      Object.entries(byProject).forEach(([id, { total, done }]) => {
        progress[id] = total === 0 ? 0 : Math.round((done / total) * 100);
      });
      return progress;
    },
    enabled: !isAdmin && clientProjectIds.length > 0,
  });

  // For employee portal table view: get team sizes for assigned projects
  const { data: employeeMemberCounts = {} } = useQuery({
    queryKey: ["employee-project-member-counts", clientProjectIds.join(",")],
    queryFn: async () => {
      if (clientProjectIds.length === 0) return {} as Record<string, number>;
      const { data: members } = await supabase
        .from("project_members")
        .select("project_id")
        .in("project_id", clientProjectIds)
        .is("removed_at", null);
      const counts: Record<string, number> = {};
      (members || []).forEach((m: any) => {
        if (m.project_id) counts[m.project_id] = (counts[m.project_id] || 0) + 1;
      });
      return counts;
    },
    enabled: isEmployeePortal && clientProjectIds.length > 0,
  });

  // For admin: get team sizes & hours
  const { data: projectStats } = useQuery({
    queryKey: ["project-stats"],
    queryFn: async () => {
      const [{ data: members }, { data: logs }] = await Promise.all([
        supabase.from("project_members").select("project_id").is("removed_at", null),
        supabase.from("daily_logs").select("project_id, hours").in("status", ["submitted", "approved"]),
      ]);
      const teamSize: Record<string, number> = {};
      const totalHours: Record<string, number> = {};
      members?.forEach((m) => { if (m.project_id) teamSize[m.project_id] = (teamSize[m.project_id] || 0) + 1; });
      logs?.forEach((l) => { if (l.project_id) totalHours[l.project_id] = (totalHours[l.project_id] || 0) + Number(l.hours); });
      return { teamSize, totalHours };
    },
    enabled: isAdmin,
  });

  const filtered = useMemo(() => {
    if (!projects) return [];
    let list = projects;
    if (!isAdmin && myMemberships) {
      const myProjectIds = new Set(myMemberships.map((m) => m.project_id));
      const userClientId = (profile as any)?.client_id;
      list = list.filter((p) => myProjectIds.has(p.id) || (userClientId && p.client_id === userClientId) || p.client_visible === true);
    }
    if (profile?.role !== "admin") {
      list = list.filter(isProjectVisibleToClientPortal); // archived = admin only
    }
    if (isAdmin && statusFilter !== "all") list = list.filter((p) => p.status === statusFilter);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((p) => {
        const locName = getLocalizedText(p.name, (p as any).translations, "name", language);
        return p.name.toLowerCase().includes(q) || locName.toLowerCase().includes(q);
      });
    }
    return list;
  }, [projects, search, statusFilter, isAdmin, isClient, myMemberships, profile, language]);

  const getMemberRole = (projectId: string) => {
    const m = myMemberships?.find((m) => m.project_id === projectId);
    return (m?.project_roles as any)?.name || t("projects:list.member");
  };

  const tProjectStatus = (status: string) =>
    t(`common:statuses.${status}`, { defaultValue: status === "on_hold" ? "on hold" : status });

  const toggleArchive = async (id: string, currentStatus: string) => {
    const newStatus = currentStatus === "archived" ? "active" : "archived";
    const { error } = await supabase.from("projects").update({ status: newStatus }).eq("id", id);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    await supabase.from("audit_logs").insert({
      actor_id: profile?.id,
      action: newStatus === "archived" ? "project.archived" : "project.restored",
      target_entity: "projects",
      target_id: id,
    });
    toast.success(newStatus === "archived" ? t("projects:list.toasts.archived") : t("projects:list.toasts.restored"));
    queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const openEdit = (p: any) => {
    setEditProjectId(p.id);
    setEditTranslations(p.translations || null);
    setEditNameLoc(getFieldTranslation(p.translations, "name", language));
    setEditDescriptionLoc(getFieldTranslation(p.translations, "description", language));
    setEditForm({
      name: p.name || "",
      description: p.description || "",
      client_id: p.client_id || "",
      start_date: p.start_date || "",
      end_date: p.end_date || "",
      document_link: p.document_link || "",
      workflow_template_id: p.workflow_template_id || "",
      status: p.status || "active",
    });
  };

  const handleEditSave = async () => {
    if (!editProjectId) return;
    const nameCheck = validateLocalizedField(editForm.name, editNameLoc, language, {
      required: true,
      fieldLabel: t("projects:list.editDialog.name"),
    });
    if (!nameCheck.valid) {
      toast.error(nameCheck.error);
      return;
    }
    const descEn = hasRichContent(editForm.description) ? stripHtml(editForm.description) || "[media]" : "";
    const descLoc = hasRichContent(editDescriptionLoc) ? stripHtml(editDescriptionLoc) || "[media]" : "";
    const descCheck = validateLocalizedField(descEn, descLoc, language, {
      required: false,
      fieldLabel: t("projects:list.editDialog.description"),
    });
    if (!descCheck.valid) {
      toast.error(descCheck.error);
      return;
    }
    if (!editForm.client_id || !editForm.start_date || !editForm.workflow_template_id) {
      toast.error(t("projects:list.toasts.fillRequired"));
      return;
    }
    const translations = buildTranslationsPayload(editTranslations, language, {
      name: editNameLoc,
      description: hasRichContent(editDescriptionLoc) ? editDescriptionLoc : "",
    });
    const { error } = await supabase.from("projects").update({
      name: editForm.name.trim(),
      description: hasRichContent(editForm.description) ? editForm.description : null,
      client_id: editForm.client_id,
      start_date: editForm.start_date,
      end_date: editForm.end_date || null,
      document_link: editForm.document_link || null,
      workflow_template_id: editForm.workflow_template_id,
      status: editForm.status,
      translations,
    } as any).eq("id", editProjectId);
    if (error) { toast.error(translateError(error)); return; }
    await supabase.from("audit_logs").insert({ actor_id: profile?.id, action: "project.updated", target_entity: "projects", target_id: editProjectId });
    toast.success(t("projects:list.toasts.updated"));
    setEditProjectId(null);
    queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      // Pre-check for related data (FK constraints)
      const [{ data: relatedLogs }, { data: relatedMembers }, { data: relatedRoles }] = await Promise.all([
        supabase.from("daily_logs").select("id").eq("project_id", deleteId).limit(1),
        supabase.from("project_members").select("id").eq("project_id", deleteId).limit(1),
        supabase.from("project_roles").select("id").eq("project_id", deleteId).limit(1),
      ]);
      const reasons: string[] = [];
      if (relatedLogs && relatedLogs.length > 0) reasons.push(t("projects:list.toasts.reasonLogs"));
      if (relatedMembers && relatedMembers.length > 0) reasons.push(t("projects:list.toasts.reasonMembers"));
      if (relatedRoles && relatedRoles.length > 0) reasons.push(t("projects:list.toasts.reasonRoles"));
      if (reasons.length > 0) {
        toast.error(t("projects:list.toasts.cannotDeleteLinked", { reasons: reasons.join(", ") }));
        setDeleting(false);
        return;
      }

      const { error } = await supabase.from("projects").delete().eq("id", deleteId);
      if (error) throw error;

      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "project.deleted",
        target_entity: "projects",
        target_id: deleteId,
      });

      toast.success(t("projects:list.toasts.deletedPermanently"));
      setDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setDeleting(false);
    }
  };

  // Employee HTML table view
  if (isEmployeePortal) {
    return (
      <EmployeeProjectsTableView
        projects={filtered}
        isLoading={isLoading}
        memberCounts={employeeMemberCounts}
      />
    );
  }

  // Client / non-admin card view
  if (!isAdmin) {
    return (
      <div className="client-page space-y-6">
        <h1 className="text-[25px] font-bold tracking-[-0.75px] text-[#17171A] m-0">
          {t("projects:list.myProjectsTitle")}
        </h1>
        {isLoading && (
          <div className="client-empty-state">{t("projects:list.loading")}</div>
        )}
        {!isLoading && filtered.length === 0 && (
          <div className="client-empty-state">
            <div className="empty-title text-[12px] font-semibold text-[#3F3F45] mb-1">
              {t("projects:list.emptyTitle")}
            </div>
            <p className="text-[9.5px] max-w-[360px] mx-auto leading-relaxed">
              {t("projects:list.emptyDesc")}
            </p>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[18px]">
          {filtered.map((p) => (
            <div
              key={p.id}
              className="relative h-[184px] border border-[#E6E6E9] rounded-[18px] p-5 cursor-pointer overflow-hidden bg-[radial-gradient(circle_at_100%_0%,rgba(235,90,30,0.05),transparent_36%),linear-gradient(180deg,#fff,#FCFCFD)] shadow-[0_8px_26px_rgba(23,23,26,0.035)] transition-all duration-200 hover:-translate-y-1 hover:border-[#E7C6B8] hover:shadow-[0_20px_46px_rgba(23,23,26,0.08)]"
              onClick={() => navigate(`/projects/${toSlug(p.name)}`)}
            >
              <div className="w-[34px] h-[34px] rounded-[10px] bg-gradient-to-br from-[#FF7638] to-[#EB5A1E] text-white flex items-center justify-center mb-[15px] shadow-[0_7px_16px_rgba(235,90,30,0.16)]">
                <FolderKanban className="h-4 w-4 text-white" />
              </div>
              <span
                className={`absolute end-5 top-5 inline-flex items-center rounded-full px-2.5 py-0.5 text-[9px] font-semibold capitalize ${p.status === "active"
                    ? "bg-[#DFF6E4] text-[#168744]"
                    : p.status === "on_hold"
                      ? "bg-[#FFF1B8] text-[#A9720B]"
                      : p.status === "completed"
                        ? "bg-[#EAF3FF] text-[#1C6FC9]"
                        : "bg-[#F5F5F6] text-[#8B8B92]"
                  }`}
              >
                {tProjectStatus(p.status)}
              </span>
              <TruncatedTitle
                as="div"
                text={getLocalizedText(p.name, (p as any).translations, "name", language)}
                className="project-name text-[14px] font-bold tracking-tight text-[#17171A] max-w-[78%] truncate"
              />
              <TruncatedTitle
                as="p"
                text={(p.clients as any)?.name ? getLocalizedText((p.clients as any).name, (p.clients as any).translations, "name", language) : t("projects:list.noClient")}
                className="text-[10px] text-[#8B8B92] mt-[3px] truncate"
              />
              <span className="absolute start-5 bottom-[18px] bg-[#F3F3F5] text-[#5D5D64] text-[8.5px] font-semibold px-2.5 py-0.5 rounded-full">
                {getMemberRole(p.id)}
              </span>
              {(() => {
                const pct = clientTaskProgress?.[p.id] ?? 0;
                return (
                  <div className="absolute end-5 bottom-5 w-[108px]">
                    <div className="flex justify-between text-[8px] text-[#96969D] mb-1.5">
                      <span>{t("projects:list.projectProgress")}</span>
                      <b className="text-[#3F3F45] font-semibold">{formatPercent(pct)}</b>
                    </div>
                    <div className="h-[5px] rounded-full bg-[#EDEDEF] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#FF8A54] to-[#EB5A1E] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Admin table view
  const editDescriptionField = (
    <div className="z1-full space-y-1.5">
      <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.description")}</label>
      {language === "en" ? (
        <ClassicEditor
          value={editForm.description}
          onChange={(v) => setEditForm((f) => ({ ...f, description: v }))}
          rows={3}
          variant="full"
          placeholder={t("projects:list.editDialog.descriptionPlaceholder")}
        />
      ) : (
        <div className="space-y-2.5">
          <div className="space-y-1" dir="ltr">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
              <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
            </div>
            <ClassicEditor
              value={editForm.description}
              onChange={(v) => setEditForm((f) => ({ ...f, description: v }))}
              rows={3}
              variant="full"
              placeholder={t("projects:list.editDialog.descriptionPlaceholder")}
            />
          </div>
          <div className="space-y-1" dir={activeMeta.dir}>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
              <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
            </div>
            <ClassicEditor
              value={editDescriptionLoc}
              onChange={setEditDescriptionLoc}
              rows={3}
              variant="full"
              placeholder={t("projects:list.editDialog.descriptionPlaceholder")}
            />
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div data-fixed-header={adminUi ? undefined : true} className={adminUi ? "flex flex-col font-sans" : "flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden"}>
      {adminUi ? (
        <ProjectsView projects={projects || []} loading={isLoading} onEdit={openEdit} onDelete={setDeleteId} />
      ) : (<>
      <PageHeader
        title={t("projects:list.title")}
        actions={
          <button
            type="button"
            onClick={() => navigate("/projects/new")}
            className="flex items-center gap-[7px] bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 py-2.5 text-[13px] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-white" strokeWidth={2.2} />
            {t("projects:list.newProject")}
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <SearchInput
          placeholder={t("projects:list.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-auto min-w-[120px] bg-white border border-black/[0.08] rounded-[10px] px-3.5 py-2.5 text-[13px] font-semibold text-[#4B4B52] h-auto gap-2 shadow-none hover:bg-[#F6F5F3]">
            <SelectValue placeholder={t("projects:list.allStatus")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("projects:list.allStatus")}</SelectItem>
            <SelectItem value="active">{t("common:statuses.active")}</SelectItem>
            <SelectItem value="on_hold">{t("common:statuses.on_hold")}</SelectItem>
            <SelectItem value="completed">{t("common:statuses.completed")}</SelectItem>
            <SelectItem value="archived">{t("common:statuses.archived")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading && (
        <EmptyState isLoading message={t("projects:list.loading")} />
      )}

      {!isLoading && filtered.length === 0 && (
        <EmptyState message={t("projects:list.emptyAdmin")} />
      )}

      {!isLoading && filtered.length > 0 && (
        <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white grid grid-cols-[2fr_0.8fr_0.8fr_0.9fr_1fr_auto] gap-3 px-[22px] py-[13px] border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]">
              <span>{t("projects:list.columns.project")}</span>
              <span>{t("projects:list.columns.status")}</span>
              <span>{t("projects:list.columns.members")}</span>
              <span>{t("projects:list.columns.deadline")}</span>
              <span>{t("projects:list.columns.created")}</span>
              <span className="w-[72px]" aria-hidden />
            </div>

            {filtered.map((p) => (
              <div
                key={p.id}
                onClick={() => navigate(`/projects/${toSlug(p.name)}`)}
                className="grid grid-cols-[2fr_0.8fr_0.8fr_0.9fr_1fr_auto] gap-3 items-center px-[22px] py-3.5 border-b border-black/[0.05] last:border-b-0 cursor-pointer hover:bg-[#F6F5F3] transition-colors"
              >
                <div className="min-w-0">
                  <TruncatedTitle
                    as="div"
                    text={getLocalizedText(p.name, (p as any).translations, "name", language)}
                    className="text-[13.5px] font-bold text-[#17171A] truncate whitespace-nowrap"
                  />
                  <TruncatedTitle
                    as="div"
                    text={(p.clients as any)?.name ? getLocalizedText((p.clients as any).name, (p.clients as any).translations, "name", language) : "—"}
                    className="text-[12px] text-[#8B8B92] truncate whitespace-nowrap"
                  />
                </div>

                <div>
                  <span
                    className={
                      p.status === "active"
                        ? "inline-block bg-[#DFF6E4] text-[#1B8A46] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                        : p.status === "on_hold"
                          ? "inline-block bg-[#FDF3E3] text-[#A9720B] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                          : p.status === "completed"
                            ? "inline-block bg-[#EAF3FF] text-[#1C6FC9] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                            : "inline-block bg-[#F6F5F3] text-[#8B8B92] text-[11.5px] font-semibold px-[11px] py-1 rounded-full capitalize"
                    }
                  >
                    {tProjectStatus(p.status)}
                  </span>
                </div>

                <div className="text-[13px] text-[#4B4B52]">{formatNumber(projectStats?.teamSize[p.id] || 0)}</div>

                <div className={`text-[13px] ${p.end_date ? "text-[#4B4B52]" : "text-[#B0B0B6]"}`}>
                  {p.end_date ? formatDate(new Date(p.end_date + "T00:00:00"), "MMM d, yyyy") : "—"}
                </div>

                <div className="text-[13px] text-[#4B4B52]">{formatDate(new Date(p.created_at), "MMM d, yyyy")}</div>

                <div className="flex items-center justify-end gap-1.5 w-[72px]" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="w-7 h-7 rounded-[8px] bg-[#FDECE3] hover:bg-[#FCD8C8] text-[#EB5A1E] flex items-center justify-center transition-colors"
                    title={t("common:edit")}
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#EB5A1E]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(p.id)}
                    className="w-7 h-7 rounded-[8px] bg-[#FDECEC] hover:bg-[#FCD8D8] text-[#E5484D] flex items-center justify-center transition-colors"
                    title={t("common:delete")}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </>)}

      {/* Delete Dialog */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title={t("projects:list.deleteDialog.title")}
        description={t("projects:list.deleteDialog.description")}
        confirmLabel={t("projects:list.deleteDialog.confirm")}
        loading={deleting}
        onConfirm={handleDelete}
      />

      {/* Edit Project Dialog */}
      <Dialog open={!!editProjectId} onOpenChange={(open) => { if (!open) setEditProjectId(null); }}>
        <DialogContent className="z1-drawer font-sans w-[92vw] sm:w-[60vw] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-bold text-[#17171A]">{adminUi ? tx("Edit project") : t("projects:list.editDialog.title")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="z1-grid space-y-4">
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.name")}</label>
              <LocalizedInput
                value={editForm.name}
                onChange={(v) => setEditForm((f) => ({ ...f, name: v }))}
                translatedValue={editNameLoc}
                onTranslatedChange={setEditNameLoc}
                required
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>

            {!adminUi && editDescriptionField}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.client")}</label>
                <Select value={editForm.client_id} onValueChange={(v) => setEditForm((f) => ({ ...f, client_id: v }))}>
                  <SelectTrigger className="w-full bg-white border border-black/10 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px]">
                    <SelectValue placeholder={t("projects:list.editDialog.selectClient")} />
                  </SelectTrigger>
                  <SelectContent>
                    {clients?.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {getLocalizedText(c.name, (c as any).translations, "name", language)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.workflowTemplate")}</label>
                <Select value={editForm.workflow_template_id} onValueChange={(v) => setEditForm((f) => ({ ...f, workflow_template_id: v }))}>
                  <SelectTrigger className="w-full bg-white border border-black/10 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px]">
                    <SelectValue placeholder={t("projects:list.editDialog.selectWorkflow")} />
                  </SelectTrigger>
                  <SelectContent>
                    {templates?.map((tmpl) => (
                      <SelectItem key={tmpl.id} value={tmpl.id}>
                        {getLocalizedText(tmpl.name, (tmpl as any).translations, "name", language)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.startDate")}</label>
                <Input
                  type="date"
                  value={editForm.start_date}
                  onChange={(e) => setEditForm((f) => ({ ...f, start_date: e.target.value }))}
                  required
                  className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.endDate")}</label>
                <Input
                  type="date"
                  value={editForm.end_date}
                  onChange={(e) => setEditForm((f) => ({ ...f, end_date: e.target.value }))}
                  className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.documentLink")}</label>
              <Input
                value={editForm.document_link}
                onChange={(e) => setEditForm((f) => ({ ...f, document_link: e.target.value }))}
                placeholder={t("projects:list.editDialog.documentLinkPlaceholder")}
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:list.editDialog.status")}</label>
              <Select value={editForm.status} onValueChange={(v) => setEditForm((f) => ({ ...f, status: v }))}>
                <SelectTrigger className="w-full bg-white border border-black/10 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t("common:statuses.active")}</SelectItem>
                  <SelectItem value="on_hold">{t("common:statuses.on_hold")}</SelectItem>
                  <SelectItem value="completed">{t("common:statuses.completed")}</SelectItem>
                  <SelectItem value="archived">{t("common:statuses.archived")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {adminUi && editDescriptionField}
            </div>

            <DialogFooter className="pt-3">
              <Button variant="outline" onClick={() => setEditProjectId(null)} className="rounded-[10px] text-[13px]">
                {t("common:cancel")}
              </Button>
              <Button
                onClick={handleEditSave}
                className="bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 text-[13px]"
              >
                {adminUi ? tx("Save project") : t("projects:list.editDialog.saveChanges")}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
