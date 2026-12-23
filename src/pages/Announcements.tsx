import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  Calendar,
  Eye,
  Megaphone,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { EmployeeAnnouncementsView } from "@/components/employee/announcements/EmployeeAnnouncementsView";
import {
  AnnouncementDetailDrawer,
  type AnnouncementDrawerRecord,
} from "@/components/announcements/AnnouncementDetailDrawer";
import {
  AnnouncementFormDrawer,
  type AnnouncementFormState,
} from "@/components/announcements/AnnouncementFormDrawer";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { mergeDepartmentOptions, useDepartments } from "@/hooks/useDepartments";
import { supabase } from "@/integrations/supabase/client";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, formatNumber, formatPercent } from "@/lib/formatters";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLocalizedText,
  validateLocalizedField,
  type TranslationsMap,
} from "@/lib/localizedContent";
import { hasRichContent, stripHtml } from "@/lib/utils";
import "@/styles/zielRedesign.css";

type AnnouncementTab = "All" | "Published" | "Scheduled" | "Urgent" | "HR";

const TABS: AnnouncementTab[] = ["All", "Published", "Scheduled", "Urgent", "HR"];

const emptyForm: AnnouncementFormState = {
  title: "",
  titleTranslated: "",
  body: "",
  bodyTranslated: "",
  priority: "normal",
  audience: "all",
  publish_at: "",
};

interface AnnouncementTableRow {
  id: string;
  title: string;
  excerpt: string;
  priorityRaw: string;
  priorityLabel: string;
  audienceRaw: string;
  audienceLabel: string;
  publishDateIso: string;
  publishDateLabel: string;
  status: "Published" | "Scheduled";
  readsCount: number;
  audienceTotal: number;
  readPct: number;
  raw: any;
}

