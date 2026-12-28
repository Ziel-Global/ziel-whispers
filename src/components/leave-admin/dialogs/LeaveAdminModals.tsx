import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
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
import { Table, TableBody, TableCell, TableHead, TableHeader as ShadcnTableHeader, TableRow } from "@/components/ui/table";
import { Label } from "@/components/ui/label";
import { formatNumber, toArabicDigits } from "@/lib/formatters";

export interface LeaveAdminModalsProps {
  showBalanceDialog: boolean;
  setShowBalanceDialog: (v: boolean) => void;
  employeeBalanceData: any[];
  actionModal: { type: "approve" | "reject"; request: any } | null;
  setActionModal: (modal: { type: "approve" | "reject"; request: any } | null) => void;
  adminComment: string;
  setAdminComment: (comment: string) => void;
  adminCommentTranslated?: string;
  setAdminCommentTranslated?: (comment: string) => void;
  handleAction: () => Promise<void>;
  processing: boolean;
  deleteId: string | null;
  setDeleteId: (id: string | null) => void;
  handleDelete: () => Promise<void>;
  deleting: boolean;
  wfhDeleteId: string | null;
  setWfhDeleteId: (id: string | null) => void;
  handleWfhDelete: () => Promise<void>;
  wfhDeleting: boolean;
  bulkDeleteLeaveOpen: boolean;
  setBulkDeleteLeaveOpen: (open: boolean) => void;
  selectedLeaveIds: Set<string>;
  handleBulkDeleteLeave: () => Promise<void>;
  bulkDeleteWfhOpen: boolean;
  setBulkDeleteWfhOpen: (open: boolean) => void;
  selectedWfhIds: Set<string>;
  handleBulkDeleteWfh: () => Promise<void>;
  showBulkEnableConfirm: boolean;
  setShowBulkEnableConfirm: (open: boolean) => void;
  bulkRemoteFrom: string;
  bulkRemoteTo: string;
  handleBulkEnable: () => Promise<void>;
  bulkRemoteSubmitting: boolean;
  showBulkDisableConfirm: boolean;
  setShowBulkDisableConfirm: (open: boolean) => void;
  handleBulkDisable: () => Promise<void>;
}

