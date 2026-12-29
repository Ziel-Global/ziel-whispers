import { describe, it, expect } from "vitest";
import {
  isTaskTimerEligibleRole,
  isPendingLogSession,
  isResumablePausedSession,
  roundSecondsToLogHours,
  secondsToHoursAndMinutes,
  decimalHoursToHoursAndMinutes,
  hoursAndMinutesToDecimal,
  parseDurationToDecimalHours,
  computeElapsedSeconds,
  computeCumulativeTimerDisplay,
  formatTimerDuration,
} from "../taskTimer";
import { formatHours } from "../formatters";

describe("taskTimer & duration utilities", () => {
  describe("isTaskTimerEligibleRole", () => {
    it("allows employee, project_manager, and hr_manager", () => {
      expect(isTaskTimerEligibleRole("employee")).toBe(true);
      expect(isTaskTimerEligibleRole("project_manager")).toBe(true);
      expect(isTaskTimerEligibleRole("hr_manager")).toBe(true);
    });

    it("excludes admin, client, client member, and SSA roles", () => {
      expect(isTaskTimerEligibleRole("admin")).toBe(false);
      expect(isTaskTimerEligibleRole("client")).toBe(false);
      expect(isTaskTimerEligibleRole("client member")).toBe(false);
      expect(isTaskTimerEligibleRole("Master_SSA")).toBe(false);
      expect(isTaskTimerEligibleRole("Provisioning_SSA")).toBe(false);
      expect(isTaskTimerEligibleRole("Support_SSA")).toBe(false);
      expect(isTaskTimerEligibleRole(null)).toBe(false);
      expect(isTaskTimerEligibleRole(undefined)).toBe(false);
    });
  });

  describe("exact minute conversion (1m floor, 24h cap)", () => {
    it("enforces 1-minute minimum floor for very short durations", () => {
      expect(secondsToHoursAndMinutes(0)).toEqual({ hours: 0, minutes: 1, totalMinutes: 1 });
      expect(secondsToHoursAndMinutes(15)).toEqual({ hours: 0, minutes: 1, totalMinutes: 1 });
      expect(roundSecondsToLogHours(15)).toBe(0.0167);
    });

    it("converts exact hours and minutes accurately (e.g. 1h 20m)", () => {
      expect(secondsToHoursAndMinutes(80 * 60)).toEqual({ hours: 1, minutes: 20, totalMinutes: 80 });
      expect(roundSecondsToLogHours(80 * 60)).toBe(1.3333);
      expect(hoursAndMinutesToDecimal(1, 20)).toBe(1.3333);
      expect(decimalHoursToHoursAndMinutes(1.3333)).toEqual({ hours: 1, minutes: 20 });
    });

    it("caps at 24h maximum", () => {
      expect(secondsToHoursAndMinutes(30 * 3600)).toEqual({ hours: 24, minutes: 0, totalMinutes: 1440 });
      expect(roundSecondsToLogHours(30 * 3600)).toBe(24);
      expect(hoursAndMinutesToDecimal(24, 30)).toBe(24);
    });

    it("parses flexible CSV duration strings (1h 20m, 8h, 45m, 1:20, and legacy decimals)", () => {
      expect(parseDurationToDecimalHours("1h 20m")).toBe(1.3333);
      expect(parseDurationToDecimalHours("1hr 20min")).toBe(1.3333);
      expect(parseDurationToDecimalHours("8h")).toBe(8);
      expect(parseDurationToDecimalHours("45m")).toBe(0.75);
      expect(parseDurationToDecimalHours("1:20")).toBe(1.3333);
      expect(parseDurationToDecimalHours("1.5")).toBe(1.5);
      expect(parseDurationToDecimalHours("invalid")).toBeNull();
      expect(parseDurationToDecimalHours("")).toBeNull();
    });
  });

  describe("formatHours (platform-wide 1h 20m display)", () => {
    it("formats hours and minutes cleanly in English", () => {
      expect(formatHours(0, 1, "en")).toBe("0h");
      expect(formatHours(8, 1, "en")).toBe("8h");
      expect(formatHours(1.3333, 1, "en")).toBe("1h 20m");
      expect(formatHours(0.0167, 1, "en")).toBe("1m");
      expect(formatHours(0.5, 1, "en")).toBe("30m");
      expect(formatHours(1.9999, 1, "en")).toBe("2h");
    });

    it("formats hours and minutes cleanly in Arabic and French", () => {
      expect(formatHours(1.3333, 1, "ar")).toBe("١ س ٢٠ د");
      expect(formatHours(8, 1, "ar")).toBe("٨ س");
      expect(formatHours(1.3333, 1, "fr")).toBe("1 h 20 min");
      expect(formatHours(8, 1, "fr")).toBe("8 h");
    });
  });

  describe("computeElapsedSeconds", () => {
    it("returns accumulated_seconds for paused or completed sessions", () => {
      expect(
        computeElapsedSeconds(
          {
            status: "paused",
            accumulated_seconds: 1200,
            last_resumed_at: null,
            started_at: "2026-12-22T05:00:00Z",
          },
          Date.parse("2026-12-22T06:00:00Z")
        )
      ).toBe(1200);
    });

    it("adds live elapsed delta for running sessions", () => {
      expect(
        computeElapsedSeconds(
          {
            status: "running",
            accumulated_seconds: 300,
            last_resumed_at: "2026-12-22T05:00:00Z",
            started_at: "2026-12-22T04:00:00Z",
          },
          Date.parse("2026-12-22T05:01:30Z")
        )
      ).toBe(390);
    });
  });

  describe("formatTimerDuration", () => {
    it("formats HH:MM:SS in English", () => {
      expect(formatTimerDuration(0)).toBe("00:00:00");
      expect(formatTimerDuration(65)).toBe("00:01:05");
      expect(formatTimerDuration(3661)).toBe("01:01:01");
    });
  });

  describe("Task Based Logs session state helpers", () => {
    it("identifies pending unlogged sessions (paused or completed)", () => {
      expect(isPendingLogSession({ status: "paused" })).toBe(true);
      expect(isPendingLogSession({ status: "completed" })).toBe(true);
      expect(isPendingLogSession({ status: "running" })).toBe(false);
      expect(isPendingLogSession({ status: "logged" })).toBe(false);
      expect(isPendingLogSession(null)).toBe(false);
      expect(isPendingLogSession(undefined)).toBe(false);
    });

    it("identifies resumable paused-and-logged sessions accurately", () => {
      expect(isResumablePausedSession({ status: "logged", is_resumable: true })).toBe(true);
      expect(isResumablePausedSession({ status: "logged", is_resumable: false })).toBe(false);
      expect(isResumablePausedSession({ status: "paused", is_resumable: true })).toBe(false);
      expect(isResumablePausedSession({ status: "running", is_resumable: false })).toBe(false);
      expect(isResumablePausedSession(null)).toBe(false);
    });
  });

  describe("computeCumulativeTimerDisplay (Option A seamless resume)", () => {
    it("continues smoothly from previously logged seconds when resumed without double-counting", () => {
      // 1. Paused & logged (30m = 1800s): priorLoggedSeconds already includes this logged session
      expect(
        computeCumulativeTimerDisplay({
          session: {
            status: "logged",
            is_resumable: true,
            accumulated_seconds: 1800,
            last_resumed_at: null,
            started_at: "2026-12-22T05:00:00Z",
          },
          priorLoggedSeconds: 1800,
          serverNowMs: Date.parse("2026-12-22T06:00:00Z"),
        })
      ).toEqual({ priorSeconds: 1800, segmentSeconds: 0, totalSeconds: 1800 });

      // 2. Resumed running segment (new row at 0s, running for 45s) -> displays 30m 45s total, 45s current session
      expect(
        computeCumulativeTimerDisplay({
          session: {
            status: "running",
            is_resumable: false,
            accumulated_seconds: 0,
            last_resumed_at: "2026-12-22T06:00:00Z",
            started_at: "2026-12-22T06:00:00Z",
          },
          priorLoggedSeconds: 1800,
          serverNowMs: Date.parse("2026-12-22T06:00:45Z"),
        })
      ).toEqual({ priorSeconds: 1800, segmentSeconds: 45, totalSeconds: 1845 });

      // 3. Paused or finished 2nd segment (600s) -> displays 40m total, 10m current segment to log
      expect(
        computeCumulativeTimerDisplay({
          session: {
            status: "completed",
            is_resumable: false,
            accumulated_seconds: 600,
            last_resumed_at: null,
            started_at: "2026-12-22T06:00:00Z",
          },
          priorLoggedSeconds: 1800,
          serverNowMs: Date.parse("2026-12-22T06:15:00Z"),
        })
      ).toEqual({ priorSeconds: 1800, segmentSeconds: 600, totalSeconds: 2400 });

      // 4. Idle task with prior logged time -> displays prior total, 0 segment
      expect(
        computeCumulativeTimerDisplay({
          session: null,
          priorLoggedSeconds: 900,
          serverNowMs: Date.parse("2026-12-22T06:15:00Z"),
        })
      ).toEqual({ priorSeconds: 900, segmentSeconds: 0, totalSeconds: 900 });
    });
  });
});
