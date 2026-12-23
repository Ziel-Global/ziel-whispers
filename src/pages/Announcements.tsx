import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber, formatPercent, formatRelativeTime } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalizedInput } from "@/components/ui/localized-field";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Plus, Trash2, Pencil } from "lucide-react";
import { format } from "date-fns";
import { cn, getPlainTextLength, stripHtml, hasRichContent } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { MetricCard } from "@/components/ui/metric-card";
import { useDepartments, mergeDepartmentOptions } from "@/hooks/useDepartments";
import { EmployeeAnnouncementsView } from "@/components/employee/announcements/EmployeeAnnouncementsView";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLanguageMeta,
  getLocalizedText,
  validateLocalizedField,
  type TranslationsMap,
} from "@/lib/localizedContent";

const PILL_FILTERS = [
  { value: "all", labelKey: "communication:announcements.filters.all" },
  { value: "urgent", labelKey: "communication:announcements.filters.urgent" },
  { value: "hr", labelKey: "communication:announcements.filters.hr" },
] as const;

interface AnnouncementForm {
  title: string;
  titleTranslated: string;
  body: string;
  bodyTranslated: string;
  priority: string;
  audience: string;
  publish_at: string;
}

const emptyForm: AnnouncementForm = {
  title: "",
  titleTranslated: "",
  body: "",
  bodyTranslated: "",
  priority: "normal",
  audience: "all",
  publish_at: "",
};

