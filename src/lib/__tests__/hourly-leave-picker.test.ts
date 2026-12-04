import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  roundUpToNextQuarterHourMs,
  msToPKTHHMM,
  getActiveOvernightShiftDate,
  getEarliestSelectableLeaveDate,
  isTimeNextDayInShift,
  getValidHourlyLeaveSlots,
  validateHourlyLeaveSelection,
  formatHourlyLeaveSummary,
  type LeaveRequestLike,
} from "@/lib/hourlyLeave";

const pkt = (isoWithoutOffset: string) => new Date(`${isoWithoutOffset}+05:00`).getTime();

describe("Hourly Leave Picker — 15-Minute Rounding & Past Time", () => {
  it("rounds current time between 15-minute steps up to the next 15-minute boundary", () => {
    expect(msToPKTHHMM(roundUpToNextQuarterHourMs(pkt("2026-12-01T14:00:00.000")))).toBe("14:00");
    expect(msToPKTHHMM(roundUpToNextQuarterHourMs(pkt("2026-12-01T14:00:00.001")))).toBe("14:15");
    expect(msToPKTHHMM(roundUpToNextQuarterHourMs(pkt("2026-12-01T14:07:30.000")))).toBe("14:15");
    expect(msToPKTHHMM(roundUpToNextQuarterHourMs(pkt("2026-12-01T14:46:00.000")))).toBe("15:00");
  });

  it("restricts today's earliest start to rounded-up server time and rejects past time", () => {
    const slots = getValidHourlyLeaveSlots({
      dateStr: "2026-12-01",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T14:07:00"),
      existingLeaves: [],
    });

    expect(slots).not.toBeNull();
    expect(slots!.shiftEnded).toBe(false);
    expect(slots!.earliestStartHHMM).toBe("14:15");
    expect(slots!.maxRemainingHours).toBe(3.75); // 14:15 -> 18:00
    expect(slots!.validStartTimes).not.toContain("14:00");
    expect(slots!.validStartTimes[0]).toBe("14:15");
    expect(slots!.validStartTimes[slots!.validStartTimes.length - 1]).toBe("17:45");

    const pastCheck = validateHourlyLeaveSelection({
      dateStr: "2026-12-01",
      startTime: "14:00",
      endTime: "15:00",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T14:07:00"),
      existingLeaves: [],
    });
    expect(pastCheck.valid).toBe(false);
    expect(pastCheck.reason).toContain("passed");
  });
});

describe("Hourly Leave Picker — Shift Boundaries & Ended Shift", () => {
  it("enforces shift start and shift end boundaries", () => {
    const beforeShift = validateHourlyLeaveSelection({
      dateStr: "2026-12-02",
      startTime: "08:30",
      endTime: "10:00",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T10:00:00"),
      existingLeaves: [],
    });
    expect(beforeShift.valid).toBe(false);

    const pastShiftEnd = validateHourlyLeaveSelection({
      dateStr: "2026-12-02",
      startTime: "17:00",
      endTime: "18:15",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T10:00:00"),
      existingLeaves: [],
    });
    expect(pastShiftEnd.valid).toBe(false);

    const exactBounds = validateHourlyLeaveSelection({
      dateStr: "2026-12-02",
      startTime: "09:00",
      endTime: "18:00",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T10:00:00"),
      existingLeaves: [],
    });
    expect(exactBounds).toEqual({ valid: true, durationHours: 9 });
  });

  it("reports shiftEnded and noSlotsLeft when shift has ended", () => {
    const slots = getValidHourlyLeaveSlots({
      dateStr: "2026-12-01",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T18:05:00"),
      existingLeaves: [],
    });
    expect(slots!.shiftEnded).toBe(true);
    expect(slots!.noSlotsLeft).toBe(true);
    expect(slots!.validStartTimes).toEqual([]);
    expect(slots!.maxRemainingHours).toBe(0);
  });
});

describe("Hourly Leave Picker — Booked Slots & Back-to-Back", () => {
  const booked: LeaveRequestLike[] = [
    {
      id: "b1",
      start_date: "2026-12-02",
      end_date: "2026-12-02",
      hours: 2,
      days_count: 0,
      start_time: "12:00",
      end_time: "14:00",
      status: "pending",
    },
  ];

  it("greys out booked slots, caps end before booked slot, and allows back-to-back", () => {
    const slots = getValidHourlyLeaveSlots({
      dateStr: "2026-12-02",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T10:00:00"),
      existingLeaves: booked,
      selectedStartTime: "10:00",
    });

    // 12:00..13:45 are inside booked [12:00, 14:00) -> not valid starts
    expect(slots!.validStartTimes).not.toContain("12:00");
    expect(slots!.validStartTimes).not.toContain("13:45");
    // Back-to-back at 14:00 IS valid
    expect(slots!.validStartTimes).toContain("14:00");

    // Starting at 10:00, valid end times stop at 12:00 (back-to-back allowed, cannot span into 12:15)
    expect(slots!.validEndTimes).toContain("12:00");
    expect(slots!.validEndTimes).not.toContain("12:15");
    expect(slots!.validEndTimes).not.toContain("15:00");
  });
});

