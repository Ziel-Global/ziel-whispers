import { apiGet, apiPatch, apiPost } from "./client";
import type { ReconciliationReviewState } from "./sessionContracts";

export type CaseType =
  | "MISSED_LOG_AUTO_CUTOFF"
  | "MISSED_LOG_CLOCK_OUT"
  | "FORGOTTEN_START"
  | "ATTENDANCE_DISCREPANCY"
  | "SUBMITTED_LOG_CORRECTION"
  | "OFFBOARDING_PENDING";

export type CaseDecision = "CONFIRM" | "REDUCE" | "REJECT" | "ESCALATE";

export interface ReconciliationCase {
  id: string;
  user_id: string;
  assigned_reviewer_id: string | null;
  exception_type: CaseType;
  original_work_date: string;
  captured_seconds: number;
  accepted_seconds: number | null;
  review_state: ReconciliationReviewState;
  decision: CaseDecision | null;
  decision_reason: string | null;
  decision_evidence: string | null;
  decided_at: string | null;
  employee_explanation: string | null;
  employee_evidence: string | null;
  attendance_id: string | null;
  obligation_id?: string | null;
  project_id: string | null;
  task_id: string | null;
  created_at: string;
  version: number;
  employee: { id: string; full_name: string; avatar_url: string | null; department: string | null } | null;
  reviewer: { id: string; full_name: string } | null;
  decider: { full_name: string } | null;
  tasks: { title: string } | null;
  projects: { name: string; translations?: any } | null;
}

export interface CaseDetail {
  case: ReconciliationCase;
  timer: {
    started_at: string;
    effective_end_at: string | null;
    ended_at: string | null;
    accumulated_seconds: number;
    closure_reason: string | null;
  } | null;
  attendance: { id: string; date: string; clock_in: string | null; clock_out: string | null; status: string; version: number; iana_timezone: string } | null;
  log: { id: string; hours: number; exact_seconds: number | null; category: string; description: string; status: string } | null;
  /** Totals for the work date, sent to the reviewer only. current_seconds is the log being corrected. */
  day: { attendance_seconds: number; credited_seconds: number; current_seconds: number } | null;
}

export interface PendingMonitor {
  pending: Array<{
    id: string;
    original_work_date: string;
    captured_seconds: number;
    deadline_at: string | null;
    created_at: string;
    employee: { full_name: string; avatar_url: string | null } | null;
    tasks: { title: string } | null;
    projects: { name: string } | null;
  }>;
  sessions: Array<{
    id: string;
    user_id: string;
    status: "ACTIVE" | "CLOSING";
    clock_in: string;
    confirmed_end_at: string | null;
    employee: { full_name: string; avatar_url: string | null } | null;
  }>;
}

const BASE = "/api-reconciliation";

export const reconciliationApi = {
  listCases: (scope: "mine" | "assigned" | "all", state: "open" | "resolved") =>
    apiGet<{ cases: ReconciliationCase[] }>(`${BASE}/cases`, { scope, state }),

  getCase: (id: string) => apiGet<CaseDetail>(`${BASE}/cases/${id}`),

  requestCorrection: (
    payload: {
      type: CaseType;
      work_date?: string;
      explanation: string;
      evidence?: string;
      task_id?: string;
      log_id?: string;
      seconds?: number;
    },
    key?: string
  ) => apiPost<{ case: ReconciliationCase }>(`${BASE}/cases`, payload, { idempotencyKey: key }),

  explain: (id: string, payload: { explanation: string; evidence?: string; version: number }) =>
    apiPost<{ case: ReconciliationCase }>(`${BASE}/cases/${id}/explanation`, payload),

  decide: (
    id: string,
    payload: {
      decision: CaseDecision;
      version: number;
      reason?: string;
      evidence?: string;
      accepted_seconds?: number;
      /** The part of a recorded timer to accept */
      accepted_start?: string;
      accepted_end?: string;
      category?: string;
      summary?: string;
    },
    key?: string
  ) => apiPost<{ case: ReconciliationCase }>(`${BASE}/cases/${id}/decision`, payload, { idempotencyKey: key }),

  getPending: () => apiGet<PendingMonitor>(`${BASE}/pending`),

  endSession: (attendanceId: string, reason: string) =>
    apiPost<{ status: string }>(`${BASE}/attendance/${attendanceId}/terminate`, { reason }),

  correctAttendance: (
    attendanceId: string,
    payload: { clock_in: string; clock_out: string; reason: string; version: number }
  ) => apiPatch<unknown>(`${BASE}/attendance/${attendanceId}`, payload),
};
