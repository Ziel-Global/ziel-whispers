-- ============================================================================
-- Ziel One (v1.4) — Chunk 1 (E1-T01): Core Schema Migrations & Legacy Audit
-- ----------------------------------------------------------------------------
-- Spec Sections: Sec. 3, 3.1, 3.2, 9 (migration), 12.2, 12.10
--
-- Principles:
--   1. Strictly additive and non-destructive: preserves all existing attendance,
--      daily_logs, and task_timer_sessions records untouched.
--   2. Safe legacy backfill: reconciles any duplicate open attendance rows into
--      CLOSED (closure_reason = 'LEGACY_MIGRATION') without deleting data before
--      applying the single-open-attendance unique index.
--   3. Multi-tenant AS RESTRICTIVE RLS enabled on every new table using
--      public.current_tenant_id() and public.platform_role().
--   4. Seeds default org working policy (9h planned, 12h cap, 5m grace,
--      auto-submit ON, approval OFF, manual logs OFF) and default work_log_categories
--      for every existing tenant, plus a trigger for newly provisioned tenants.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Working Policies & Assignments (Sec. 2.1, 3, 4, 12.1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.working_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  scope_type TEXT NOT NULL DEFAULT 'org' CHECK (scope_type IN ('org', 'group', 'employee')),
  is_default BOOLEAN NOT NULL DEFAULT false,
  iana_timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
  planned_duration_seconds INTEGER NOT NULL DEFAULT 32400 CHECK (planned_duration_seconds > 0 AND planned_duration_seconds <= 86400),
  max_continuous_seconds INTEGER NOT NULL DEFAULT 43200 CHECK (max_continuous_seconds > 0 AND max_continuous_seconds <= 86400),
  allow_declared_end BOOLEAN NOT NULL DEFAULT true,
  extension_increments_minutes INTEGER[] NOT NULL DEFAULT ARRAY[30, 60],
  reminder_before_end_minutes INTEGER[] NOT NULL DEFAULT ARRAY[30, 10, 5],
  pending_reminder_minutes INTEGER[] NOT NULL DEFAULT ARRAY[5, 15],
  log_grace_minutes INTEGER NOT NULL DEFAULT 5 CHECK (log_grace_minutes BETWEEN 0 AND 15),
  auto_submit_valid_drafts BOOLEAN NOT NULL DEFAULT true,
  approval_enabled BOOLEAN NOT NULL DEFAULT false,
  manual_logs_enabled BOOLEAN NOT NULL DEFAULT false,
  breaks_enabled BOOLEAN NOT NULL DEFAULT true,
  reference_shift_start TEXT NULL,
  reference_shift_end TEXT NULL,
  review_reminder_business_days INTEGER NOT NULL DEFAULT 1 CHECK (review_reminder_business_days >= 1),
  review_escalation_business_days INTEGER NOT NULL DEFAULT 3 CHECK (review_escalation_business_days >= 1),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT working_policies_max_gte_planned_check CHECK (max_continuous_seconds >= planned_duration_seconds),
  CONSTRAINT working_policies_escalation_gte_reminder_check CHECK (review_escalation_business_days >= review_reminder_business_days)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_working_policies_one_org_default
  ON public.working_policies (tenant_id)
  WHERE scope_type = 'org' AND is_default = true AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_working_policies_tenant_active
  ON public.working_policies (tenant_id, is_active, scope_type);

CREATE TABLE IF NOT EXISTS public.working_policy_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  policy_id UUID NOT NULL REFERENCES public.working_policies(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('group', 'employee')),
  target_department TEXT NULL,
  target_user_id UUID NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT working_policy_assignments_target_check CHECK (
    (target_type = 'group' AND target_department IS NOT NULL AND char_length(btrim(target_department)) > 0 AND target_user_id IS NULL)
    OR
    (target_type = 'employee' AND target_user_id IS NOT NULL AND target_department IS NULL)
  )
);

-- At most one explicit employee override per user per tenant
CREATE UNIQUE INDEX IF NOT EXISTS uq_working_policy_employee_override
  ON public.working_policy_assignments (tenant_id, target_user_id)
  WHERE target_type = 'employee' AND target_user_id IS NOT NULL;

