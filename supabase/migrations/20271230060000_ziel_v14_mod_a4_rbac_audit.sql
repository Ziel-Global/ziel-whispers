-- ============================================================================
-- Ziel One — Chunk 9 (E1-T11): Scoped RBAC / RLS Hardening & Audit Immutability
-- ----------------------------------------------------------------------------
-- Restricts project_manager reads to own, direct-report, and shared-project
-- members only; enforces immutable append-only audit_logs.
-- Depends On: Chunk 1 (E1-T01), Chunk 2 (E1-T02)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Scoped Supervision Helper (_can_supervise_employee)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._can_supervise_employee(
  p_actor_id UUID,
  p_target_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
BEGIN
  IF p_actor_id IS NULL OR p_target_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN false;
  END IF;

  -- Users can always read their own records
  IF p_actor_id = p_target_user_id THEN
    RETURN true;
  END IF;

  IF public.platform_role() IS NOT NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = p_actor_id
    AND tenant_id = v_tenant_id
    AND status = 'active';

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Workspace admins and HR managers have tenant-scoped operational visibility
  IF v_actor.role IN ('admin', 'hr_manager') THEN
    RETURN EXISTS (
      SELECT 1 FROM public.users t
      WHERE t.id = p_target_user_id
        AND t.tenant_id = v_tenant_id
    );
  END IF;

  -- Project managers: strictly scoped to direct reports OR members of their active projects
  IF v_actor.role = 'project_manager' THEN
    -- Direct report check
    IF EXISTS (
      SELECT 1 FROM public.users t
      WHERE t.id = p_target_user_id
        AND t.tenant_id = v_tenant_id
        AND t.reports_to = p_actor_id
    ) THEN
      RETURN true;
    END IF;

    -- Shared active project check
    IF EXISTS (
      SELECT 1
      FROM public.project_members pm_actor
      JOIN public.project_members pm_target
        ON pm_target.project_id = pm_actor.project_id
       AND pm_target.tenant_id = v_tenant_id
       AND pm_target.user_id = p_target_user_id
       AND pm_target.removed_at IS NULL
      WHERE pm_actor.tenant_id = v_tenant_id
        AND pm_actor.user_id = p_actor_id
        AND pm_actor.removed_at IS NULL
    ) THEN
      RETURN true;
    END IF;

    RETURN false;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public._can_supervise_employee(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_supervise_employee(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Tighten Scoped SELECT RLS Policies on Operational Tables
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "attendance_extensions_select_self_or_privileged" ON public.attendance_extensions;
CREATE POLICY "attendance_extensions_select_scoped"
  ON public.attendance_extensions FOR SELECT TO authenticated
  USING (public._can_supervise_employee(auth.uid(), user_id));

DROP POLICY IF EXISTS "attendance_breaks_select_self_or_privileged" ON public.attendance_breaks;
CREATE POLICY "attendance_breaks_select_scoped"
  ON public.attendance_breaks FOR SELECT TO authenticated
  USING (public._can_supervise_employee(auth.uid(), user_id));

DROP POLICY IF EXISTS "task_continuations_select_self_or_privileged" ON public.task_continuations;
CREATE POLICY "task_continuations_select_scoped"
  ON public.task_continuations FOR SELECT TO authenticated
  USING (public._can_supervise_employee(auth.uid(), user_id));

DROP POLICY IF EXISTS "logging_obligations_select_self_or_privileged" ON public.logging_obligations;
CREATE POLICY "logging_obligations_select_scoped"
  ON public.logging_obligations FOR SELECT TO authenticated
  USING (public._can_supervise_employee(auth.uid(), user_id));

DROP POLICY IF EXISTS "reconciliation_cases_select_self_or_privileged" ON public.reconciliation_cases;
CREATE POLICY "reconciliation_cases_select_scoped"
  ON public.reconciliation_cases FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR assigned_reviewer_id = auth.uid()
    OR public._can_supervise_employee(auth.uid(), user_id)
  );

-- Restrict working_policy_assignments visibility to self, admin, or HR
DROP POLICY IF EXISTS "working_policy_assignments_select_self_or_admin" ON public.working_policy_assignments;
CREATE POLICY "working_policy_assignments_select_scoped"
  ON public.working_policy_assignments FOR SELECT TO authenticated
  USING (
    target_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.status = 'active'
        AND u.role IN ('admin', 'hr_manager')
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Immutable Audit Log Guard (Append-Only Enforcement)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_prevent_audit_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'ZIEL_ERR::{"code":"FORBIDDEN","message":"Audit log entries are immutable and cannot be modified or deleted."}'
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_logs_mutation ON public.audit_logs;
CREATE TRIGGER trg_prevent_audit_logs_mutation
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_prevent_audit_logs_mutation();