export default function AnnouncementsPage() {
  const { t } = useTranslation(["communication", "common"]);
  const { profile, user } = useAuth();
  const { language } = useLanguage();
  const activeMeta = getLanguageMeta(language);
  const queryClient = useQueryClient();
  const isAdmin = profile?.role === "admin" || profile?.role === "hr_manager";
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationsMap | null>(null);
  const [form, setForm] = useState<AnnouncementForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedAnnouncementIds, setSelectedAnnouncementIds] = useState<Set<string>>(new Set());
  const [bulkDeleteAnnouncementOpen, setBulkDeleteAnnouncementOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pillFilter, setPillFilter] = useState<(typeof PILL_FILTERS)[number]["value"]>("all");
  const [audienceFilter, setAudienceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const PAGE_SIZE = 20;

  const { data: announcements, isLoading } = useQuery({
    queryKey: ["announcements", page],
    queryFn: async () => {
      const q = supabase
        .from("announcements")
        .select("*, announcement_reads(read_at, dismissed, user_id)")
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    },
  });

  const { data: activeUsers } = useQuery({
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
  const audienceLabel = (audience: string) =>
    audience === "all" ? t("communication:announcements.companyWide") : getDepartmentLabel(audience, language);
  const filterDepartments = useMemo(
    () =>
      mergeDepartmentOptions(
        departmentNames,
        activeUsers?.map((u) => u.department)
      ),
    [departmentNames, activeUsers]
  );

  useEffect(() => {
    if (!announcements || !user?.id) return;
    const markAllRead = async () => {
      const unread = announcements.filter((a) => {
        const reads = a.announcement_reads as any[];
        return !reads?.some((r: any) => r.user_id === user.id);
      });
      if (unread.length === 0) return;
      const inserts = unread.map((a) => ({ announcement_id: a.id, user_id: user.id }));
      await supabase.from("announcement_reads").insert(inserts);
      queryClient.invalidateQueries({ queryKey: ["unread-announcements"] });
    };
    markAllRead();
  }, [announcements, user?.id, queryClient]);

  const now = useMemo(() => new Date(), [announcements]);

  const audienceSizeFor = (audience: string) => {
    if (!activeUsers?.length) return 0;
    if (audience === "all") return activeUsers.length;
    return activeUsers.filter((u) => (u.department || "Other") === audience).length;
  };

  const readPctFor = (a: any) => {
    const size = audienceSizeFor(a.audience);
    if (size === 0) return 0;
    const readers = new Set((a.announcement_reads as any[] | undefined)?.map((r) => r.user_id).filter(Boolean));
    return Math.round((readers.size / size) * 100);
  };

  const roleVisible = useMemo(() => {
    if (!announcements) return [];
    return announcements.filter((a) => {
      if (isAdmin) return true;
      if (new Date(a.publish_at) > now) return false;
      if (a.audience !== "all" && a.audience !== profile?.department) return false;
      return true;
    });
  }, [announcements, isAdmin, now, profile?.department]);

  const filteredAnnouncements = useMemo(() => {
    return roleVisible.filter((a) => {
      if (pillFilter === "urgent" && a.priority !== "urgent") return false;
      if (pillFilter === "hr" && a.audience !== "HR") return false;
      if (audienceFilter !== "all" && a.audience !== audienceFilter) return false;
      const published = new Date(a.publish_at) <= now;
      if (statusFilter === "published" && !published) return false;
      if (statusFilter === "scheduled" && published) return false;
      return true;
    });
  }, [roleVisible, pillFilter, audienceFilter, statusFilter, now]);

  const kpis = useMemo(() => {
    const list = announcements || [];
    const published = list.filter((a) => new Date(a.publish_at) <= now).length;
    const urgent = list.filter((a) => a.priority === "urgent").length;
    const audienceCount = activeUsers?.length || 0;
    const publishedList = list.filter((a) => new Date(a.publish_at) <= now);
    let readRate = 0;
    if (publishedList.length > 0 && audienceCount > 0) {
      const rates = publishedList.map((a) => readPctFor(a));
      readRate = Math.round(rates.reduce((s, r) => s + r, 0) / rates.length);
    }
    return { published, urgent, audienceCount, readRate };
  }, [announcements, activeUsers, now]);

  const openAdd = () => {
    setEditId(null);
    setEditTranslations(null);
    setForm(emptyForm);
    setDialogOpen(true);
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
      priority: a.priority,
      audience: a.audience,
      publish_at: a.publish_at ? format(new Date(a.publish_at), "yyyy-MM-dd'T'HH:mm") : "",
    });
    setDialogOpen(true);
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
        const { error } = await supabase.from("announcements").update(payload as any).eq("id", editId);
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
      setDialogOpen(false);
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

  const handleBulkDeleteAnnouncements = async () => {
    const ids = Array.from(selectedAnnouncementIds);
    if (!ids.length) return;
    const { error } = await supabase.from("announcements").delete().in("id", ids);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    for (const id of ids) {
      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "announcement.deleted",
        target_entity: "announcements",
        target_id: id,
      });
    }
    toast.success(
      ids.length > 1
        ? t("communication:announcements.toasts.bulkDeletedPlural", { count: formatNumber(ids.length) })
        : t("communication:announcements.toasts.bulkDeleted", { count: formatNumber(ids.length) })
    );
    setSelectedAnnouncementIds(new Set());
    setBulkDeleteAnnouncementOpen(false);
    queryClient.invalidateQueries({ queryKey: ["announcements"] });
  };

  const toggleSelect = (id: string, checked: boolean) => {
    const next = new Set(selectedAnnouncementIds);
    if (checked) next.add(id);
    else next.delete(id);
    setSelectedAnnouncementIds(next);
  };

  const isEmployeePortal = profile?.role === "employee";

  if (isEmployeePortal) {
    const localizedAnnouncements = filteredAnnouncements.map((a) => ({
      ...a,
      title: getLocalizedText(a.title, (a as any).translations, "title", language),
      body: getLocalizedText(a.body, (a as any).translations, "body", language),
    }));
    return (
      <EmployeeAnnouncementsView
        announcements={localizedAnnouncements}
        isLoading={isLoading}
      />
    );
  }

  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 gap-3.5 overflow-hidden">
      {/* Header */}
      <PageHeader
        title={t("communication:announcements.title")}
        subtitle={
          isAdmin
            ? t("communication:announcements.subtitleAdmin")
            : t("communication:announcements.subtitleUser")
        }
        actions={
          isAdmin && (
            <Button
              onClick={openAdd}
              className="h-9 rounded-[10px] bg-[#EB5A1E] hover:bg-[#C64715] text-white hover:text-white text-[12px] font-semibold shadow-sm [&_svg]:!text-white [&_svg]:!stroke-white"
            >
              <Plus className="h-4 w-4 me-1.5 text-white" stroke="currentColor" />
              {t("communication:announcements.newAnnouncement")}
            </Button>
          )
        }
      />

      {/* KPIs — admin */}
      {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {[
            { label: t("communication:announcements.kpis.published"), value: formatNumber(kpis.published), sub: t("communication:announcements.kpis.publishedSub") },
            { label: t("communication:announcements.kpis.urgent"), value: formatNumber(kpis.urgent), sub: t("communication:announcements.kpis.urgentSub") },
            { label: t("communication:announcements.kpis.audience"), value: formatNumber(kpis.audienceCount), sub: t("communication:announcements.kpis.audienceSub") },
            { label: t("communication:announcements.kpis.readRate"), value: formatPercent(kpis.readRate), sub: t("communication:announcements.kpis.readRateSub") },
          ].map((k) => (
            <MetricCard key={k.label} label={k.label} value={k.value} sub={k.sub} />
          ))}
        </div>
      )}

      {/* Toolbar — admin */}
      {isAdmin && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex h-auto gap-1 bg-[#F6F5F3] border border-black/[0.06] rounded-[11px] p-[5px]">
            {PILL_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setPillFilter(f.value)}
                className={cn(
                  "h-[34px] px-3.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap shrink-0 shadow-none transition-colors",
                  pillFilter === f.value
                    ? "bg-[#17171A] text-white font-bold"
                    : "bg-transparent text-[#7D7D84] hover:text-[#3F3F45]"
                )}
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("communication:announcements.filters.audience")}</div>
              <Select value={audienceFilter} onValueChange={setAudienceFilter}>
                <SelectTrigger className="h-9 w-[180px] min-w-[180px] text-[12px]">
                  <SelectValue placeholder={t("communication:announcements.filters.allEmployees")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("communication:announcements.filters.allEmployees")}</SelectItem>
                  {filterDepartments.map((d) => (
                    <SelectItem key={d} value={d}>
                      {getDepartmentLabel(d, language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("communication:announcements.filters.status")}</div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 w-[160px] min-w-[160px] text-[12px]">
                  <SelectValue placeholder={t("communication:announcements.filters.allStatuses")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("communication:announcements.filters.allStatuses")}</SelectItem>
                  <SelectItem value="published">{t("communication:announcements.filters.published")}</SelectItem>
                  <SelectItem value="scheduled">{t("communication:announcements.filters.scheduled")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      )}

      {selectedAnnouncementIds.size > 0 && (
        <div className="flex items-center justify-between px-4 py-2 bg-[#EAF3FF] border border-[#C5DBF5] rounded-[11px]">
          <span className="text-[12px] text-[#1C6FC9] font-medium">
            {selectedAnnouncementIds.size > 1
              ? t("communication:announcements.selectedCountPlural", { count: formatNumber(selectedAnnouncementIds.size) })
              : t("communication:announcements.selectedCount", { count: formatNumber(selectedAnnouncementIds.size) })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedAnnouncementIds(new Set())}
              className="h-8 px-3 text-[11px] text-[#55555C] border border-black/[0.08] rounded-lg bg-white hover:bg-[#F6F5F3]"
            >
              {t("communication:announcements.clearSelection")}
            </button>
            <button
              type="button"
              onClick={() => setBulkDeleteAnnouncementOpen(true)}
              className="h-8 px-3 text-[11px] bg-[#C23A3A] text-white rounded-lg hover:bg-[#A83030] flex items-center gap-1 font-semibold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("communication:announcements.deleteSelected")}
            </button>
          </div>
        </div>
      )}

      {/* Scrolling list — padding/negative margin keeps the selected-card ring from being clipped */}
      <div className="flex-1 min-h-0 overflow-y-auto -m-[3px] p-[3px] space-y-3.5">
      {isLoading && <p className="text-[12px] text-[#8B8B92] py-6 text-center">{t("common:loading")}</p>}

      {/* Cards */}
      <div className="space-y-2.5">
        {filteredAnnouncements.map((a) => {
          const pct = isAdmin ? readPctFor(a) : null;
          const isScheduled = new Date(a.publish_at) > now;
          return (
            <div
              key={a.id}
              className={cn(
                "bg-white border border-black/[0.075] rounded-[13px] p-[15px] grid gap-3 items-start",
                isAdmin ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-1",
                selectedAnnouncementIds.has(a.id) && "ring-2 ring-[#4C8DF5]/40"
              )}
            >
              {isAdmin && (
                <input
                  type="checkbox"
                  className="h-4 w-4 mt-[3px] rounded border-[#CFCFD5] shrink-0"
                  checked={selectedAnnouncementIds.has(a.id)}
                  onChange={(e) => toggleSelect(a.id, e.target.checked)}
                  onClick={(e) => e.stopPropagation()}
                />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-[7px] flex-wrap">
                  <div className="text-[12.5px] font-bold text-[#2C2C31]">
                    {getLocalizedText(a.title, (a as any).translations, "title", language)}
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center justify-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold whitespace-nowrap",
                      a.priority === "urgent"
                        ? "bg-[#FDECEC] text-[#C23A3A]"
                        : "bg-[#F1F1F3] text-[#66666D]"
                    )}
                  >
                    {a.priority === "urgent" ? t("communication:announcements.priority.urgent") : t("communication:announcements.priority.normal")}
                  </span>
                  <span className="inline-flex items-center justify-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold whitespace-nowrap bg-[#EAF3FF] text-[#1C6FC9]">
                    {audienceLabel(a.audience)}
                  </span>
                  {isScheduled && isAdmin && (
                    <span className="inline-flex items-center justify-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold whitespace-nowrap bg-[#FDF3E3] text-[#A9720B]">
                      {t("communication:announcements.badges.scheduled")}
                    </span>
                  )}
                </div>
                <div className="mt-1">
                  <RichTextDisplay
                    content={getLocalizedText(a.body, (a as any).translations, "body", language)}
                    collapsible
                    collapseWords={30}
                    className="text-[11px] text-[#55555C] leading-normal"
                  />
                </div>
                <div className="flex items-center gap-[9px] mt-[7px] text-[8.5px] text-[#9A9AA0] flex-wrap">
                  <span>{formatRelativeTime(a.publish_at)}</span>
                  <span>•</span>
                  <span>{audienceLabel(a.audience)}</span>
                  {pct !== null && (
                    <>
                      <span>•</span>
                      <span>{t("communication:announcements.readPct", { pct: formatPercent(pct) })}</span>
                    </>
                  )}
                </div>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(a)}
                    className="w-[31px] h-[31px] border border-black/[0.08] bg-white rounded-lg flex items-center justify-center text-[#66666D] hover:bg-[#F6F5F3]"
                    title={t("common:edit")}
                  >
                    <Pencil className="h-[13px] w-[13px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(a.id)}
                    className="w-[31px] h-[31px] border border-black/[0.08] bg-white rounded-lg flex items-center justify-center text-[#C23A3A] hover:bg-[#FDECEC]"
                    title={t("common:delete")}
                  >
                    <Trash2 className="h-[13px] w-[13px]" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {!isLoading && filteredAnnouncements.length === 0 && (
          <p className="text-center text-[12px] text-[#8B8B92] py-10">{t("communication:announcements.empty")}</p>
        )}
      </div>

      {announcements && announcements.length === PAGE_SIZE && (
        <div className="flex justify-center gap-2">
          {page > 0 && (
            <Button variant="outline" size="sm" className="h-9 text-[12px]" onClick={() => setPage(page - 1)}>
              {t("communication:announcements.previous")}
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-9 text-[12px]" onClick={() => setPage(page + 1)}>
            {t("communication:announcements.loadMore")}
          </Button>
        </div>
      )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex flex-col sm:max-w-[520px] max-h-[85vh] rounded-[13px] border-black/[0.075] p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-black/[0.06] shrink-0">
            <DialogTitle className="text-[15px] font-bold text-[#17171A]">
              {editId ? t("communication:announcements.dialog.editTitle") : t("communication:announcements.dialog.newTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="px-5 py-4 space-y-3.5 flex-1 min-h-0 overflow-y-auto">
            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                {t("communication:announcements.dialog.titleLabel")} <span className="normal-case text-[#C8C8CE]">({formatNumber(form.title.length)}/{formatNumber(120)})</span>
              </div>
              <LocalizedInput
                value={form.title}
                onChange={(v) => setForm({ ...form, title: v.slice(0, 120) })}
                translatedValue={form.titleTranslated}
                onTranslatedChange={(v) => setForm({ ...form, titleTranslated: v.slice(0, 120) })}
                placeholder={t("communication:announcements.dialog.titlePlaceholder")}
                className="h-9 text-[12px]"
              />
            </div>
            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("communication:announcements.dialog.messageLabel")}</div>
              {language === "en" ? (
                <>
                  <ClassicEditor
                    value={form.body}
                    onChange={(v) => setForm({ ...form, body: v })}
                    placeholder={t("communication:announcements.dialog.messagePlaceholder")}
                    variant="full"
                    rows={4}
                  />
                  <p className="text-[9px] text-[#A0A0A7] mt-1">{t("communication:announcements.dialog.charsMin", { count: formatNumber(getPlainTextLength(form.body)), min: formatNumber(10) })}</p>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1" dir="ltr">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        EN
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {t("common:localizedField.english")}
                      </span>
                    </div>
                    <ClassicEditor
                      value={form.body}
                      onChange={(v) => setForm({ ...form, body: v })}
                      placeholder={t("communication:announcements.dialog.messagePlaceholder")}
                      variant="full"
                      rows={3}
                    />
                    <p className="text-[9px] text-[#A0A0A7]">{t("communication:announcements.dialog.charsMin", { count: formatNumber(getPlainTextLength(form.body)), min: formatNumber(10) })}</p>
                  </div>
                  <div className="space-y-1" dir={activeMeta.dir}>
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        {activeMeta.shortCode}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {activeMeta.nativeName}
                      </span>
                    </div>
                    <ClassicEditor
                      value={form.bodyTranslated}
                      onChange={(v) => setForm({ ...form, bodyTranslated: v })}
                      placeholder={t("communication:announcements.dialog.messagePlaceholder")}
                      variant="full"
                      rows={3}
                    />
                    <p className="text-[9px] text-[#A0A0A7]">{t("communication:announcements.dialog.charsMin", { count: formatNumber(getPlainTextLength(form.bodyTranslated)), min: formatNumber(10) })}</p>
                  </div>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("communication:announcements.dialog.priorityLabel")}</div>
                <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}>
                  <SelectTrigger className="h-9 text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">{t("communication:announcements.priority.normal")}</SelectItem>
                    <SelectItem value="urgent">{t("communication:announcements.priority.urgent")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("communication:announcements.dialog.audienceLabel")}</div>
                <Select value={form.audience} onValueChange={(v) => setForm({ ...form, audience: v })}>
                  <SelectTrigger className="h-9 text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("communication:announcements.filters.allEmployees")}</SelectItem>
                    {departmentNames.map((d) => (
                      <SelectItem key={d} value={d}>
                        {getDepartmentLabel(d, language)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                  {t("communication:announcements.dialog.publishDateLabel")}
                </div>
                <Input
                  type="datetime-local"
                  value={form.publish_at}
                  onChange={(e) => setForm({ ...form, publish_at: e.target.value })}
                  className="h-9 text-[12px]"
                />
                <p className="text-[9px] text-[#A0A0A7] mt-1">{t("communication:announcements.dialog.publishDateHint")}</p>
              </div>
            </div>
          </div>
          <DialogFooter className="px-5 py-3.5 border-t border-black/[0.06] gap-2 shrink-0">
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="h-9 text-[12px]"
            >
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="h-9 text-[12px] rounded-[10px] bg-[#EB5A1E] hover:bg-[#C64715] text-white"
            >
              {saving ? t("common:saving") : editId ? t("communication:announcements.dialog.update") : t("communication:announcements.dialog.publish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={t("communication:announcements.deleteDialog.title")}
        description={t("communication:announcements.deleteDialog.description")}
        confirmLabel={t("common:delete")}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteAnnouncementOpen}
        onOpenChange={setBulkDeleteAnnouncementOpen}
        title={
          selectedAnnouncementIds.size > 1
            ? t("communication:announcements.deleteDialog.bulkTitlePlural", { count: formatNumber(selectedAnnouncementIds.size) })
            : t("communication:announcements.deleteDialog.bulkTitle", { count: formatNumber(selectedAnnouncementIds.size) })
        }
        description={
          selectedAnnouncementIds.size > 1
            ? t("communication:announcements.deleteDialog.bulkDescriptionPlural", { count: formatNumber(selectedAnnouncementIds.size) })
            : t("communication:announcements.deleteDialog.bulkDescription", { count: formatNumber(selectedAnnouncementIds.size) })
        }
        confirmLabel={t("communication:announcements.deleteDialog.deleteAll")}
        onConfirm={handleBulkDeleteAnnouncements}
      />
    </div>
  );
}
