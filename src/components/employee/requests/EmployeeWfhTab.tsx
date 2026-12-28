import React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LeaveDatePicker } from "@/components/leave/LeaveDatePicker";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PortalStatusBadge, type PortalStatusTone } from "@/components/portal/PortalStatusBadge";
import { formatDate, formatNumber } from "@/lib/formatters";
import { formatFullDates, fullDatesInRange } from "@/lib/leaveCapacity";

export interface EmployeeWfhTabProps {
  today: string;
  tomorrow: string;
  workingDays: number;
  wfhStartDate: string;
  setWfhStartDate: (v: string) => void;
  wfhEndDate: string;
  setWfhEndDate: (v: string) => void;
  wfhReason: string;
  setWfhReason: (v: string) => void;
  wfhSubmitting: boolean;
  onWfhSubmit: (e: React.FormEvent) => void;
  wfhRequests: any[];
  countWorkingDays: (start: string, end: string, daysPerWeek: number) => number;
  /** Greys out non-working days. */
  isDateDisabled?: (dateStr: string) => boolean;
  /** Dates at the daily remote limit. */
  remoteFullDates?: string[];
}

function mapStatusTone(status?: string): PortalStatusTone {
  if (status === "approved") return "positive";
  if (status === "pending") return "pending";
  if (status === "rejected") return "negative";
  return "neutral";
}

export function EmployeeWfhTab({
  today,
  tomorrow,
  workingDays,
  wfhStartDate,
  setWfhStartDate,
  wfhEndDate,
  setWfhEndDate,
  wfhReason,
  setWfhReason,
  wfhSubmitting,
  onWfhSubmit,
  wfhRequests,
  countWorkingDays,
  isDateDisabled,
  remoteFullDates = [],
}: EmployeeWfhTabProps) {
  const { t } = useTranslation(["leave", "common"]);
  const wfhRangeFull = wfhStartDate
    ? fullDatesInRange(remoteFullDates, wfhStartDate, wfhEndDate || wfhStartDate)
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      {/* Left Card: Work From Home Form */}
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4 min-w-0">
        <div>
          <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
            {t("leave:my.wfh.title")}
          </h2>
          <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground mt-0.5">
            Submit your dates and reason for review.
          </p>
        </div>

        <form onSubmit={onWfhSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="empWfhStartDate" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                {t("leave:my.wfh.fromDate")} <span className="text-primary">*</span>
              </Label>
              <LeaveDatePicker
                id="empWfhStartDate"
                isDateDisabled={isDateDisabled}
                fullDates={remoteFullDates}
                fullDateLabel={t("leave:capacity.remoteDateFullNote")}
                value={wfhStartDate}
                onChange={(v) => {
                  if (!v) {
                    setWfhStartDate(v);
                    return;
                  }
                  if (v <= today) {
                    toast.error(t("leave:my.toasts.startFuture"));
                    return;
                  }
                  const d = new Date(v + "T00:00:00");
                  const day = d.getDay();
                  if (day === 0 || (day === 6 && workingDays === 5)) {
                    toast.error(workingDays === 5 ? t("leave:my.toasts.noSatSun") : t("leave:my.toasts.noSun"));
                    return;
                  }
                  setWfhStartDate(v);
                }}
                min={tomorrow}
                className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="empWfhEndDate" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
                {t("leave:my.wfh.toDate")} <span className="text-primary">*</span>
              </Label>
              <LeaveDatePicker
                id="empWfhEndDate"
                isDateDisabled={isDateDisabled}
                fullDates={remoteFullDates}
                fullDateLabel={t("leave:capacity.remoteDateFullNote")}
                value={wfhEndDate}
                onChange={(v) => {
                  if (!v) {
                    setWfhEndDate(v);
                    return;
                  }
                  if (v <= today) {
                    toast.error(t("leave:my.toasts.endFuture"));
                    return;
                  }
                  const d = new Date(v + "T00:00:00");
                  const day = d.getDay();
                  if (day === 0 || (day === 6 && workingDays === 5)) {
                    toast.error(workingDays === 5 ? t("leave:my.toasts.noSatSun") : t("leave:my.toasts.noSun"));
                    return;
                  }
                  setWfhEndDate(v);
                }}
                min={wfhStartDate || tomorrow}
                className="h-[41px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]"
              />
            </div>
          </div>

          {wfhRangeFull.length > 0 && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive font-medium">
              {t("leave:capacity.remoteFull", { dates: formatFullDates(wfhRangeFull) })}
            </div>
          )}
          {wfhStartDate && wfhEndDate && (
            <p className="text-[12px] text-[#66666d] dark:text-muted-foreground">
              {t("leave:my.wfh.workingDays", {
                count: formatNumber(countWorkingDays(wfhStartDate, wfhEndDate, workingDays)),
              })}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="empWfhReason" className="text-[12px] font-medium text-[#17171a] dark:text-foreground">
              {t("leave:my.wfh.reason")} <span className="text-primary">*</span>
            </Label>
            <Textarea
              id="empWfhReason"
              value={wfhReason}
              onChange={(e) => setWfhReason(e.target.value)}
              placeholder={t("leave:my.wfh.reasonPlaceholder")}
              rows={3}
              className="rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px] min-h-[82px]"
            />
          </div>

          <Button
            type="submit"
            disabled={wfhSubmitting}
            className="w-full h-[41px] rounded-[10px] text-[13px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {wfhSubmitting ? t("common:submitting") : t("leave:my.wfh.submitRequest")}
          </Button>
        </form>
      </section>

      {/* Right Card: Request History */}
      <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-4 min-w-0">
        <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
          Request history
        </h2>

        {wfhRequests.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#d9d9dd] dark:border-border bg-[#f9f9f8]/50 dark:bg-muted/20 py-10 px-4 text-center text-[13px] text-[#66666d] dark:text-muted-foreground">
            {t("leave:my.wfh.noRequests")}
          </div>
        ) : (
          <ul className="divide-y divide-[#ebebeb] dark:divide-border">
            {wfhRequests.map((r: any) => (
              <li key={r.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
                      {r.start_date === r.end_date
                        ? formatDate(new Date(r.start_date + "T00:00:00"), "d MMM yyyy")
                        : `${formatDate(new Date(r.start_date + "T00:00:00"), "d MMM")} – ${formatDate(
                            new Date(r.end_date + "T00:00:00"),
                            "d MMM yyyy"
                          )}`}
                    </strong>
                    <span className="text-[11.5px] text-[#66666d] dark:text-muted-foreground tabular-nums">
                      · {formatNumber(r.days_count ?? 1)} {(r.days_count ?? 1) === 1 ? "day" : "days"}
                    </span>
                  </div>

                  {r.reason && (
                    <p className="text-[12.5px] text-[#66666d] dark:text-muted-foreground leading-[1.45] break-words">
                      {r.reason}
                    </p>
                  )}

                  <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                    Requested {formatDate(new Date(r.created_at), "d MMM yyyy")}
                    {r.reviewed_at && (
                      <>
                        {" "}
                        · Reviewed {formatDate(new Date(r.reviewed_at), "d MMM yyyy")}{" "}
                        {t("leave:my.wfh.byAdmin", {
                          name: r.users?.full_name || t("leave:my.wfh.adminFallback"),
                        })}
                      </>
                    )}
                  </p>
                </div>

                <PortalStatusBadge tone={mapStatusTone(r.status)} className="shrink-0">
                  {t(`common:statuses.${r.status}`, { defaultValue: r.status })}
                </PortalStatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
