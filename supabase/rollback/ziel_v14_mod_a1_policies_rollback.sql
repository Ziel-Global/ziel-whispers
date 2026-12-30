-- ============================================================================
-- Safe Rollback for migrations/20271230020000_ziel_v14_mod_a1_policies.sql
-- ============================================================================

DROP FUNCTION IF EXISTS public.manage_work_log_category(TEXT, UUID, TEXT, TEXT, INTEGER, JSONB);
DROP FUNCTION IF EXISTS public.preview_policy_effective_end(UUID, TIMESTAMPTZ, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.assign_working_policy(UUID, TEXT, TEXT, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.upsert_working_policy(UUID, TEXT, TEXT, BOOLEAN, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER[], INTEGER[], INTEGER[], INTEGER, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN);
DROP FUNCTION IF EXISTS public.resolve_employee_working_policy(UUID, UUID);
