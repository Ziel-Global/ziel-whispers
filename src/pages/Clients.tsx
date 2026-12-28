import { useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalizedInput } from "@/components/ui/localized-field";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader, editButtonClass } from "@/components/ui/data-row";
import { Plus, Search, Archive, ArchiveRestore, Pencil, Building2, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { formatDate, formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { stripHtml, hasRichContent } from "@/lib/utils";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLanguageMeta,
  getLocalizedText,
  validateLocalizedField,
  type TranslationsMap,
} from "@/lib/localizedContent";
import { ClientDetail, ClientsView } from "@/components/admin/ProjectViews";
import { Btn, Drawer, tx, useAdminUi } from "@/components/admin/kit";

interface ClientForm {
  name: string;
  nameTranslated: string;
  industry: string;
  contact_name: string;
  contact_email: string;
  location: string;
  status: string;
  notes: string;
  notesTranslated: string;
}

const INDUSTRIES = [
  "Technology", "Healthcare", "Finance & Banking", "Education",
  "Retail & E-commerce", "Manufacturing", "Construction", "Real Estate",
  "Transportation & Logistics", "Media & Entertainment", "Hospitality & Tourism",
  "Energy & Utilities", "Telecommunications", "Agriculture",
  "Legal & Professional Services", "Marketing & Advertising", "Non-Profit",
  "Government", "Automotive", "Food & Beverage", "Other"
];

const emptyForm: ClientForm = {
  name: "",
  nameTranslated: "",
  industry: "",
  contact_name: "",
  contact_email: "",
  location: "",
  status: "active",
  notes: "",
  notesTranslated: "",
};

export default function ClientsPage() {
  const { t } = useTranslation(["projects", "common"]);
  const { profile } = useAuth();
  const { language } = useLanguage();
  const activeMeta = getLanguageMeta(language);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationsMap | null>(null);
  const [form, setForm] = useState<ClientForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedClientIds, setSelectedClientIds] = useState<Set<string>>(new Set());
  const adminUi = useAdminUi();
  const [params, setParams] = useSearchParams();
  const [bulkDeleteClientOpen, setBulkDeleteClientOpen] = useState(false);

  const { data: clients, isLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: async () => {
      const { data, error } = await supabase.from("clients").select("*").order("name", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const openClient = adminUi ? clients?.findIndex((c) => c.id === params.get("client")) ?? -1 : -1;

  // Get project counts per client
  const { data: projectCounts } = useQuery({
    queryKey: ["client-project-counts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("client_id");
      if (error) throw error;
      const counts: Record<string, number> = {};
      data?.forEach((p) => { if (p.client_id) counts[p.client_id] = (counts[p.client_id] || 0) + 1; });
      return counts;
    },
  });

  const filtered = useMemo(() => {
    if (!clients) return [];
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (q) {
        const localizedName = getLocalizedText(c.name, (c as any).translations, "name", language).toLowerCase();
        if (!c.name.toLowerCase().includes(q) && !localizedName.includes(q)) return false;
      }
      return true;
    });
  }, [clients, search, statusFilter, language]);

  const openAdd = () => {
    setEditId(null);
    setEditTranslations(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };
  const openEdit = (c: any) => {
    const existingTranslations = (c.translations ?? null) as TranslationsMap | null;
    setEditId(c.id);
    setEditTranslations(existingTranslations);
    setForm({
      name: c.name,
      nameTranslated: getFieldTranslation(existingTranslations, "name", language),
      industry: c.industry || "",
      contact_name: c.contact_name || "",
      contact_email: c.contact_email || "",
      location: c.contact_phone || "", // Mapping contact_phone to location
      status: c.status || "active",
      notes: (c as any).notes || "",
      notesTranslated: getFieldTranslation(existingTranslations, "notes", language),
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const nameValidation = validateLocalizedField(form.name, form.nameTranslated, language, {
      required: true,
      fieldLabel: t("projects:clients.dialog.name"),
    });
    if (!nameValidation.valid) {
      toast.error(nameValidation.error || t("projects:clients.toasts.nameRequired"));
      return;
    }
    if (adminUi && !form.contact_name.trim()) { toast.error(tx("Primary contact is required")); return; }
    if (!adminUi && !form.location.trim()) { toast.error(t("projects:clients.toasts.locationRequired")); return; }
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email)) { toast.error(t("projects:clients.toasts.invalidEmail")); return; }
    const notesValidation = validateLocalizedField(
      stripHtml(form.notes),
      stripHtml(form.notesTranslated),
      language,
      {
        required: false,
        fieldLabel: t("projects:clients.dialog.notes"),
      }
    );
    if (!notesValidation.valid) {
      toast.error(notesValidation.error);
      return;
    }
    setSaving(true);
    try {
      const translations = buildTranslationsPayload(editTranslations, language, {
        name: form.nameTranslated,
        notes: hasRichContent(form.notesTranslated) ? form.notesTranslated : "",
      });
      const payload = {
        name: form.name.trim(),
        industry: form.industry || null,
        contact_name: form.contact_name || null,
        contact_email: form.contact_email || null,
        contact_phone: form.location.trim() || null, // Storing location in contact_phone field
        notes: hasRichContent(form.notes) ? form.notes : null,
        translations,
        ...(adminUi && { status: form.status }),
      };
      if (editId) {
        const { error } = await supabase.from("clients").update(payload as any).eq("id", editId);
        if (error) throw error;
        toast.success(t("projects:clients.toasts.updated"));
      } else {
        const { error } = await supabase.from("clients").insert({ ...payload, created_by: profile?.id } as any);
        if (error) throw error;
        await supabase.from("audit_logs").insert({ actor_id: profile?.id, action: "client.created", target_entity: "clients" });
        toast.success(t("projects:clients.toasts.created"));
      }
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      setDialogOpen(false);
    } catch (err: any) { toast.error(translateError(err)); } finally { setSaving(false); }
  };

  const toggleArchive = async (id: string, current: string) => {
    const newStatus = current === "archived" ? "active" : "archived";
    const { error } = await supabase.from("clients").update({ status: newStatus }).eq("id", id);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(newStatus === "archived" ? t("projects:clients.toasts.archived") : t("projects:clients.toasts.restored"));
    queryClient.invalidateQueries({ queryKey: ["clients"] });
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      // Pre-check for related projects (FK constraint)
      const { data: relatedProjects } = await supabase
        .from("projects")
        .select("id")
        .eq("client_id", deleteId);
      if (relatedProjects && relatedProjects.length > 0) {
        toast.error(t("projects:clients.toasts.cannotDeleteLinked", { count: formatNumber(relatedProjects.length) }));
        setDeleting(false);
        return;
      }

      const { error } = await supabase.from("clients").delete().eq("id", deleteId);
      if (error) throw error;

      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "client.deleted",
        target_entity: "clients",
        target_id: deleteId
      });

      toast.success(t("projects:clients.toasts.deletedPermanently"));
      setDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      queryClient.invalidateQueries({ queryKey: ["client-project-counts"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDeleteClients = async () => {
    const ids = Array.from(selectedClientIds);
    if (!ids.length) return;
    setDeleting(true);
    let deleted = 0;
    let skipped = 0;
    try {
      for (const id of ids) {
        const { data: relatedProjects } = await supabase.from("projects").select("id").eq("client_id", id);
        if (relatedProjects && relatedProjects.length > 0) {
          skipped++;
          continue;
        }
        const { error } = await supabase.from("clients").delete().eq("id", id);
        if (!error) {
          await supabase.from("audit_logs").insert({ actor_id: profile?.id, action: "client.deleted", target_entity: "clients", target_id: id });
          deleted++;
        }
      }
      if (skipped > 0) toast.warning(t("projects:clients.toasts.bulkSkipped", { count: formatNumber(skipped) }));
      if (deleted > 0) toast.success(t("projects:clients.toasts.bulkDeleted", { count: formatNumber(deleted) }));
      setSelectedClientIds(new Set());
      setBulkDeleteClientOpen(false);
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      queryClient.invalidateQueries({ queryKey: ["client-project-counts"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setDeleting(false); }
  };

  const notesEditor = language === "en" ? (
    <ClassicEditor
      value={form.notes}
      onChange={(v) => setForm({ ...form, notes: v })}
      variant="compact"
      rows={3}
      placeholder={t("projects:clients.dialog.notesPlaceholder")}
    />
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
          value={form.notes}
          onChange={(v) => setForm({ ...form, notes: v })}
          variant="compact"
          rows={3}
          placeholder={t("projects:clients.dialog.notesPlaceholder")}
        />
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
          value={form.notesTranslated}
          onChange={(v) => setForm({ ...form, notesTranslated: v })}
          variant="compact"
          rows={3}
          placeholder={t("projects:clients.dialog.notesPlaceholder")}
        />
      </div>
    </div>
  );
  const put = (k: keyof ClientForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <div data-fixed-header={adminUi ? undefined : true} className={adminUi ? "flex flex-col font-sans" : "flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden"}>
      {openClient >= 0 ? (
        <ClientDetail key={clients![openClient].id} c={clients![openClient]} i={openClient} onBack={() => setParams({})} onEdit={() => openEdit(clients![openClient])} />
      ) : adminUi ? (
        <ClientsView
          clients={clients || []}
          loading={isLoading}
          counts={projectCounts}
          onAdd={openAdd}
          onOpen={(c) => setParams({ client: c.id })}
          onEdit={openEdit}
          onDelete={setDeleteId}
        />
      ) : (<>
      <PageHeader
        title={t("projects:clients.title")}
        subtitle={t("projects:clients.subtitle")}
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="flex items-center gap-2 bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 py-2 text-[13px] transition-colors shadow-sm whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-white" />
            {t("projects:clients.addClient")}
          </button>
        }
      />

      <div className="flex flex-wrap gap-2.5 items-center shrink-0">
        <SearchInput
          placeholder={t("projects:clients.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
            <SelectValue placeholder={t("projects:clients.status")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("projects:clients.allStatus")}</SelectItem>
            <SelectItem value="active">{t("common:statuses.active")}</SelectItem>
            <SelectItem value="archived">{t("common:statuses.archived")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading && (
        <EmptyState isLoading message={t("projects:clients.loading")} />
      )}

      {!isLoading && filtered.length === 0 && (
        <EmptyState message={t("projects:clients.empty")} />
      )}

      {!isLoading && filtered.length > 0 && (
        <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm font-sans flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white grid grid-cols-[40px_2.2fr_0.8fr_0.9fr_1fr_0.9fr] gap-2 px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em] uppercase">
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                  checked={selectedClientIds.size === filtered.length && filtered.length > 0}
                  onChange={(e) => {
                    if (e.target.checked) setSelectedClientIds(new Set(filtered.map((c) => c.id)));
                    else setSelectedClientIds(new Set());
                  }}
                />
              </div>
              <span>{t("projects:clients.columns.client")}</span>
              <span>{t("projects:clients.columns.projects")}</span>
              <span>{t("projects:clients.columns.status")}</span>
              <span>{t("projects:clients.columns.created")}</span>
              <span className="text-end pe-2">{t("projects:clients.columns.actions")}</span>
            </div>

            {selectedClientIds.size > 0 && (
              <div className="sticky top-[45px] z-10 flex items-center justify-between px-5 py-2.5 bg-[#17171A] text-white">
                <span className="text-xs font-semibold">
                  {t(
                    selectedClientIds.size === 1
                      ? "projects:clients.selectedCount"
                      : "projects:clients.selectedCountPlural",
                    { count: formatNumber(selectedClientIds.size) }
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedClientIds(new Set())}
                    className="px-3 py-1 text-xs font-medium text-white/80 hover:text-white border border-white/20 rounded-md bg-transparent"
                  >
                    {t("projects:clients.clearSelection")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkDeleteClientOpen(true)}
                    className="px-3 py-1 text-xs bg-[#E5484D] text-white rounded-md hover:bg-red-700 flex items-center gap-1 font-semibold"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {t("projects:clients.deleteSelected")}
                  </button>
                </div>
              </div>
            )}

            {filtered.map((c) => (
              <div
                key={c.id}
                className="grid grid-cols-[40px_2.2fr_0.8fr_0.9fr_1fr_0.9fr] gap-2 items-center px-5 py-3.5 border-b border-black/[0.05] hover:bg-[#F6F5F3]/50 transition-colors"
              >
                <div className="flex items-center justify-center">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                    checked={selectedClientIds.has(c.id)}
                    onChange={(e) => {
                      const next = new Set(selectedClientIds);
                      if (e.target.checked) next.add(c.id);
                      else next.delete(c.id);
                      setSelectedClientIds(next);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>

                {/* CLIENT */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-[34px] h-[34px] rounded-[9px] bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4 text-[#EB5A1E]" />
                  </div>
                  <div className="min-w-0">
                    <TruncatedTitle
                      as="p"
                      text={getLocalizedText(c.name, (c as any).translations, "name", language)}
                      className="text-[13.5px] font-bold text-[#17171A] truncate"
                    />
                    {(() => {
                      const details = [c.contact_email?.trim(), c.contact_phone?.trim()].filter(Boolean);
                      const localizedNotes = stripHtml(
                        getLocalizedText((c as any).notes, (c as any).translations, "notes", language)
                      );
                      return (
                        <>
                          {details.length > 0 && (
                            <p className="text-[12px] text-[#8B8B92] truncate">
                              {details.join(" · ")}
                            </p>
                          )}
                          {localizedNotes && (
                            <p className="text-[11px] text-[#A0A0A7] truncate">
                              {localizedNotes}
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* PROJECTS */}
                <div className="text-[13.5px] font-bold text-[#4B4B52]">{formatNumber(projectCounts?.[c.id] || 0)}</div>

                {/* STATUS */}
                <div>
                  <Badge
                    className={
                      c.status === "active"
                        ? "bg-[#DFF6E4] text-[#1B8A46] font-bold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none capitalize"
                        : "bg-[#F6F5F3] text-[#8B8B92] font-semibold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none capitalize"
                    }
                  >
                    {t(`common:statuses.${c.status}`, { defaultValue: c.status })}
                  </Badge>
                </div>

                {/* CREATED */}
                <div className="text-[13px] text-[#4B4B52]">{formatDate(new Date(c.created_at), "MMM d, yyyy")}</div>

                {/* ACTIONS */}
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    className="w-7 h-7 rounded-[8px] bg-[#FDECE3] hover:bg-[#FCD8C8] text-[#EB5A1E] flex items-center justify-center transition-colors"
                    title={t("common:edit")}
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#EB5A1E]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleArchive(c.id, c.status)}
                    className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EAE8E5] text-[#8B8B92] flex items-center justify-center transition-colors"
                    title={c.status === "archived" ? t("projects:clients.restore") : t("projects:clients.archive")}
                  >
                    {c.status === "archived" ? (
                      <ArchiveRestore className="h-3.5 w-3.5 text-[#8B8B92]" />
                    ) : (
                      <Archive className="h-3.5 w-3.5 text-[#8B8B92]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(c.id)}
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

      {adminUi && dialogOpen && (
        <Drawer t={editId ? "Edit client" : "Create client"} onClose={() => setDialogOpen(false)} foot={<><Btn l="Cancel" on={() => setDialogOpen(false)} /><Btn l="Save client" c="primary" on={handleSave} disabled={saving} /></>}>
          <div className="form-grid">
            <div className="field"><label htmlFor="client-name">{tx("Company name")} <span className="required">*</span></label><LocalizedInput id="client-name" type="text" value={form.name} onChange={(v) => setForm({ ...form, name: v })} translatedValue={form.nameTranslated} onTranslatedChange={(v) => setForm({ ...form, nameTranslated: v })} /></div>
            <div className="field"><label htmlFor="client-industry">{tx("Industry")}</label>
              <select id="client-industry" className="select" value={form.industry} onChange={put("industry")}>
                <option value="">{t("projects:clients.dialog.selectIndustry")}</option>
                {[...new Set([...INDUSTRIES, form.industry])].filter(Boolean).map((ind) => <option key={ind} value={ind}>{t(`projects:clients.industries.${ind}`, { defaultValue: ind })}</option>)}
              </select></div>
            <div className="field"><label htmlFor="client-contact">{tx("Primary contact")} <span className="required">*</span></label><input id="client-contact" type="text" value={form.contact_name} onChange={put("contact_name")} /></div>
            <div className="field"><label htmlFor="client-email">{tx("Contact email")}</label><input id="client-email" type="email" value={form.contact_email} onChange={put("contact_email")} /></div>
            <div className="field"><label htmlFor="client-location">{tx("Location")}</label><input id="client-location" type="text" value={form.location} onChange={put("location")} /></div>
            <div className="field"><label htmlFor="client-status">{tx("Status")}</label>
              <select id="client-status" className="select" value={form.status} onChange={put("status")}>
                <option value="active">{tx("Active")}</option>
                <option value={form.status === "active" ? "archived" : form.status}>{tx("Inactive")}</option>
              </select></div>
            <div className="field full"><label>{t("projects:clients.dialog.notes")}</label>{notesEditor}</div>
          </div>
        </Drawer>
      )}

      <Dialog open={dialogOpen && !adminUi} onOpenChange={setDialogOpen}>
        <DialogContent className="z1-drawer font-sans sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-bold text-[#17171A]">
              {editId ? t("projects:clients.dialog.editTitle") : t("projects:clients.dialog.addTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="z1-grid space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.name")}</Label>
              <LocalizedInput
                value={form.name}
                onChange={(v) => setForm({ ...form, name: v })}
                translatedValue={form.nameTranslated}
                onTranslatedChange={(v) => setForm({ ...form, nameTranslated: v })}
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.industry")}</Label>
              <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v })}>
                <SelectTrigger className="w-full bg-white border border-black/10 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px]">
                  <SelectValue placeholder={t("projects:clients.dialog.selectIndustry")} />
                </SelectTrigger>
                <SelectContent>
                  {INDUSTRIES.map((ind) => (
                    <SelectItem key={ind} value={ind}>
                      {t(`projects:clients.industries.${ind}`, { defaultValue: ind })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.contactName")}</Label>
              <Input
                value={form.contact_name}
                onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.contactEmail")}</Label>
              <Input
                type="email"
                value={form.contact_email}
                onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.location")}</Label>
              <Input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder={t("projects:clients.dialog.locationPlaceholder")}
                className="bg-white border border-black/10 rounded-[10px] px-3.5 py-2.5 text-[13.5px] text-[#17171A] focus:outline-none"
              />
            </div>
            <div className="z1-full space-y-1.5">
              <Label className="text-[12.5px] font-semibold text-[#4B4B52]">{t("projects:clients.dialog.notes")}</Label>
              {notesEditor}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="rounded-[10px] text-[13px]">
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 text-[13px]"
            >
              {saving ? t("common:saving") : editId ? t("common:update") : t("common:create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title={t("projects:clients.deleteDialog.title")}
        description={t("projects:clients.deleteDialog.description")}
        confirmLabel={t("projects:clients.deleteDialog.confirm")}
        loading={deleting}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteClientOpen}
        onOpenChange={setBulkDeleteClientOpen}
        title={t(
          selectedClientIds.size === 1
            ? "projects:clients.deleteDialog.bulkTitle"
            : "projects:clients.deleteDialog.bulkTitlePlural",
          { count: formatNumber(selectedClientIds.size) }
        )}
        description={t(
          selectedClientIds.size === 1
            ? "projects:clients.deleteDialog.bulkDesc"
            : "projects:clients.deleteDialog.bulkDescPlural",
          { count: formatNumber(selectedClientIds.size) }
        )}
        confirmLabel={t("projects:clients.deleteDialog.deleteAll")}
        loading={deleting}
        onConfirm={handleBulkDeleteClients}
      />
    </div>
  );
}

