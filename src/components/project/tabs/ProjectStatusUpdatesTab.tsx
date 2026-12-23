import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { formatDate } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";

interface ProjectStatusUpdatesTabProps {
  statusUpdates: any[];
  statusUpdatesLoading: boolean;
  getAvatarUrl: (name: string) => string;
}

export function ProjectStatusUpdatesTab({
  statusUpdates,
  statusUpdatesLoading,
  getAvatarUrl,
}: ProjectStatusUpdatesTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  return (
    <div>
      <h3 className="client-section-title">{t("statusUpdates.title")}</h3>
      {statusUpdatesLoading ? (
        <div className="client-empty-state">{t("common:loading")}</div>
      ) : statusUpdates.length === 0 ? (
        <div className="client-empty-state">
          <div className="text-[12px] font-semibold text-[#3F3F45] mb-1">{t("statusUpdates.emptyTitle")}</div>
          <p className="text-[9.5px] max-w-[360px] mx-auto leading-relaxed">
            {t("statusUpdates.emptyDesc")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {statusUpdates.map((u: any) => (
            <div
              key={u.id}
              className="flex gap-3 client-table-card p-4"
            >
              <Avatar className="h-8 w-8 shrink-0 mt-0.5">
                <AvatarImage src={getAvatarUrl(u.author?.full_name)} />
                <AvatarFallback className="text-[10px] bg-[#FFF0E9] text-[#EB5A1E]">
                  {u.author?.full_name?.charAt(0) || "?"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[12px] font-semibold text-[#17171A]">
                    {u.author?.full_name || (u.author_type === "ai" ? t("common.ai") : t("common.unknown"))}
                  </span>
                  <span className="text-[10px] text-[#8B8B92]">
                    {formatDate(new Date(u.created_at), "MMM d, h:mm a")}
                  </span>
                </div>
                <RichTextDisplay
                  content={getLocalizedText(u.summary, (u as any).translations, "summary", language)}
                  className="text-[13px] text-[#3F3F45] mt-1.5 leading-relaxed"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
