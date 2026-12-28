-- ============================================================================
-- Team Activity: Allow Admin and Project Manager to read tenant task_timer_sessions
-- ----------------------------------------------------------------------------
-- Enables read-only visibility into live and historical employee task timer
-- sessions on the Team Activity page for active `admin` and `project_manager`
-- users within the same tenant (Platform SSAs remain strictly excluded).
-- ============================================================================

DROP POLICY IF EXISTS "managers_select_tenant_task_timer_sessions" ON public.task_timer_sessions;
CREATE POLICY "managers_select_tenant_task_timer_sessions"
  ON public.task_timer_sessions
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = public.current_tenant_id()
    AND public.platform_role() IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.status = 'active'
        AND u.role IN ('admin', 'project_manager')
    )
  );