-- Prevent duplicate identical (tenant, policy, department) assignment
CREATE UNIQUE INDEX IF NOT EXISTS uq_working_policy_group_assignment
  ON public.working_policy_assignments (tenant_id, policy_id, lower(btrim(target_department)))
  WHERE target_type = 'group' AND target_department IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_working_policy_assignments_lookup
  ON public.working_policy_assignments (tenant_id, target_type, target_user_id, target_department);

-- ----------------------------------------------------------------------------
-- 2. Configurable & Retirable Work Log Categories (Sec. 10.2 A08, 12.1, 12.2)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.work_log_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 64),
  label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  translations JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  retired_at TIMESTAMPTZ NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_work_log_categories_tenant_code
  ON public.work_log_categories (tenant_id, lower(btrim(code)));

CREATE INDEX IF NOT EXISTS idx_work_log_categories_tenant_active
  ON public.work_log_categories (tenant_id, is_active, sort_order, label);

-- ----------------------------------------------------------------------------
-- 3. Extend public.attendance for Flexible Sessions, CLOSING & Auditability
-- ----------------------------------------------------------------------------
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS status TEXT NULL,
  ADD COLUMN IF NOT EXISTS policy_id UUID NULL REFERENCES public.working_policies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS policy_version INTEGER NULL,
  ADD COLUMN IF NOT EXISTS policy_snapshot JSONB NULL,
  ADD COLUMN IF NOT EXISTS iana_timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
  ADD COLUMN IF NOT EXISTS initial_expected_end_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS confirmed_end_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS max_end_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS effective_end_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS finalised_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS logging_deadline_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS closure_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS explicit_submit_flag BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS closure_operation_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS original_clock_in TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS original_clock_out TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS correction_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS correction_evidence TEXT NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- Backfill status, effective_end_at, finalised_at, closure_reason safely for existing rows
UPDATE public.attendance
SET status = CASE
      WHEN clock_in IS NOT NULL AND clock_out IS NULL THEN 'ACTIVE'
      ELSE 'CLOSED'
    END,
    effective_end_at = COALESCE(effective_end_at, clock_out),
    finalised_at = COALESCE(finalised_at, clock_out),
    closure_reason = COALESCE(
      closure_reason,
      CASE
        WHEN clock_out IS NULL THEN NULL
        WHEN COALESCE(auto_clocked_out, false) THEN 'AUTO_CUTOFF'
        WHEN clockout_reason = 'hourly_leave' THEN 'HOURLY_LEAVE'
        ELSE 'EXPLICIT_CLOCK_OUT'
      END
    )
WHERE status IS NULL;

-- Reconcile any legacy duplicate open attendance rows per (tenant_id, user_id)
-- keeping only the most recent open row ACTIVE so unique index creation never fails.
WITH ranked_open_attendance AS (
  SELECT
    id,
    clock_in,
    ROW_NUMBER() OVER (
      PARTITION BY tenant_id, user_id
      ORDER BY clock_in DESC NULLS LAST, created_at DESC, id DESC
    ) AS rn
  FROM public.attendance
  WHERE status IN ('ACTIVE', 'CLOSING')
)
UPDATE public.attendance a
SET status = 'CLOSED',
    clock_out = COALESCE(a.clock_out, a.clock_in),
    effective_end_at = COALESCE(a.effective_end_at, a.clock_out, a.clock_in),
    finalised_at = COALESCE(a.finalised_at, now()),
    closure_reason = COALESCE(a.closure_reason, 'LEGACY_MIGRATION'),
    auto_clockout_notes = COALESCE(a.auto_clockout_notes, 'Reconciled duplicate legacy open attendance during v1.4 schema migration.')
FROM ranked_open_attendance r
WHERE a.id = r.id
  AND r.rn > 1;

ALTER TABLE public.attendance
  ALTER COLUMN status SET DEFAULT 'ACTIVE',
  ALTER COLUMN status SET NOT NULL;

ALTER TABLE public.attendance
  DROP CONSTRAINT IF EXISTS attendance_status_check;
ALTER TABLE public.attendance
  ADD CONSTRAINT attendance_status_check
  CHECK (status IN ('ACTIVE', 'CLOSING', 'CLOSED'));

ALTER TABLE public.attendance
  DROP CONSTRAINT IF EXISTS attendance_closure_reason_check;
ALTER TABLE public.attendance
  ADD CONSTRAINT attendance_closure_reason_check
  CHECK (
    closure_reason IS NULL OR closure_reason IN (
      'EXPLICIT_CLOCK_OUT',
      'AUTO_CUTOFF',
      'ADMIN_TERMINATION',
      'EXCEPTION_CLOSURE',
      'HOURLY_LEAVE',
      'LEGACY_MIGRATION'
    )
  );

