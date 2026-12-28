import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WAIVE_REASONS, WaiveReason, waiveLateAttendance, unwaiveLateAttendance } from "@/lib/lateDeductions";
import { formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useLanguage } from "@/contexts/LanguageContext";
import { validateLocalizedField } from "@/lib/localizedContent";

export interface LateWaiveTarget {
  attendanceId: string;
  employeeName: string;
  date: string;
  minutesLate: number;
  mode: "waive" | "unwaive";
}

/** Waive / unwaive one late arrival. Role and tenant checks happen in the DB. */
export function LateWaiveDialog({
  target,
  onClose,
  onDone,
}: {
  target: LateWaiveTarget | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation("attendance");
  const { language } = useLanguage();
  const [reason, setReason] = useState<WaiveReason | "">("");
  const [note, setNote] = useState("");
  const [noteTranslated, setNoteTranslated] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReason("");
    setNote("");
    setNoteTranslated("");
  }, [target]);

  const isWaive = target?.mode === "waive";
  const noteRequired = isWaive ? reason === "other" : true;
  const noteValidation = validateLocalizedField(note, noteTranslated, language, {
    required: noteRequired,
  });
  const canSubmit = isWaive ? !!reason && noteValidation.valid : noteValidation.valid;

  const submit = async () => {
    if (!target) return;
    const check = validateLocalizedField(note, noteTranslated, language, {
      required: noteRequired,
    });
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    if (!canSubmit) return;
    setSaving(true);
    try {
      if (isWaive) await waiveLateAttendance(target.attendanceId, reason as WaiveReason, note);
      else await unwaiveLateAttendance(target.attendanceId, note);
      toast.success(isWaive ? t("waive.waivedToast") : t("waive.unwaivedToast"));
      onDone();
      onClose();
    } catch (e: any) {
      toast.error(translateError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isWaive ? t("waive.waiveTitle") : t("waive.unwaiveTitle")}</DialogTitle>
          {target && (
            <DialogDescription>
              {t("waive.summary", {
                name: target.employeeName,
                date: toArabicDigits(target.date),
                mins: formatNumber(target.minutesLate),
              })}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-3">
          {isWaive && (
            <div className="space-y-1">
              <Label>{t("waive.reasonLabel")}</Label>
              <Select value={reason} onValueChange={(v) => setReason(v as WaiveReason)}>
                <SelectTrigger><SelectValue placeholder={t("waive.reasonPlaceholder")} /></SelectTrigger>
                <SelectContent>
                  {WAIVE_REASONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {t(`waive.reasons.${r.value}` as any, { defaultValue: r.label })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label>
              {isWaive
                ? noteRequired ? t("waive.noteRequired") : t("waive.noteOptional")
                : t("waive.removeReasonLabel")}
            </Label>
            <LocalizedTextarea
              value={note}
              onChange={setNote}
              translatedValue={noteTranslated}
              onTranslatedChange={setNoteTranslated}
              placeholder={isWaive ? t("waive.notePlaceholder") : t("waive.removeReasonPlaceholder")}
              maxLength={500}
            />
          </div>
          {!isWaive && (
            <p className="text-xs text-muted-foreground">{t("waive.removeWarning")}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{t("waive.cancel")}</Button>
          <Button onClick={submit} disabled={!canSubmit || saving}>
            {saving ? t("waive.saving") : isWaive ? t("waive.waiveBtn") : t("waive.removeBtn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