describe("Hourly Leave Picker — Overnight Shift & Next-Day Labels", () => {
  it("treats active overnight shift after midnight as belonging to its starting date", () => {
    const afterMidnight = pkt("2026-12-02T01:07:00");
    expect(getActiveOvernightShiftDate(afterMidnight, "22:00", "06:00")).toBe("2026-12-01");
    expect(getEarliestSelectableLeaveDate(afterMidnight, "22:00", "06:00", true)).toBe("2026-12-01");

    const slots = getValidHourlyLeaveSlots({
      dateStr: "2026-12-01",
      shiftStart: "22:00",
      shiftEnd: "06:00",
      serverNowMs: afterMidnight,
      existingLeaves: [],
      selectedStartTime: "01:15",
    });
    expect(slots!.shiftEnded).toBe(false);
    expect(slots!.earliestStartHHMM).toBe("01:15");
    expect(slots!.maxRemainingHours).toBe(4.75); // 01:15 -> 06:00
    expect(slots!.validEndTimes[slots!.validEndTimes.length - 1]).toBe("06:00");
    expect(isTimeNextDayInShift("01:15", "22:00", "06:00")).toBe(true);
    expect(isTimeNextDayInShift("23:00", "22:00", "06:00")).toBe(false);
  });

  it("formats daytime and overnight summaries clearly", () => {
    expect(formatHourlyLeaveSummary("15:15", "17:15", "09:00", "18:00")).toBe(
      "3:15 PM - 5:15 PM · 2 hours"
    );
    expect(formatHourlyLeaveSummary("23:00", "01:30", "22:00", "06:00")).toBe(
      "11:00 PM - 1:30 AM (next day) · 2.5 hours"
    );
  });
});

describe("Hourly Leave Picker — Form Left Open Revalidation", () => {
  it("fails revalidation without silently mutating selection if time passes while form is open", () => {
    const selectedStart = "14:15";
    const selectedEnd = "16:15";

    // Valid at 14:10
    const before = validateHourlyLeaveSelection({
      dateStr: "2026-12-01",
      startTime: selectedStart,
      endTime: selectedEnd,
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T14:10:00"),
      existingLeaves: [],
    });
    expect(before.valid).toBe(true);

    // Invalid at 14:16 (form left open past start)
    const after = validateHourlyLeaveSelection({
      dateStr: "2026-12-01",
      startTime: selectedStart,
      endTime: selectedEnd,
      shiftStart: "09:00",
      shiftEnd: "18:00",
      serverNowMs: pkt("2026-12-01T14:16:00"),
      existingLeaves: [],
    });
    expect(after.valid).toBe(false);
    expect(after.reason).toContain("passed");
  });
});

describe("SQL Migration Safety — 20271201030000_hourly_leave_shift_and_past_limits.sql", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20271201030000_hourly_leave_shift_and_past_limits.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enforces past-time and shift limits on INSERT and date/time UPDATE while allowing late approval/cancellation", () => {
    expect(sql).toContain("v_win_start < v_now");
    expect(sql).toContain("v_win_start < v_shift_start_ts OR v_win_end > v_shift_end_ts");
    expect(sql).toContain("OLD.start_date IS NOT DISTINCT FROM NEW.start_date");
    expect(sql).toContain("OLD.start_time IS NOT DISTINCT FROM NEW.start_time");
    expect(sql).toContain("OLD.end_time IS NOT DISTINCT FROM NEW.end_time");
  });

  it("enforces tenant_id and user_id isolation and keeps same-tenant admin/HR corrections", () => {
    expect(sql).toContain("u.tenant_id = NEW.tenant_id");
    expect(sql).toContain("auth.uid() <> NEW.user_id");
    expect(sql).toContain("get_user_shift_window(NEW.tenant_id, NEW.user_id, NEW.start_date)");
  });

  it("handles post-midnight slots for overnight shifts", () => {
    expect(sql).toContain("IF v_is_overnight_shift AND NEW.start_time < v_shift_start_time THEN");
  });
});
