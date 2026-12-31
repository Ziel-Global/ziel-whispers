import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Eye, MessageSquare, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { LogBadges } from "@/components/employee/logs/LogBadges";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { MISC_PROJECT_ID, getProjectName } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";

export interface EmployeeLogHistoryViewProps {
  logs: any[];
  isLoading: boolean;
  projects: any[];
  selectedDate: string;
  setSelectedDate: (val: string) => void;
  projectFilter: string;
  setProjectFilter: (val: string) => void;
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  totalPages: number;
  totalCount: number;
  selectedLog: any;
  setSelectedLog: (log: any) => void;
  shiftEnd: string;
}

export function EmployeeLogHistoryView({
  logs,
  isLoading,
  projects,
  selectedDate,
  setSelectedDate,
  projectFilter,
  setProjectFilter,
  page,
  setPage,
  totalPages,
  totalCount,
  selectedLog,
  setSelectedLog,
  shiftEnd,
}: EmployeeLogHistoryViewProps) {
  const { t } = useTranslation(["logs", "common"]);
  const navigate = useNavigate();

  const tCategory = (c?: string | null) =>
    c ? t(`logs:categories.${c}`, { defaultValue: c.replace(/_/g, " ") }) : "—";
  const tStatus = (s?: string | null) =>
    s ? t(`common:statuses.${s}`, { defaultValue: s }) : "—";

  const groupedByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const log of logs) {
      const key = log.log_date;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(log);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [logs]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
            {t("logs:myLogs.title")}
          </h1>
          <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
            Review daily totals and open any date to see its entries.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => navigate("/logs/submit")}
          className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
        >
          <PenLine className="h-4 w-4 me-1.5" />
          Submit Log
        </Button>
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
            {t("logs:myLogs.filterByDate")}
          </label>
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-[185px] h-[40px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-card text-[13px]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
            {t("logs:myLogs.filterByProject")}
          </label>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger className="w-[200px] h-[40px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-card text-[13px]">
              <SelectValue placeholder={t("logs:myLogs.projectPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("logs:myLogs.allProjects")}</SelectItem>
              {projects.map((p: any) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
              <SelectItem value={MISC_PROJECT_ID}>{t("logs:miscellaneous")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {(selectedDate || projectFilter !== "all") && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSelectedDate("");
              setProjectFilter("all");
            }}
            className="h-[40px] rounded-[9px] border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] text-[12.5px] font-medium text-[#17171a] dark:text-foreground"
          >
            {t("logs:myLogs.clearFilters")}
          </Button>
        )}
      </div>

      {/* Collapsible Date-Grouped Log Cards */}
      {isLoading ? (
        <div className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card px-4 py-10 text-center text-[13px] text-[#66666d]">
          {t("common:loading")}
        </div>
      ) : groupedByDate.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-[#d9d9dd] dark:border-border bg-white dark:bg-card px-4 py-12 text-center text-[13px] text-[#66666d]">
          {t("logs:myLogs.empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {groupedByDate.map(([dateStr, dayLogs], groupIndex) => {
            const projectNames = Array.from(new Set(dayLogs.map((l: any) => getProjectName(l))));
            const projectPreview =
              projectNames.slice(0, 2).join(" · ") +
              (projectNames.length > 2 ? ` · +${projectNames.length - 2} more` : "");
            const totalHours = dayLogs.reduce((sum: number, l: any) => sum + Number(l.hours || 0), 0);

            return (
              <details
                key={dateStr}
                open={groupIndex === 0}
                className="group rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card overflow-hidden"
              >
                <summary className="list-none cursor-pointer px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f9f9f8] dark:hover:bg-muted/40 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-[9px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted grid place-items-center text-[#66666d] shrink-0">
                      <Calendar className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                        {formatDate(new Date(dateStr + "T00:00:00"), "d MMM yyyy")}
                      </p>
                      <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                        {dayLogs.length} {dayLogs.length === 1 ? "entry" : "entries"} · {projectNames.length}{" "}
                        {projectNames.length === 1 ? "project" : "projects"}
                      </p>
                    </div>
                  </div>

                  <span className="hidden md:block text-[12px] text-[#66666d] dark:text-muted-foreground truncate max-w-[280px]">
                    {projectPreview}
                  </span>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-end tabular-nums">
                      <p className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                        {formatHours(totalHours)}
                      </p>
                      <p className="text-[10.5px] text-[#66666d] dark:text-muted-foreground">Total</p>
                    </div>
                    <ChevronDown className="h-4 w-4 text-[#66666d] transition-transform group-open:rotate-180" />
                  </div>
                </summary>

                <div className="border-t border-[#ebebeb] dark:border-border overflow-x-auto">
                  <table className="w-full text-start border-collapse">
                    <thead>
                      <tr className="border-b border-[#ebebeb] dark:border-border bg-[#f9f9f8]/70 dark:bg-muted/30 text-[11px] font-medium text-[#66666d] dark:text-muted-foreground">
                        <th className="px-4 py-2.5 text-start">{t("logs:myLogs.columns.project")}</th>
                        <th className="px-4 py-2.5 text-start w-24">{t("logs:myLogs.columns.hours")}</th>
                        <th className="px-4 py-2.5 text-start w-28">{t("logs:myLogs.columns.status")}</th>
                        <th className="px-4 py-2.5 text-start w-28">{t("logs:myLogs.columns.late")}</th>
                        <th className="px-4 py-2.5 text-end w-20">{t("logs:myLogs.columns.actions")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ebebeb] dark:divide-border text-[12.5px]">
                      {dayLogs.map((log: any) => {
                        const isLate =
                          log.submitted_at && isLogSubmissionLate(log.submitted_at, shiftEnd, log.log_date);

                        return (
                          <React.Fragment key={log.id}>
                            <tr className="hover:bg-[#f9f9f8]/60 dark:hover:bg-muted/30 transition-colors">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-[#17171a] dark:text-foreground">
                                  {getProjectName(log)}
                                </p>
                                <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                                  {tCategory(log.category)}
                                </p>
                                <div className="mt-1 flex flex-wrap gap-1 empty:hidden"><LogBadges log={log} /></div>
                              </td>
                              <td className="px-4 py-3 font-semibold tabular-nums text-[#17171a] dark:text-foreground">
                                {formatHours(log.hours)}
                              </td>
                              <td className="px-4 py-3">
                                <PortalStatusBadge tone="positive">
                                  {tStatus(log.status)}
                                </PortalStatusBadge>
                              </td>
                              <td className="px-4 py-3">
                                {isLate ? (
                                  <PortalStatusBadge tone="pending">
                                    {t("logs:myLogs.late")}
                                  </PortalStatusBadge>
                                ) : (
                                  <PortalStatusBadge tone="neutral">On time</PortalStatusBadge>
                                )}
                              </td>
                              <td className="px-4 py-3 text-end">
                                <Popover
                                  open={selectedLog?.id === log.id}
                                  onOpenChange={(open) => setSelectedLog(open ? log : null)}
                                >
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label={t("logs:myLogs.details.title")}
                                      className="p-1.5 rounded-[7px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] text-[#17171a] dark:text-foreground transition-colors inline-flex items-center justify-center"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-80 rounded-[12px] border-[#ebebeb]" align="end">
                                    <div className="space-y-3">
                                      <h4 className="text-[13.5px] font-semibold">
                                        {t("logs:myLogs.details.title")}
                                      </h4>
                                      <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.date")}
                                          </span>
                                          <p className="font-medium">
                                            {formatDate(new Date(log.log_date + "T00:00:00"), "MMM d, yyyy")}
                                          </p>
                                        </div>
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.hours")}
                                          </span>
                                          <p className="font-medium tabular-nums">{formatHours(log.hours)}</p>
                                        </div>
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.project")}
                                          </span>
                                          <p className="font-medium">{getProjectName(log)}</p>
                                        </div>
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.category")}
                                          </span>
                                          <p className="font-medium">{tCategory(log.category)}</p>
                                        </div>
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.status")}
                                          </span>
                                          <p className="font-medium capitalize">{tStatus(log.status)}</p>
                                        </div>
                                        <div>
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.late")}
                                          </span>
                                          <p className="font-medium">
                                            {isLate ? t("common:yes") : t("common:no")}
                                          </p>
                                        </div>
                                      </div>
                                      {log.submitted_at && (
                                        <div className="text-[12.5px]">
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.submitted")}
                                          </span>
                                          <p className="font-medium">
                                            {formatDate(new Date(log.submitted_at), "MMM d, yyyy h:mm a")}
                                          </p>
                                        </div>
                                      )}
                                      {log.description && (
                                        <div className="text-[12.5px]">
                                          <span className="text-[#66666d] text-[11px]">
                                            {t("logs:myLogs.details.description")}
                                          </span>
                                          <RichTextDisplay
                                            content={log.description}
                                            className="mt-1 text-[12.5px]"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              </td>
                            </tr>

                            {log.admin_comment && (
                              <tr className="bg-primary/[0.04]">
                                <td colSpan={5} className="px-4 py-2.5">
                                  <div className="flex items-start gap-2 text-[12px]">
                                    <MessageSquare className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                                    <div>
                                      <span className="font-semibold text-[#17171a] dark:text-foreground me-1.5">
                                        {t("logs:myLogs.adminFeedback")}
                                      </span>
                                      <span className="text-[#66666d] dark:text-muted-foreground">
                                        {log.admin_comment}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[12px] text-[#66666d] dark:text-muted-foreground">
          <span className="tabular-nums">
            {formatNumber(totalCount)} total entries
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="h-[34px] rounded-[8px] border-[#ebebeb] dark:border-border text-[12px]"
            >
              <ChevronLeft className="h-3.5 w-3.5 me-1 rtl-flip" />
              {t("common:previous")}
            </Button>
            <span className="px-2 tabular-nums">
              {t("logs:myLogs.pageOf", {
                page: formatNumber(page + 1),
                total: formatNumber(totalPages),
              })}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="h-[34px] rounded-[8px] border-[#ebebeb] dark:border-border text-[12px]"
            >
              {t("common:next")}
              <ChevronRight className="h-3.5 w-3.5 ms-1 rtl-flip" />
            </Button>
          </div>
        </footer>
      )}
    </div>
  );
}
