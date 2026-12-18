import React from "react";
import { useTranslation } from "react-i18next";
import { Megaphone } from "lucide-react";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { formatRelativeTime } from "@/lib/formatters";

export interface EmployeeAnnouncementsViewProps {
  announcements: any[];
  isLoading: boolean;
}

export function EmployeeAnnouncementsView({
  announcements,
  isLoading,
}: EmployeeAnnouncementsViewProps) {
  const { t } = useTranslation(["communication", "common"]);
  const audienceLabel = (audience: string) =>
    audience === "all" ? t("communication:announcements.companyWide") : audience;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("communication:announcements.title")}
        </h1>
        <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
          {t("communication:announcements.subtitleUser")}
        </p>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card py-12 text-center text-[13px] text-[#66666d]">
          {t("common:loading")}
        </div>
      ) : announcements.length === 0 ? (
        <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card py-14 px-6 flex flex-col items-center justify-center text-center gap-2.5">
          <PortalFeatureIcon tone="brand" size="md">
            <Megaphone className="h-[18px] w-[18px]" />
          </PortalFeatureIcon>
          <h2 className="text-[16px] font-semibold tracking-[-0.02em] mt-1">
            No announcements yet
          </h2>
          <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground max-w-sm">
            New company updates will appear here.
          </p>
        </section>
      ) : (
        <div className="space-y-3">
          {announcements.map((a: any) => (
            <article
              key={a.id}
              className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#17171a] dark:text-foreground">
                    {a.title}
                  </h2>
                  <PortalStatusBadge tone={a.priority === "urgent" ? "negative" : "neutral"}>
                    {a.priority === "urgent"
                      ? t("communication:announcements.priority.urgent")
                      : t("communication:announcements.priority.normal")}
                  </PortalStatusBadge>
                  <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium bg-[#f6f5f3] dark:bg-muted text-[#66666d] dark:text-muted-foreground">
                    {audienceLabel(a.audience)}
                  </span>
                </div>

                <span className="text-[11.5px] text-[#66666d] dark:text-muted-foreground whitespace-nowrap">
                  {formatRelativeTime(a.publish_at)}
                </span>
              </div>

              <RichTextDisplay
                content={a.body}
                collapsible
                collapseWords={40}
                className="text-[13px] text-[#4b4b52] dark:text-muted-foreground leading-[1.6]"
              />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
