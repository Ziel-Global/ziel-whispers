import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/components/ui/status-badge";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { Badge } from "@/components/ui/badge";
import { getInitials } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";
import { LogBadges } from "@/components/employee/logs/LogBadges";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { Eye, Flag, Trash2, Pencil, Lock, ChevronDown, ChevronRight } from "lucide-react";

export interface LogsAdminTableProps {
  groupedRows: any[];
  expandedEmployeeId: string | null;
  setExpandedEmployeeId: (id: string | null) => void;
  selectedLogIds: Set<string>;
  setSelectedLogIds: (ids: Set<string>) => void;
  setBulkDeleteLogOpen: (open: boolean) => void;
  toggleAllLogsForEmployee: (logs: any[]) => void;
  employees: any[];
  globalShiftEnd: string;
  selectedDate: string;
  onEditLog: (log: any) => void;
  onViewLog: (log: any) => void;
  toggleFlag: (log: any) => void;
  toggleLock: (log: any) => void;
  onDeleteLog: (id: string) => void;
}

export function LogsAdminTable({
  groupedRows,
  expandedEmployeeId,
  setExpandedEmployeeId,
  selectedLogIds,
  setSelectedLogIds,
  setBulkDeleteLogOpen,
  toggleAllLogsForEmployee,
  employees,
  globalShiftEnd,
  selectedDate,
  onEditLog,
  onViewLog,
  toggleFlag,
  toggleLock,
  onDeleteLog,
}: LogsAdminTableProps) {
  const { t } = useTranslation("logs");
  const { language } = useLanguage();
  const tCategory = (c?: string | null) =>
    c ? t(`categories.${c}`, { defaultValue: c.replace(/_/g, " ") }) : "—";

  return (
    <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="sticky top-0 z-10 bg-white grid grid-cols-[40px_2.2fr_0.9fr_0.7fr_1fr_0.7fr_0.8fr_1fr] gap-2 px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em] uppercase">
          <div />
          <span>{t("admin.table.columns.employee")}</span>
          <span>{t("admin.table.columns.date")}</span>
          <span>{t("admin.table.columns.hours")}</span>
          <span>{t("admin.table.columns.status")}</span>
          <span>{t("admin.table.columns.late")}</span>
          <span>{t("admin.table.columns.flagged")}</span>
          <span className="text-end pe-2">{t("admin.table.columns.actions")}</span>
        </div>

        {selectedLogIds.size > 0 && (
          <div className="sticky top-[45px] z-10 flex items-center justify-between px-5 py-2.5 bg-[#17171A] text-white">
            <span className="text-xs font-semibold">
              {t(
                selectedLogIds.size === 1
                  ? "admin.table.selectedCount"
                  : "admin.table.selectedCountPlural",
                { count: formatNumber(selectedLogIds.size) }
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedLogIds(new Set())}
                className="px-3 py-1 text-xs font-medium text-white/80 hover:text-white border border-white/20 rounded-md bg-transparent"
              >
                {t("admin.table.clearSelection")}
              </button>
              <button
                onClick={() => setBulkDeleteLogOpen(true)}
                className="px-3 py-1 text-xs bg-[#E5484D] text-white rounded-md hover:bg-red-700 flex items-center gap-1 font-semibold"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("admin.table.deleteSelected")}
              </button>
            </div>
          </div>
        )}

        {groupedRows.map((row) => {
          const isExpanded = expandedEmployeeId === row.userId;
          const allSelected = row.logs.length > 0 && row.logs.every((l: any) => selectedLogIds.has(l.id));
          const someSelected = row.logs.some((l: any) => selectedLogIds.has(l.id));
          const hasFlagged = row.hasFlaggedLog;
          const firstLog = row.logs[0];
          const firstProjectName = firstLog?.projects
            ? getLocalizedText(firstLog.projects.name, firstLog.projects.translations, "name", language)
            : "—";
          const projectMeta = firstLog
            ? `${firstProjectName} · ${tCategory(firstLog.category)}${
                row.logs.length > 1
                  ? ` ${t("admin.table.moreLogs", { count: formatNumber(row.logs.length - 1) })}`
                  : ""
              }`
            : (row.leaveName || t("admin.table.noLogsSubmitted"));

          const empForLog = employees.find((e: any) => e.id === row.userId);
          const empShiftEnd = empForLog?.has_custom_shift ? empForLog.shift_end : globalShiftEnd;
          const isLateRow = row.logs.some((l: any) => l.submitted_at && empShiftEnd && isLogSubmissionLate(l.submitted_at, empShiftEnd, l.log_date));

          return (
            <div key={row.userId}>
              <div
                className={`grid grid-cols-[40px_2.2fr_0.9fr_0.7fr_1fr_0.7fr_0.8fr_1fr] gap-2 items-center px-5 py-3.5 border-b border-black/[0.05] cursor-pointer hover:bg-[#F6F5F3]/50 transition-colors ${isExpanded ? "bg-[#F6F5F3]/70" : ""}`}
                onClick={() => setExpandedEmployeeId(isExpanded ? null : row.userId)}
              >
                <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                    checked={allSelected}
                    ref={(el) => { if (el) el.indeterminate = someSelected && !allSelected; }}
                    onChange={() => toggleAllLogsForEmployee(row.logs)}
                  />
                </div>

                {/* EMPLOYEE */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-8 w-8 rounded-full bg-[#FDECE3] text-[#EB5A1E] flex items-center justify-center text-[11.5px] font-bold shrink-0">
                    {getInitials(row.name)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold text-[#17171A] truncate flex items-center gap-1.5">
                      <TruncatedTitle text={row.name} className="truncate min-w-0" />
                      {hasFlagged && <Flag className="h-3 w-3 text-[#E5484D] fill-[#E5484D] shrink-0" />}
                    </p>
                    <TruncatedTitle as="p" text={projectMeta} className="text-[12px] text-[#8B8B92] truncate" />
                  </div>
                </div>

                {/* DATE */}
                <div className="text-[13px] text-[#4B4B52] whitespace-nowrap">
                  {formatDate(new Date(selectedDate + "T00:00:00"), "MMM d, yyyy")}
                </div>

                {/* HOURS */}
                <div className="text-[13px] font-bold text-[#17171A]">
                  {formatHours(row.loggedHours)}
                </div>

                {/* STATUS */}
                <div><StatusBadge status={row.logStatus} /></div>

                {/* LATE */}
                <div className="text-[13px] font-medium text-[#8B8B92]">
                  {isLateRow ? <span className="text-[#A9720B] font-bold">{t("admin.table.late")}</span> : "—"}
                </div>

                {/* FLAGGED */}
                <div className="text-[13px] font-medium text-[#8B8B92]">
                  {hasFlagged ? <span className="text-[#E5484D] font-bold">{t("admin.table.flagged")}</span> : "—"}
                </div>

                {/* ACTIONS */}
                <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setExpandedEmployeeId(isExpanded ? null : row.userId)}
                    className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                    title={t("admin.table.toggleDetails")}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#4B4B52]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#4B4B52] rtl-flip" />
                    )}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="bg-[#F6F5F3]/30 border-b border-black/[0.06]">
                  {row.logs.length === 0 ? (
                    <div className="px-6 py-4 text-xs text-[#8B8B92]">{t("admin.table.noLogsThisDay")}</div>
                  ) : (
                    <div className="divide-y divide-black/[0.05]">
                      {row.logs.map((log: any) => {
                        const empForLog = employees.find((e: any) => e.id === log.user_id);
                        const logShiftEnd = empForLog?.has_custom_shift ? empForLog.shift_end : globalShiftEnd;
                        const isLate = log.submitted_at && logShiftEnd && isLogSubmissionLate(log.submitted_at, logShiftEnd, log.log_date);
                        return (
                          <div key={log.id} className="px-6 py-3.5">
                            <div className="flex items-start justify-between gap-4">
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge variant="outline" className="text-xs font-semibold capitalize border-black/10 text-[#4B4B52]">
                                    {log.projects
                                      ? getLocalizedText(log.projects.name, log.projects.translations, "name", language)
                                      : "—"}
                                  </Badge>
                                  <Badge variant="secondary" className="text-xs font-semibold capitalize bg-[#F6F5F3] text-[#4B4B52]">
                                    {tCategory(log.category)}
                                  </Badge>
                                  <span className="text-xs font-bold text-[#17171A]">{formatHours(log.hours)}</span>
                                  <LogBadges log={log} />
                                  {isLate && (
                                    <Badge className="bg-[#FDF3E3] text-[#A9720B] text-[10px] font-bold border-0">
                                      {t("admin.table.late")}
                                    </Badge>
                                  )}
                                  {log.admin_flagged && (
                                    <Badge className="bg-[#FDECEC] text-[#E5484D] text-[10px] font-bold border-0">
                                      {t("admin.table.flagged")}
                                    </Badge>
                                  )}
                                  {log.is_locked && (
                                    <Badge className="bg-[#EAF3FF] text-[#1C6FC9] text-[10px] font-bold border-0">
                                      {t("admin.table.locked")}
                                    </Badge>
                                  )}
                                  {log.submitted_at && (
                                    <span className="text-[11.5px] text-[#8B8B92]">
                                      {t("admin.table.submittedAt", {
                                        time: formatDate(new Date(log.submitted_at), "h:mm a"),
                                      })}
                                    </span>
                                  )}
                                </div>
                                {log.description && (
                                  <RichTextDisplay
                                    content={getLocalizedText(log.description, log.translations, "description", language)}
                                    className="text-[13px] text-[#4B4B52]"
                                  />
                                )}
                                {log.admin_comment && (
                                  <p className="text-xs text-[#1C6FC9] italic font-medium">
                                    {t("admin.table.adminCommentPrefix")}{" "}
                                    {getLocalizedText(log.admin_comment, log.translations, "admin_comment", language)}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={() => onViewLog(log)}
                                  className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                                  title={t("admin.table.viewLog", { defaultValue: "Details and history" })}
                                >
                                  <Eye className="h-3.5 w-3.5 text-[#4B4B52]" />
                                </button>
                                <button
                                  onClick={() => onEditLog(log)}
                                  className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                                  title={t("admin.table.editLog")}
                                >
                                  <Pencil className="h-3.5 w-3.5 text-[#4B4B52]" />
                                </button>
                                <button
                                  onClick={() => toggleFlag(log)}
                                  className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                                  title={log.admin_flagged ? t("admin.table.unflag") : t("admin.table.flag")}
                                >
                                  <Flag className={`h-3.5 w-3.5 ${log.admin_flagged ? "text-[#E5484D] fill-[#E5484D]" : "text-[#8B8B92]"}`} />
                                </button>
                                <button
                                  onClick={() => toggleLock(log)}
                                  className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                                  title={log.is_locked ? t("admin.table.unlock") : t("admin.table.lock")}
                                >
                                  <Lock className={`h-3.5 w-3.5 ${log.is_locked ? "text-[#1C6FC9]" : "text-[#8B8B92]"}`} />
                                </button>
                                <button
                                  onClick={() => onDeleteLog(log.id)}
                                  className="w-7 h-7 rounded-[8px] bg-[#FDECEC] hover:bg-[#FCD8D8] text-[#E5484D] flex items-center justify-center transition-colors"
                                  title={t("admin.table.deleteLog")}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
