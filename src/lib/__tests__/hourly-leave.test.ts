import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  QUARTER_HOUR_OPTIONS,
  isQuarterHourTime,
  calculateHourlyDuration,
  isFullDayLeave,
  isTimedHourlyLeave,
  isLegacyHourlyLeave,
  getLeaveWindowMs,
  hasOverlappingLeave,
  isWithinHourlyLeaveWindow,
  getActiveHourlyLeave,
  getFullDayLeaveForDate,
  getDailyRegularLogCap,
  getTenantWorkingDayMinutes,
  getTenantWorkingDayHours,
  convertHourlyLeaveToDays,
  calculateAttendanceLatenessWithLeaves,
  getHourlyLeaveAdjustedLogDeadlineMs,
  getNextLeaveBoundaryMs,
  toPKTDateString,
  type LeaveRequestLike,
} from "@/lib/hourlyLeave";

const pkt = (isoWithoutOffset: string) => new Date(`${isoWithoutOffset}+05:00`).getTime();

describe("Hourly Leave — Validation, Duration & 15-Minute Steps", () => {
  it("generates 96 quarter-hour options from 00:00 to 23:45", () => {
    expect(QUARTER_HOUR_OPTIONS).toHaveLength(96);
    expect(QUARTER_HOUR_OPTIONS[0]).toBe("00:00");
    expect(QUARTER_HOUR_OPTIONS[95]).toBe("23:45");
  });

  it("enforces exact 15-minute increments", () => {
    expect(isQuarterHourTime("09:00")).toBe(true);
    expect(isQuarterHourTime("09:15")).toBe(true);
    expect(isQuarterHourTime("09:30:00")).toBe(true);
    expect(isQuarterHourTime("09:45")).toBe(true);
    expect(isQuarterHourTime("09:10")).toBe(false);
    expect(isQuarterHourTime("09:15:30")).toBe(false);
  });

  it("calculates daytime, fractional, and overnight durations accurately", () => {
    expect(calculateHourlyDuration("09:00", "11:00")).toBe(2);
    expect(calculateHourlyDuration("09:00", "10:15")).toBe(1.25);
    expect(calculateHourlyDuration("14:30", "15:15")).toBe(0.75);
    expect(calculateHourlyDuration("23:00", "02:00")).toBe(3); // overnight
    expect(calculateHourlyDuration("10:00", "10:00")).toBeNull(); // zero duration rejected
  });
});

describe("Hourly Leave — Exact Start/End Blocking (start <= now < end)", () => {
  const leave: LeaveRequestLike = {
    id: "l1",
    start_date: "2026-12-01",
    end_date: "2026-12-01",
    hours: 2,
    days_count: 0,
    start_time: "14:00",
    end_time: "16:00",
    status: "approved",
  };

  it("does NOT block 1ms before start_time", () => {
    expect(isWithinHourlyLeaveWindow(leave, pkt("2026-12-01T13:59:59.999"))).toBe(false);
  });

  it("DOES block at exact start_time", () => {
    expect(isWithinHourlyLeaveWindow(leave, pkt("2026-12-01T14:00:00.000"))).toBe(true);
  });

  it("DOES block 1ms before end_time", () => {
    expect(isWithinHourlyLeaveWindow(leave, pkt("2026-12-01T15:59:59.999"))).toBe(true);
  });

  it("does NOT block at exact end_time (no inclusive BETWEEN)", () => {
    expect(isWithinHourlyLeaveWindow(leave, pkt("2026-12-01T16:00:00.000"))).toBe(false);
  });

  it("does NOT block pending or rejected leaves", () => {
    expect(isWithinHourlyLeaveWindow({ ...leave, status: "pending" }, pkt("2026-12-01T15:00:00"))).toBe(false);
    expect(isWithinHourlyLeaveWindow({ ...leave, status: "rejected" }, pkt("2026-12-01T15:00:00"))).toBe(false);
  });

  it("finds next exact boundary for auto-refreshing UI without reload", () => {
    expect(getNextLeaveBoundaryMs([leave], pkt("2026-12-01T13:00:00"))).toBe(pkt("2026-12-01T14:00:00"));
    expect(getNextLeaveBoundaryMs([leave], pkt("2026-12-01T14:00:00"))).toBe(pkt("2026-12-01T16:00:00"));
    expect(getNextLeaveBoundaryMs([leave], pkt("2026-12-01T16:00:00"))).toBeNull();
  });
});

