import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MISC_PROJECT_ID } from "@/lib/utils";
import { formatDate, formatHours } from "@/lib/formatters";

export interface EditLogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editLog: any;
  editEmpName?: string;
  allProjects: any[];
  categories: string[];
  editProjectId: string | null;
  setEditProjectId: (id: string | null) => void;
  editCategory: string;
  setEditCategory: (cat: string) => void;
  editDescription: string;
  setEditDescription: (desc: string) => void;
  comment: string;
  setComment: (comm: string) => void;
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
  comment,
  setComment,
  onSave,
}: EditLogModalProps) {
  const { t } = useTranslation(["logs", "common"]);
  if (!editLog) return null;

  const tCategory = (c: string) =>
    t(`logs:categories.${c}`, { defaultValue: c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) });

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
            <ClassicEditor
              rows={3}
              variant="full"
              placeholder={t("logs:admin.editModal.descriptionPlaceholder")}
              value={editDescription}
              onChange={setEditDescription}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.project")}</Label>
            <Select value={editProjectId || MISC_PROJECT_ID} onValueChange={setEditProjectId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {allProjects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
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
                  <SelectItem key={c} value={c}>{tCategory(c)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("logs:admin.editModal.adminComment")}</Label>
            <Textarea
              rows={2}
              placeholder={t("logs:admin.editModal.adminCommentPlaceholder")}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
          <DialogFooter className="pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button onClick={() => onSave(editLog.id)}>
              {t("logs:admin.editModal.saveChanges")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
