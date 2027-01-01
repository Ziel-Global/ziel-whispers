import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LocalizedInput } from "@/components/ui/localized-field";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { getLanguageMeta } from "@/lib/localizedContent";
import type { SupportedLanguage } from "@/i18n";

export interface AnnouncementFormState {
  title: string;
  titleTranslated: string;
  body: string;
  bodyTranslated: string;
  priority: string;
  audience: string;
  publish_at: string;
}

interface AnnouncementFormDrawerProps {
  open: boolean;
  isEditing: boolean;
  form: AnnouncementFormState;
  language: SupportedLanguage;
  departments: string[];
  getDepartmentLabel: (name: string, lang?: string) => string;
  saving: boolean;
  onChange: (updater: (prev: AnnouncementFormState) => AnnouncementFormState) => void;
  onClose: () => void;
  onSave: () => void;
}

export function AnnouncementFormDrawer({
  open,
  isEditing,
  form,
  language,
  departments,
  getDepartmentLabel,
  saving,
  onChange,
  onClose,
  onSave,
}: AnnouncementFormDrawerProps) {
  const { t } = useTranslation(["communication", "common"]);
  const activeMeta = getLanguageMeta(language);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        overlayClassName="zr-dialog-overlay"
        className="zr-page w-full sm:max-w-[560px] flex flex-col p-0 overflow-hidden"
      >
        <SheetHeader className="px-5 py-4 border-b border-[#e9e8e5]">
          <SheetTitle className="text-base font-semibold text-[#1a1b1e]">
            {isEditing ? "Edit announcement" : "New announcement"}
          </SheetTitle>
          <SheetDescription className="text-xs text-[#737579]">
            Publish immediately or schedule for a future date and time.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[11.5px] font-medium text-[#5c5f66]">
              {t("communication:announcements.dialog.titleLabel")} *
            </label>
            <LocalizedInput
              required
              value={form.title}
              translatedValue={form.titleTranslated}
              onChange={(val) => onChange((prev) => ({ ...prev, title: val }))}
              onTranslatedChange={(val) =>
                onChange((prev) => ({ ...prev, titleTranslated: val }))
              }
              placeholder={t("communication:announcements.dialog.titlePlaceholder")}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11.5px] font-medium text-[#5c5f66]">
              {t("communication:announcements.dialog.messageLabel")} *
            </label>
            <ClassicEditor
              value={form.body}
              onChange={(html) => onChange((prev) => ({ ...prev, body: html }))}
              placeholder={t("communication:announcements.dialog.messagePlaceholder")}
              minHeight={130}
            />
          </div>

          {language !== "en" && (
            <div className="space-y-1.5">
              <label className="block text-[11.5px] font-medium text-[#5c5f66]">
                {t("communication:announcements.dialog.messageLabel")} (
                {activeMeta.nativeName}) *
              </label>
              <ClassicEditor
                value={form.bodyTranslated}
                onChange={(html) =>
                  onChange((prev) => ({ ...prev, bodyTranslated: html }))
                }
                placeholder={`${t("communication:announcements.dialog.messagePlaceholder")} (${activeMeta.nativeName})`}
                minHeight={120}
              />
            </div>
          )}

          <div className="zr-form-grid">
            <div className="zr-field">
              <label htmlFor="zr-ann-priority">Priority</label>
              <select
                id="zr-ann-priority"
                className="zr-select w-full"
                value={form.priority}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, priority: e.target.value }))
                }
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            <div className="zr-field">
              <label htmlFor="zr-ann-audience">Audience</label>
              <select
                id="zr-ann-audience"
                className="zr-select w-full"
                value={form.audience}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, audience: e.target.value }))
                }
              >
                <option value="all">All employees</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {getDepartmentLabel(d, language)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="zr-field">
            <label htmlFor="zr-ann-publish">Publish date &amp; time (optional)</label>
            <input
              id="zr-ann-publish"
              type="datetime-local"
              className="zr-input w-full"
              value={form.publish_at}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, publish_at: e.target.value }))
              }
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#e9e8e5] flex items-center justify-end gap-2 bg-[#fbfaf8]">
          <button
            type="button"
            className="zr-btn"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="zr-btn primary"
            onClick={onSave}
            disabled={saving}
          >
            <Check className="h-3.5 w-3.5" />
            {saving
              ? t("common:saving")
              : isEditing
              ? "Save changes"
              : "Publish announcement"}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