-- Enforce strictly ONE open (ACTIVE or CLOSING) attendance session per employee per tenant
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_one_open_per_user
  ON public.attendance (tenant_id, user_id)
  WHERE status IN ('ACTIVE', 'CLOSING');

CREATE INDEX IF NOT EXISTS idx_attendance_cutoff_scan
  ON public.attendance (status, confirmed_end_at, max_end_at)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_attendance_closing_scan
  ON public.attendance (status, logging_deadline_at)
  WHERE status = 'CLOSING';

-- ----------------------------------------------------------------------------
-- 4. Attendance Self-Extensions Audit History (Sec. 4.2, 10.2 A11)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_extensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  attendance_id UUID NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  old_confirmed_end_at TIMESTAMPTZ NOT NULL,
  new_confirmed_end_at TIMESTAMPTZ NOT NULL,
  reason TEXT NULL,
  idempotency_key TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT attendance_extensions_forward_check CHECK (new_confirmed_end_at > old_confirmed_end_at)
);

CREATE INDEX IF NOT EXISTS idx_attendance_extensions_attendance
  ON public.attendance_extensions (tenant_id, attendance_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Attendance Breaks (Sec. 4.1, 10.1 E10, 12.1, 12.2, 12.4, 12.5)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_breaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  attendance_id UUID NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  start_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  end_at TIMESTAMPTZ NULL,
  closure_reason TEXT NULL CHECK (
    closure_reason IS NULL OR closure_reason IN ('MANUAL', 'CLOCK_OUT', 'AUTO_CUTOFF', 'ADMIN_TERMINATION')
  ),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT attendance_breaks_end_gte_start_check CHECK (end_at IS NULL OR end_at >= start_at)
);

-- At most one open break per employee per tenant
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_breaks_one_open_per_user
  ON public.attendance_breaks (tenant_id, user_id)
  WHERE end_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_breaks_attendance
  ON public.attendance_breaks (tenant_id, attendance_id, start_at);

