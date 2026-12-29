import { leavesApi } from "@/lib/api/leaves";

export type LeaveReviewAction = "approve" | "reject";

export interface ReviewLeaveRequestParams {
  requestId: string;
  action: LeaveReviewAction;
  adminComment?: string | null;
  translations?: any;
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
 * Routes through `api-leaves`, which invokes `review_leave_request` DB RPC
 * and dispatches email notifications server-side.
 */
export async function reviewLeaveRequest({
  requestId,
  action,
  adminComment,
  translations,
}: ReviewLeaveRequestParams): Promise<ReviewLeaveRequestResult> {
  const trimmedComment = (adminComment || "").trim();
  if (action === "reject" && !trimmedComment) {
    throw new Error("Rejection reason is required");
  }

  const res = await leavesApi.reviewLeaveRequest(requestId, {
    action,
    admin_comment: trimmedComment || null,
    ...(translations !== undefined ? { translations } : {}),
    app_url: typeof window !== "undefined" ? window.location.origin : undefined,
  });

  return res.result as ReviewLeaveRequestResult;
}

/**
 * Shared leave cancel/delete function used by MyLeave and LeaveAdmin.
 * Routes through `api-leaves`, which calls `delete_leave_request` DB RPC.
 */
export async function deleteLeaveRequest(
  requestId: string
): Promise<{ deleted: boolean; id: string; action: string }> {
  const res = await leavesApi.deleteLeaveRequest(requestId);
  return res.result;
}
