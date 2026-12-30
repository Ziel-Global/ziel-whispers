-- ============================================================================
-- Safe Rollback for migrations/20271230000000_ziel_v14_00_core_schema.sql
-- ----------------------------------------------------------------------------
-- Per Spec v1.4 Sec. 12.10: preserves all captured attendance, daily_logs, and
-- task_timer_sessions records. Drops only the newly added v1.4 triggers, views,
-- and empty/new v1.4 tables if rolled back before rollout.
-- ============================================================================

DROP VIEW IF EXISTS public.v_ziel_v14_legacy_audit;

DROP TRIGGER IF EXISTS trg_seed_new_tenant_v14_defaults ON public.tenants;
DROP FUNCTION IF EXISTS public.trg_fn_seed_new_tenant_v14_defaults();
DROP FUNCTION IF EXISTS public._seed_tenant_v14_defaults(UUID);

DROP INDEX IF EXISTS public.uq_attendance_one_open_per_user;
DROP INDEX IF EXISTS public.idx_attendance_cutoff_scan;
DROP INDEX IF EXISTS public.idx_attendance_closing_scan;
DROP INDEX IF EXISTS public.uq_daily_logs_effective_timer_session;
DROP INDEX IF EXISTS public.idx_daily_logs_attendance;
DROP INDEX IF EXISTS public.idx_daily_logs_obligation;
DROP INDEX IF EXISTS public.idx_task_timer_sessions_attendance;
DROP INDEX IF EXISTS public.idx_audit_logs_tenant_action_created;

-- Note: New v1.4 columns on attendance, daily_logs, task_timer_sessions, and audit_logs
-- are intentionally preserved on rollback so no captured data is ever lost.
-- Drop newly added tables only if no production v1.4 records need retention:
-- DROP TABLE IF EXISTS public.system_clock_overrides;
-- DROP TABLE IF EXISTS public.outbox_events;
-- DROP TABLE IF EXISTS public.operation_ledger;
-- DROP TABLE IF EXISTS public.reconciliation_cases;
-- DROP TABLE IF EXISTS public.logging_obligations;
-- DROP TABLE IF EXISTS public.task_continuations;
-- DROP TABLE IF EXISTS public.attendance_breaks;
-- DROP TABLE IF EXISTS public.attendance_extensions;
-- DROP TABLE IF EXISTS public.work_log_categories;
-- DROP TABLE IF EXISTS public.working_policy_assignments;
-- DROP TABLE IF EXISTS public.working_policies;
