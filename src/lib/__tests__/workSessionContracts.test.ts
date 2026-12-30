import { describe, it, expect } from "vitest";
import {
  computeClampedElapsedSeconds,
  createOperationKey,
  formatExactSecondsClock,
  formatExactSecondsHuman,
  getErrorGuidance,
} from "../api/sessionContracts";
import { ApiError } from "../api/client";

describe("v1.4 WorkSession Contracts & Pure Utilities", () => {
  it("generates unique idempotency keys prefixed by command", () => {
    const k1 = createOperationKey("clock_in");
    const k2 = createOperationKey("clock_in");
    expect(k1.startsWith("clock_in:")).toBe(true);
    expect(k2.startsWith("clock_in:")).toBe(true);
    expect(k1).not.toBe(k2);
  });

  it("clamps live elapsed seconds strictly at cutoffIso (never overflows confirmed_end_at)", () => {
    const startIso = "2026-12-30T05:15:00Z"; // 10:15 PKT
    const cutoffIso = "2026-12-30T14:15:00Z"; // 19:15 PKT (9h = 32,400s)
    const afterCutoffMs = Date.parse("2026-12-30T18:00:00Z"); // 3h45m past cutoff

    expect(
      computeClampedElapsedSeconds({
        startIso,
        serverNowMs: afterCutoffMs,
        cutoffIso,
      })
    ).toBe(32400);

    // Before cutoff returns exact elapsed seconds
    expect(
      computeClampedElapsedSeconds({
        startIso,
        serverNowMs: Date.parse("2026-12-30T06:15:30Z"),
        cutoffIso,
      })
    ).toBe(3630);
  });

  it("formats exact integer seconds without imposing a 1-minute floor", () => {
    expect(formatExactSecondsClock(0)).toBe("00:00:00");
    expect(formatExactSecondsClock(45)).toBe("00:00:45");
    expect(formatExactSecondsClock(3665)).toBe("01:01:05");

    expect(formatExactSecondsHuman(0)).toBe("0s");
    expect(formatExactSecondsHuman(15)).toBe("15s");
    expect(formatExactSecondsHuman(90)).toBe("1m 30s");
    expect(formatExactSecondsHuman(5400)).toBe("1h 30m");
  });

  it("maps Section 12.7 machine error codes to actionable UI guidance", () => {
    expect(getErrorGuidance("PENDING_LOG").actionType).toBe("recover_pending");
    expect(getErrorGuidance("NO_ACTIVE_ATTENDANCE").actionType).toBe("clock_in");
    expect(getErrorGuidance("TIMER_ALREADY_RUNNING").actionType).toBe("switch_task");
    expect(getErrorGuidance("ON_BREAK").actionType).toBe("end_break");
    expect(getErrorGuidance("LOG_DEADLINE_EXPIRED").actionType).toBe("open_exceptions");
    expect(getErrorGuidance("IDEMPOTENCY_CONFLICT").actionType).toBe("refresh");
    expect(getErrorGuidance("EXTENSION_LIMIT", "Custom cap msg").message).toBe("Custom cap msg");
  });

  it("preserves structured error details on ApiError", () => {
    const err = new ApiError("Confirm needed", 409, "CONFIRM_REQUIRED", { pending_count: 2 });
    expect(err.status).toBe(409);
    expect(err.code).toBe("CONFIRM_REQUIRED");
    expect(err.details).toEqual({ pending_count: 2 });
  });
});
