-- ============================================================================
-- Rollback for Chunk 9A (E1-T11): Scoped RBAC & Audit Immutability
-- ============================================================================

DROP TRIGGER IF EXISTS trg_prevent_audit_logs_mutation ON public.audit_logs;
DROP FUNCTION IF EXISTS public.trg_fn_prevent_audit_logs_mutation();
DROP POLICY IF EXISTS "working_policy_assignments_select_scoped" ON public.working_policy_assignments;
DROP POLICY IF EXISTS "reconciliation_cases_select_scoped" ON public.reconciliation_cases;
DROP POLICY IF EXISTS "logging_obligations_select_scoped" ON public.logging_obligations;
DROP POLICY IF EXISTS "task_continuations_select_scoped" ON public.task_continuations;
DROP POLICY IF EXISTS "attendance_breaks_select_scoped" ON public.attendance_breaks;
DROP POLICY IF EXISTS "attendance_extensions_select_scoped" ON public.attendance_extensions;
DROP FUNCTION IF EXISTS public._can_supervise_employee(UUID, UUID);
