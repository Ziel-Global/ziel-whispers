import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Award } from "lucide-react";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";

export interface PersonalAppraisalSummaryModalProps {
  profile: any;
  monthUtilizationPct: number;
  monthLoggedHours: number;
  netMonthCapacity: number;
  attendanceRate: number;
  punctualityRate: number;
  completedTasksCount: number;
  onTimeDeliveryRate: number;
  estimateAccuracy: number;
  projectsCount: number;
}

export function PersonalAppraisalSummaryModal({
  profile,
  monthUtilizationPct,
  monthLoggedHours,
  netMonthCapacity,
  attendanceRate,
  punctualityRate,
  completedTasksCount,
  onTimeDeliveryRate,
  estimateAccuracy,
  projectsCount,
}: PersonalAppraisalSummaryModalProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation("dashboard");

  const handlePrint = () => {
    window.print();
  };

  const todayStr = formatDate(new Date(), "MMMM d, yyyy");

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 font-semibold">
          <Award className="h-3.5 w-3.5 text-amber-500" />
          {t("employee.appraisal.button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl p-0 gap-0 max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0 p-5 pe-12 pb-3 border-b border-black/[0.08] dark:border-white/[0.08] flex flex-row items-center justify-between">
          <div>
            <DialogTitle className="text-base font-bold">
              {t("employee.appraisal.title")}
            </DialogTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("employee.appraisal.subtitle")}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="text-xs gap-1.5 font-semibold shrink-0"
            onClick={handlePrint}
          >
            <Printer className="h-3.5 w-3.5" /> {t("employee.appraisal.print")}
          </Button>
        </DialogHeader>

        <div ref={printRef} className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6 text-foreground">
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-black/[0.06] dark:border-white/[0.06]">
            <div>
              <h2 className="text-xl font-bold tracking-tight">{profile?.full_name}</h2>
              <p className="text-xs text-muted-foreground">
                {profile?.designation || t("employee.appraisal.teamMember")} • {profile?.department || t("employee.appraisal.general")}
              </p>
            </div>
            <div className="text-end">
              <span className="text-[11px] text-muted-foreground block">{t("employee.appraisal.evaluationDate")}</span>
              <span className="text-xs font-semibold">{todayStr}</span>
            </div>
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-3.5 bg-black/[0.02] dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] rounded-xl">
              <span className="text-xs text-muted-foreground block mb-1">
                {t("employee.appraisal.productiveHours")}
              </span>
              <span className="text-2xl font-bold">{formatHours(monthLoggedHours, 1)}</span>
              <span className="text-[11px] text-muted-foreground block mt-0.5">
                {t("employee.appraisal.targetCapacity", { cap: formatHours(netMonthCapacity, 0) })}
              </span>
            </div>

            <div className="p-3.5 bg-black/[0.02] dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] rounded-xl">
              <span className="text-xs text-muted-foreground block mb-1">
                {t("employee.appraisal.monthlyUtilization")}
              </span>
              <span className="text-2xl font-bold">{formatPercent(monthUtilizationPct)}</span>
              <span className="text-[11px] text-emerald-600 font-semibold block mt-0.5">
                {t("employee.appraisal.targetBand", { min: formatPercent(75), max: formatPercent(85) })}
              </span>
            </div>

            <div className="p-3.5 bg-black/[0.02] dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] rounded-xl">
              <span className="text-xs text-muted-foreground block mb-1">
                {t("employee.appraisal.attendancePunctuality")}
              </span>
              <span className="text-2xl font-bold">{formatPercent(attendanceRate)}</span>
              <span className="text-[11px] text-muted-foreground block mt-0.5">
                {t("employee.appraisal.onTimeArrivals", { pct: formatPercent(punctualityRate) })}
              </span>
            </div>

            <div className="p-3.5 bg-black/[0.02] dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] rounded-xl">
              <span className="text-xs text-muted-foreground block mb-1">
                {t("employee.appraisal.deliveryPredictability")}
              </span>
              <span className="text-2xl font-bold">{formatPercent(onTimeDeliveryRate)}</span>
              <span className="text-[11px] text-muted-foreground block mt-0.5">
                {t("employee.appraisal.tasksCompleted", { count: formatNumber(completedTasksCount) as any })}
              </span>
            </div>
          </div>

          {/* Additional Performance Notes */}
          <div className="p-4 bg-muted/40 rounded-xl space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("employee.appraisal.activeProjectsSupported")}</span>
              <span className="font-semibold">{formatNumber(projectsCount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("employee.appraisal.estimateAccuracyRatio")}</span>
              <span className="font-semibold">
                {toArabicDigits(`${estimateAccuracy}x`)} {t("employee.appraisal.idealRatio", { ideal: toArabicDigits("1.0") })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("employee.appraisal.dataTrustBaseline")}</span>
              <span className="font-semibold text-emerald-600">{t("employee.appraisal.verifiedEngine")}</span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