describe("Hourly Leave — Overnight & PKT Date Boundary", () => {
  const overnightLeave: LeaveRequestLike = {
    id: "ov1",
    start_date: "2026-12-01",
    end_date: "2026-12-01",
    hours: 3,
    days_count: 0,
    start_time: "23:00",
    end_time: "02:00",
    status: "approved",
  };

  it("spans across midnight PKT into start_date + 1", () => {
    const win = getLeaveWindowMs(overnightLeave);
    expect(win).not.toBeNull();
    expect(win!.startMs).toBe(pkt("2026-12-01T23:00:00"));
    expect(win!.endMs).toBe(pkt("2026-12-02T02:00:00"));
  });

  it("blocks before and after midnight PKT, unblocks at 02:00 PKT", () => {
    expect(isWithinHourlyLeaveWindow(overnightLeave, pkt("2026-12-01T23:30:00"))).toBe(true);
    expect(isWithinHourlyLeaveWindow(overnightLeave, pkt("2026-12-02T00:00:00"))).toBe(true);
    expect(isWithinHourlyLeaveWindow(overnightLeave, pkt("2026-12-02T01:59:59"))).toBe(true);
    expect(isWithinHourlyLeaveWindow(overnightLeave, pkt("2026-12-02T02:00:00"))).toBe(false);
  });

  it("computes PKT date correctly across UTC midnight boundary", () => {
    // 2026-12-01T20:00:00Z is 2026-12-02T01:00:00+05:00 in PKT
    const utcMs = new Date("2026-12-01T20:00:00Z").getTime();
    expect(toPKTDateString(utcMs)).toBe("2026-12-02");
  });
});

describe("Hourly Leave — Overlaps, Back-to-Back & Full-Day", () => {
  const morning: LeaveRequestLike = {
    id: "m1",
    start_date: "2026-12-01",
    end_date: "2026-12-01",
    hours: 2,
    days_count: 0,
    start_time: "10:00",
    end_time: "12:00",
    status: "approved",
  };

  const fullDay: LeaveRequestLike = {
    id: "f1",
    start_date: "2026-12-02",
    end_date: "2026-12-02",
    hours: null,
    days_count: 1,
    start_time: null,
    end_time: null,
    status: "approved",
  };

  it("allows back-to-back hourly slots on the same day", () => {
    const backToBack: LeaveRequestLike = {
      start_date: "2026-12-01",
      end_date: "2026-12-01",
      hours: 2,
      days_count: 0,
      start_time: "12:00",
      end_time: "14:00",
    };
    expect(hasOverlappingLeave(backToBack, [morning])).toBe(false);
  });

  it("rejects overlapping hourly slots", () => {
    const overlapping: LeaveRequestLike = {
      start_date: "2026-12-01",
      end_date: "2026-12-01",
      hours: 2,
      days_count: 0,
      start_time: "11:30",
      end_time: "13:30",
    };
    expect(hasOverlappingLeave(overlapping, [morning])).toBe(true);
  });

  it("rejects full-day vs hourly overlap and overnight crossing into full-day", () => {
    const hourlyOnFullDay: LeaveRequestLike = {
      start_date: "2026-12-02",
      end_date: "2026-12-02",
      hours: 1,
      days_count: 0,
      start_time: "10:00",
      end_time: "11:00",
    };
    expect(hasOverlappingLeave(hourlyOnFullDay, [fullDay])).toBe(true);

    const overnightIntoFullDay: LeaveRequestLike = {
      start_date: "2026-12-01",
      end_date: "2026-12-01",
      hours: 3,
      days_count: 0,
      start_time: "23:00",
      end_time: "02:00",
    };
    expect(hasOverlappingLeave(overnightIntoFullDay, [fullDay])).toBe(true);
  });

  it("preserves full-day leave detection unchanged", () => {
    expect(isFullDayLeave(fullDay)).toBe(true);
    expect(isFullDayLeave(morning)).toBe(false);
    expect(getFullDayLeaveForDate([morning, fullDay], "2026-12-01")).toBeNull();
    expect(getFullDayLeaveForDate([morning, fullDay], "2026-12-02")?.id).toBe("f1");
  });
});

describe("Hourly Leave — Daily Regular Hours Cap (Work Hours = Shift - Break)", () => {
  it("computes 8h work hours (9h shift - 60m break) - 2h leave = 6h cap", () => {
    const leaves: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 2,
        days_count: 0,
        start_time: "14:00",
        end_time: "16:00",
        status: "approved",
      },
    ];
    const cap = getDailyRegularLogCap(leaves, "2026-12-01", "09:00", "18:00", 60);
    expect(cap).toEqual({ maxRegularHours: 6, shiftHours: 9, workHours: 8, leaveHoursInShift: 2 });
  });

  it("respects custom shifts, custom breakMinutes, and only deducts leave hours overlapping the shift", () => {
    const leaves: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 2,
        days_count: 0,
        start_time: "09:00",
        end_time: "11:00", // only 10:00-11:00 (1h) overlaps custom shift 10:00-19:30
        status: "approved",
      },
    ];
    const cap = getDailyRegularLogCap(leaves, "2026-12-01", "10:00", "19:30", 30);
    expect(cap).toEqual({ maxRegularHours: 8, shiftHours: 9.5, workHours: 9, leaveHoursInShift: 1 });
  });

  it("handles night shifts with overnight hourly leave", () => {
    const leaves: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 2,
        days_count: 0,
        start_time: "23:00",
        end_time: "01:00",
        status: "approved",
      },
    ];
    const cap = getDailyRegularLogCap(leaves, "2026-12-01", "22:00", "06:00", 60);
    expect(cap).toEqual({ maxRegularHours: 5, shiftHours: 8, workHours: 7, leaveHoursInShift: 2 });
  });
});

