-- Migration: Group 1 Tenant Isolation Hardening for SECURITY DEFINER RPCs
-- ------------------------------------------------------------------------
-- Surgically adds caller tenant_id & role checks and tightens EXECUTE grants
-- on SECURITY DEFINER RPCs without changing legitimate same-tenant behavior
-- or breaking trigger / cron / service-role callers.

-- ============================================================================
-- 1. delete_user_complete(target_user_id) — active admin, same tenant only
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_user_complete(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller RECORD;
  v_target_tenant_id UUID;
BEGIN
  IF v_caller_id IS NOT NULL THEN
    SELECT id, tenant_id, role, status
      INTO v_caller
    FROM public.users
    WHERE id = v_caller_id
    LIMIT 1;

    IF NOT FOUND OR v_caller.status IS DISTINCT FROM 'active' OR v_caller.role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Only active admins can delete users.'
        USING ERRCODE = '42501';
    END IF;

    IF target_user_id = v_caller_id THEN
      RAISE EXCEPTION 'You cannot delete your own account.'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT tenant_id INTO v_target_tenant_id
    FROM public.users
    WHERE id = target_user_id;

    IF v_target_tenant_id IS NULL OR v_target_tenant_id IS DISTINCT FROM v_caller.tenant_id THEN
      RAISE EXCEPTION 'User not found in your organization.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 1. Delete user-owned records
  DELETE FROM public.project_members WHERE user_id = target_user_id;
  DELETE FROM public.auto_clockout_acks WHERE user_id = target_user_id;
  DELETE FROM public.audit_logs WHERE actor_id = target_user_id OR target_id = target_user_id;
  DELETE FROM public.attendance WHERE user_id = target_user_id;
  DELETE FROM public.daily_logs WHERE user_id = target_user_id;
  DELETE FROM public.leave_requests WHERE user_id = target_user_id;
  DELETE FROM public.notifications WHERE user_id = target_user_id;
  DELETE FROM public.leave_balances WHERE user_id = target_user_id;
  DELETE FROM public.announcement_reads WHERE user_id = target_user_id;
  DELETE FROM public.announcements WHERE created_by = target_user_id;
  DELETE FROM public.time_entries WHERE user_id = target_user_id;
  DELETE FROM public.missed_logs WHERE user_id = target_user_id;
  DELETE FROM public.remote_work_requests WHERE user_id = target_user_id;

  -- 2. Nullify references to user
  UPDATE public.attendance SET edited_by = NULL WHERE edited_by = target_user_id;
  UPDATE public.leave_requests SET reviewed_by = NULL WHERE reviewed_by = target_user_id;
  UPDATE public.remote_work_requests SET reviewed_by = NULL WHERE reviewed_by = target_user_id;
  UPDATE public.clients SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.projects SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.users SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.system_settings SET updated_by = NULL WHERE updated_by = target_user_id;
  UPDATE public.tasks SET assigned_to = NULL WHERE assigned_to = target_user_id;
  UPDATE public.tasks SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.task_comments SET author_id = NULL WHERE author_id = target_user_id;
  UPDATE public.task_blockers SET raised_by = NULL WHERE raised_by = target_user_id;
  UPDATE public.task_blockers SET resolved_by = NULL WHERE resolved_by = target_user_id;
  UPDATE public.task_status_history SET changed_by = NULL WHERE changed_by = target_user_id;
  UPDATE public.task_dependencies SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.project_status_updates SET author_id = NULL WHERE author_id = target_user_id;
  UPDATE public.goals SET created_by = NULL WHERE created_by = target_user_id;
  UPDATE public.goal_resources SET user_id = NULL WHERE user_id = target_user_id;
  UPDATE public.workflow_templates SET created_by = NULL WHERE created_by = target_user_id;

  -- 3. Delete user row from users table
  DELETE FROM public.users WHERE id = target_user_id;

  -- 4. Delete user from auth.users
  DELETE FROM auth.users WHERE id = target_user_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_complete(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_complete(UUID) TO authenticated, service_role;

-- ============================================================================
-- 2. resolve_blocker_cascade(p_blocker_id, p_resolved_by) — remove anon, scope tenant
-- ============================================================================

CREATE OR REPLACE FUNCTION public.resolve_blocker_cascade(
  p_blocker_id UUID,
  p_resolved_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_task_id UUID;
  v_project_id UUID;
  v_blocker_tenant_id UUID;
  v_caller_tenant_id UUID;
  v_open_count INT;
  v_updated_action_items INT := 0;
  v_user_id UUID;
BEGIN
  v_user_id := COALESCE(auth.uid(), p_resolved_by);

  IF auth.uid() IS NOT NULL THEN
    v_caller_tenant_id := public.user_tenant_id();
    IF v_caller_tenant_id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'Blocker not found');
    END IF;
  END IF;

  -- 1. Fetch blocker strictly within caller's tenant
  SELECT task_id, project_id, tenant_id
    INTO v_task_id, v_project_id, v_blocker_tenant_id
  FROM public.task_blockers
  WHERE id = p_blocker_id
    AND (auth.uid() IS NULL OR tenant_id = v_caller_tenant_id);

  IF v_task_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Blocker not found');
  END IF;

  -- 2. Update task_blockers status to resolved
  UPDATE public.task_blockers
  SET
    status = 'resolved',
    resolved_at = NOW(),
    resolved_by = v_user_id
  WHERE id = p_blocker_id
    AND tenant_id = v_blocker_tenant_id;

  -- 3. Update any linked client_action_items status to completed
  UPDATE public.client_action_items
  SET
    status = 'completed',
    completed_at = NOW(),
    resolved_by = v_user_id
  WHERE blocker_id = p_blocker_id
    AND tenant_id = v_blocker_tenant_id
    AND status != 'completed';

  GET DIAGNOSTICS v_updated_action_items = ROW_COUNT;

  -- 4. Check if any open blockers remain on the task
  SELECT COUNT(*) INTO v_open_count
  FROM public.task_blockers
  WHERE task_id = v_task_id
    AND tenant_id = v_blocker_tenant_id
    AND status = 'open';

  -- 5. Update task.is_flagged accordingly
  UPDATE public.tasks
  SET is_flagged = (v_open_count > 0)
  WHERE id = v_task_id
    AND tenant_id = v_blocker_tenant_id;

  RETURN jsonb_build_object(
    'success', true,
    'task_id', v_task_id,
    'project_id', v_project_id,
    'open_blockers_remaining', v_open_count,
    'action_items_completed', v_updated_action_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_blocker_cascade(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_blocker_cascade(UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 3. change_task_status(p_task_id, p_new_status_id, p_changed_by_type) — same tenant
-- ============================================================================

CREATE OR REPLACE FUNCTION public.change_task_status(
  p_task_id UUID,
  p_new_status_id UUID,
  p_changed_by_type TEXT DEFAULT 'system'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_task public.tasks%ROWTYPE;
  v_caller_tenant_id UUID;
  v_new_cat TEXT;
  v_open_children INT;
BEGIN
  IF p_changed_by_type NOT IN ('admin', 'system', 'auto') THEN
    p_changed_by_type := 'system';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_caller_tenant_id := public.user_tenant_id();
    IF v_caller_tenant_id IS NULL THEN
      RAISE EXCEPTION 'Task not found';
    END IF;
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id
    AND (auth.uid() IS NULL OR tenant_id = v_caller_tenant_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found';
  END IF;

  SELECT category INTO v_new_cat
  FROM public.workflow_statuses
  WHERE id = p_new_status_id;

  IF v_task.parent_id IS NULL
     AND COALESCE(v_task.require_subtasks_done, false)
     AND COALESCE(v_new_cat, '') = 'done' THEN
    SELECT COUNT(*) INTO v_open_children
    FROM public.tasks c
    LEFT JOIN public.workflow_statuses ws ON ws.id = c.status_id
    WHERE c.parent_id = p_task_id
      AND c.tenant_id = v_task.tenant_id
      AND NOT (
        COALESCE(ws.category, '') = 'done'
        OR c.completed_at IS NOT NULL
      );
    IF v_open_children > 0 THEN
      RAISE EXCEPTION 'Cannot complete parent while % subtask(s) are still open', v_open_children;
    END IF;
  END IF;

  PERFORM set_config('app.task_changed_by_type', p_changed_by_type, true);

  UPDATE public.tasks
  SET status_id = p_new_status_id
  WHERE id = p_task_id
    AND tenant_id = v_task.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.change_task_status(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_task_status(UUID, UUID, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 4. declare_stage_outcome(p_task_id, p_to_status_id, p_changed_by_type) — same tenant
-- ============================================================================

CREATE OR REPLACE FUNCTION public.declare_stage_outcome(
  p_task_id UUID,
  p_to_status_id UUID,
  p_changed_by_type TEXT DEFAULT 'system'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_current_status_id UUID;
  v_project_id UUID;
  v_template_id UUID;
  v_caller_tenant_id UUID;
  v_valid BOOLEAN;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_caller_tenant_id := public.user_tenant_id();
    IF v_caller_tenant_id IS NULL THEN
      RAISE EXCEPTION 'Task not found';
    END IF;
  END IF;

  SELECT t.status_id, t.project_id, p.workflow_template_id
  INTO v_current_status_id, v_project_id, v_template_id
  FROM public.tasks t
  JOIN public.projects p ON p.id = t.project_id AND p.tenant_id = t.tenant_id
  WHERE t.id = p_task_id
    AND (auth.uid() IS NULL OR t.tenant_id = v_caller_tenant_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found';
  END IF;

  IF v_template_id IS NULL THEN
    RAISE EXCEPTION 'Project has no workflow template assigned';
  END IF;

  IF v_current_status_id IS NULL THEN
    RAISE EXCEPTION 'Task has no current status — cannot declare outcome';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.workflow_transitions
    WHERE workflow_template_id = v_template_id
      AND from_status_id = v_current_status_id
      AND to_status_id = p_to_status_id
  ) INTO v_valid;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Invalid stage outcome: transition from % to % is not allowed by the workflow template',
      v_current_status_id, p_to_status_id;
  END IF;

  PERFORM public.change_task_status(p_task_id, p_to_status_id, p_changed_by_type);
END;
$$;

REVOKE ALL ON FUNCTION public.declare_stage_outcome(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declare_stage_outcome(UUID, UUID, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 5. is_project_archived(p_id) — scope to caller tenant when authenticated
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_project_archived(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = p_id
      AND p.status = 'archived'
      AND (auth.uid() IS NULL OR p.tenant_id = public.user_tenant_id())
  );
$$;

REVOKE ALL ON FUNCTION public.is_project_archived(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_project_archived(uuid) TO authenticated, service_role;

-- ============================================================================
-- 6. get_project_task_logged_hours(p_project_id) — strict tenant_id check
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_project_task_logged_hours(p_project_id uuid)
RETURNS TABLE (task_id uuid, hours numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT dl.task_id, SUM(dl.hours)::numeric AS hours
  FROM public.daily_logs dl
  JOIN public.projects p
    ON p.id = dl.project_id
   AND p.tenant_id = dl.tenant_id
  WHERE dl.project_id = p_project_id
    AND dl.tenant_id = public.current_tenant_id()
    AND dl.status = 'submitted'
    AND dl.task_id IS NOT NULL
    AND (
      public.get_my_role() = ANY (ARRAY['admin', 'project_manager', 'hr_manager', 'manager'])
      OR public.is_project_member(p_project_id)
    )
    AND (public.get_my_role() = 'admin' OR NOT public.is_project_archived(p_project_id))
  GROUP BY dl.task_id;
$$;

REVOKE ALL ON FUNCTION public.get_project_task_logged_hours(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_task_logged_hours(uuid) TO authenticated;

-- ============================================================================
-- 6. get_project_setting(p_project_id, p_key, p_default) — remove anon, scope tenant
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_project_setting(
  p_project_id UUID,
  p_key TEXT,
  p_default JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val JSONB;
  v_tenant_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_tenant_id := public.user_tenant_id();
    IF v_tenant_id IS NULL THEN
      RETURN p_default;
    END IF;
  END IF;

  -- 1. Check project-specific override (scoped to tenant)
  IF p_project_id IS NOT NULL THEN
    SELECT value INTO v_val
    FROM public.project_settings_kv
    WHERE project_id = p_project_id
      AND key = p_key
      AND (v_tenant_id IS NULL OR tenant_id = v_tenant_id)
    LIMIT 1;
    IF v_val IS NOT NULL THEN RETURN v_val; END IF;
  END IF;

  -- 2. Check organization default (project_id IS NULL, scoped to tenant)
  SELECT value INTO v_val
  FROM public.project_settings_kv
  WHERE project_id IS NULL
    AND key = p_key
    AND (v_tenant_id IS NULL OR tenant_id = v_tenant_id)
  LIMIT 1;
  IF v_val IS NOT NULL THEN RETURN v_val; END IF;

  RETURN p_default;
END;
$$;

REVOKE ALL ON FUNCTION public.get_project_setting(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_setting(UUID, TEXT, JSONB) TO authenticated, service_role;

-- ============================================================================
-- 7. Notification recipient helpers — strict tenant_id, revoke PUBLIC/anon
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_manager_ids()
RETURNS TABLE (id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT u.id FROM public.users u
  WHERE u.role = 'admin'
    AND u.status = 'active'
    AND u.tenant_id = public.user_tenant_id();
$$;

CREATE OR REPLACE FUNCTION public.get_project_notification_admin_ids(p_project_id UUID)
RETURNS TABLE (id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT u.id FROM public.users u
  WHERE u.status = 'active'
    AND u.tenant_id = public.user_tenant_id()
    AND (
      u.role = 'admin'
      OR (
        u.role = 'project_manager'
        AND EXISTS (
          SELECT 1 FROM public.project_members pm
          WHERE pm.project_id = p_project_id
            AND pm.tenant_id = public.user_tenant_id()
            AND pm.user_id = u.id
            AND pm.removed_at IS NULL
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.get_hr_admin_ids()
RETURNS TABLE (id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT u.id FROM public.users u
  WHERE u.role IN ('admin', 'hr_manager')
    AND u.status = 'active'
    AND u.tenant_id = public.user_tenant_id();
$$;

REVOKE ALL ON FUNCTION public.get_admin_manager_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_manager_ids() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_project_notification_admin_ids(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_notification_admin_ids(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_hr_admin_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hr_admin_ids() TO authenticated, service_role;

-- ============================================================================
-- 9. Revoke direct client RPC access to internal-only trigger/cron functions
--    (Triggers & pg_cron run as owner/service_role and are completely unaffected)
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.run_automation_rules(uuid,text,text,uuid,uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.run_automation_rules(uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.run_automation_rules(uuid, text, text, uuid, uuid) TO service_role;
  END IF;

  IF to_regprocedure('public.process_hourly_leave_attendance_single(uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.process_hourly_leave_attendance_single(uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.process_hourly_leave_attendance_single(uuid) TO service_role;
  END IF;

  IF to_regprocedure('public.auto_clockout_for_hourly_leaves()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.auto_clockout_for_hourly_leaves() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.auto_clockout_for_hourly_leaves() TO service_role;
  END IF;

  IF to_regprocedure('public.recalculate_attendance_lateness(uuid,uuid,date)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.recalculate_attendance_lateness(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.recalculate_attendance_lateness(uuid, uuid, date) TO service_role;
  END IF;

  IF to_regprocedure('public.reconcile_daily_logs_hours_cap(uuid,uuid,date)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.reconcile_daily_logs_hours_cap(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.reconcile_daily_logs_hours_cap(uuid, uuid, date) TO service_role;
  END IF;

  IF to_regprocedure('public.cleanup_expired_remote_access()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.cleanup_expired_remote_access() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.cleanup_expired_remote_access() TO service_role;
  END IF;

  IF to_regprocedure('public.run_scheduled_automations()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.run_scheduled_automations() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.run_scheduled_automations() TO service_role;
  END IF;
END $$;
