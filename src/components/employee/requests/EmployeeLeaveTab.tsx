import React from "react";
import { useTranslation } from "react-i18next";
import { Calendar, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PortalFeatureIcon } from "@/components/portal/PortalFeatureIcon";
import { PortalStatusBadge, type PortalStatusTone } from "@/components/portal/PortalStatusBadge";
import { LateDeductionCard } from "@/components/leave/LateDeductionCard";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { getLeaveYearOptions, getLeaveTypeName } from "@/lib/utils";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";

export interface EmployeeLeaveTabProps {
  currentLeaveYear: { startYear: number; label: string };
  remainingDays: number;
  totalDays: number;
  usedDays: number;
  lateDays: number;
  halfDayHours: number;
  isExhausted: boolean;
  onApplyOpen: () => void;
  statusFilter: string;
  setStatusFilter: (val: string) => void;
  typeFilter: string;
  setTypeFilter: (val: string) => void;
  availableLeaveTypes: string[];
  historyYear: number;
  setHistoryYear: (year: number) => void;
  filteredRequests: any[];
  onDeleteRequest: (id: string) => void;
}

function mapStatusTone(status?: string): PortalStatusTone {
  if (status === "approved") return "positive";
  if (status === "pending") return "pending";
  if (status === "rejected") return "negative";
  return "neutral";
}