export default function AnnouncementsPage() {
  const { t } = useTranslation(["communication", "common"]);
  const { profile, user } = useAuth();
  const { language } = useLanguage();
  const queryClient = useQueryClient();

  const isAdmin = profile?.role === "admin" || profile?.role === "hr_manager";
  const [activeTab, setActiveTab] = useState<AnnouncementTab>("All");
  const [detailRecord, setDetailRecord] = useState<AnnouncementDrawerRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationsMap | null>(null);
  const [form, setForm] = useState<AnnouncementFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data: announcements = [], isLoading } = useQuery({
    queryKey: ["announcements"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("announcements")
        .select("*, announcement_reads(read_at, dismissed, user_id)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: activeUsers = [] } = useQuery({
    queryKey: ["announcements-active-users"],
    queryFn: async () => {
      const { data } = await supabase
        .from("users")
        .select("id, department")
        .eq("status", "active")
        .neq("role", "admin");
      return data || [];
    },
    enabled: isAdmin,
  });

  const { departmentNames, getDepartmentLabel } = useDepartments();
  const filterDepartments = useMemo(
    () =>
      mergeDepartmentOptions(
        departmentNames,
        activeUsers.map((u) => u.department)
      ),
    [departmentNames, activeUsers]
  );

  // Mark visible announcements read for the current user
  useEffect(() => {
    if (!announcements.length || !user?.id) return;
    const markUnread = async () => {
      const unread = announcements.filter((a: any) => {
        const reads = a.announcement_reads as any[];
        return !reads?.some((r: any) => r.user_id === user.id);
      });
      if (!unread.length) return;
      await supabase
        .from("announcement_reads")
        .insert(unread.map((a: any) => ({ announcement_id: a.id, user_id: user.id })));
      queryClient.invalidateQueries({ queryKey: ["unread-announcements"] });
    };
    markUnread();
  }, [announcements, user?.id, queryClient]);

  // Preserve Employee Portal view untouched for employee role
  if (profile?.role === "employee") {
    return (
      <EmployeeAnnouncementsView
        announcements={announcements}
        isLoading={isLoading}
        userId={user?.id}
      />
    );
  }

  const nowMs = Date.now();

  const audienceSizeFor = (audience: string) => {
    if (!activeUsers.length) return 0;
    if (audience === "all") return activeUsers.length;
    return activeUsers.filter((u) => (u.department || "Other") === audience).length;
  };

  const audienceLabelFor = (audience: string) =>
    audience === "all" ? "All employees" : getDepartmentLabel(audience, language);

  const normalizedRows = useMemo<AnnouncementTableRow[]>(() => {
    return announcements
      .filter((a: any) => {
        if (isAdmin) return true;
        if (new Date(a.publish_at).getTime() > nowMs) return false;
        if (a.audience !== "all" && a.audience !== profile?.department) return false;
        return true;
      })
      .map((a: any) => {
        const title = getLocalizedText(a.title, a.translations, "title", language);
        const body = getLocalizedText(a.body, a.translations, "body", language);
        const excerpt = stripHtml(body).slice(0, 95);
        const isPublished = new Date(a.publish_at).getTime() <= nowMs;
        const audienceTotal = audienceSizeFor(a.audience);
        const readsCount = new Set(
          ((a.announcement_reads as any[]) || []).map((r) => r.user_id).filter(Boolean)
        ).size;
        const readPct =
          audienceTotal > 0 ? Math.min(100, Math.round((readsCount / audienceTotal) * 100)) : 0;
        const priorityRaw = String(a.priority || "normal").toLowerCase();
        const priorityLabel =
          priorityRaw === "urgent" ? "Urgent" : priorityRaw === "high" ? "High" : "Normal";

        return {
          id: a.id,
          title,
          excerpt,
          priorityRaw,
          priorityLabel,
          audienceRaw: a.audience,
          audienceLabel: audienceLabelFor(a.audience),
          publishDateIso: a.publish_at || a.created_at,
          publishDateLabel: formatDate(a.publish_at || a.created_at, "d MMM yyyy"),
          status: isPublished ? "Published" : "Scheduled",
          readsCount,
          audienceTotal,
          readPct,
          raw: a,
        };
      });
  }, [announcements, isAdmin, nowMs, profile?.department, language, activeUsers]);

  const tabFilteredRows = useMemo(() => {
    return normalizedRows.filter((r) => {
      if (activeTab === "Published") return r.status === "Published";
      if (activeTab === "Scheduled") return r.status === "Scheduled";
      if (activeTab === "Urgent") return r.priorityRaw === "urgent";
      if (activeTab === "HR") return r.audienceRaw.toLowerCase() === "hr";
      return true;
    });
  }, [normalizedRows, activeTab]);

  const publishedRows = normalizedRows.filter((r) => r.status === "Published");
  const scheduledCount = normalizedRows.filter((r) => r.status === "Scheduled").length;
  const overallReadRate = useMemo(() => {
    const totalExpected = publishedRows.reduce((s, r) => s + r.audienceTotal, 0);
    if (totalExpected <= 0) return null;
    const totalReads = publishedRows.reduce((s, r) => s + r.readsCount, 0);
    return Math.min(100, Math.round((totalReads / totalExpected) * 100));
  }, [publishedRows]);

  const openCreate = () => {
    setEditId(null);
    setEditTranslations(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (a: any) => {
    const existingTranslations = (a.translations ?? null) as TranslationsMap | null;
    setEditId(a.id);
    setEditTranslations(existingTranslations);
    setForm({
      title: a.title,
      titleTranslated: getFieldTranslation(existingTranslations, "title", language),
      body: a.body,
      bodyTranslated: getFieldTranslation(existingTranslations, "body", language),
      priority: a.priority || "normal",
      audience: a.audience || "all",
      publish_at: a.publish_at ? format(new Date(a.publish_at), "yyyy-MM-dd'T'HH:mm") : "",
    });
    setFormOpen(true);
  };

  const openDetail = (row: AnnouncementTableRow) => {
    const body = getLocalizedText(row.raw.body, row.raw.translations, "body", language);
    setDetailRecord({
      id: row.id,
      title: row.title,
      body,
      priorityLabel: row.priorityLabel,
      priorityRaw: row.priorityRaw,
      audienceLabel: row.audienceLabel,
      publishDateLabel: row.publishDateLabel,
      status: row.status,
      readsCount: row.readsCount,
      audienceTotal: row.audienceTotal,
      readPct: row.readPct,
      raw: row.raw,
    });
  };

  const handleSave = async () => {
    const titleValidation = validateLocalizedField(form.title, form.titleTranslated, language, {
      required: true,
      fieldLabel: t("communication:announcements.dialog.titleLabel"),
    });
    if (!titleValidation.valid) {
      toast.error(titleValidation.error || t("communication:announcements.toasts.titleRequired"));
      return;
    }
    const bodyValidation = validateLocalizedField(
      stripHtml(form.body),
      stripHtml(form.bodyTranslated),
      language,
      {
        required: true,
        minLength: 10,
        fieldLabel: t("communication:announcements.dialog.messageLabel"),
      }
    );
    if (!bodyValidation.valid) {
      toast.error(bodyValidation.error || t("communication:announcements.toasts.bodyMinLength"));
      return;
    }

    setSaving(true);
    try {
      const translations = buildTranslationsPayload(editTranslations, language, {
        title: form.titleTranslated,
        body: hasRichContent(form.bodyTranslated) ? form.bodyTranslated : "",
      });
      const payload = {
        title: form.title.trim(),
        body: form.body,
        priority: form.priority,
        audience: form.audience,
        publish_at: form.publish_at || new Date().toISOString(),
        translations,
      };

      if (editId) {
        const { error } = await supabase
          .from("announcements")
          .update(payload as any)
          .eq("id", editId);
        if (error) throw error;
        await supabase.from("audit_logs").insert({
          actor_id: profile?.id,
          action: "announcement.updated",
          target_entity: "announcements",
          target_id: editId,
        });
        toast.success(t("communication:announcements.toasts.updated"));
      } else {
        const { data: inserted, error } = await supabase
          .from("announcements")
          .insert({ ...payload, created_by: user!.id } as any)
          .select("id")
          .single();
        if (error) throw error;
        await supabase.from("audit_logs").insert({
          actor_id: profile?.id,
          action: "announcement.created",
          target_entity: "announcements",
          target_id: inserted.id,
        });
        toast.success(t("communication:announcements.toasts.published"));
      }

      queryClient.invalidateQueries({ queryKey: ["announcements"] });
      queryClient.invalidateQueries({ queryKey: ["unread-announcements"] });
      setFormOpen(false);
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("announcements").delete().eq("id", deleteId);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    await supabase.from("audit_logs").insert({
      actor_id: profile?.id,
      action: "announcement.deleted",
      target_entity: "announcements",
      target_id: deleteId,
    });
    toast.success(t("communication:announcements.toasts.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["announcements"] });
  };

  const columns = useMemo<ZrDataTableColumn<AnnouncementTableRow>[]>(
    () => [
      {
        key: "title",
        label: "Announcement",
        sortable: true,
        sortValue: (r) => r.title,
        exportValue: (r) => r.title,
        render: (r) => (
          <div className="flex items-center gap-2.5 min-w-[220px] max-w-[360px]">
            <span className="zr-ico-box orange">
              <Megaphone className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="font-medium text-[#222225] truncate" title={r.title}>
                {r.title}
              </div>
              <div className="text-[10.8px] text-[#737579] truncate">{r.excerpt}</div>
            </div>
          </div>
        ),
      },
      {
        key: "priorityLabel",
        label: "Priority",
        sortable: true,
        sortValue: (r) => r.priorityLabel,
        exportValue: (r) => r.priorityLabel,
        render: (r) => (
          <span
            className={`zr-pill ${
              r.priorityRaw === "urgent"
                ? "red"
                : r.priorityRaw === "high"
                ? "amber"
                : ""
            }`}
          >
            {r.priorityLabel}
          </span>
        ),
      },
      {
        key: "audienceLabel",
        label: "Audience",
        sortable: true,
        sortValue: (r) => r.audienceLabel,
        exportValue: (r) => r.audienceLabel,
        render: (r) => r.audienceLabel,
      },
      {
        key: "publishDateIso",
        label: "Publish date",
        sortable: true,
        sortValue: (r) => r.publishDateIso,
        exportValue: (r) => r.publishDateLabel,
        render: (r) => <span className="tabular-nums">{r.publishDateLabel}</span>,
      },
      {
        key: "status",
        label: "Status",
        sortable: true,
        sortValue: (r) => r.status,
        exportValue: (r) => r.status,
        render: (r) => (
          <span className={`zr-pill ${r.status === "Published" ? "green" : "amber"}`}>
            {r.status}
          </span>
        ),
      },
      {
        key: "readPct",
        label: "Read rate",
        sortable: true,
        sortValue: (r) => r.readPct,
        exportValue: (r) => (r.status === "Published" ? `${r.readPct}%` : "—"),
        render: (r) =>
          r.status === "Published" && r.audienceTotal > 0 ? (
            <div style={{ minWidth: 88 }}>
              <span className="text-[11.5px] font-medium tabular-nums">
                {r.readPct}%
              </span>
              <div className="zr-progress green mt-1">
                <span style={{ width: `${r.readPct}%` }} />
              </div>
            </div>
          ) : (
            "—"
          ),
      },
      {
        key: "actions",
        label: "",
        sortable: false,
        render: (r) => (
          <div
            className="flex items-center justify-end"
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="zr-icon-btn border-transparent hover:border-[#dedee1]"
                  title="Announcement actions"
                  aria-label="Announcement actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  className="text-xs gap-2 cursor-pointer"
                  onClick={() => openDetail(r)}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </DropdownMenuItem>
                {isAdmin && (
                  <>
                    <DropdownMenuItem
                      className="text-xs gap-2 cursor-pointer"
                      onClick={() => openEdit(r.raw)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-xs gap-2 cursor-pointer text-[#b0443e] focus:text-[#b0443e]"
                      onClick={() => setDeleteId(r.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    [isAdmin]
  );

  const tableFilters = useMemo<ZrDataTableFilter<AnnouncementTableRow>[]>(
    () => [
      {
        key: "audience",
        label: "Audiences",
        allLabel: "All audiences",
        options: [
          "All employees",
          ...filterDepartments.map((d) => getDepartmentLabel(d, language)),
        ],
        getValue: (r) => r.audienceLabel,
      },
    ],
    [filterDepartments, getDepartmentLabel, language]
  );

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML announcementsPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Announcements</h1>
          <p>Create and manage company-wide communications.</p>
        </div>

        {isAdmin && (
          <div className="zr-head-actions">
            <button type="button" className="zr-btn primary" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              New announcement
            </button>
          </div>
        )}
      </div>

      {/* 2. 4-Column KPI Strip */}
      <div className="zr-grid4">
        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Published</span>
            <span className="zr-stat-icon orange">
              <Megaphone className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(publishedRows.length)}</div>
          <div className="zr-stat-bottom">
            <span>Currently visible</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Scheduled</span>
            <span className="zr-stat-icon blue">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(scheduledCount)}</div>
          <div className="zr-stat-bottom">
            <span>Upcoming publish</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Read rate</span>
            <span className="zr-stat-icon green">
              <Eye className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {overallReadRate !== null ? formatPercent(overallReadRate) : "—"}
          </div>
          <div className="zr-stat-bottom">
            <span>Published announcements</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Audience</span>
            <span className="zr-stat-icon purple">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{formatNumber(activeUsers.length)}</div>
          <div className="zr-stat-bottom">
            <span>Active employees</span>
          </div>
        </div>
      </div>

      {/* 3. Charcoal Tab Rail + Table */}
      <div className="zr-section-gap space-y-3">
        <div className="zr-tabs" role="tablist" aria-label="Announcement filters">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`zr-tab ${activeTab === tab ? "active" : ""}`}
              onClick={() => setActiveTab(tab)}
            >
              <span>{tab}</span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <Skeleton className="h-[320px] rounded-xl" />
        ) : (
          <ZrDataTable
            rows={tabFilteredRows}
            columns={columns}
            filters={tableFilters}
            searchPlaceholder="Search announcements..."
            searchPredicate={(r, q) =>
              r.title.toLowerCase().includes(q) ||
              r.excerpt.toLowerCase().includes(q) ||
              r.audienceLabel.toLowerCase().includes(q)
            }
            exportFilename="Ziel_One_Announcements.csv"
            onRowClick={openDetail}
          />
        )}
      </div>

      {/* Detail Slide-over Drawer */}
      <AnnouncementDetailDrawer
        record={detailRecord}
        canManage={isAdmin}
        onClose={() => setDetailRecord(null)}
        onEdit={openEdit}
        onDelete={(id) => setDeleteId(id)}
      />

      {/* Create / Edit Slide-over Drawer */}
      <AnnouncementFormDrawer
        open={formOpen}
        isEditing={!!editId}
        form={form}
        language={language}
        departments={filterDepartments}
        getDepartmentLabel={getDepartmentLabel}
        saving={saving}
        onChange={setForm}
        onClose={() => setFormOpen(false)}
        onSave={handleSave}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete announcement"
        description="This announcement will be permanently removed for all users."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  );
}