describe("Hourly Leave — Lateness & Log Deadline", () => {
  it("shifts lateness start to leave end with normal grace, and joins back-to-back leaves", () => {
    const backToBack: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 1,
        days_count: 0,
        start_time: "09:00",
        end_time: "10:00",
        status: "approved",
      },
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 1.5,
        days_count: 0,
        start_time: "10:00",
        end_time: "11:30",
        status: "approved",
      },
    ];

    // Effective start = 11:30, grace = 15m -> 11:45 is on time, 11:46 is 16m late
    expect(
      calculateAttendanceLatenessWithLeaves({
        clockInIso: "2026-12-01T11:45:00+05:00",
        attendanceDate: "2026-12-01",
        shiftStart: "09:00",
        shiftEnd: "18:00",
        graceMinutes: 15,
        approvedLeaves: backToBack,
        isFirstSessionOfDay: true,
      })
    ).toEqual({ isLate: false, minutesLate: 0 });

    expect(
      calculateAttendanceLatenessWithLeaves({
        clockInIso: "2026-12-01T11:46:00+05:00",
        attendanceDate: "2026-12-01",
        shiftStart: "09:00",
        shiftEnd: "18:00",
        graceMinutes: 15,
        approvedLeaves: backToBack,
        isFirstSessionOfDay: true,
      })
    ).toEqual({ isLate: true, minutesLate: 16 });
  });

  it("never marks returning after a mid-day hourly leave as late (second session)", () => {
    expect(
      calculateAttendanceLatenessWithLeaves({
        clockInIso: "2026-12-01T15:00:00+05:00",
        attendanceDate: "2026-12-01",
        shiftStart: "09:00",
        shiftEnd: "18:00",
        graceMinutes: 15,
        approvedLeaves: [],
        isFirstSessionOfDay: false,
      })
    ).toEqual({ isLate: false, minutesLate: 0 });
  });

  it("computes log deadline as later of shift end + 30m or leave end + 30m", () => {
    const midDayLeave: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 2,
        days_count: 0,
        start_time: "14:00",
        end_time: "16:00",
        status: "approved",
      },
    ];
    expect(
      getHourlyLeaveAdjustedLogDeadlineMs("2026-12-01", "09:00", "18:00", midDayLeave)
    ).toBe(pkt("2026-12-01T18:30:00"));

    const lateDayLeave: LeaveRequestLike[] = [
      {
        start_date: "2026-12-01",
        end_date: "2026-12-01",
        hours: 2,
        days_count: 0,
        start_time: "17:00",
        end_time: "19:00",
        status: "approved",
      },
    ];
    expect(
      getHourlyLeaveAdjustedLogDeadlineMs("2026-12-01", "09:00", "18:00", lateDayLeave)
    ).toBe(pkt("2026-12-01T19:30:00"));
  });
});

describe("Hourly Leave — Legacy Records Without Times", () => {
  const legacyLeave: LeaveRequestLike = {
    id: "old1",
    start_date: "2026-12-01",
    end_date: "2026-12-01",
    hours: 2,
    days_count: 0,
    start_time: null,
    end_time: null,
    status: "approved",
  };

  it("identifies legacy hourly leave and does not block, cap, or show as full-day leave", () => {
    expect(isLegacyHourlyLeave(legacyLeave)).toBe(true);
    expect(isTimedHourlyLeave(legacyLeave)).toBe(false);
    expect(isFullDayLeave(legacyLeave)).toBe(false);
    expect(isWithinHourlyLeaveWindow(legacyLeave, pkt("2026-12-01T12:00:00"))).toBe(false);
    expect(getActiveHourlyLeave([legacyLeave], pkt("2026-12-01T12:00:00"))).toBeNull();
    expect(getFullDayLeaveForDate([legacyLeave], "2026-12-01")).toBeNull();
    expect(getDailyRegularLogCap([legacyLeave], "2026-12-01", "09:00", "18:00")).toBeNull();
  });
});

