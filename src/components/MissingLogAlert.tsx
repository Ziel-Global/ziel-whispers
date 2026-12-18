import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertCircle, ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useWorkSettings } from "@/hooks/useWorkSettings";
import { getPreviousWorkingDay } from "@/utils/logDateUtils";
import { getWeekdayName, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { formatDate, formatHours, toArabicDigits } from "@/lib/formatters";
import { addDaysToDateStr, getDailyRegularLogCap, getFullDayLeaveForDate } from "@/lib/hourlyLeave";

import { formatHours, toArabicDigits } from "@/lib/formatters";

export function MissingLogAlert() {
  const { user, profile } = useAuth();
  const { expectedDailyHours, shiftStart, shiftEnd, breakMinutes } = useWorkSettings();
  const navigate = useNavigate();
  const { t } = useTranslation("shell");
  const [open, setOpen] = useState(false);

  // 1. Determine the previous working day in PKT
  const workingDaysOfWeek = normalizeWorkingDaysOfWeek(
    profile?.working_days_of_week,
    profile?.working_days || 5
  );
  const { todayPKTStr, isNonWorkingToday, targetDateStr, targetDayOfWeek } = getPreviousWorkingDay(workingDaysOfWeek);

  const { data: logsData } = useQuery({
    queryKey: ["missing-log-check", user?.id, targetDateStr, profile?.created_at, workingDaysOfWeek.join(","), expectedDailyHours],
    queryFn: async () => {
      // Suppress on user's assigned non-working days
      if (isNonWorkingToday) return { totalLogged: expectedDailyHours, expectedHours: expectedDailyHours };

      // Use created_at as the strict boundary
      const createdAtDate = profile?.created_at ? profile.created_at.split("T")[0] : null;
      if (createdAtDate && targetDateStr <= createdAtDate) {
        return { totalLogged: expectedDailyHours, expectedHours: expectedDailyHours }; // Suppress alert
      }

      // 1. Check approved leaves for targetDateStr (+/-1 day for overnight hourly leaves)
      const minD = addDaysToDateStr(targetDateStr, -1);
      const maxD = addDaysToDateStr(targetDateStr, 1);
      const { data: leaves } = await supabase
        .from("leave_requests")
        .select("id, start_date, end_date, days_count, hours, start_time, end_time, status")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .lte("start_date", maxD)
        .gte("end_date", minD);

      const leaveList = (leaves || []) as any[];
      if (getFullDayLeaveForDate(leaveList, targetDateStr)) {
        return { totalLogged: expectedDailyHours, expectedHours: expectedDailyHours };
      }

      const cap = getDailyRegularLogCap(leaveList, targetDateStr, shiftStart, shiftEnd, breakMinutes);
      const expectedHours = cap ? cap.maxRegularHours : expectedDailyHours;

      // 2. Get logs for the target day
      const { data: logs } = await supabase
        .from("daily_logs")
        .select("hours")
        .eq("user_id", user!.id)
        .eq("log_date", targetDateStr)
        .eq("status", "submitted");
      
      const totalLogged = (logs || []).reduce((sum, log) => sum + Number(log.hours), 0);

      return { totalLogged, expectedHours };
    },
    staleTime: 30000,
    enabled: !!user?.id && !!profile && profile.role !== "admin" && !isNonWorkingToday,
  });

  useEffect(() => {
    if (logsData) {
      const { totalLogged, expectedHours } = logsData;
      if (totalLogged < expectedHours) {
        const storageKey = `missing_log_alert_dismissed_${user?.id}`;
        const lastDismissedDate = localStorage.getItem(storageKey);
        
        if (lastDismissedDate !== todayPKTStr) {
          setOpen(true);
        }
      } else {
        setOpen(false);
      }
    }
  }, [logsData, todayPKTStr, user?.id]);

  const handleGoToLogs = () => {
    const storageKey = `missing_log_alert_dismissed_${user?.id}`;
    localStorage.setItem(storageKey, todayPKTStr);
    setOpen(false);
    navigate("/logs/submit");
  };

  const handleClose = () => {
    const storageKey = `missing_log_alert_dismissed_${user?.id}`;
    localStorage.setItem(storageKey, todayPKTStr);
    setOpen(false);
  };

  if (!open || !logsData) return null;

  const { totalLogged, expectedHours } = logsData;
  const missingHours = Math.max(0, expectedHours - totalLogged);
  
  const targetDateObj = new Date(targetDateStr + "T00:00:00");
  const todayObj = new Date(todayPKTStr + "T00:00:00");
  const diffDays = Math.round((todayObj.getTime() - targetDateObj.getTime()) / 86400000);
  const dateLabel =
    diffDays === 1
      ? t("alerts.missingLog.yesterday")
      : formatDate(targetDateObj, "EEEE");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertCircle className="h-5 w-5" />
            {t("alerts.missingLog.title")}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-muted-foreground">
            {t("alerts.missingLog.intro", { dayLabel: dateLabel, date: toArabicDigits(targetDateStr) })}
          </p>

          <div className="bg-red-50 p-4 rounded-lg border border-red-100 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-sm text-red-700 font-medium">{t("alerts.missingLog.status")}</span>
              <span className="text-xs bg-red-200 text-red-800 px-2 py-0.5 rounded-full font-bold uppercase">
                {totalLogged === 0 ? t("alerts.missingLog.incomplete") : t("alerts.missingLog.partial")}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-red-700">{t("alerts.missingLog.missingHours")}</span>
              <span className="text-lg font-bold text-red-800">{formatHours(missingHours, 1)}</span>
            </div>
            <p className="text-xs text-red-600 mt-2">
              {totalLogged === 0
                ? t("alerts.missingLog.missedEntirely", { dayLabel: dateLabel })
                : t("alerts.missingLog.loggedPartial", {
                    logged: formatHours(totalLogged, 1),
                    expected: formatHours(expectedHours, 1),
                  })}
            </p>
          </div>

          <p className="text-sm text-muted-foreground">
            {t("alerts.missingLog.reminder")}
          </p>
        </div>
        <DialogFooter className="flex flex-col sm:flex-row gap-2">
          <Button onClick={handleGoToLogs} className="w-full sm:flex-1 rounded-button bg-primary hover:bg-primary/90">
            {t("alerts.missingLog.submitNow")}
            <ArrowRight className="ms-2 h-4 w-4 rtl-flip" />
          </Button>
          <Button
            type="button"
            onClick={handleClose}
            className="w-full sm:flex-1 rounded-[10px] btn-secondary-outline text-[13px] h-10"
          >
            {t("alerts.missingLog.dismiss")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