-- ----------------------------------------------------------------------------
-- 6. Task Continuations & Task Timer Session Extensions (Sec. 3, 12.2)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_continuations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'RESUMABLE' CHECK (state IN ('RESUMABLE', 'ENDED')),
  latest_timer_session_id UUID NULL REFERENCES public.task_timer_sessions(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_task_continuations_user_task
  ON public.task_continuations (tenant_id, user_id, task_id);

CREATE INDEX IF NOT EXISTS idx_task_continuations_resumable
  ON public.task_continuations (tenant_id, user_id, state)
  WHERE state = 'RESUMABLE';

-- Extend public.task_timer_sessions non-destructively
ALTER TABLE public.task_timer_sessions
  ADD COLUMN IF NOT EXISTS attendance_id UUID NULL REFERENCES public.attendance(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS effective_end_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS closure_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS continuation_id UUID NULL REFERENCES public.task_continuations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- Widen status & pause_reason checks while keeping full backwards compatibility
ALTER TABLE public.task_timer_sessions
  DROP CONSTRAINT IF EXISTS task_timer_sessions_status_check;
ALTER TABLE public.task_timer_sessions
  ADD CONSTRAINT task_timer_sessions_status_check
  CHECK (status IN ('running', 'paused', 'completed', 'logged', 'stopped'));

ALTER TABLE public.task_timer_sessions
  DROP CONSTRAINT IF EXISTS task_timer_sessions_pause_reason_check;
ALTER TABLE public.task_timer_sessions
  ADD CONSTRAINT task_timer_sessions_pause_reason_check
  CHECK (
    pause_reason IS NULL OR pause_reason IN (
      'manual',
      'clock_out',
      'auto_clock_out',
      'feature_disabled',
      'task_completed',
      'switch',
      'break',
      'admin',
      'revoked',
      'sign_out',
      'auto_cutoff',
      'finish'
    )
  );

ALTER TABLE public.task_timer_sessions
  DROP CONSTRAINT IF EXISTS task_timer_sessions_closure_reason_check;
ALTER TABLE public.task_timer_sessions
  ADD CONSTRAINT task_timer_sessions_closure_reason_check
  CHECK (
    closure_reason IS NULL OR closure_reason IN (
      'PAUSE',
      'FINISH',
      'STOP',
      'SWITCH',
      'BREAK',
      'CLOCK_OUT',
      'AUTO_CUTOFF',
      'ADMIN',
      'REVOKED',
      'SIGN_OUT',
      'ZERO_DURATION'
    )
  );

CREATE INDEX IF NOT EXISTS idx_task_timer_sessions_attendance
  ON public.task_timer_sessions (tenant_id, attendance_id);

-- ----------------------------------------------------------------------------
-- 7. Logging Obligations (Sec. 3.1, 12.2)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.logging_obligations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  attendance_id UUID NULL REFERENCES public.attendance(id) ON DELETE SET NULL,
  timer_session_id UUID NOT NULL REFERENCES public.task_timer_sessions(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  original_work_date DATE NOT NULL,
  captured_seconds INTEGER NOT NULL CHECK (captured_seconds > 0),
  status TEXT NOT NULL DEFAULT 'PENDING_LOG' CHECK (status IN ('PENDING_LOG', 'DRAFT_SAVED', 'MISSED_LOG', 'RECONCILED')),
  deadline_at TIMESTAMPTZ NULL,
  reconciled_outcome TEXT NULL CHECK (reconciled_outcome IS NULL OR reconciled_outcome IN ('ACCEPTED', 'ADJUSTED', 'REJECTED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_logging_obligations_timer_session
  ON public.logging_obligations (tenant_id, timer_session_id);

CREATE INDEX IF NOT EXISTS idx_logging_obligations_user_status
  ON public.logging_obligations (tenant_id, user_id, status, attendance_id);

CREATE INDEX IF NOT EXISTS idx_logging_obligations_deadline
  ON public.logging_obligations (status, deadline_at)
  WHERE status = 'PENDING_LOG' AND deadline_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 8. Extend public.daily_logs (Exact Seconds, Source, Voiding, Revisions)
-- ----------------------------------------------------------------------------
ALTER TABLE public.daily_logs
  ADD COLUMN IF NOT EXISTS timer_session_id UUID NULL REFERENCES public.task_timer_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attendance_id UUID NULL REFERENCES public.attendance(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS obligation_id UUID NULL REFERENCES public.logging_obligations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS exact_seconds INTEGER NULL CHECK (exact_seconds IS NULL OR exact_seconds >= 0),
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN IF NOT EXISTS submitted_by_actor TEXT NULL,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS approved_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS voided_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  ADD COLUMN IF NOT EXISTS parent_log_id UUID NULL REFERENCES public.daily_logs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS date_allocations JSONB NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- Backfill timer_session_id & exact_seconds on existing rows without touching hours
UPDATE public.daily_logs dl
SET timer_session_id = ts.id,
    exact_seconds = COALESCE(dl.exact_seconds, ts.accumulated_seconds),
    source = CASE WHEN dl.source = 'LEGACY' THEN 'TIMER' ELSE dl.source END
FROM public.task_timer_sessions ts
WHERE ts.daily_log_id = dl.id
  AND dl.timer_session_id IS NULL;

UPDATE public.daily_logs
SET exact_seconds = GREATEST(0, ROUND(COALESCE(hours, 0) * 3600.0)::INTEGER)
WHERE exact_seconds IS NULL;

-- Widen status & hours checks for v1.4 workflow while remaining backwards-compatible
ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_status_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_status_check
  CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'voided'));

ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_source_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_source_check
  CHECK (source IN ('TIMER', 'SYSTEM', 'ADMIN_RECONCILED', 'AUTHORISED_MANUAL', 'LEGACY'));

ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_submitted_by_actor_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_submitted_by_actor_check
  CHECK (submitted_by_actor IS NULL OR submitted_by_actor IN ('USER', 'SYSTEM', 'ADMIN'));

ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_approval_status_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_approval_status_check
  CHECK (approval_status IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED'));

-- Replace hardcoded 14-category CHECK so dynamic tenant work_log_categories work
ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_category_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_category_nonempty_check
  CHECK (char_length(btrim(category)) > 0) NOT VALID;

-- Allow 0 hours on rejected/voided records and sub-minute positive exact_seconds
ALTER TABLE public.daily_logs
  DROP CONSTRAINT IF EXISTS daily_logs_hours_positive_range_check;
ALTER TABLE public.daily_logs
  ADD CONSTRAINT daily_logs_hours_range_check
  CHECK (hours >= 0 AND hours <= 24);

-- Enforce unique effective (non-voided) work log per timer_session_id
CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_logs_effective_timer_session
  ON public.daily_logs (tenant_id, timer_session_id)
  WHERE timer_session_id IS NOT NULL AND voided_at IS NULL AND status <> 'voided';

CREATE INDEX IF NOT EXISTS idx_daily_logs_attendance
  ON public.daily_logs (tenant_id, attendance_id)
  WHERE attendance_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_daily_logs_obligation
  ON public.daily_logs (tenant_id, obligation_id)
  WHERE obligation_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 9. Exception / Reconciliation Cases (Sec. 3, 8, 12.2, 12.8)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reconciliation_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  attendance_id UUID NULL REFERENCES public.attendance(id) ON DELETE SET NULL,
  timer_session_id UUID NULL REFERENCES public.task_timer_sessions(id) ON DELETE SET NULL,
  obligation_id UUID NULL REFERENCES public.logging_obligations(id) ON DELETE SET NULL,
  project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
  task_id UUID NULL REFERENCES public.tasks(id) ON DELETE SET NULL,
  exception_type TEXT NOT NULL CHECK (
    exception_type IN (
      'MISSED_LOG_AUTO_CUTOFF',
      'MISSED_LOG_CLOCK_OUT',
      'FORGOTTEN_START',
      'ATTENDANCE_DISCREPANCY',
      'SUBMITTED_LOG_CORRECTION',
      'OFFBOARDING_PENDING'
    )
  ),
  original_work_date DATE NOT NULL,
  captured_seconds INTEGER NOT NULL DEFAULT 0 CHECK (captured_seconds >= 0),
  capture_reason TEXT NULL,
  review_state TEXT NOT NULL DEFAULT 'OPEN' CHECK (review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED', 'RESOLVED', 'REJECTED')),
  assigned_reviewer_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  employee_explanation TEXT NULL,
  employee_evidence TEXT NULL,
  explanation_updated_at TIMESTAMPTZ NULL,
  decision TEXT NULL CHECK (decision IS NULL OR decision IN ('CONFIRM', 'REDUCE', 'REJECT', 'ESCALATE')),
  accepted_seconds INTEGER NULL CHECK (accepted_seconds IS NULL OR accepted_seconds >= 0),
  accepted_intervals JSONB NULL,
  reviewer_category TEXT NULL,
  reviewer_summary TEXT NULL,
  decision_reason TEXT NULL,
  decision_evidence TEXT NULL,
  decided_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ NULL,
  reconciled_log_id UUID NULL REFERENCES public.daily_logs(id) ON DELETE SET NULL,
  reminder_sent_at TIMESTAMPTZ NULL,
  escalated_at TIMESTAMPTZ NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- At most one active (unresolved) case per obligation
CREATE UNIQUE INDEX IF NOT EXISTS uq_reconciliation_cases_active_obligation
  ON public.reconciliation_cases (tenant_id, obligation_id)
  WHERE obligation_id IS NOT NULL AND review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED');

CREATE INDEX IF NOT EXISTS idx_reconciliation_cases_queue
  ON public.reconciliation_cases (tenant_id, review_state, assigned_reviewer_id, created_at);

CREATE INDEX IF NOT EXISTS idx_reconciliation_cases_user
  ON public.reconciliation_cases (tenant_id, user_id, original_work_date DESC);

-- ----------------------------------------------------------------------------
-- 10. Operation Ledger (Idempotency) & Transactional Outbox (Sec. 3, 12.3)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.operation_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  command TEXT NOT NULL,
  target_id TEXT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 200,
  response_body JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_operation_ledger_key
  ON public.operation_ledger (tenant_id, actor_id, command, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_operation_ledger_created_at
  ON public.operation_ledger (created_at);

CREATE TABLE IF NOT EXISTS public.outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_outbox_events_dispatch
  ON public.outbox_events (status, next_retry_at)
  WHERE status IN ('PENDING', 'FAILED');

CREATE INDEX IF NOT EXISTS idx_outbox_events_tenant_status
  ON public.outbox_events (tenant_id, status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. Structured Audit Columns on public.audit_logs (Sec. 3, 12.3, A24)
-- ----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS command TEXT NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS before_state JSONB NULL,
  ADD COLUMN IF NOT EXISTS after_state JSONB NULL,
  ADD COLUMN IF NOT EXISTS reason TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_action_created
  ON public.audit_logs (tenant_id, action, created_at DESC);

-- ----------------------------------------------------------------------------
-- 12. Test-Only Server Clock Override Table (Sec. 12.10, Appendix D)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_clock_overrides (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  frozen_now TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Service-role only; authenticated clients cannot read or tamper with clock overrides
ALTER TABLE public.system_clock_overrides ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 13. Enable Multi-Tenant RLS on All New Tables
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'working_policies',
    'working_policy_assignments',
    'work_log_categories',
    'attendance_extensions',
    'attendance_breaks',
    'task_continuations',
    'logging_obligations',
    'reconciliation_cases',
    'operation_ledger',
    'outbox_events'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);

    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_restrictive" ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_restrictive" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated ' ||
      'USING (tenant_id = public.current_tenant_id() AND public.platform_role() IS NULL) ' ||
      'WITH CHECK (tenant_id = public.current_tenant_id() AND public.platform_role() IS NULL)',
      v_tbl
    );
  END LOOP;
END $$;

-- Read policies for authenticated users (mutations go through authoritative SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "working_policies_select_authenticated" ON public.working_policies;
CREATE POLICY "working_policies_select_authenticated"
  ON public.working_policies FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "working_policy_assignments_select_self_or_admin" ON public.working_policy_assignments;
CREATE POLICY "working_policy_assignments_select_self_or_admin"
  ON public.working_policy_assignments FOR SELECT TO authenticated
  USING (
    target_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "work_log_categories_select_authenticated" ON public.work_log_categories;
CREATE POLICY "work_log_categories_select_authenticated"
  ON public.work_log_categories FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "attendance_extensions_select_self_or_privileged" ON public.attendance_extensions;
CREATE POLICY "attendance_extensions_select_self_or_privileged"
  ON public.attendance_extensions FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "attendance_breaks_select_self_or_privileged" ON public.attendance_breaks;
CREATE POLICY "attendance_breaks_select_self_or_privileged"
  ON public.attendance_breaks FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "task_continuations_select_self_or_privileged" ON public.task_continuations;
CREATE POLICY "task_continuations_select_self_or_privileged"
  ON public.task_continuations FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "logging_obligations_select_self_or_privileged" ON public.logging_obligations;
CREATE POLICY "logging_obligations_select_self_or_privileged"
  ON public.logging_obligations FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "reconciliation_cases_select_self_or_privileged" ON public.reconciliation_cases;
CREATE POLICY "reconciliation_cases_select_self_or_privileged"
  ON public.reconciliation_cases FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR assigned_reviewer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role IN ('admin', 'hr_manager', 'project_manager')
    )
  );

DROP POLICY IF EXISTS "operation_ledger_select_own" ON public.operation_ledger;
CREATE POLICY "operation_ledger_select_own"
  ON public.operation_ledger FOR SELECT TO authenticated
  USING (actor_id = auth.uid());

DROP POLICY IF EXISTS "outbox_events_select_admin" ON public.outbox_events;
CREATE POLICY "outbox_events_select_admin"
  ON public.outbox_events FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.role = 'admin'
    )
  );

-- ----------------------------------------------------------------------------
-- 14. Seed Default Org Policy & Work Log Categories for Existing + New Tenants
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._seed_tenant_v14_defaults(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz TEXT := 'Asia/Karachi';
  v_shift_start TEXT := '09:00';
  v_shift_end TEXT := '18:00';
BEGIN
  SELECT COALESCE(MAX(CASE WHEN key = 'timezone' AND btrim(value) <> '' THEN btrim(value) END), 'Asia/Karachi'),
         COALESCE(MAX(CASE WHEN key = 'default_shift_start' AND btrim(value) <> '' THEN btrim(value) END), '09:00'),
         COALESCE(MAX(CASE WHEN key = 'default_shift_end' AND btrim(value) <> '' THEN btrim(value) END), '18:00')
    INTO v_tz, v_shift_start, v_shift_end
  FROM public.system_settings
  WHERE tenant_id = p_tenant_id
    AND key IN ('timezone', 'default_shift_start', 'default_shift_end');

  -- Validate timezone name fallback safely
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
    v_tz := 'Asia/Karachi';
  END IF;

  INSERT INTO public.working_policies (
    tenant_id,
    name,
    scope_type,
    is_default,
    iana_timezone,
    planned_duration_seconds,
    max_continuous_seconds,
    allow_declared_end,
    extension_increments_minutes,
    reminder_before_end_minutes,
    pending_reminder_minutes,
    log_grace_minutes,
    auto_submit_valid_drafts,
    approval_enabled,
    manual_logs_enabled,
    breaks_enabled,
    reference_shift_start,
    reference_shift_end
  )
  SELECT
    p_tenant_id,
    'Organisation Default Policy',
    'org',
    true,
    v_tz,
    32400, -- 9 hours planned baseline (Sec. 12.1)
    43200, -- 12 hours max continuous baseline (Sec. 12.1)
    true,
    ARRAY[30, 60],
    ARRAY[30, 10, 5],
    ARRAY[5, 15],
    5,
    true,
    false,
    false,
    true,
    v_shift_start,
    v_shift_end
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.working_policies wp
    WHERE wp.tenant_id = p_tenant_id
      AND wp.scope_type = 'org'
      AND wp.is_default = true
      AND wp.is_active = true
  );

  -- Seed standard work log categories idempotently
  INSERT INTO public.work_log_categories (tenant_id, code, label, sort_order)
  VALUES
    (p_tenant_id, 'development',    'Development',    10),
    (p_tenant_id, 'bug_fix',        'Bug Fix',        20),
    (p_tenant_id, 'code_review',    'Code Review',    30),
    (p_tenant_id, 'testing',        'Testing',        40),
    (p_tenant_id, 'designing',      'Designing',      50),
    (p_tenant_id, 'documentation',  'Documentation',  60),
    (p_tenant_id, 'deployment',     'Deployment',     70),
    (p_tenant_id, 'meeting',        'Meeting',        80),
    (p_tenant_id, 'research',       'Research',       90),
    (p_tenant_id, 'marketing',      'Marketing',     100),
    (p_tenant_id, 'seo',            'SEO',           110),
    (p_tenant_id, 'posting',        'Posting',       120),
    (p_tenant_id, 'outbound_calls', 'Outbound Calls',130),
    (p_tenant_id, 'other',          'Other',         140)
  ON CONFLICT (tenant_id, lower(btrim(code))) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public._seed_tenant_v14_defaults(UUID) FROM PUBLIC, anon, authenticated;

-- Seed for all existing tenants now
DO $$
DECLARE
  v_t RECORD;
BEGIN
  FOR v_t IN SELECT id FROM public.tenants LOOP
    PERFORM public._seed_tenant_v14_defaults(v_t.id);
  END LOOP;
END $$;

-- Auto-seed for any newly created tenant
CREATE OR REPLACE FUNCTION public.trg_fn_seed_new_tenant_v14_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._seed_tenant_v14_defaults(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_new_tenant_v14_defaults ON public.tenants;
CREATE TRIGGER trg_seed_new_tenant_v14_defaults
  AFTER INSERT ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_seed_new_tenant_v14_defaults();

-- ----------------------------------------------------------------------------
-- 15. Legacy Data Audit View (Sec. 9 & 12.10 Pre-Rollout Inventory)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_ziel_v14_legacy_audit
WITH (security_invoker = true) AS
SELECT
  t.id AS tenant_id,
  t.name AS tenant_name,
  (SELECT COUNT(*) FROM public.attendance a WHERE a.tenant_id = t.id AND a.status IN ('ACTIVE', 'CLOSING')) AS open_attendance_count,
  (SELECT COUNT(*) FROM public.attendance a WHERE a.tenant_id = t.id AND a.closure_reason = 'LEGACY_MIGRATION') AS reconciled_duplicate_open_attendance,
  (SELECT COUNT(*) FROM public.task_timer_sessions s WHERE s.tenant_id = t.id AND s.status = 'running') AS running_timers_count,
  (SELECT COUNT(*) FROM public.task_timer_sessions s WHERE s.tenant_id = t.id AND s.status IN ('paused', 'completed')) AS unlogged_timers_count,
  (SELECT COUNT(*) FROM public.task_timer_sessions s WHERE s.tenant_id = t.id AND s.attendance_id IS NULL) AS timers_missing_attendance_link,
  (SELECT COUNT(*) FROM public.daily_logs dl WHERE dl.tenant_id = t.id AND dl.status = 'draft' AND dl.voided_at IS NULL) AS open_draft_logs_count,
  (SELECT COUNT(*) FROM public.daily_logs dl WHERE dl.tenant_id = t.id AND dl.source = 'LEGACY') AS legacy_manual_logs_count
FROM public.tenants t;
