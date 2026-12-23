import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toSlug } from "@/lib/utils";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { LocalizedInput } from "@/components/ui/localized-field";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DataRow, RowPrimary, RowDataItem, RowBadgeItem, RowActions, TableHeader, editButtonClass } from "@/components/ui/data-row";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { ArrowLeft, Save, Plus, Trash2 } from "lucide-react";

export default function PhaseEditPage() {
  const { t } = useTranslation(["projects", "common"]);
  const { language } = useLanguage();
  const { slug, phaseId } = useParams<{ slug: string; phaseId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = profile?.role === "admin" || profile?.role === "project_manager";

  const [editingTitle, setEditingTitle] = useState("");
  const [editingTitleLoc, setEditingTitleLoc] = useState("");
  const [editingDueDate, setEditingDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  const [addSprintOpen, setAddSprintOpen] = useState(false);
  const [sprintName, setSprintName] = useState("");
  const [sprintNameLoc, setSprintNameLoc] = useState("");
  const [sprintStartDate, setSprintStartDate] = useState("");
  const [sprintEndDate, setSprintEndDate] = useState("");
  const [confirmSprintDelId, setConfirmSprintDelId] = useState<string | null>(null);
  const [selectedSprintIds, setSelectedSprintIds] = useState<Set<string>>(new Set());
  const [bulkDeleteSprintOpen, setBulkDeleteSprintOpen] = useState(false);

  const { data: resolvedId } = useQuery({
    queryKey: ["resolve-project-slug", slug],
    queryFn: async () => {
      const { data } = await supabase.from("projects").select("id, name");
      const match = (data || []).find((p: any) => toSlug(p.name) === slug);
      return match?.id || null;
    },
    enabled: !!slug,
  });

  const projectId = resolvedId;

  const { data: phase, isLoading: phaseLoading } = useQuery({
    queryKey: ["project-phase", phaseId],
    queryFn: async () => {
      const { data } = await supabase.from("project_phases").select("*").eq("id", phaseId!).single();
      return data;
    },
    enabled: !!phaseId,
  });

  useEffect(() => {
    if (phase) {
      setEditingTitle(phase.title || "");
      setEditingTitleLoc(getFieldTranslation((phase as any).translations, "title", language));
      setEditingDueDate(phase.due_date || "");
    }
  }, [phase, language]);

  const { data: phaseSprints = [], isLoading: sprintsLoading } = useQuery({
    queryKey: ["phase-sprints", phaseId],
    queryFn: async () => {
      const { data } = await supabase
        .from("sprints")
        .select("*")
        .eq("phase_id", phaseId!)
        .order("start_date", { ascending: false });
      return data || [];
    },
    enabled: !!phaseId && !!projectId,
  });

  const handleSaveAll = async () => {
    const titleCheck = validateLocalizedField(editingTitle, editingTitleLoc, language, {
      required: true,
      fieldLabel: t("projects:phaseEdit.titleLabel"),
    });
    if (!titleCheck.valid) { toast.error(titleCheck.error); return; }
    setSaving(true);
    try {
      const translations = buildTranslationsPayload((phase as any)?.translations, language, {
        title: editingTitleLoc,
      });
      const { error: phaseError } = await supabase.from("project_phases").update({
        title: editingTitle.trim(),
        due_date: editingDueDate || null,
        translations,
      } as any).eq("id", phaseId!);
      if (phaseError) throw phaseError;

      toast.success(t("projects:phaseEdit.toasts.saved"));
      queryClient.invalidateQueries({ queryKey: ["project-phase", phaseId] });
      queryClient.invalidateQueries({ queryKey: ["project-phases", projectId] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSaving(false); }
  };

  const handleAddSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameCheck = validateLocalizedField(sprintName, sprintNameLoc, language, {
      required: true,
      fieldLabel: t("projects:phaseEdit.sprintName"),
    });
    if (!nameCheck.valid) { toast.error(nameCheck.error); return; }
    if (!sprintStartDate || !sprintEndDate) return;
    const translations = buildTranslationsPayload(null, language, {
      name: sprintNameLoc,
    });
    const { error } = await supabase.from("sprints").insert({
      project_id: projectId,
      phase_id: phaseId,
      name: sprintName.trim(),
      start_date: sprintStartDate,
      end_date: sprintEndDate,
      status: "planned",
      translations,
    } as any);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(t("projects:phaseEdit.toasts.sprintCreated"));
    setAddSprintOpen(false);
    setSprintName("");
    setSprintNameLoc("");
    setSprintStartDate("");
    setSprintEndDate("");
    queryClient.invalidateQueries({ queryKey: ["phase-sprints", phaseId] });
  };

  const deleteSprint = async (sprintId: string) => {
    const { error } = await supabase.from("sprints").delete().eq("id", sprintId);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(t("projects:phaseEdit.toasts.sprintDeleted"));
    setConfirmSprintDelId(null);
    queryClient.invalidateQueries({ queryKey: ["phase-sprints", phaseId] });
  };

  const handleBulkDeleteSprints = async () => {
    const ids = Array.from(selectedSprintIds);
    if (!ids.length) return;
    const { error } = await supabase.from("sprints").delete().in("id", ids);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(t("projects:phaseEdit.toasts.bulkDeleted", { count: formatNumber(ids.length) }));
    setSelectedSprintIds(new Set());
    setBulkDeleteSprintOpen(false);
    queryClient.invalidateQueries({ queryKey: ["phase-sprints", phaseId] });
  };

  if (!isAdmin) {
    return <div className="text-center py-12 text-muted-foreground">{t("projects:phaseEdit.accessDenied")}</div>;
  }

  if (phaseLoading) {
    return <div className="flex items-center justify-center py-12 text-muted-foreground">{t("common:loading")}</div>;
  }

  if (!phase) {
    return <div className="text-center py-12 text-muted-foreground">{t("projects:phaseEdit.notFound")}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => { if (window.history.length > 1) navigate(-1); else navigate(`/projects/${slug}`); }}>
          <ArrowLeft className="h-4 w-4 rtl-flip" />
        </Button>
        <h1 className="text-2xl font-bold tracking-tight flex-1">{t("projects:phaseEdit.title")}</h1>
        <Button onClick={handleSaveAll} disabled={saving}>
          <Save className="h-4 w-4 me-2" />{saving ? t("common:saving") : t("common:save")}
        </Button>
      </div>

      <Card className="p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("projects:phaseEdit.titleLabel")}</label>
            <LocalizedInput
              value={editingTitle}
              onChange={setEditingTitle}
              translatedValue={editingTitleLoc}
              onTranslatedChange={setEditingTitleLoc}
              placeholder={t("projects:phaseEdit.titlePlaceholder")}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("projects:phaseEdit.dueDate")}</label>
            <Input type="date" value={editingDueDate} onChange={(e) => setEditingDueDate(e.target.value)} />
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">
            {t("projects:phaseEdit.sprintsCount", { count: formatNumber(phaseSprints.length) })}
          </h2>
          <Button size="sm" onClick={() => setAddSprintOpen(true)} className="rounded-button bg-primary text-white hover:bg-black hover:text-white">
            <Plus className="h-4 w-4 me-1 text-white" /> {t("projects:phaseEdit.addSprint")}
          </Button>
        </div>
        {sprintsLoading ? (
          <p className="text-sm text-muted-foreground">{t("common:loading")}</p>
        ) : phaseSprints.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("projects:phaseEdit.noSprints")}</p>
        ) : (
          <div>
            <TableHeader gridCols="40px 1fr 112px 96px 80px">
              <div className="flex items-center justify-center">
                <input type="checkbox" className="h-4 w-4 rounded border-gray-300"
                  checked={selectedSprintIds.size === phaseSprints.length && phaseSprints.length > 0}
                  onChange={(e) => {
                    if (e.target.checked) setSelectedSprintIds(new Set(phaseSprints.map((s: any) => s.id)));
                    else setSelectedSprintIds(new Set());
                  }} />
              </div>
              <span>{t("projects:phaseEdit.columns.sprint")}</span>
              <span>{t("projects:phaseEdit.columns.dates")}</span>
              <span>{t("projects:phaseEdit.columns.status")}</span>
              <span className="text-end">{t("projects:phaseEdit.columns.actions")}</span>
            </TableHeader>
            {selectedSprintIds.size > 0 && (
              <div className="flex items-center justify-between px-4 py-2 bg-blue-50 border-b border-blue-100">
                <span className="text-sm text-blue-700">
                  {selectedSprintIds.size > 1
                    ? t("projects:phaseEdit.selectedCountPlural", { count: formatNumber(selectedSprintIds.size) })
                    : t("projects:phaseEdit.selectedCount", { count: formatNumber(selectedSprintIds.size) })}
                </span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setSelectedSprintIds(new Set())} className="px-3 py-1 text-xs text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg bg-white">{t("projects:clients.clearSelection")}</button>
                  <button onClick={() => setBulkDeleteSprintOpen(true)} className="px-3 py-1 text-xs bg-red-600 text-white rounded-lg hover:bg-red-700 flex items-center gap-1">
                    <Trash2 className="h-3.5 w-3.5" /> {t("projects:clients.deleteSelected")}
                  </button>
                </div>
              </div>
            )}
            {phaseSprints.map((s: any) => (
              <DataRow key={s.id} gridCols="40px 1fr 112px 96px 80px">
                <div className="flex items-center justify-center">
                  <input type="checkbox" className="h-4 w-4 rounded border-gray-300"
                    checked={selectedSprintIds.has(s.id)}
                    onChange={(e) => {
                      const next = new Set(selectedSprintIds);
                      if (e.target.checked) next.add(s.id); else next.delete(s.id);
                      setSelectedSprintIds(next);
                    }} />
                </div>
                <div>
                  <RowPrimary className="whitespace-normal break-words">{getLocalizedText(s.name, s.translations, "name", language)}</RowPrimary>
                </div>
                <RowDataItem label={t("projects:phaseEdit.columns.dates")}>
                  {formatDate(s.start_date + "T00:00:00", "MMM d")} – {formatDate(s.end_date + "T00:00:00", "MMM d")}
                </RowDataItem>
                <RowBadgeItem label={t("projects:phaseEdit.columns.status")}>
                  <Badge className={
                    s.status === "active" ? "bg-green-100 text-green-800" :
                      s.status === "completed" ? "bg-blue-100 text-blue-800" :
                        "bg-gray-100 text-gray-800"
                  }>{t(`common:statuses.${s.status}`, { defaultValue: s.status })}</Badge>
                </RowBadgeItem>
                <RowActions className="justify-self-end">
                  <button onClick={() => setConfirmSprintDelId(s.id)} className={editButtonClass} title={t("projects:phaseEdit.deleteSprintTitle")}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </button>
                </RowActions>
              </DataRow>
            ))}
          </div>
        )}
      </Card>
      {/* Add Sprint Dialog */}
      <Dialog open={addSprintOpen} onOpenChange={(o) => { setAddSprintOpen(o); if (!o) { setSprintName(""); setSprintNameLoc(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("projects:phaseEdit.addSprintDialogTitle", { phase: getLocalizedText(phase?.title, (phase as any)?.translations, "title", language) })}</DialogTitle></DialogHeader>
          <form onSubmit={handleAddSprint} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("projects:phaseEdit.sprintName")}</label>
              <LocalizedInput
                value={sprintName}
                onChange={setSprintName}
                translatedValue={sprintNameLoc}
                onTranslatedChange={setSprintNameLoc}
                placeholder={t("projects:phaseEdit.sprintNamePlaceholder")}
                required
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("projects:phaseEdit.startDate")}</label>
              <Input type="date" value={sprintStartDate} onChange={(e) => setSprintStartDate(e.target.value)} required max={sprintEndDate || undefined} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("projects:phaseEdit.endDate")}</label>
              <Input type="date" value={sprintEndDate} onChange={(e) => setSprintEndDate(e.target.value)} required min={sprintStartDate || undefined} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddSprintOpen(false)}>{t("common:cancel")}</Button>
              <Button type="submit">{t("projects:phaseEdit.createSprint")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Sprint Confirmation */}
      <AlertDialog open={!!confirmSprintDelId} onOpenChange={(open) => !open && setConfirmSprintDelId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("projects:phaseEdit.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("projects:phaseEdit.deleteConfirmDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmSprintDelId) deleteSprint(confirmSprintDelId); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t("common:delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDeleteSprintOpen} onOpenChange={setBulkDeleteSprintOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selectedSprintIds.size > 1
                ? t("projects:phaseEdit.bulkDeleteTitlePlural", { count: formatNumber(selectedSprintIds.size) })
                : t("projects:phaseEdit.bulkDeleteTitle", { count: formatNumber(selectedSprintIds.size) })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("projects:phaseEdit.bulkDeleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkDeleteSprints} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t("projects:clients.deleteDialog.deleteAll")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
