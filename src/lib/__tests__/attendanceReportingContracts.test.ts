import { describe, expect, it } from "vitest";
import {
  formatCompactDuration,
  formatDateTimeInZone12h,
  formatSessionEndReason,
  formatTimeInZone12h,
  resolveDeclaredLocalTimeToUtcIso,
} from "@/components/employee/attendance/attendanceFormatting";

describe("Attendance formatting & reporting contracts", () => {
  it("formats 12-hour AM/PM times accurately in explicit IANA time zones", () => {
    // 2026-12-30T10:15:00Z -> 11:15 AM in Africa/Bangui (UTC+1), 3:15 PM in Asia/Karachi (UTC+5)
    const utc = "2026-12-30T10:15:00Z";
    expect(formatTimeInZone12h(utc, "Africa/Bangui")).toBe("11:15 AM");
    expect(formatTimeInZone12h(utc, "Asia/Karachi")).toBe("3:15 PM");
    expect(formatDateTimeInZone12h(utc, "Africa/Bangui")).toContain("11:15 AM");
  });

  it("resolves declared local end time cleanly for same-day and overnight sessions", () => {
    // Base instant: 2026-12-30T10:00:00Z = 15:00 in Asia/Karachi (UTC+5)
    const baseMs = Date.parse("2026-12-30T10:00:00Z");

    // Same day 18:30 PKT -> 13:30 UTC
    const sameDayIso = resolveDeclaredLocalTimeToUtcIso("18:30", baseMs, "Asia/Karachi");
    expect(sameDayIso).toBe("2026-12-30T13:30:00.000Z");

    // Overnight 02:00 PKT next day -> 21:00 UTC same UTC date
    const overnightIso = resolveDeclaredLocalTimeToUtcIso("02:00", baseMs, "Asia/Karachi");
    expect(overnightIso).toBe("2026-12-30T21:00:00.000Z");
  });

  it("formats exact-second compact durations cleanly without rounding distortion", () => {
    expect(formatCompactDuration(0)).toBe("0s");
    expect(formatCompactDuration(24)).toBe("24s");
    expect(formatCompactDuration(90)).toBe("1m");
    expect(formatCompactDuration(3600)).toBe("1h");
    expect(formatCompactDuration(5400)).toBe("1h 30m");
  });

  it("maps every canonical attendance closure reason and lifecycle state naturally", () => {
    expect(formatSessionEndReason(null, "ACTIVE")).toEqual({ label: "Active", tone: "positive" });
    expect(formatSessionEndReason(null, "CLOSING")).toEqual({ label: "Wrap-up window", tone: "pending" });
    expect(formatSessionEndReason("EXPLICIT_CLOCK_OUT", "CLOSED")).toEqual({ label: "Clocked out", tone: "neutral" });
    expect(formatSessionEndReason("AUTO_CUTOFF", "CLOSED")).toEqual({ label: "Auto-closed at cutoff", tone: "pending" });
    expect(formatSessionEndReason("EXCEPTION_CLOSURE", "CLOSED")).toEqual({ label: "Closed with missed log", tone: "negative" });
    expect(formatSessionEndReason("ADMIN_TERMINATION", "CLOSED")).toEqual({ label: "Ended by admin", tone: "negative" });
  });
});
