import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { parseISO } from "date-fns";
import { Calendar, Check, ChevronDown, List, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { stripHtml } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";
import type { PendingDraftLogsListProps } from "@/components/log-submit/PendingDraftLogsList";

export function EmployeeDraftLogsCard({
  pendingLogs,
  selectedDraftIds,
  setSelectedDraftIds,
  setBulkDeleteDraftOpen,
  setShowSubmitConfirm,
  canClockOut,
  submitting,
  startEdit,
  setDeleteConfirmId,
}: PendingDraftLogsListProps) {
  const { t } = useTranslation("logs");

  const tCategory = (c: string) =>
    t(`categories.${c}`, { defaultValue: c.replace(/_/g, " ") });

  const groupedByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const log of pendingLogs) {
      const key = log.log_date;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(log);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [pendingLogs]);

  const allSelected = pendingLogs.length > 0 && selectedDraftIds.size === pendingLogs.length;
  const selectedTimerDraftCount = useMemo(
    () =>
      pendingLogs.filter(
        (log: any) =>
          selectedDraftIds.has(log.id) && (Boolean(log.timer_session_id) || log.source === "TIMER")
      ).length,
    [pendingLogs, selectedDraftIds]
  );
  const bulkTimerDeleteBlocked = selectedTimerDraftCount > 1;

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.018em]">
            {t("submit.pending.title")}
          </h2>
          {pendingLogs.length > 0 && (
            <p className="text-[12px] text-[#66666d] dark:text-muted-foreground mt-0.5 tabular-nums">
              {formatNumber(pendingLogs.length)} ready to review
            </p>
          )}
        </div>

        {pendingLogs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
          {canClockOut && (
            <Button
              variant="outline"
              onClick={() => setShowSubmitConfirm(true, true)}
              disabled={submitting}
              className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-medium"
            >
              {t("submit.pending.submitAndClockOut", { defaultValue: "Submit & Clock Out" })}
            </Button>
          )}
          <Button
            onClick={() => setShowSubmitConfirm(true)}
            disabled={submitting}
            className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Check className="h-4 w-4 me-1.5" />
            {submitting ? t("submit.pending.submitting") : t("submit.pending.submitAll")}
          </Button>
          </div>
        )}
      </div>

      {/* Empty State */}
      {pendingLogs.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-[#d9d9dd] dark:border-border bg-[#f9f9f8]/50 dark:bg-muted/20 py-10 px-4 flex flex-col items-center justify-center text-center gap-2.5">
          <span className="w-9 h-9 rounded-[9px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card grid place-items-center text-[#66666d]">
            <List className="h-4 w-4" />
          </span>
          <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground">
            No unsubmitted logs. Add an entry above to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Select-all & bulk delete bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[10px] bg-[#f9f9f8] dark:bg-muted/40 border border-[#ebebeb] dark:border-border text-[12px]">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-[#17171a] dark:text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-[#d9d9dd] accent-primary"
                checked={allSelected}
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedDraftIds(new Set(pendingLogs.map((log: any) => log.id)));
                  } else {
                    setSelectedDraftIds(new Set());
                  }
                }}
              />
              Select all draft logs
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[#66666d] dark:text-muted-foreground tabular-nums">
                {formatNumber(selectedDraftIds.size)} selected
              </span>
              {bulkTimerDeleteBlocked && (
                <span className="text-[11px] text-amber-700 dark:text-amber-400">
                  {t("submit.pending.deleteOneTimerHint", {
                    defaultValue: "Delete timer drafts one at a time.",
                  })}
                </span>
              )}
              {selectedDraftIds.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedDraftIds(new Set())}
                    className="px-2.5 py-1 rounded-[7px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card text-[11.5px] font-medium text-[#66666d] hover:text-[#17171a] transition-colors"
                  >
                    {t("submit.pending.clearSelection")}
                  </button>
                  <button
                    type="button"
                    disabled={bulkTimerDeleteBlocked}
                    onClick={() => setBulkDeleteDraftOpen(true)}
                    title={
                      bulkTimerDeleteBlocked
                        ? t("submit.pending.deleteOneTimerHint", {
                            defaultValue: "Delete timer drafts one at a time.",
                          })
                        : undefined
                    }
                    className="px-2.5 py-1 rounded-[7px] bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50 disabled:cursor-not-allowed text-[11.5px] font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("submit.pending.deleteSelected")}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Date-Grouped Draft Cards */}
          <div className="space-y-2.5">
            {groupedByDate.map(([dateStr, logs]) => {
              const projects = Array.from(new Set(logs.map((l: any) => l.projects?.name || "—")));
              const projectPreview =
                projects.slice(0, 2).join(" · ") +
                (projects.length > 2 ? ` · +${projects.length - 2} more` : "");
              const totalHours = logs.reduce((s: number, l: any) => s + Number(l.hours || 0), 0);

              return (
                <details
                  key={dateStr}
                  open
                  className="group rounded-[12px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card overflow-hidden"
                >
                  <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#f9f9f8] dark:hover:bg-muted/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-[8px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted grid place-items-center text-[#66666d] shrink-0">
                        <Calendar className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[#17171a] dark:text-foreground">
                          {formatDate(parseISO(dateStr), "d MMM yyyy")}
                        </p>
                        <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                          {logs.length} {logs.length === 1 ? "entry" : "entries"} · {projects.length}{" "}
                          {projects.length === 1 ? "project" : "projects"}
                        </p>
                      </div>
                    </div>

                    <span className="hidden md:block text-[12px] text-[#66666d] dark:text-muted-foreground truncate max-w-[260px]">
                      {projectPreview}
                    </span>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-end tabular-nums">
                        <p className="text-[13px] font-semibold text-[#17171a] dark:text-foreground">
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
                          <th className="w-10 px-3 py-2.5 text-center" />
                          <th className="px-3 py-2.5 text-start">{t("submit.pending.columns.project")}</th>
                          <th className="px-3 py-2.5 text-start w-20">{t("submit.pending.columns.hours")}</th>
                          <th className="px-3 py-2.5 text-start">{t("submit.pending.columns.description")}</th>
                          <th className="px-3 py-2.5 text-end w-24">{t("submit.pending.columns.actions")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ebebeb] dark:divide-border text-[12.5px]">
                        {logs.map((log: any) => (
                          <tr
                            key={log.id}
                            className="hover:bg-[#f9f9f8]/60 dark:hover:bg-muted/30 transition-colors"
                          >
                            <td className="px-3 py-3 text-center">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-[#d9d9dd] accent-primary"
                                checked={selectedDraftIds.has(log.id)}
                                onChange={(e) => {
                                  const next = new Set(selectedDraftIds);
                                  if (e.target.checked) next.add(log.id);
                                  else next.delete(log.id);
                                  setSelectedDraftIds(next);
                                }}
                              />
                            </td>
                            <td className="px-3 py-3">
                              <p className="font-semibold text-[#17171a] dark:text-foreground">
                                {log.projects?.name || "—"}
                              </p>
                              <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                                {tCategory(log.category)}
                                {log.tasks?.title ? ` · ${log.tasks.title}` : ""}
                                {log.declared_outcome_status_id && log.task_id && (
                                  <span className="text-primary font-medium">
                                    {" "}
                                    {t("submit.pending.willMoveNextStage")}
                                  </span>
                                )}
                              </p>
                            </td>
                            <td className="px-3 py-3 font-semibold tabular-nums text-[#17171a] dark:text-foreground">
                              {formatHours(log.hours)}
                            </td>
                            <td className="px-3 py-3 text-[#66666d] dark:text-muted-foreground max-w-[300px] truncate">
                              {stripHtml(log.description)}
                            </td>
                            <td className="px-3 py-3 text-end">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startEdit(log)}
                                  title={t("submit.pending.editTitle")}
                                  className="p-1.5 rounded-[7px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] text-[#17171a] dark:text-foreground transition-colors"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(log.id)}
                                  title={t("submit.pending.removeTitle")}
                                  className="p-1.5 rounded-[7px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-red-50 text-destructive transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
