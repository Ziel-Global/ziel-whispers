import { useTranslation } from "react-i18next";
import { avatarStyleFor, initialsFromName } from "@/components/project/AdminWorkFilters";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { formatDate, formatHours, formatPercent } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { TaskTimerControl } from "@/components/task-timer/TaskTimerControl";

const PRIORITY_PILL: Record<string, { bg: string; color: string }> = {
  high: { bg: "#FDECEC", color: "#E5484D" },
  medium: { bg: "#FDF3E3", color: "#A9720B" },
  low: { bg: "#F6F5F3", color: "#6B6B72" },
};

type Props = {
  task: any;
  sprints: any[];
  showProgressBar: boolean;
  isDoneStatus?: boolean;
  onClick: () => void;
};

export function KanbanTaskCard({ task: t, sprints, showProgressBar, isDoneStatus = false, onClick }: Props) {
  const { t: tr } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const assignee = t.users?.full_name as string | undefined;
  const av = assignee ? avatarStyleFor(assignee) : null;
  const sprint = t.sprint_id ? (sprints || []).find((s: any) => s.id === t.sprint_id) : null;
  const pri = PRIORITY_PILL[t.priority] || PRIORITY_PILL.medium;
  const progress = t.completed_at ? 100 : showProgressBar ? 50 : 0;
  const taskTitle = getLocalizedText(t.title, (t as any).translations, "title", language);
  const taskDesc = getLocalizedText(t.description, (t as any).translations, "description", language);
  const sprintName = sprint ? getLocalizedText(sprint.name, (sprint as any).translations, "name", language) : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="bg-white border border-black/[0.07] rounded-[11px] p-3.5 text-start min-w-0 w-full hover:border-[#EB5A1E]/40 transition-colors cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <TruncatedTitle
          as="div"
          text={taskTitle}
          className="text-[13.5px] font-bold text-[#17171A] truncate min-w-0"
        >
          {taskTitle}
          {t.parent_id ? (
            <span className="ms-1.5 inline-flex align-middle bg-[#F0F0F2] text-[#55555B] text-[10px] font-bold px-1.5 py-0.5 rounded-xl">
              {tr("tasks.subtask")}
            </span>
          ) : null}
        </TruncatedTitle>
        <span
          className="text-[10.5px] font-bold px-2 py-0.5 rounded-full shrink-0 capitalize"
          style={{ background: pri.bg, color: pri.color }}
        >
          {t.priority ? tr(`common:priorities.${t.priority}`, { defaultValue: String(t.priority) }) : "—"}
        </span>
      </div>
      {sprintName && (
        <div className="mb-2.5">
          <span className="bg-[#E6E9FF] text-[#4C57D9] text-[10.5px] font-bold px-2 py-0.5 rounded-xl">
            {sprintName}
          </span>
        </div>
      )}
      {taskDesc && (
        <div className="text-xs text-[#8B8B92] leading-relaxed mb-2.5 line-clamp-3">{taskDesc}</div>
      )}
      <div className="flex items-center gap-2 mb-2">
        {assignee && av ? (
          <div
            className="w-5 h-5 rounded-full flex items-center justify-center font-bold text-[9px] shrink-0"
            style={{ background: av.bg, color: av.color }}
          >
            {initialsFromName(assignee)}
          </div>
        ) : null}
        <div className="text-xs text-[#4B4B52] truncate">{assignee || tr("common.unassigned")}</div>
      </div>
      {showProgressBar && (
        <>
          <div className="flex items-center justify-between text-[11.5px] text-[#8B8B92] mb-1">
            <span>{tr("kanban.progress")}</span>
            <span className="font-bold text-[#17171A]">{formatPercent(progress)}</span>
          </div>
          <div className="h-[5px] rounded bg-[#F3E9E3] overflow-hidden mb-2.5">
            <div className="h-full rounded bg-[#1FAA59]" style={{ width: `${progress}%` }} />
          </div>
        </>
      )}
      <div className="flex items-center justify-between pt-[9px] border-t border-black/[0.06] text-[11.5px] text-[#8B8B92]">
        <span>{t.estimated_hours != null ? formatHours(Number(t.estimated_hours), Number(t.estimated_hours) % 1 === 0 ? 0 : 1) : "—"}</span>
        <span>
          {tr("common.due", {
            date: t.due_date ? formatDate(new Date(t.due_date + "T00:00:00"), "MMM d") : "—",
          })}
        </span>
      </div>
      <TaskTimerControl
        taskId={t.id}
        taskTitle={taskTitle}
        estimatedHours={t.estimated_hours != null ? Number(t.estimated_hours) : null}
        assignedTo={t.assigned_to}
        isDoneStatus={isDoneStatus || Boolean(t.completed_at)}
        mode="modal-trigger"
        triggerVariant="card"
        className="mt-2 pt-2 border-t border-black/[0.06]"
      />
    </div>
  );
}
