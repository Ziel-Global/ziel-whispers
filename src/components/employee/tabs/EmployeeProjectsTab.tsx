/**
 * Admin user-detail — Projects tab (ud-* Project Assignments from zielAdmin mock).
 *
 * IMPLEMENTED (wired):
 *   - Assignments card: title, subtitle, “N active assignments” badge
 *   - Project cards: name, role, status badge, Client / Assigned / Logged meta
 *   - Client from projects.clients; logged hours = all-time daily_logs sum per project
 *
 * OMITTED FROM MOCK (do not invent values):
 *   - Allocation progress bar (ud-progress / ud-progress-fill)
 *   - Allocation % meta cell
 *   - Footer capacity alert (“Allocation is currently X% across N projects…”)
 *
 * REASON: project_members has no allocation field. Fake equal-split or 0% bars
 * would mislead capacity planning. When product adds allocation (column or
 * equivalent), restore bar + Allocation meta + alert and bind to real values.
 *
 * DEFERRED: page header chrome; card click-through to project detail
 */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";

export interface EmployeeProjectsTabProps {
  employeeProjects: any[];
}

export function EmployeeProjectsTab({ employeeProjects }: EmployeeProjectsTabProps) {
  const { t } = useTranslation("employees");
  const activeCount = useMemo(() => {
    const active = employeeProjects.filter((p) => p.status === "active").length;
    return active > 0 ? active : employeeProjects.length;
  }, [employeeProjects]);

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
        <div className="flex items-start justify-between gap-3.5 mb-[17px] flex-wrap">
          <div className="min-w-0">
            <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
              {t("detail.projectsTab.title")}
            </div>
            <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
              {t("detail.projectsTab.subtitle")}
            </div>
          </div>
          <span className="inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#F1F1F3] text-[#66666D] whitespace-nowrap">
            {t(activeCount === 1 ? "detail.projectsTab.activeCount" : "detail.projectsTab.activeCountPlural", {
              count: formatNumber(activeCount) as any,
            })}
          </span>
        </div>

        {employeeProjects.length === 0 ? (
          <div className="py-10 px-4 text-center border border-dashed border-[#D8D8DD] rounded-xl bg-[#FCFCFD]">
            <div className="text-[11px] font-bold text-[#66666D]">{t("detail.projectsTab.emptyTitle")}</div>
            <div className="text-[10px] text-[#9A9AA0] mt-1">
              {t("detail.projectsTab.emptySub")}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {employeeProjects.map((project: any) => (
              <div
                key={project.id}
                className="border border-black/[0.08] rounded-xl p-[15px] bg-white min-w-0"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-[#2F2F34] truncate">
                      {project.name}
                    </div>
                    <div className="text-[11px] text-[#73737A] mt-[3px] capitalize">
                      {project.project_role || t("detail.projectsTab.member")}
                    </div>
                  </div>
                  <StatusBadge
                    status={project.status}
                    className="min-h-[22px] px-2 text-[8.5px] shrink-0"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 mt-[13px] pt-3 border-t border-black/[0.06]">
                  <div className="min-w-0">
                    <div className="text-[9.5px] text-[#9B9BA2]">{t("detail.projectsTab.client")}</div>
                    <div className="text-[11px] font-semibold text-[#4B4B52] mt-0.5 truncate">
                      {project.client_name || "—"}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[9.5px] text-[#9B9BA2]">{t("detail.projectsTab.assigned")}</div>
                    <div className="text-[11px] font-semibold text-[#4B4B52] mt-0.5 truncate">
                      {project.assigned_at
                        ? formatDate(new Date(project.assigned_at), "MMM d, yyyy")
                        : "—"}
                    </div>
                  </div>
                  <div className="min-w-0 col-span-2 sm:col-span-1">
                    <div className="text-[9.5px] text-[#9B9BA2]">{t("detail.projectsTab.logged")}</div>
                    <div className="text-[11px] font-semibold text-[#4B4B52] mt-0.5 truncate">
                      {formatHours(Number(project.logged_hours || 0), 1)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
