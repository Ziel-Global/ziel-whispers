import { useTranslation } from "react-i18next";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";

/** Small labels that say how a log was made and whether it was approved. Normal logs show none. */
export function LogBadges({ log }: { log: any }) {
  const { t } = useTranslation("logs");
  return (
    <>
      {log.status === "voided" && (
        <PortalStatusBadge tone="negative">{t("badges.voided", { defaultValue: "Removed" })}</PortalStatusBadge>
      )}
      {log.submitted_by_actor === "SYSTEM" && (
        <PortalStatusBadge>{t("badges.auto", { defaultValue: "Auto-submitted" })}</PortalStatusBadge>
      )}
      {log.source === "ADMIN_RECONCILED" && (
        <PortalStatusBadge>{t("badges.reconciled", { defaultValue: "Added after review" })}</PortalStatusBadge>
      )}
      {log.approval_status === "PENDING" && (
        <PortalStatusBadge tone="pending">{t("badges.pending", { defaultValue: "Waiting for approval" })}</PortalStatusBadge>
      )}
      {log.approval_status === "APPROVED" && (
        <PortalStatusBadge tone="positive">{t("badges.approved", { defaultValue: "Approved" })}</PortalStatusBadge>
      )}
      {log.approval_status === "REJECTED" && (
        <PortalStatusBadge tone="negative">{t("badges.rejected", { defaultValue: "Rejected" })}</PortalStatusBadge>
      )}
    </>
  );
}
