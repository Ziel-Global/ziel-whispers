import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import { reviewLeaveRequest, deleteLeaveRequest } from "@/lib/leaveActions";
import { setStoredTokens, clearStoredTokens } from "@/lib/api/client";

describe("Shared leaveActions (used by LeaveAdmin & Dashboard)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearStoredTokens();
    setStoredTokens({
      access_token: "test-jwt",
      refresh_token: "test-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
  });

  it("blocks rejection when comment is empty or whitespace without calling API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      reviewLeaveRequest({ requestId: "req-1", action: "reject", adminComment: "   " })
    ).rejects.toThrow("Rejection reason is required");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("approves via api-leaves review endpoint and returns review result", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            result: {
              id: "req-1",
              status: "approved",
              user_id: "u-1",
              used_days_after: 2,
              entitlement: 12,
              balance_exhausted: false,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await reviewLeaveRequest({ requestId: "req-1", action: "approve", adminComment: "OK" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/api-leaves/requests/req-1/review");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      action: "approve",
      admin_comment: "OK",
    });
    expect(res.status).toBe("approved");
  });

  it("propagates API balance/tenant error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: false,
          error: {
            code: "BUSINESS_RULE_VIOLATION",
            message: "Cannot approve — employee has 0 leave days remaining",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      reviewLeaveRequest({ requestId: "req-2", action: "approve" })
    ).rejects.toThrow("0 leave days remaining");
  });

  it("cancels/deletes via api-leaves DELETE endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            result: { deleted: true, id: "req-3", action: "leave.deleted" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await deleteLeaveRequest("req-3");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/api-leaves/requests/req-3");
    expect(init.method).toBe("DELETE");
    expect(res.deleted).toBe(true);
  });

  it("wires LeaveAdmin to the shared reviewLeaveRequest, keeps Dashboard from reviewing leave itself and removes legacy leave_balances writes", () => {
    const leaveAdminSrc = fs.readFileSync(path.resolve("src/hooks/useLeaveAdminData.ts"), "utf8");
    const dashboardSrc = fs.readFileSync(path.resolve("src/pages/Dashboard.tsx"), "utf8");

    expect(leaveAdminSrc).toContain("reviewLeaveRequest");
    expect(leaveAdminSrc).toContain("deleteLeaveRequest");
    expect(leaveAdminSrc).not.toContain('from("leave_balances")');

    expect(dashboardSrc).not.toContain('.from("leave_requests").update(');
  });
});
