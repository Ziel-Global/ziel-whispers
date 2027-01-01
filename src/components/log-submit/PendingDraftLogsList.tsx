import React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Send, Trash2, Pencil } from "lucide-react";
import { DataRow, RowPrimary, RowSecondary, RowDataItem, RowActions, TableHeader, editButtonClass } from "@/components/ui/data-row";
import { parseISO } from "date-fns";
import { stripHtml } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";

export interface PendingDraftLogsListProps {
  pendingLogs: any[];
  selectedDraftIds: Set<string>;
  setSelectedDraftIds: (ids: Set<string>) => void;
  setBulkDeleteDraftOpen: (open: boolean) => void;
  setShowSubmitConfirm: (open: boolean, clockOut?: boolean) => void;
  canClockOut: boolean;
  submitting: boolean;
  startEdit: (log: any) => void;
  setDeleteConfirmId: (id: string | null) => void;
}

export function PendingDraftLogsList({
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
  const { language } = useLanguage();
  if (pendingLogs.length === 0) return null;

  const tCategory = (c: string) =>
    t(`categories.${c}`, { defaultValue: c.replace(/_/g, " ") });

  const selectedTimerDraftCount = pendingLogs.filter(
    (log: any) =>
      selectedDraftIds.has(log.id) && (Boolean(log.timer_session_id) || log.source === "TIMER")
  ).length;
  const bulkTimerDeleteBlocked = selectedTimerDraftCount > 1;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between px-1 pt-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-black" />
          <h2 className="text-lg font-semibold">{t("submit.pending.title")}</h2>
          <Badge variant="secondary" className="ms-1 bg-primary">
            {formatNumber(pendingLogs.length)}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {canClockOut && (
          <Button variant="outline" onClick={() => setShowSubmitConfirm(true, true)} disabled={submitting}>
            {t("submit.pending.submitAndClockOut", { defaultValue: "Submit & Clock Out" })}
          </Button>
        )}
        <Button
          onClick={() => setShowSubmitConfirm(true)}
          disabled={submitting}
          className="rounded-button bg-primary hover:bg-primary/90 text-white px-6"
        >
          <Send className="h-4 w-4 me-2" />
          {submitting ? t("submit.pending.submitting") : t("submit.pending.submitAll")}
        </Button>
        </div>
      </div>

      <div>
        <TableHeader gridCols="40px 1fr 112px 80px 200px 80px">
          <div className="flex items-center justify-center">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300"
              checked={selectedDraftIds.size === pendingLogs.length && pendingLogs.length > 0}
              onChange={(e) => {
                if (e.target.checked) setSelectedDraftIds(new Set(pendingLogs.map((log: any) => log.id)));
                else setSelectedDraftIds(new Set());
              }}
            />
          </div>
          <span>{t("submit.pending.columns.project")}</span>
          <span>{t("submit.pending.columns.date")}</span>
          <span>{t("submit.pending.columns.hours")}</span>
          <span>{t("submit.pending.columns.description")}</span>
          <span className="text-end">{t("submit.pending.columns.actions")}</span>
        </TableHeader>

        {selectedDraftIds.size > 0 && (
          <div className="flex items-center justify-between px-4 py-2 bg-blue-50 border-b border-blue-100">
            <span className="text-sm text-blue-700">
              {t(
                selectedDraftIds.size === 1
                  ? "submit.pending.selectedCount"
                  : "submit.pending.selectedCountPlural",
                { count: formatNumber(selectedDraftIds.size) }
              )}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {bulkTimerDeleteBlocked && (
                <span className="text-xs text-amber-700">
                  {t("submit.pending.deleteOneTimerHint", {
                    defaultValue: "Delete timer drafts one at a time.",
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={() => setSelectedDraftIds(new Set())}
                className="px-3 py-1 text-xs text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg bg-white"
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
                className="px-3 py-1 text-xs bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
              >
                <Trash2 className="h-3.5 w-3.5" /> {t("submit.pending.deleteSelected")}
              </button>
            </div>
          </div>
        )}

        {pendingLogs.map((log: any) => (
          <DataRow key={log.id} gridCols="40px 1fr 112px 80px 200px 80px">
            <div className="flex items-center justify-center">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300"
                checked={selectedDraftIds.has(log.id)}
                onChange={(e) => {
                  const next = new Set(selectedDraftIds);
                  if (e.target.checked) next.add(log.id);
                  else next.delete(log.id);
                  setSelectedDraftIds(next);
                }}
              />
            </div>
            <div className="min-w-0">
              <RowPrimary>
                {log.projects ? getLocalizedText(log.projects.name, log.projects.translations, "name", language) : "—"}
              </RowPrimary>
              <RowSecondary>
                {tCategory(log.category)} ·{" "}
                {(log.tasks ? getLocalizedText(log.tasks.title, log.tasks.translations, "title", language) : null) ||
                  (!log.task_id && log.project_id && (log.declared_outcome_status_id || log.declared_transition_to)
                    ? t("submit.form.otherTask")
                    : "—")}
                {log.declared_outcome_status_id && log.task_id && (
                  <span className="text-blue-600 font-medium"> {t("submit.pending.willMoveNextStage")}</span>
                )}
              </RowSecondary>
            </div>
            <RowDataItem label={t("submit.pending.columns.date")}>
              {formatDate(parseISO(log.log_date), "MMM d, yyyy")}
            </RowDataItem>
            <RowDataItem label={t("submit.pending.columns.hours")}>{formatHours(log.hours)}</RowDataItem>
            <RowDataItem label={t("submit.pending.columns.description")} className="truncate">
              {stripHtml(getLocalizedText(log.description, log.translations, "description", language))}
            </RowDataItem>
            <RowActions className="justify-self-end">
              <button onClick={() => startEdit(log)} className={editButtonClass} title={t("submit.pending.editTitle")}>
                <Pencil className="h-4 w-4" />
              </button>
              <button
                onClick={() => setDeleteConfirmId(log.id)}
                className="shrink-0 p-1.5 rounded hover:bg-[#f3f4f6] transition-colors text-destructive"
                title={t("submit.pending.removeTitle")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </RowActions>
          </DataRow>
        ))}
      </div>
    </div>
  );
}
