-- ============================================================================
-- Safe Rollback for migrations/20271230010000_ziel_v14_01_core_helpers.sql
-- ----------------------------------------------------------------------------
-- Drops only the newly added v1.4 helper RPCs; preserves all captured data.
-- ============================================================================

DROP FUNCTION IF EXISTS public.get_canonical_work_state();
DROP FUNCTION IF EXISTS public._enforce_employee_expiry(UUID, UUID);
DROP FUNCTION IF EXISTS public._internal_close_attendance(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN, TEXT, UUID);
DROP FUNCTION IF EXISTS public._internal_freeze_active_timer(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public._resolve_exception_reviewer(UUID, UUID);
DROP FUNCTION IF EXISTS public._enqueue_outbox(UUID, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public._record_audit_event(UUID, UUID, TEXT, TEXT, UUID, TEXT, TEXT, JSONB, JSONB, TEXT, JSONB);
DROP FUNCTION IF EXISTS public._save_idempotency(UUID, UUID, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB);
DROP FUNCTION IF EXISTS public._check_idempotency(UUID, UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public._raise_domain_error(TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public._acquire_employee_lock(UUID, UUID);
DROP FUNCTION IF EXISTS public._server_now();
