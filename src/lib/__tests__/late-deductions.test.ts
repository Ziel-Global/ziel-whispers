import { describe, it, expect } from "vitest";
import {
  isDateInLateDeductionPeriods,
  countUnwaivedLateDays,
  fmtMinutes,
  type LateDeductionPeriod,
  type LateHistoryRow,
} from "@/lib/lateDeductions";

describe("lateDeductions helpers", () => {
  describe("isDateInLateDeductionPeriods", () => {
    const periods: LateDeductionPeriod[] = [
      { enabled_on: "2026-11-17", disabled_on: "2026-12-01" },
      { enabled_on: "2026-12-10", disabled_on: null },
    ];

    it("returns false for pre-enablement dates", () => {
      expect(isDateInLateDeductionPeriods("2026-11-16", periods)).toBe(false);
    });

    it("returns true on exact enabled_on boundary and inside closed period", () => {
      expect(isDateInLateDeductionPeriods("2026-11-17", periods)).toBe(true);
      expect(isDateInLateDeductionPeriods("2026-11-30", periods)).toBe(true);
    });

    it("returns false on disabled_on boundary and during disabled gap", () => {
      expect(isDateInLateDeductionPeriods("2026-12-01", periods)).toBe(false);
      expect(isDateInLateDeductionPeriods("2026-12-09", periods)).toBe(false);
    });

    it("returns true for dates inside open period", () => {
      expect(isDateInLateDeductionPeriods("2026-12-10", periods)).toBe(true);
      expect(isDateInLateDeductionPeriods("2026-12-15", periods)).toBe(true);
    });

    it("returns false when date or periods are empty", () => {
      expect(isDateInLateDeductionPeriods(null, periods)).toBe(false);
      expect(isDateInLateDeductionPeriods("2026-12-15", [])).toBe(false);
    });
  });

  describe("countUnwaivedLateDays", () => {
    const mkRow = (overrides: Partial<LateHistoryRow>): LateHistoryRow => ({
      attendance_id: "att-1",
      date: "2026-12-15",
      minutes_late: 60,
      counted: true,
      waived: false,
      waiver_reason: null,
      waiver_note: null,
      waived_by: null,
      waived_at: null,
      ...overrides,
    });

    it("counts only rows that are counted and not waived", () => {
      const history: LateHistoryRow[] = [
        mkRow({ attendance_id: "1", date: "2026-12-15", counted: true, waived: true }),
        mkRow({ attendance_id: "2", date: "2026-12-14", counted: true, waived: false }),
        mkRow({ attendance_id: "3", date: "2026-12-11", counted: true, waived: false }),
        mkRow({ attendance_id: "4", date: "2026-11-16", counted: false, waived: false }),
      ];
      expect(countUnwaivedLateDays(history)).toBe(2);
    });

    it("returns 0 for empty or missing history", () => {
      expect(countUnwaivedLateDays([])).toBe(0);
      expect(countUnwaivedLateDays(undefined)).toBe(0);
    });
  });

  describe("fmtMinutes", () => {
    it("formats minutes into hours and minutes", () => {
      expect(fmtMinutes(0)).toBe("0m");
      expect(fmtMinutes(45)).toBe("45m");
      expect(fmtMinutes(540)).toBe("9h");
      expect(fmtMinutes(840)).toBe("14h");
      expect(fmtMinutes(397)).toBe("6h 37m");
    });
  });
});
