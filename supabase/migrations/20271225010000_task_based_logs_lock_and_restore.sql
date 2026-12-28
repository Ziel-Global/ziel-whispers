-- ============================================================================
-- Task Based Logs (Phase 4): Server-Locked Hours & Draft-Delete Restoration
-- ----------------------------------------------------------------------------
-- 1. Updates `mark_task_timer_session_logged` to derive exact minute-precision
--    hours strictly server-side from `task_timer_sessions.accumulated_seconds`
--    (nearest minute, 1-minute minimum floor, 24-hour cap) and enforce
--    `hours`, `project_id`, and `task_id` on the linked `daily_logs` row.
-- 2. Adds `trg_lock_timer_linked_draft_fields` (BEFORE UPDATE on `daily_logs`)
--    so non-admin edits to a timer-linked draft can never tamper with its
--    locked `hours`, `project_id`, or `task_id`.
-- 3. Adds `trg_restore_task_timer_on_draft_delete` (BEFORE DELETE on
--    `daily_logs`) so deleting an unsubmitted timer-linked draft restores its
--    `task_timer_sessions` row back to `paused` (if resumable) or `completed`
--    (if finished) with original `accumulated_seconds` intact.
-- ============================================================================

-- 1. RPC: mark_task_timer_session_logged — server-derived hours enforcement
CREATE OR REPLACE FUNCTION public.mark_task_timer_session_logged(
  p_session_id UUID,
  p_daily_log_id UUID,
  p_logged_hours NUMERIC
)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_session public.task_timer_sessions;
  v_log RECORD;
  v_rounded_minutes INTEGER;
  v_enforced_hours NUMERIC(6,4);
  v_updated public.task_timer_sessions;
BEGIN
  IF v_user_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status NOT IN ('paused', 'completed') THEN
    RAISE EXCEPTION 'Only a paused or completed timer session can be marked as logged.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT dl.id, dl.status
    INTO v_log
  FROM public.daily_logs dl
  WHERE dl.id = p_daily_log_id
    AND dl.tenant_id = v_tenant_id
    AND dl.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated daily log not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Derive exact hours strictly from server-recorded accumulated_seconds
  -- (nearest minute, minimum 1 minute, maximum 24 hours). Ignores p_logged_hours.
  v_rounded_minutes := LEAST(
    1440,
    GREATEST(1, ROUND(GREATEST(0, COALESCE(v_session.accumulated_seconds, 0)) / 60.0)::INTEGER)
  );
  v_enforced_hours := ROUND((v_rounded_minutes::NUMERIC / 60.0), 4);

  -- Enforce locked duration, project, and task on the daily log row itself
  UPDATE public.daily_logs
  SET hours = v_enforced_hours,
      project_id = v_session.project_id,
      task_id = v_session.task_id
  WHERE id = p_daily_log_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id;

  -- Mark timer session as logged (preserving is_resumable for paused sessions)
  UPDATE public.task_timer_sessions
  SET status = 'logged',
      daily_log_id = p_daily_log_id,
      logged_hours = v_enforced_hours,
      logged_at = now(),
      ended_at = COALESCE(ended_at, now()),
      updated_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_task_timer_session_logged(UUID, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_task_timer_session_logged(UUID, UUID, NUMERIC) TO authenticated;

-- 2. Trigger: Lock hours, project_id, and task_id on timer-linked draft edits
CREATE OR REPLACE FUNCTION public.trg_fn_lock_timer_linked_draft_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_linked RECORD;
  v_caller_role TEXT;
BEGIN
  IF OLD.status = 'draft' THEN
    SELECT s.project_id, s.task_id, s.logged_hours
      INTO v_linked
    FROM public.task_timer_sessions s
    WHERE s.tenant_id = OLD.tenant_id
      AND s.daily_log_id = OLD.id
      AND s.status = 'logged'
    LIMIT 1;

    IF FOUND THEN
      SELECT u.role INTO v_caller_role
      FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = OLD.tenant_id;

      IF COALESCE(v_caller_role, '') <> 'admin' THEN
        NEW.hours := COALESCE(v_linked.logged_hours, OLD.hours);
        NEW.project_id := v_linked.project_id;
        NEW.task_id := v_linked.task_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_timer_linked_draft_fields ON public.daily_logs;
CREATE TRIGGER trg_lock_timer_linked_draft_fields
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_lock_timer_linked_draft_fields();

-- 3. Trigger: Restore linked timer session when an unsubmitted draft is deleted
CREATE OR REPLACE FUNCTION public.trg_fn_restore_task_timer_on_draft_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.task_timer_sessions;
  v_conflict RECORD;
  v_user_active BOOLEAN := false;
BEGIN
  IF OLD.status <> 'draft' THEN
    RETURN OLD;
  END IF;

  -- Skip restoration if the owning user no longer exists / is being cascade-deleted
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = OLD.user_id
      AND u.status = 'active'
  ) INTO v_user_active;

  IF NOT v_user_active THEN
    RETURN OLD;
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions s
  WHERE s.tenant_id = OLD.tenant_id
    AND s.daily_log_id = OLD.id
    AND s.status = 'logged'
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN OLD;
  END IF;

  -- Guard against violating uq_task_timer_single_active_per_user
  SELECT s.id, s.status
    INTO v_conflict
  FROM public.task_timer_sessions s
  WHERE s.tenant_id = OLD.tenant_id
    AND s.user_id = OLD.user_id
    AND s.id <> v_session.id
    AND s.status IN ('running', 'paused', 'completed')
  LIMIT 1;

  IF FOUND THEN
    IF v_conflict.status = 'running' THEN
      RAISE EXCEPTION 'Please pause or finish your running task timer before deleting this timer-linked draft.'
        USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'You already have a pending unlogged timer session. Please add its log entry before deleting another timer-linked draft.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.task_timer_sessions
  SET status = CASE WHEN v_session.is_resumable THEN 'paused' ELSE 'completed' END,
      daily_log_id = NULL,
      logged_hours = NULL,
      logged_at = NULL,
      ended_at = CASE WHEN v_session.is_resumable THEN NULL ELSE COALESCE(v_session.ended_at, now()) END,
      updated_at = now()
  WHERE id = v_session.id;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_restore_task_timer_on_draft_delete ON public.daily_logs;
CREATE TRIGGER trg_restore_task_timer_on_draft_delete
  BEFORE DELETE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_restore_task_timer_on_draft_delete();