describe("SQL Migration Safety & Invariants (20271130000000_hourly_leave_time_windows.sql)", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20271130000000_hourly_leave_time_windows.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("uses numeric(4,2) for hours and adds start_time/end_time", () => {
    expect(sql).toContain("ALTER COLUMN hours TYPE numeric(4,2)");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS start_time time NULL");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS end_time time NULL");
  });

  it("keeps hourly leave auto clock-out separate from forgot-to-clock-out (auto_clocked_out = false)", () => {
    expect(sql).toContain("auto_clocked_out = false");
    expect(sql).toContain("clockout_reason = 'hourly_leave'");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
  });

  it("schedules every-minute pg_cron job without relying on current_tenant_id() inside cron job", () => {
    expect(sql).toContain("'hourly-leave-auto-clockout'");
    expect(sql).toContain("'* * * * *'");
    const cronFnMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.auto_clockout_for_hourly_leaves\(\)[\s\S]*?\$\$;/
    );
    expect(cronFnMatch).not.toBeNull();
    expect(cronFnMatch![0]).not.toContain("current_tenant_id()");
    expect(cronFnMatch![0]).toContain("a.tenant_id = lr.tenant_id");
    expect(cronFnMatch![0]).toContain("a.user_id = lr.user_id");
  });

  it("uses strict half-open window (start <= now < end) and flags late-approved overlaps without altering attendance", () => {
    expect(sql).toContain("w.win_start <= v_now AND v_now < w.win_end");
    expect(sql).toContain("IF v_approved_at >= v_win_end THEN");
    expect(sql).toContain("leave_overlap_flagged = true");
    expect(sql).toContain("GREATEST(v_win_start, v_att.clock_in)");
  });

  it("uses Asia/Karachi server time instead of UTC CURRENT_DATE in get_dashboard_team_today", () => {
    const rpcMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.get_dashboard_team_today[\s\S]*?\$\$;/
    );
    expect(rpcMatch).not.toBeNull();
    expect(rpcMatch![0]).toContain("(now() AT TIME ZONE 'Asia/Karachi')::date");
    expect(rpcMatch![0]).not.toContain("CURRENT_DATE");
  });
});

describe("Tenant holiday & night-shift lateness handling", () => {
  it("marks day shift and night shift starting on a tenant holiday as not late", () => {
    const dayShiftOnHoliday = calculateAttendanceLatenessWithLeaves({
      clockInIso: "2026-08-14T09:45:00+05:00",
      attendanceDate: "2026-08-14",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      graceMinutes: 15,
      workingDays: 5,
      isFirstSessionOfDay: true,
      isHoliday: true,
    });
    expect(dayShiftOnHoliday).toEqual({ isLate: false, minutesLate: 0 });

    const nightShiftOnHoliday = calculateAttendanceLatenessWithLeaves({
      clockInIso: "2026-08-15T00:30:00+05:00",
      attendanceDate: "2026-08-14",
      shiftStart: "22:00",
      shiftEnd: "06:00",
      graceMinutes: 15,
      workingDays: 5,
      isFirstSessionOfDay: true,
      isHoliday: true,
    });
    expect(nightShiftOnHoliday).toEqual({ isLate: false, minutesLate: 0 });
  });
});

describe("Tenant working-day length & hourly leave conversion", () => {
  it("computes gross tenant working-day minutes/hours without deducting breaks (day, fractional, overnight)", () => {
    expect(getTenantWorkingDayMinutes("09:00", "18:00")).toBe(540);
    expect(getTenantWorkingDayHours("09:00", "18:00")).toBe(9);
    expect(getTenantWorkingDayMinutes("09:30", "18:00")).toBe(510);
    expect(getTenantWorkingDayHours("09:30", "18:00")).toBe(8.5);
    expect(getTenantWorkingDayMinutes("22:00", "06:00")).toBe(480);
    expect(getTenantWorkingDayHours("22:00", "06:00")).toBe(8);
  });

  it("converts accumulated hourly leave hours using exact tenant working-day minutes", () => {
    // 9h tenant (540m): 8h is still 0 days (8h remainder); 9h is 1 day (0h remainder); 10.5h is 1 day + 1.5h
    expect(convertHourlyLeaveToDays(8, 540)).toEqual({ days: 0, remainderHours: 8 });
    expect(convertHourlyLeaveToDays(9, 540)).toEqual({ days: 1, remainderHours: 0 });
    expect(convertHourlyLeaveToDays(10.5, 540)).toEqual({ days: 1, remainderHours: 1.5 });
    // 8.5h tenant (510m): 8.5h is exactly 1 day (no float precision drift)
    expect(convertHourlyLeaveToDays(8.5, 510)).toEqual({ days: 1, remainderHours: 0 });
  });
});
