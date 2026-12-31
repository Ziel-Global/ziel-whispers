import { describe, expect, it } from "vitest";
import { fromZonedInput, toZonedInput } from "@/components/exceptions/exceptionUtils";

describe("request times in the session's time zone", () => {
  it.each([
    ["Asia/Karachi", "2026-11-02T09:00:07.000Z", "2026-11-02T14:00:07"],
    ["America/New_York", "2026-07-01T03:30:00.000Z", "2026-06-30T23:30:00"],
    // The hours around New York's clock changes (8 March and 1 November 2026)
    ["America/New_York", "2026-03-08T06:59:00.000Z", "2026-03-08T01:59:00"],
    ["America/New_York", "2026-03-08T07:00:00.000Z", "2026-03-08T03:00:00"],
    ["America/New_York", "2026-11-01T07:00:00.000Z", "2026-11-01T02:00:00"],
    ["Europe/London", "2026-03-29T01:00:00.000Z", "2026-03-29T02:00:00"],
  ])("%s %s", (zone, iso, wall) => {
    expect(toZonedInput(iso, zone)).toBe(wall);
    expect(fromZonedInput(wall, zone)).toBe(iso);
  });

  it("accepts a value without seconds, and an empty time", () => {
    expect(fromZonedInput("2026-11-02T14:00", "Asia/Karachi")).toBe("2026-11-02T09:00:00.000Z");
    expect(toZonedInput(null, "Asia/Karachi")).toBe("");
  });
});