export function LeaveAdminModals({
  showBalanceDialog,
  setShowBalanceDialog,
  employeeBalanceData,
  actionModal,
  setActionModal,
  adminComment,
  setAdminComment,
  adminCommentTranslated = "",
  setAdminCommentTranslated,
  handleAction,
  processing,
  deleteId,
  setDeleteId,
  handleDelete,
  deleting,
  wfhDeleteId,
  setWfhDeleteId,
  handleWfhDelete,
  wfhDeleting,
  bulkDeleteLeaveOpen,
  setBulkDeleteLeaveOpen,
  selectedLeaveIds,
  handleBulkDeleteLeave,
  bulkDeleteWfhOpen,
  setBulkDeleteWfhOpen,
  selectedWfhIds,
  handleBulkDeleteWfh,
  showBulkEnableConfirm,
  setShowBulkEnableConfirm,
  bulkRemoteFrom,
  bulkRemoteTo,
  handleBulkEnable,
  bulkRemoteSubmitting,
  showBulkDisableConfirm,
  setShowBulkDisableConfirm,
  handleBulkDisable,
}: LeaveAdminModalsProps) {
  const { t } = useTranslation(["leave", "common"]);
  const anyModalOpen = Boolean(
    showBalanceDialog ||
      actionModal ||
      deleteId ||
      wfhDeleteId ||
      bulkDeleteLeaveOpen ||
      bulkDeleteWfhOpen ||
      showBulkEnableConfirm ||
      showBulkDisableConfirm
  );

  useEffect(() => {
    if (anyModalOpen) return;
    const clearPointerLock = () => {
      if (document.body.style.pointerEvents === "none") {
        document.body.style.pointerEvents = "";
      }
    };
    clearPointerLock();
    const timer = window.setTimeout(clearPointerLock, 250);
    return () => window.clearTimeout(timer);
  }, [anyModalOpen]);

  return (
    <>
      {/* Employee Leave Balance Dialog */}
      <Dialog open={showBalanceDialog} onOpenChange={setShowBalanceDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("leave:admin.modals.balanceTitle")}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            <Table>
              <ShadcnTableHeader>
                <TableRow>
                  <TableHead>{t("leave:admin.modals.employeeName")}</TableHead>
                  <TableHead className="text-end">{t("leave:admin.modals.remainingLeaveDays")}</TableHead>
                </TableRow>
              </ShadcnTableHeader>
              <TableBody>
                {employeeBalanceData.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center py-8 text-muted-foreground">
                      {t("leave:admin.modals.noEmployees")}
                    </TableCell>
                  </TableRow>
                ) : (
                  employeeBalanceData.map((emp) => (
                    <TableRow key={emp.id}>
                      <TableCell>{emp.name}</TableCell>
                      <TableCell className="text-end font-medium">{formatNumber(emp.remaining)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      {/* Approve / Reject Dialog */}
      <Dialog open={!!actionModal} onOpenChange={(o) => !o && setActionModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {actionModal?.type === "approve"
                ? t("leave:admin.modals.approveTitle")
                : t("leave:admin.modals.rejectTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm">
              <strong>{actionModal?.request?.users?.full_name}</strong> —{" "}
              {actionModal?.request?.leave_types?.name
                ? t(`leave:categories.${actionModal.request.leave_types.name}`, {
                    defaultValue: actionModal.request.leave_types.name,
                  })
                : ""}{" "}
              {t("leave:admin.modals.daysInParens", {
                count: formatNumber(actionModal?.request?.days_count ?? 0),
              })}
            </p>
            <div className="space-y-1">
              <Label>
                {actionModal?.type === "reject"
                  ? t("leave:admin.modals.rejectionReason")
                  : t("leave:admin.modals.commentOptional")}
              </Label>
              <LocalizedTextarea
                value={adminComment}
                onChange={setAdminComment}
                translatedValue={adminCommentTranslated}
                onTranslatedChange={(v) => setAdminCommentTranslated?.(v)}
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActionModal(null)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleAction}
              disabled={processing}
              className={
                actionModal?.type === "approve"
                  ? ""
                  : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              }
            >
              {processing
                ? t("common:processing")
                : actionModal?.type === "approve"
                  ? t("leave:admin.requests.approve")
                  : t("leave:admin.requests.reject")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Enable Confirmation */}
      <AlertDialog open={showBulkEnableConfirm} onOpenChange={setShowBulkEnableConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave:admin.modals.bulkEnableTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leave:admin.modals.bulkEnableDesc", {
                from: toArabicDigits(bulkRemoteFrom || "—"),
                to: toArabicDigits(bulkRemoteTo || bulkRemoteFrom || "—"),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkRemoteSubmitting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkEnable} disabled={bulkRemoteSubmitting}>
              {bulkRemoteSubmitting ? t("leave:admin.modals.enabling") : t("leave:admin.modals.enable")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Disable Confirmation */}
      <AlertDialog open={showBulkDisableConfirm} onOpenChange={setShowBulkDisableConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave:admin.modals.bulkDisableTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leave:admin.modals.bulkDisableDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkRemoteSubmitting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkDisable} disabled={bulkRemoteSubmitting}>
              {bulkRemoteSubmitting ? t("leave:admin.modals.disabling") : t("leave:admin.modals.disable")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Single Leave Request */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave:admin.modals.deleteLeaveTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leave:admin.modals.deleteLeaveDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deleting ? t("leave:admin.modals.deleting") : t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Single WFH Request */}
      <AlertDialog open={!!wfhDeleteId} onOpenChange={(o) => !o && setWfhDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave:admin.modals.deleteWfhTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("leave:admin.modals.deleteWfhDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={wfhDeleting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleWfhDelete}
              disabled={wfhDeleting}
              className="bg-destructive hover:bg-destructive/90"
            >
              {wfhDeleting ? t("leave:admin.modals.deleting") : t("common:delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Bulk Leave Requests */}
      <AlertDialog open={bulkDeleteLeaveOpen} onOpenChange={setBulkDeleteLeaveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                selectedLeaveIds.size === 1
                  ? "leave:admin.modals.bulkDeleteLeaveTitle"
                  : "leave:admin.modals.bulkDeleteLeaveTitlePlural",
                { count: formatNumber(selectedLeaveIds.size) }
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                selectedLeaveIds.size === 1
                  ? "leave:admin.modals.bulkDeleteLeaveDesc"
                  : "leave:admin.modals.bulkDeleteLeaveDescPlural",
                { count: formatNumber(selectedLeaveIds.size) }
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDeleteLeave}
              disabled={deleting}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deleting ? t("leave:admin.modals.deleting") : t("leave:admin.modals.deleteAll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Bulk WFH Requests */}
      <AlertDialog open={bulkDeleteWfhOpen} onOpenChange={setBulkDeleteWfhOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                selectedWfhIds.size === 1
                  ? "leave:admin.modals.bulkDeleteWfhTitle"
                  : "leave:admin.modals.bulkDeleteWfhTitlePlural",
                { count: formatNumber(selectedWfhIds.size) }
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                selectedWfhIds.size === 1
                  ? "leave:admin.modals.bulkDeleteWfhDesc"
                  : "leave:admin.modals.bulkDeleteWfhDescPlural",
                { count: formatNumber(selectedWfhIds.size) }
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={wfhDeleting}>{t("common:cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDeleteWfh}
              disabled={wfhDeleting}
              className="bg-destructive hover:bg-destructive/90"
            >
              {wfhDeleting ? t("leave:admin.modals.deleting") : t("leave:admin.modals.deleteAll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
