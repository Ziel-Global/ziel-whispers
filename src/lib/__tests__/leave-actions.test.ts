import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

const mockRpc = vi.fn();
const mockInvoke = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
  },
}));

import { reviewLeaveRequest, deleteLeaveRequest } from "@/lib/leaveActions";

describe("Shared leaveActions (used by LeaveAdmin & Dashboard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ data: null, error: null });
  });

  it("blocks rejection when comment is empty or whitespace without calling DB", async () => {
    await expect(
      reviewLeaveRequest({ requestId: "req-1", action: "reject", adminComment: "   " })
    ).rejects.toThrow("Rejection reason is required");
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("approves via review_leave_request RPC and triggers email notification", async () => {
    mockRpc.mockResolvedValue({
      data: { id: "req-1", status: "approved", user_id: "u-1", used_days_after: 2, entitlement: 12, balance_exhausted: false },
      error: null,
    });

    const res = await reviewLeaveRequest({ requestId: "req-1", action: "approve", adminComment: "OK" });

    expect(mockRpc).toHaveBeenCalledWith("review_leave_request", {
      p_request_id: "req-1",
      p_action: "approve",
      p_admin_comment: "OK",
    });
    expect(mockInvoke).toHaveBeenCalledWith("send-request-notification", {
      body: expect.objectContaining({
        type: "leave",
        action: "approved",
        request_id: "req-1",
        admin_comment: "OK",
      }),
    });
    expect(res.status).toBe("approved");
  });

  it("propagates DB balance/tenant error and does not send email", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: "Cannot approve — employee has 0 leave days remaining" },
    });

    await expect(
      reviewLeaveRequest({ requestId: "req-2", action: "approve" })
    ).rejects.toThrow("0 leave days remaining");
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("cancels/deletes via delete_leave_request RPC", async () => {
    mockRpc.mockResolvedValue({
      data: { deleted: true, id: "req-3", action: "leave.deleted" },
      error: null,
    });

    const res = await deleteLeaveRequest("req-3");
    expect(mockRpc).toHaveBeenCalledWith("delete_leave_request", { p_request_id: "req-3" });
    expect(res.deleted).toBe(true);
  });

  it("wires both LeaveAdmin and Dashboard to the same shared reviewLeaveRequest and removes legacy leave_balances writes", () => {
    const leaveAdminSrc = fs.readFileSync(path.resolve("src/hooks/useLeaveAdminData.ts"), "utf8");
    const dashboardSrc = fs.readFileSync(path.resolve("src/pages/Dashboard.tsx"), "utf8");

    expect(leaveAdminSrc).toContain("reviewLeaveRequest");
    expect(leaveAdminSrc).toContain("deleteLeaveRequest");
    expect(leaveAdminSrc).not.toContain('from("leave_balances")');

    expect(dashboardSrc).toContain("reviewLeaveRequest");
    expect(dashboardSrc).not.toContain('.from("leave_requests").update(');
  });
});
