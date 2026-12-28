import React from "react";
import { useTranslation } from "react-i18next";
import { Calendar, Pencil, Plus, Trash2 } from "lucide-react";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { formatDate, formatNumber } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";

export interface ProjectSprintsTabProps {
  tasks: any[];
  sprints: any[];
  phases: any[];
  isAdmin: boolean;
  setAddSprintOpen: (b: boolean) => void;
  sprintTaskCount: Record<string, number>;
  sprintProgress: Record<string, number>;
  openEditSprint: (sprint: any) => void;
  deleteSprint: (id: string) => void;
  openSprintTasks: (sprint: any) => void;
}

const SPRINT_STATUS: Record<string, { bg: string; color: string; label: string }> = {
  planned: { bg: "#F6F5F3", color: "#6B6B72", label: "planned" },
  active: { bg: "#FDECE3", color: "#EB5A1E", label: "active" },
  completed: { bg: "#DFF6E4", color: "#1B8A46", label: "done" },
  done: { bg: "#DFF6E4", color: "#1B8A46", label: "done" },
};

function statusStyle(status?: string) {
  return SPRINT_STATUS[status || ""] || SPRINT_STATUS.planned;
}

function SprintCard({
  sprint,
  taskCount,
  progress,
  onOpen,
  onEdit,
  onDelete,
  showActions,
}: {
  sprint: any;
  taskCount: number;
  progress: number;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  showActions: boolean;
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const st = statusStyle(sprint.status);
  const pct = Math.round(progress || 0);
  const dateLabel =
    sprint.start_date && sprint.end_date
      ? `${formatDate(new Date(sprint.start_date + "T00:00:00"), "MMM d")} – ${formatDate(new Date(sprint.end_date + "T00:00:00"), "MMM d")}`
      : t("common.datesTbd");

  return (
    <button
      type="button"
      onClick={onOpen}
      className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] text-start min-w-0 hover:border-[#EB5A1E]/35 transition-colors"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <TruncatedTitle
          as="div"
          text={getLocalizedText(sprint.name, (sprint as any).translations, "name", language)}
          className="text-[15px] font-bold text-[#17171A] truncate min-w-0"
        />
        <span
          className="text-[11px] font-bold px-[9px] py-[3px] rounded-full whitespace-nowrap shrink-0 capitalize"
          style={{ background: st.bg, color: st.color }}
        >
          {t(`sprints.statuses.${sprint.status || "planned"}`, st.label)}
        </span>
      </div>
      <div className="flex items-center gap-1.5 text-[12.5px] text-[#8B8B92] mb-3.5">
        <Calendar className="h-[13px] w-[13px] shrink-0" strokeWidth={1.8} />
        {dateLabel}
      </div>
      <div className="h-1.5 rounded bg-[#F3E9E3] overflow-hidden mb-2">
        <div
          className="h-full rounded bg-[#EB5A1E] transition-all"
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      <div className="flex items-center justify-between">
        <div className="text-xs text-[#4B4B52] font-semibold">
          {t("common.taskCount", { count: taskCount }).replace(String(taskCount), formatNumber(taskCount))}
        </div>
        {showActions && (
          <div className="flex items-center gap-1.5">
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onEdit();
                }
              }}
              className="w-[26px] h-[26px] rounded-lg bg-[#FDECE3] flex items-center justify-center"
              title={t("sprints.editSprint")}
            >
              <Pencil className="h-3 w-3 text-[#EB5A1E]" strokeWidth={2} />
            </span>
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onDelete();
                }
              }}
              className="w-[26px] h-[26px] rounded-lg bg-[#FDECEC] flex items-center justify-center"
              title={t("sprints.deleteSprint")}
            >
              <Trash2 className="h-3 w-3 text-[#E5484D]" strokeWidth={2} />
            </span>
          </div>
        )}
      </div>
    </button>
  );
}

export function ProjectSprintsTab({
  sprints,
  phases,
  isAdmin,
  setAddSprintOpen,
  sprintTaskCount,
  sprintProgress,
  openEditSprint,
  deleteSprint,
  openSprintTasks,
}: ProjectSprintsTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const phaseGroups = (phases || []).filter((p: any) =>
    sprints.some((s: any) => s.phase_id === p.id)
  );
  const unassigned = sprints.filter((s: any) => !s.phase_id);

  return (
    <div>
      <div className="flex items-center justify-between mb-[18px] flex-wrap gap-2.5">
        <div className="text-[18px] font-bold text-[#17171A]">{t("sprints.title")}</div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setAddSprintOpen(true)}
            className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            {t("sprints.addSprint")}
          </button>
        )}
      </div>

      {sprints.length === 0 ? (
        <p className="text-[13px] text-[#8B8B92] py-8 text-center">{t("sprints.noSprints")}</p>
      ) : (
        <div className="space-y-[26px]">
          {phaseGroups.map((phase: any) => {
            const phaseSprints = sprints.filter((s: any) => s.phase_id === phase.id);
            return (
              <div key={phase.id}>
                <div className="flex items-center gap-2.5 mb-3.5">
                  <div className="text-[14.5px] font-bold text-[#17171A]">
                    {getLocalizedText(phase.title, (phase as any).translations, "title", language)}
                  </div>
                  <span className="bg-[#F6F5F3] text-[#4B4B52] text-[11px] font-bold px-[9px] py-[3px] rounded-full">
                    {t("common.sprintCount", { count: phaseSprints.length }).replace(String(phaseSprints.length), formatNumber(phaseSprints.length))}
                  </span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
                  {phaseSprints.map((s: any) => (
                    <SprintCard
                      key={s.id}
                      sprint={s}
                      taskCount={sprintTaskCount[s.id] || 0}
                      progress={sprintProgress[s.id] || 0}
                      onOpen={() => openSprintTasks(s)}
                      onEdit={() => openEditSprint(s)}
                      onDelete={() => deleteSprint(s.id)}
                      showActions={isAdmin}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {unassigned.length > 0 && (
            <div>
              <div className="flex items-center gap-2.5 mb-3.5">
                <div className="text-[14.5px] font-bold text-[#17171A]">{t("sprints.unassigned")}</div>
                <span className="bg-[#F6F5F3] text-[#4B4B52] text-[11px] font-bold px-[9px] py-[3px] rounded-full">
                  {t("common.sprintCount", { count: unassigned.length }).replace(String(unassigned.length), formatNumber(unassigned.length))}
                </span>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
                {unassigned.map((s: any) => (
                  <SprintCard
                    key={s.id}
                    sprint={s}
                    taskCount={sprintTaskCount[s.id] || 0}
                    progress={sprintProgress[s.id] || 0}
                    onOpen={() => openSprintTasks(s)}
                    onEdit={() => openEditSprint(s)}
                    onDelete={() => deleteSprint(s.id)}
                    showActions={isAdmin}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
