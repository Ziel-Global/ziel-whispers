import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, formatHours } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLanguageMeta, getLocalizedText } from "@/lib/localizedContent";

export interface EditLogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editLog: any;
  editEmpName?: string;
  allProjects: any[];
  categories: Array<{ code: string; label: string }>;
  editProjectId: string | null;
  setEditProjectId: (id: string | null) => void;
  editCategory: string;
  setEditCategory: (cat: string) => void;
  editDescription: string;
  setEditDescription: (desc: string) => void;
  editDescriptionTranslated?: string;
  setEditDescriptionTranslated?: (desc: string) => void;
  comment: string;
  setComment: (comm: string) => void;
  commentTranslated?: string;
  setCommentTranslated?: (comm: string) => void;
  reason: string;
  setReason: (reason: string) => void;
  /** The log itself changed, not only the comment */
  needsReason: boolean;
  onSave: (logId: string) => void;
}

export function EditLogModal({
  open,
  onOpenChange,
  editLog,
  editEmpName,
  allProjects,
  categories,
  editProjectId,
  setEditProjectId,
  editCategory,
  setEditCategory,
  editDescription,
  setEditDescription,
  editDescriptionTranslated = "",
  setEditDescriptionTranslated,
  comment,
  setComment,
  commentTranslated = "",
  setCommentTranslated,
  reason,
  setReason,
  needsReason,
  onSave,
}: EditLogModalProps) {
  const { t } = useTranslation(["logs", "common"]);
  const { language } = useLanguage();
  const activeMeta = getLanguageMeta(language);
  if (!editLog) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("logs:admin.editModal.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase tracking-wide">
                {t("logs:admin.editModal.employee")}
              </span>
              <p className="font-medium">{editEmpName || editLog.users?.full_name}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase tracking-wide">
                {t("logs:admin.editModal.date")}
              </span>
              <p className="font-medium">{formatDate(new Date(editLog.log_date + "T00:00:00"), "MMM d, yyyy")}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase tracking-wide">
                {t("logs:admin.editModal.hours")}
              </span>
              <p className="font-medium">{formatHours(editLog.hours)}</p>
            </div>
            {editLog.submitted_at && (
              <div className="space-y-0.5">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">
                  {t("logs:admin.editModal.submitted")}
                </span>
                <p className="font-medium">{formatDate(new Date(editLog.submitted_at), "h:mm a")}</p>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.description")}</Label>
            {language === "en" || !setEditDescriptionTranslated ? (
              <ClassicEditor
                rows={3}
                variant="full"
                placeholder={t("logs:admin.editModal.descriptionPlaceholder")}
                value={editDescription}
                onChange={setEditDescription}
              />
            ) : (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      EN
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {t("common:localizedField.english")}
                    </span>
                  </div>
                  <div dir="ltr">
                    <ClassicEditor
                      rows={3}
                      variant="full"
                      placeholder={t("logs:admin.editModal.descriptionPlaceholder")}
                      value={editDescription}
                      onChange={setEditDescription}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      {activeMeta.shortCode}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {activeMeta.nativeName}
                    </span>
                  </div>
                  <div dir={activeMeta.dir}>
                    <ClassicEditor
                      rows={3}
                      variant="full"
                      placeholder={t("logs:admin.editModal.descriptionPlaceholder")}
                      value={editDescriptionTranslated}
                      onChange={setEditDescriptionTranslated}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.project")}</Label>
            <Select value={editProjectId || ""} onValueChange={setEditProjectId}>
              <SelectTrigger>
                <SelectValue placeholder={t("logs:submit.form.selectProject")} />
              </SelectTrigger>
              <SelectContent>
                {allProjects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {getLocalizedText(p.name, p.translations, "name", language)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.category")}</Label>
            <Select value={editCategory} onValueChange={setEditCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.adminComment")}</Label>
            <LocalizedTextarea
              rows={2}
              placeholder={t("logs:admin.editModal.adminCommentPlaceholder")}
              value={comment}
              onChange={setComment}
              translatedValue={commentTranslated}
              onTranslatedChange={(v) => setCommentTranslated?.(v)}
            />
          </div>
          {needsReason && (
            <div className="space-y-2">
              <Label htmlFor="edit-log-reason" className="text-sm font-medium">
                {t("logs:admin.reason.edit")}
              </Label>
              <Textarea id="edit-log-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          <DialogFooter className="pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button disabled={needsReason && !reason.trim()} onClick={() => onSave(editLog.id)}>
              {t("logs:admin.editModal.saveChanges")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
