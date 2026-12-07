import { describe, it, expect } from "vitest";
import {
  normalizeWorkingDaysOfWeek,
  isWorkingDay,
  getPreviousWorkingDayForSchedule,
  isWithinLogEditWindowForSchedule,
  countWorkingDaysInRange,
  validateWorkingDaysSelection,
  formatWorkingDaysSummary,
} from "@/lib/workingDays";
import { calculateWorkingDaysInPeriod } from "@/lib/metrics";

describe("workingDays schedule utilities", () => {
  it("normalizes legacy 5-day and 6-day schedules when working_days_of_week is missing", () => {
    expect(normalizeWorkingDaysOfWeek(null, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(normalizeWorkingDaysOfWeek(undefined, 6)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(normalizeWorkingDaysOfWeek([], 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("deduplicates and sorts custom working_days_of_week", () => {
    expect(normalizeWorkingDaysOfWeek([3, 0, 2, 1, 2])).toEqual([0, 1, 2, 3]);
  });

  it("validates that selected days count matches working_days (1..7)", () => {
    expect(validateWorkingDaysSelection(4, [0, 1, 2, 3]).valid).toBe(true);
    expect(validateWorkingDaysSelection(4, [0, 1, 2]).valid).toBe(false);
    expect(validateWorkingDaysSelection(4, [0, 1, 2, 3, 4]).valid).toBe(false);
    expect(validateWorkingDaysSelection(0, []).valid).toBe(false);
    expect(validateWorkingDaysSelection(8, [0, 1, 2, 3, 4, 5, 6]).valid).toBe(false);
  });

  it("evaluates isWorkingDay accurately for a custom 4-day Sun-Wed schedule", () => {
    const sunWed = [0, 1, 2, 3]; // Sun, Mon, Tue, Wed
    // 2026-12-06 is Sunday, 2026-12-09 is Wednesday, 2026-12-10 is Thursday, 2026-12-12 is Saturday
    expect(isWorkingDay("2026-12-06", sunWed)).toBe(true);
    expect(isWorkingDay("2026-12-09", sunWed)).toBe(true);
    expect(isWorkingDay("2026-12-10", sunWed)).toBe(false);
    expect(isWorkingDay("2026-12-11", sunWed)).toBe(false);
    expect(isWorkingDay("2026-12-12", sunWed)).toBe(false);
  });

  it("finds previous working day across non-contiguous schedules (Mon/Wed/Fri)", () => {
    const monWedFri = [1, 3, 5];
    // 2026-12-07 is Monday -> previous working day is Friday 2026-12-04
    const onMon = getPreviousWorkingDayForSchedule("2026-12-07", monWedFri);
    expect(onMon.isNonWorkingToday).toBe(false);
    expect(onMon.targetDateStr).toBe("2026-12-04");
    expect(onMon.targetDayOfWeek).toBe(5);

    // 2026-12-08 is Tuesday (off-day) -> previous working day is Monday 2026-12-07
    const onTue = getPreviousWorkingDayForSchedule("2026-12-08", monWedFri);
    expect(onTue.isNonWorkingToday).toBe(true);
    expect(onTue.targetDateStr).toBe("2026-12-07");
  });

  it("allows submitting missed logs for past working days on a non-working day within edit window", () => {
    const sunWed = [0, 1, 2, 3];
    // Today is Thursday 2026-12-10 (non-working day). Edit window = 1 working day.
    // Wednesday 2026-12-09 is 1 working day back -> allowed!
    expect(isWithinLogEditWindowForSchedule("2026-12-09", "2026-12-10", 1, sunWed)).toBe(true);
    // Tuesday 2026-12-08 is 2 working days back -> outside 1-day window
    expect(isWithinLogEditWindowForSchedule("2026-12-08", "2026-12-10", 1, sunWed)).toBe(false);
    // With a 2-day window, Tuesday is allowed
    expect(isWithinLogEditWindowForSchedule("2026-12-08", "2026-12-10", 2, sunWed)).toBe(true);
  });

  it("counts working days in range with custom schedules, holidays, and joinDate", () => {
    const sunWed = [0, 1, 2, 3];
    // Full week Sun 2026-12-06 through Sat 2026-12-12 = 4 working days
    expect(countWorkingDaysInRange("2026-12-06", "2026-12-12", sunWed)).toBe(4);
    // Minus 1 holiday on Monday 2026-12-07 = 3 working days
    expect(
      calculateWorkingDaysInPeriod(
        { start: "2026-12-06", end: "2026-12-12" },
        { workingDaysPerWeek: 4, workingDaysOfWeek: sunWed, holidays: ["2026-12-07"] }
      )
    ).toBe(3);
    // Starting from joinDate Tuesday 2026-12-08 = Tue + Wed = 2 working days
    expect(
      calculateWorkingDaysInPeriod(
        { start: "2026-12-06", end: "2026-12-12" },
        { workingDaysPerWeek: 4, workingDaysOfWeek: sunWed, joinDate: "2026-12-08" }
      )
    ).toBe(2);
  });

  it("formats human-readable summaries", () => {
    expect(formatWorkingDaysSummary([1, 2, 3, 4, 5])).toBe("Mon–Fri");
    expect(formatWorkingDaysSummary([1, 2, 3, 4, 5, 6])).toBe("Mon–Sat");
    expect(formatWorkingDaysSummary([0, 1, 2, 3])).toBe("Sun, Mon, Tue, Wed");
    expect(formatWorkingDaysSummary([0, 1, 2, 3, 4, 5, 6])).toBe("Every day (Sun–Sat)");
  });
});
