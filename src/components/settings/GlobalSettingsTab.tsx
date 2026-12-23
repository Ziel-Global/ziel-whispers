import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  useDepartments,
  DEPARTMENTS_QUERY_KEY,
  type DepartmentRecord,
} from "@/hooks/useDepartments";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LocalizedInput } from "@/components/ui/localized-field";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
  Building2,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Users,
  AlertCircle,
  Loader2,
} from "lucide-react";

export function GlobalSettingsTab() {
  const { t } = useTranslation(["settings", "common"]);
  const { profile } = useAuth();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const { departments, isLoading } = useDepartments();

  const [newName, setNewName] = useState("");
  const [newNameTranslated, setNewNameTranslated] = useState("");
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingNameTranslated, setEditingNameTranslated] = useState("");
  const [renaming, setRenaming] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DepartmentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Fetch user counts per department for this tenant
  const { data: userDeptRows } = useQuery({
    queryKey: ["department-user-counts", profile?.tenant_id],
    enabled: !!profile?.tenant_id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, department");
      if (error) throw error;
      return data ?? [];
    },
  });

  const userCountByDept = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of userDeptRows ?? []) {
      const dept = row.department?.trim();
      if (dept) {
        map[dept] = (map[dept] || 0) + 1;
      }
    }
    return map;
  }, [userDeptRows]);

  const invalidateDepartmentCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: DEPARTMENTS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ["tenant-user-departments"] }),
      queryClient.invalidateQueries({ queryKey: ["department-user-counts"] }),
      queryClient.invalidateQueries({ queryKey: ["employees"] }),
      queryClient.invalidateQueries({ queryKey: ["report-employees"] }),
      queryClient.invalidateQueries({ queryKey: ["announcements"] }),
    ]);
  };

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const validation = validateLocalizedField(newName, newNameTranslated, language, {
      required: true,
      fieldLabel: t("settings:departments.title"),
    });
    if (!validation.valid) {
      toast.error(validation.error || t("settings:departments.toasts.enterName"));
      return;
    }
    const trimmed = newName.trim();
    if (trimmed.length > 100 || newNameTranslated.trim().length > 100) {
      toast.error(t("settings:departments.toasts.maxLength"));
      return;
    }
    if (
      departments.some(
        (d) => d.name.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      toast.error(t("settings:departments.toasts.alreadyExists", { name: trimmed }));
      return;
    }

    setAdding(true);
    try {
      const translations = buildTranslationsPayload(null, language, {
        name: newNameTranslated,
      });
      const { error } = await supabase.from("departments").insert({
        name: trimmed,
        created_by: profile?.id ?? null,
        translations,
      } as any);

      if (error) {
        if (error.code === "23505") {
          toast.error(t("settings:departments.toasts.alreadyExists", { name: trimmed }));
        } else {
          toast.error(translateError(error) || t("settings:departments.toasts.addFailed"));
        }
        return;
      }

      const displayName = getLocalizedText(trimmed, translations, "name", language);
      setNewName("");
      setNewNameTranslated("");
      toast.success(t("settings:departments.toasts.added", { name: displayName }));
      await invalidateDepartmentCaches();
    } catch (err: unknown) {
      toast.error(translateError(err) || t("settings:departments.toasts.addFailed"));
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (dept: DepartmentRecord) => {
    setEditingId(dept.id);
    setEditingName(dept.name);
    setEditingNameTranslated(getFieldTranslation(dept.translations, "name", language));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingName("");
    setEditingNameTranslated("");
  };

  const handleRename = async (dept: DepartmentRecord) => {
    const validation = validateLocalizedField(editingName, editingNameTranslated, language, {
      required: true,
      fieldLabel: t("settings:departments.title"),
    });
    if (!validation.valid) {
      toast.error(validation.error || t("settings:departments.toasts.cannotBeEmpty"));
      return;
    }
    const trimmed = editingName.trim();
    if (trimmed.length > 100 || editingNameTranslated.trim().length > 100) {
      toast.error(t("settings:departments.toasts.maxLength"));
      return;
    }
    const existingTranslated = getFieldTranslation(dept.translations, "name", language).trim();
    const nameChanged = trimmed !== dept.name;
    const translationChanged = language !== "en" && editingNameTranslated.trim() !== existingTranslated;

    if (!nameChanged && !translationChanged) {
      cancelEdit();
      return;
    }
    if (
      nameChanged &&
      departments.some(
        (d) =>
          d.id !== dept.id &&
          d.name.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      toast.error(t("settings:departments.toasts.alreadyExists", { name: trimmed }));
      return;
    }

    setRenaming(true);
    try {
      let updatedCount = 0;
      if (nameChanged) {
        const { data, error } = await supabase.rpc("rename_department", {
          p_department_id: dept.id,
          p_new_name: trimmed,
        });

        if (error) {
          toast.error(translateError(error) || t("settings:departments.toasts.renameFailed"));
          return;
        }
        updatedCount = data?.[0]?.updated_users_count ?? 0;
      }

      const updatedTranslations = buildTranslationsPayload(dept.translations, language, {
        name: editingNameTranslated,
      });
      if (language !== "en") {
        const { error: transError } = await supabase
          .from("departments")
          .update({ translations: updatedTranslations } as any)
          .eq("id", dept.id);
        if (transError) {
          toast.error(translateError(transError) || t("settings:departments.toasts.renameFailed"));
          return;
        }
      }

      const displayName = getLocalizedText(trimmed, updatedTranslations, "name", language);
      toast.success(
        updatedCount > 0
          ? updatedCount === 1
            ? t("settings:departments.toasts.renamedWithUsers", { name: displayName, count: formatNumber(updatedCount) })
            : t("settings:departments.toasts.renamedWithUsersPlural", { name: displayName, count: formatNumber(updatedCount) })
          : t("settings:departments.toasts.renamed", { name: displayName })
      );
      cancelEdit();
      await invalidateDepartmentCaches();
    } catch (err: unknown) {
      toast.error(translateError(err) || t("settings:departments.toasts.renameFailed"));
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteClick = (dept: DepartmentRecord) => {
    const count = userCountByDept[dept.name] ?? 0;
    const displayName = getLocalizedText(dept.name, dept.translations, "name", language);
    if (count > 0) {
      toast.error(
        count === 1
          ? t("settings:departments.toasts.cannotDeleteAssigned", { name: displayName, count: formatNumber(count) })
          : t("settings:departments.toasts.cannotDeleteAssignedPlural", { name: displayName, count: formatNumber(count) })
      );
      return;
    }
    setDeleteTarget(dept);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { error } = await supabase.rpc("delete_department", {
        p_department_id: deleteTarget.id,
      });

      if (error) {
        toast.error(translateError(error) || t("settings:departments.toasts.deleteFailed"));
        return;
      }

      const displayName = getLocalizedText(deleteTarget.name, deleteTarget.translations, "name", language);
      toast.success(t("settings:departments.toasts.deleted", { name: displayName }));
      setDeleteTarget(null);
      await invalidateDepartmentCaches();
    } catch (err: unknown) {
      toast.error(translateError(err) || t("settings:departments.toasts.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-[30px] h-[30px] rounded-[9px] bg-[#FFF3ED] text-[#EB5A1E] flex items-center justify-center shrink-0">
              <Building2 className="w-[15px] h-[15px]" />
            </div>
            <div>
              <div className="text-[13px] font-bold text-[#17171A]">
                {t("settings:departments.title")}
              </div>
              <div className="text-[10px] text-[#8B8B92] mt-0.5 leading-snug">
                {t("settings:departments.subtitle")}
              </div>
            </div>
          </div>
          <Badge variant="secondary" className="text-[11px] font-semibold">
            {departments.length === 1
              ? t("settings:departments.countSingular", { count: formatNumber(departments.length) })
              : t("settings:departments.countPlural", { count: formatNumber(departments.length) })}
          </Badge>
        </div>

        {/* Add department form */}
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row sm:items-end gap-2 mb-4">
          <LocalizedInput
            value={newName}
            onChange={setNewName}
            translatedValue={newNameTranslated}
            onTranslatedChange={setNewNameTranslated}
            placeholder={t("settings:departments.inputPlaceholder")}
            maxLength={100}
            className="h-9 text-[12px]"
            containerClassName="flex-1"
            inline
            disabled={adding}
          />
          <Button
            type="submit"
            disabled={adding}
            className="h-9 rounded-[10px] bg-[#EB5A1E] hover:bg-[#C64715] text-white text-[12px] font-semibold shrink-0"
          >
            {adding ? (
              <Loader2 className="h-4 w-4 me-1.5 animate-spin" />
            ) : (
              <Plus className="h-4 w-4 me-1.5" />
            )}
            {t("settings:departments.addDepartment")}
          </Button>
        </form>

        {/* Department list */}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-11 w-full rounded-[10px]" />
            <Skeleton className="h-11 w-full rounded-[10px]" />
            <Skeleton className="h-11 w-full rounded-[10px]" />
          </div>
        ) : departments.length === 0 ? (
          <div className="rounded-[11px] border border-dashed border-amber-300 bg-amber-50/70 p-5 text-center">
            <AlertCircle className="h-6 w-6 text-amber-600 mx-auto mb-2" />
            <p className="text-[13px] font-semibold text-amber-950">
              {t("settings:departments.emptyTitle")}
            </p>
            <p className="text-[11.5px] text-amber-800 mt-1 max-w-md mx-auto">
              {t("settings:departments.emptyDescription")}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/[0.06] border border-black/[0.075] rounded-[11px] overflow-hidden">
            {departments.map((dept) => {
              const count = userCountByDept[dept.name] ?? 0;
              const isEditing = editingId === dept.id;

              return (
                <div
                  key={dept.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white hover:bg-[#FAFAFB] transition-colors"
                >
                  {isEditing ? (
                    <div className="flex items-end gap-2 flex-1 min-w-0">
                      <LocalizedInput
                        value={editingName}
                        onChange={setEditingName}
                        translatedValue={editingNameTranslated}
                        onTranslatedChange={setEditingNameTranslated}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleRename(dept);
                          } else if (e.key === "Escape") {
                            cancelEdit();
                          }
                        }}
                        maxLength={100}
                        className="h-8 text-[12px]"
                        containerClassName="flex-1 max-w-lg"
                        inline
                        autoFocus
                        disabled={renaming}
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleRename(dept)}
                        disabled={renaming}
                        className="h-8 px-2.5 bg-[#17171A] hover:bg-[#2C2C30] text-white text-[11px]"
                      >
                        {renaming ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5 me-1" />
                        )}
                        {t("common:save")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={cancelEdit}
                        disabled={renaming}
                        className="h-8 px-2 text-[11px]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[12.5px] font-semibold text-[#17171A] truncate">
                          {getLocalizedText(dept.name, dept.translations, "name", language)}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10.5px] font-medium text-[#6B6B73] gap-1 shrink-0"
                        >
                          <Users className="h-3 w-3" />
                          {count === 1
                            ? t("settings:departments.userCountSingular", { count: formatNumber(count) })
                            : t("settings:departments.userCountPlural", { count: formatNumber(count) })}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => startEdit(dept)}
                          className="h-8 px-2 text-[#5B5B63] hover:text-[#17171A]"
                          title={t("settings:departments.renameTitle")}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDeleteClick(dept)}
                          className={
                            count > 0
                              ? "h-8 px-2 text-[#B8B8C0] hover:text-amber-700 hover:bg-amber-50"
                              : "h-8 px-2 text-[#5B5B63] hover:text-destructive hover:bg-destructive/10"
                          }
                          title={
                            count > 0
                              ? t("settings:departments.cannotDeleteTitle", { count: formatNumber(count) })
                              : t("settings:departments.deleteTitle")
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[10px] text-[#8B8B92] mt-3 leading-relaxed">
          {t("settings:departments.footerNote")}
        </p>
      </section>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings:departments.deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings:departments.deleteDialog.descriptionPrefix")}
              <span className="font-semibold text-foreground">
                {deleteTarget ? getLocalizedText(deleteTarget.name, deleteTarget.translations, "name", language) : ""}
              </span>
              {t("settings:departments.deleteDialog.descriptionSuffix")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? t("settings:departments.deleteDialog.deleting") : t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
