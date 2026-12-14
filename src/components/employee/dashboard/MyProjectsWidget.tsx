import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Building, FolderKanban } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toSlug } from "@/lib/utils";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { Button } from "@/components/ui/button";
import { PortalSectionCard } from "@/components/portal/PortalSectionCard";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { formatNumber, formatPercent } from "@/lib/formatters";

export interface MyProjectsWidgetProps {
  projects: any[];
}

export function MyProjectsWidget({ projects }: MyProjectsWidgetProps) {
  const navigate = useNavigate();
  const { t } = useTranslation(["dashboard", "common"]);

  return (
    <PortalSectionCard
      title={t("dashboard:employee.myProjects.title")}
      subtitle={t("dashboard:employee.myProjects.subtitle")}
      badge={<PortalStatusBadge tone="neutral">{formatNumber(projects.length)}</PortalStatusBadge>}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate("/my-projects")}
          className="h-[36px] rounded-[10px] border-[#ebebeb] hover:bg-[#f9f9f8] hover:border-[#d9d9dd] text-[12px] font-medium text-[#17171a] dark:text-foreground"
        >
          {t("dashboard:employee.myProjects.title")}
          <ArrowRight className="h-3.5 w-3.5 ms-1.5 rtl-flip" />
        </Button>
      }
    >
      {projects.length === 0 ? (
        <div className="py-8 text-center text-[12px] text-[#66666d] rounded-[12px] border border-dashed border-[#d9d9dd]">
          {t("dashboard:employee.myProjects.empty")}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {projects.map((item: any) => {
            const project = item.projects;
            if (!project) return null;
            const roleName = item.project_roles?.name || t("dashboard:employee.myProjects.member");
            const alloc = Number(item.allocation_percentage) || 100;
            const projectSlug = toSlug(project.name || project.id);
            const isActive = project.status === "active";

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/projects/${projectSlug}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") navigate(`/projects/${projectSlug}`);
                }}
                className="p-4 bg-white dark:bg-card border border-[#ebebeb] dark:border-border rounded-[12px] hover:border-[#d9d9dd] hover:bg-[#f9f9f8]/50 dark:hover:bg-muted/30 transition-all cursor-pointer flex flex-col justify-between group"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-grid place-items-center w-7 h-7 rounded-[7px] bg-[#f9f9f8] dark:bg-muted text-[#17171a] dark:text-foreground shrink-0">
                        <FolderKanban className="h-3.5 w-3.5" />
                      </span>
                      <TruncatedTitle
                        text={project.name}
                        className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground group-hover:text-primary transition-colors line-clamp-1"
                      />
                    </div>
                    <PortalStatusBadge tone={isActive ? "positive" : "neutral"} className="shrink-0">
                      {isActive ? t("common:active") : project.status}
                    </PortalStatusBadge>
                  </div>

                  <div className="flex items-center gap-1.5 text-[12px] text-[#66666d] mb-3 ps-9">
                    <Building className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {project.clients?.name || t("dashboard:employee.myProjects.internalProject")}
                    </span>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#ebebeb] dark:border-border flex items-center justify-between text-[11px]">
                  <div className="space-y-0.5 text-[#66666d]">
                    <span className="block">
                      {t("dashboard:employee.myProjects.role")}{" "}
                      <strong className="text-[#17171a] dark:text-foreground font-medium">
                        {roleName}
                      </strong>
                    </span>
                    <span className="block tabular-nums">
                      {t("dashboard:employee.myProjects.allocation")}{" "}
                      <strong className="text-[#17171a] dark:text-foreground font-medium">
                        {formatPercent(alloc)}
                      </strong>
                    </span>
                  </div>

                  <span className="text-primary font-semibold text-[12px] inline-flex items-center gap-1">
                    {t("dashboard:employee.myProjects.workspace")}{" "}
                    <ArrowRight className="h-3 w-3 rtl-flip" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PortalSectionCard>
  );
}
