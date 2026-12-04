import { supabase } from "@/integrations/supabase/client";

export type LeaveReviewAction = "approve" | "reject";

export interface ReviewLeaveRequestParams {
  requestId: string;
  action: LeaveReviewAction;
  adminComment?: string | null;
}

export interface ReviewLeaveRequestResult {
  id: string;
  status: "approved" | "rejected";
  user_id: string;
  used_days_after: number | null;
  entitlement: number | null;
  balance_exhausted: boolean;
}

/**
 * Shared leave approval/rejection function used by both LeaveAdmin and Dashboard.
 * Calls the atomic `review_leave_request` DB RPC (which enforces tenant_id, admin/HR role,
 * balance including hourly leave 8h = 1 day, required rejection comment, audit_logs, and
 * in-app notifications) and dispatches the email notification edge function.
 */
export async function reviewLeaveRequest({
  requestId,
  action,
  adminComment,
}: ReviewLeaveRequestParams): Promise<ReviewLeaveRequestResult> {
  const trimmedComment = (adminComment || "").trim();
  if (action === "reject" && !trimmedComment) {
    throw new Error("Rejection reason is required");
  }

  const { data, error } = await (supabase.rpc as any)("review_leave_request", {
    p_request_id: requestId,
    p_action: action,
    p_admin_comment: trimmedComment || null,
  });

  if (error) {
    throw new Error(error.message || `Failed to ${action} leave request`);
  }

  const newStatus: "approved" | "rejected" = action === "approve" ? "approved" : "rejected";

  // Non-blocking email notification
  supabase.functions
    .invoke("send-request-notification", {
      body: {
        type: "leave",
        action: newStatus,
        request_id: requestId,
        admin_comment: trimmedComment || undefined,
        app_url: typeof window !== "undefined" ? window.location.origin : undefined,
      },
    })
    .catch(() => {});

  return data as ReviewLeaveRequestResult;
}

/**
 * Shared leave cancel/delete function used by MyLeave and LeaveAdmin.
 * Calls `delete_leave_request` DB RPC (enforces tenant_id, role/ownership, and writes audit_logs).
 */
export async function deleteLeaveRequest(requestId: string): Promise<{ deleted: boolean; id: string; action: string }> {
  const { data, error } = await (supabase.rpc as any)("delete_leave_request", {
    p_request_id: requestId,
  });

  if (error) {
    throw new Error(error.message || "Failed to delete leave request");
  }

  return data as { deleted: boolean; id: string; action: string };
}
