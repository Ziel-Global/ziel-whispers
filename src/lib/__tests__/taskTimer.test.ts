import { describe, it, expect } from "vitest";
import {
  isTaskTimerEligibleRole,
  roundSecondsToLogHours,
  computeElapsedSeconds,
  formatTimerDuration,
} from "../taskTimer";

describe("taskTimer utilities", () => {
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

  describe("roundSecondsToLogHours", () => {
    it("enforces 0.25h minimum floor for short durations", () => {
      expect(roundSecondsToLogHours(0)).toBe(0.25);
      expect(roundSecondsToLogHours(1)).toBe(0.25);
      expect(roundSecondsToLogHours(12 * 60)).toBe(0.25);
      expect(roundSecondsToLogHours(22 * 60 + 29)).toBe(0.25);
    });

    it("rounds to nearest 0.25h increment", () => {
      expect(roundSecondsToLogHours(22 * 60 + 30)).toBe(0.5);
      expect(roundSecondsToLogHours(37 * 60 + 29)).toBe(0.5);
      expect(roundSecondsToLogHours(37 * 60 + 30)).toBe(0.75);
      expect(roundSecondsToLogHours(52 * 60 + 29)).toBe(0.75);
      expect(roundSecondsToLogHours(52 * 60 + 30)).toBe(1.0);
      expect(roundSecondsToLogHours(90 * 60)).toBe(1.5);
    });

    it("caps at 24h maximum", () => {
      expect(roundSecondsToLogHours(30 * 3600)).toBe(24);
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
});