export function EmployeeLeaveTab({
  currentLeaveYear,
  remainingDays,
  totalDays,
  usedDays,
  lateDays,
  halfDayHours,
  isExhausted,
  onApplyOpen,
  statusFilter,
  setStatusFilter,
  typeFilter,
  setTypeFilter,
  availableLeaveTypes,
  historyYear,
  setHistoryYear,
  filteredRequests,
  onDeleteRequest,
}: EmployeeLeaveTabProps) {
  const { t } = useTranslation(["leave", "common"]);
  const tLeaveType = (name: string) => t(`leave:categories.${name}`, { defaultValue: name });

  return (
    <section className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card p-5 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold tracking-[-0.02em]">
          {t("leave:my.myLeaveTitle")}
        </h2>
        <Button
          onClick={onApplyOpen}
          disabled={isExhausted}
          className="h-[38px] rounded-[10px] px-4 text-[12.5px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
        >
          <Plus className="h-4 w-4 me-1.5" />
          {t("leave:my.applyForLeave")}
        </Button>
      </div>

      {/* Balance Row: Annual Leave + Existing LateDeductionCard */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-[12px] border border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 p-4 flex items-start gap-3.5">
          <PortalFeatureIcon tone="brand" size="md" className="shrink-0 mt-0.5">
            <Calendar className="h-[18px] w-[18px]" />
          </PortalFeatureIcon>

          <div className="min-w-0 space-y-1">
            <h3 className="text-[13.5px] font-semibold text-[#17171a] dark:text-foreground">
              {t("leave:my.annualLeaves")}
            </h3>
            <p className="text-[14px] text-[#17171a] dark:text-foreground tabular-nums">
              <strong
                className={`text-[22px] font-semibold tracking-[-0.03em] me-1 ${
                  remainingDays <= 2 ? "text-destructive" : ""
                }`}
              >
                {formatNumber(remainingDays)}
              </strong>
              <span className="text-[12.5px] text-[#66666d] dark:text-muted-foreground">
                {t("leave:my.daysRemainingSuffix", { total: formatNumber(totalDays) })}
              </span>
            </p>
            <p className="text-[12px] text-[#66666d] dark:text-muted-foreground tabular-nums">
              {t("leave:my.usedCount", { count: formatNumber(usedDays) })} ·{" "}
              {toArabicDigits(currentLeaveYear.label)}
            </p>

            {lateDays > 0 && (
              <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                {t(lateDays === 1 ? "leave:my.lateDeducted" : "leave:my.lateDeductedPlural", {
                  count: formatNumber(lateDays),
                })}
              </p>
            )}
            {halfDayHours > 0 && (
              <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground">
                {t(halfDayHours === 1 ? "leave:my.halfDayUsed" : "leave:my.halfDayUsedPlural", {
                  count: formatNumber(halfDayHours),
                })}
              </p>
            )}
            {isExhausted && (
              <p className="text-[12px] text-destructive font-medium pt-1">
                {t("leave:my.exhaustedBanner")}
              </p>
            )}
          </div>
        </div>

        <LateDeductionCard leaveYear={currentLeaveYear.startYear} />
      </div>

      {/* Filters Row: Status + Leave Type + Leave Year */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
            {t("leave:my.columns.status")}
          </label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[150px] h-[40px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common:all")}</SelectItem>
              <SelectItem value="pending">{t("common:statuses.pending")}</SelectItem>
              <SelectItem value="approved">{t("common:statuses.approved")}</SelectItem>
              <SelectItem value="rejected">{t("common:statuses.rejected")}</SelectItem>
              <SelectItem value="cancelled">{t("common:statuses.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
            {t("leave:my.columns.type")}
          </label>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="w-[175px] h-[40px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {availableLeaveTypes.map((typeName) => (
                <SelectItem key={typeName} value={typeName}>
                  {tLeaveType(typeName)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#17171a] dark:text-foreground">
            Leave year
          </label>
          <Select value={String(historyYear)} onValueChange={(v) => setHistoryYear(Number(v))}>
            <SelectTrigger className="w-[210px] h-[40px] rounded-[9px] border-[#d9d9dd] dark:border-border bg-white dark:bg-background text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {getLeaveYearOptions().map((y) => (
                <SelectItem key={y.startYear} value={String(y.startYear)}>
                  {toArabicDigits(y.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Leave Requests Table */}
      {filteredRequests.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-[#d9d9dd] dark:border-border bg-[#f9f9f8]/50 dark:bg-muted/20 py-10 px-4 text-center text-[13px] text-[#66666d] dark:text-muted-foreground">
          {t("leave:my.noLeaveRequests")}
        </div>
      ) : (
        <div className="rounded-[12px] border border-[#ebebeb] dark:border-border overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-[#ebebeb] dark:border-border bg-[#f9f9f8] dark:bg-muted/40 text-[11px] font-medium text-[#66666d] dark:text-muted-foreground">
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.type")}</th>
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.from")}</th>
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.to")}</th>
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.days")}</th>
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.status")}</th>
                <th className="px-4 py-2.5 text-start">{t("leave:my.columns.appliedOn")}</th>
                <th className="px-4 py-2.5 text-end">{t("leave:my.columns.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebebeb] dark:divide-border text-[12.5px]">
              {filteredRequests.map((r: any) => (
                <tr
                  key={r.id}
                  className="hover:bg-[#f9f9f8]/60 dark:hover:bg-muted/30 transition-colors"
                >
                  <td className="px-4 py-3 max-w-[260px]">
                    <p className="font-semibold text-[#17171a] dark:text-foreground">
                      {tLeaveType(getLeaveTypeName(r))}
                    </p>
                    {r.reason ? (
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <p className="text-[11.5px] text-[#66666d] dark:text-muted-foreground truncate">
                              {r.reason}
                            </p>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-sm whitespace-normal break-words text-xs">
                            {r.reason}
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    ) : (
                      <p className="text-[11.5px] text-[#66666d]">—</p>
                    )}
                    {r.admin_comment && (
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <p
                              className={`text-[11.5px] mt-1 truncate italic ${
                                r.status === "rejected"
                                  ? "text-destructive"
                                  : "text-blue-600 dark:text-blue-400"
                              }`}
                            >
                              <span className="font-semibold not-italic">Admin: </span>
                              {r.admin_comment}
                            </p>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-sm whitespace-normal break-words text-xs">
                            <span className="font-semibold">Admin: </span>
                            {r.admin_comment}
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-[#17171a] dark:text-foreground whitespace-nowrap">
                    <div>{formatDate(new Date(r.start_date + "T00:00:00"), "d MMM yyyy")}</div>
                    {r.start_time && (
                      <div className="text-[11px] text-[#66666d]">
                        {toArabicDigits(formatTime12h(r.start_time))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-[#17171a] dark:text-foreground whitespace-nowrap">
                    <div>{formatDate(new Date(r.end_date + "T00:00:00"), "d MMM yyyy")}</div>
                    {r.end_time && (
                      <div className="text-[11px] text-[#66666d]">
                        {toArabicDigits(formatTime12h(r.end_time))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium tabular-nums text-[#17171a] dark:text-foreground whitespace-nowrap">
                    {r.hours
                      ? t("leave:my.hoursShort", { hours: formatNumber(r.hours) })
                      : `${formatNumber(r.days_count)} ${r.days_count === 1 ? "day" : "days"}`}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <PortalStatusBadge tone={mapStatusTone(r.status)}>
                      {t(`common:statuses.${r.status}`, { defaultValue: r.status })}
                    </PortalStatusBadge>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-[#66666d] dark:text-muted-foreground whitespace-nowrap">
                    {formatDate(new Date(r.created_at), "d MMM yyyy")}
                  </td>
                  <td className="px-4 py-3 text-end whitespace-nowrap">
                    {r.status === "pending" ? (
                      <button
                        type="button"
                        onClick={() => onDeleteRequest(r.id)}
                        title={t("leave:my.cancelTitle")}
                        className="p-1.5 rounded-[7px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-red-50 text-destructive transition-colors inline-flex items-center justify-center"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <span className="text-[#66666d]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
