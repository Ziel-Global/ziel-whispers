import { format } from "date-fns";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import {
  getPreviousWorkingDayForSchedule,
  isWithinLogEditWindowForSchedule,
  normalizeWorkingDaysOfWeek,
} from "@/lib/workingDays";

export function getMinDateStr(days: number): string {
  const d = new Date(getPKTDateString());
  d.setDate(d.getDate() - days);
  return format(d, "yyyy-MM-dd");
}

// Previous working day in PKT (the day the missing-log alert checks).
// Supports both custom workingDaysOfWeek (number[]) and legacy workingDays count (5 or 6).
export function getPreviousWorkingDay(workingDaysOrSchedule: number | readonly number[]) {
  const todayPKTStr = getPKTDateString();
  const schedule = typeof workingDaysOrSchedule !== "number"
    ? workingDaysOrSchedule
    : normalizeWorkingDaysOfWeek(null, workingDaysOrSchedule);
  return getPreviousWorkingDayForSchedule(todayPKTStr, schedule);
}

export function isWithinLogEditWindow(
  dateStr: string,
  todayStr: string,
  windowDays: number,
  workingDaysOrSchedule: number | readonly number[]
): boolean {
  const schedule = typeof workingDaysOrSchedule !== "number"
    ? workingDaysOrSchedule
    : normalizeWorkingDaysOfWeek(null, workingDaysOrSchedule);
  return isWithinLogEditWindowForSchedule(dateStr, todayStr, windowDays, schedule);
}
