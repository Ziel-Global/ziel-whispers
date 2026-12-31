import React from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Send, AlertCircle, Loader2 } from "lucide-react";
import { getStatusDisplay, getStatusColor } from "@/lib/workflow";
import { formatNumber } from "@/lib/formatters";

export interface LogSubmitModalsProps {
  showSubmitConfirm: boolean;
  setShowSubmitConfirm: (open: boolean) => void;
  submitting: boolean;
  pendingLogs: any[];
  declaredMoves: any[];
  submitAndClockOut: boolean;
  handleSubmitAll: () => Promise<void>;
  deleteConfirmId: string | null;
  setDeleteConfirmId: (id: string | null) => void;
  removePendingLog: (id: string) => Promise<void>;
  bulkDeleteDraftOpen: boolean;
  setBulkDeleteDraftOpen: (open: boolean) => void;
  selectedDraftIds: Set<string>;
  handleBulkDeleteDrafts: () => Promise<void>;
}

export function LogSubmitModals({
  showSubmitConfirm,
  setShowSubmitConfirm,
  submitting,
  pendingLogs,
  declaredMoves,
  submitAndClockOut,
  handleSubmitAll,
  deleteConfirmId,
  setDeleteConfirmId,
  removePendingLog,
  bulkDeleteDraftOpen,
  setBulkDeleteDraftOpen,
  selectedDraftIds,
  handleBulkDeleteDrafts,
}: LogSubmitModalsProps) {
  const { t } = useTranslation(["logs", "common"]);

  return (
    <>
      {/* Final Submission Confirmation Dialog */}
      <AlertDialog
        open={showSubmitConfirm}
        onOpenChange={(open) => {
          if (!submitting) setShowSubmitConfirm(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-primary">
              <Send className="h-5 w-5" /> {t("logs:submit.modals.finalTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-2">
                {submitting ? (
                  <div className="bg-primary/10 border border-primary/20 p-4 rounded-lg flex items-center gap-3 text-primary">
                    <Loader2 className="h-6 w-6 animate-spin shrink-0 text-primary" />
                    <div className="space-y-1">
                      <p className="font-semibold text-sm">{t("logs:submit.modals.submittingTitle")}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("logs:submit.modals.submittingDesc")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="font-semibold text-foreground">
                      {t("logs:submit.modals.confirmAll", { count: formatNumber(pendingLogs.length) })}
                    </p>
                    {declaredMoves.length > 0 && (
                      <div className="bg-blue-50 border border-blue-200 p-3 rounded-md text-blue-900 text-xs flex gap-3">
                        <AlertCircle className="h-5 w-5 shrink-0" />
                        <div className="space-y-1">
                          <p className="font-semibold">
                            {declaredMoves.length === 1
                              ? t("logs:submit.modals.movesOne")
                              : t("logs:submit.modals.movesMany", { count: formatNumber(declaredMoves.length) })}
                          </p>
                          {declaredMoves.map((m: any) => (
                            <div key={m.taskId} className="flex flex-wrap items-center gap-1">
                              <span className="font-medium">{m.title}:</span>
                              <Badge className={getStatusColor(m.statuses, m.fromStatusId)}>
                                {getStatusDisplay(m.statuses, m.fromStatusId).name}
                              </Badge>
                              <span className="rtl:inline-block rtl:rotate-180">→</span>
                              <Badge className={getStatusColor(m.statuses, m.toStatusId)}>
                                {getStatusDisplay(m.statuses, m.toStatusId).name}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="bg-amber-50 border border-amber-200 p-3 rounded-md text-amber-800 text-xs flex gap-3">
                      <AlertCircle className="h-5 w-5 shrink-0" />
                      <div className="space-y-1">
                        <p>
                          <strong>{t("logs:submit.modals.warningLabel")}</strong> {t("logs:submit.modals.irreversible")}
                        </p>
                        <p>
                          {submitAndClockOut
                            ? t("logs:submit.modals.willClockOut", { defaultValue: "You will also be clocked out." })
                            : t("logs:submit.modals.staysClockedIn", { defaultValue: "You stay clocked in and can keep working." })}
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault();
                handleSubmitAll();
              }}
              className="rounded-button bg-primary hover:bg-primary/90 text-white flex items-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("logs:submit.pending.submitting")}
                </>
              ) : (
                submitAndClockOut
                  ? t("logs:submit.pending.submitAndClockOut", { defaultValue: "Submit & Clock Out" })
                  : t("common:confirm")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Single Draft Delete Dialog */}
      <AlertDialog open={!!deleteConfirmId} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("logs:submit.modals.deleteDraftTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("logs:submit.modals.deleteDraftDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteConfirmId && removePendingLog(deleteConfirmId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Draft Delete Dialog */}
      <AlertDialog open={bulkDeleteDraftOpen} onOpenChange={setBulkDeleteDraftOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                selectedDraftIds.size === 1
                  ? "logs:submit.modals.bulkDeleteTitle"
                  : "logs:submit.modals.bulkDeleteTitlePlural",
                { count: formatNumber(selectedDraftIds.size) }
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("logs:submit.modals.deleteDraftDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDeleteDrafts}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("logs:submit.modals.deleteAll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
