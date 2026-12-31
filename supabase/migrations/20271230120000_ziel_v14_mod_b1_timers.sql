-- ============================================================================
-- Ziel One (v1.4) — Module B1 (E1-T06): Authoritative Task Timer Commands
-- ----------------------------------------------------------------------------
-- Depends On: 20271230000000 (core schema), 20271230010000 (core helpers)
--
-- - start / pause / resume / complete keep their names and return type. Each
--   gains an optional p_idempotency_key, so existing callers keep working.
-- - switch_task_timer is new: stop A, save A's draft log and start B in one
--   transaction. Any failure leaves timer A running.
-- - Every command takes the employee lock, uses the server clock, and raises
--   the shared v1.4 error codes.
-- - trg_sync_timer_obligation keeps logging_obligations in step with timers.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Keep logging_obligations in step with task_timer_sessions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_sync_timer_obligation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ob public.logging_obligations;
BEGIN
  -- Stopped with time on it: a log is now owed. Also covers the older auto-pause
  -- triggers (clock-out, task done, timer disabled), which do not create one.
  IF OLD.status = 'running' AND NEW.status IN ('paused', 'completed') AND NEW.accumulated_seconds > 0 THEN
    INSERT INTO public.logging_obligations (
      tenant_id, user_id, attendance_id, timer_session_id, project_id, task_id,
      original_work_date, captured_seconds, status
    )
    VALUES (
      NEW.tenant_id, NEW.user_id, NEW.attendance_id, NEW.id, NEW.project_id, NEW.task_id,
      NEW.work_date, NEW.accumulated_seconds, 'PENDING_LOG'
    )
    ON CONFLICT (tenant_id, timer_session_id) DO NOTHING;

  -- Log saved: the obligation is met, and the log keeps the exact seconds
  ELSIF OLD.status IN ('paused', 'completed') AND NEW.status = 'logged' THEN
    SELECT * INTO v_ob
    FROM public.logging_obligations
    WHERE tenant_id = NEW.tenant_id AND timer_session_id = NEW.id
    FOR UPDATE;

    IF v_ob.status IN ('MISSED_LOG', 'RECONCILED') THEN
      PERFORM public._raise_domain_error(
        'LOG_DEADLINE_EXPIRED',
        'The time to log this task has passed. It is now with your reviewer.'
      );
    END IF;

    UPDATE public.logging_obligations
    SET status = 'DRAFT_SAVED', version = version + 1, updated_at = public._server_now()
    WHERE id = v_ob.id;

    UPDATE public.daily_logs
    SET timer_session_id = NEW.id,
        attendance_id = COALESCE(NEW.attendance_id, v_ob.attendance_id),
        obligation_id = v_ob.id,
        exact_seconds = NEW.accumulated_seconds,
        source = 'TIMER'
    WHERE id = NEW.daily_log_id AND tenant_id = NEW.tenant_id;

  -- Draft deleted: the log is owed again
  ELSIF OLD.status = 'logged' AND NEW.status IN ('paused', 'completed') THEN
    UPDATE public.logging_obligations
    SET status = 'PENDING_LOG', version = version + 1, updated_at = public._server_now()
    WHERE tenant_id = NEW.tenant_id AND timer_session_id = NEW.id AND status = 'DRAFT_SAVED';
  END IF;

  -- Task was resumed, finished or done: it is no longer waiting to be resumed
  IF OLD.is_resumable AND NOT NEW.is_resumable THEN
    UPDATE public.task_continuations
    SET state = 'ENDED', version = version + 1, updated_at = public._server_now()
    WHERE tenant_id = NEW.tenant_id AND user_id = NEW.user_id AND task_id = NEW.task_id
      AND state = 'RESUMABLE';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_timer_obligation ON public.task_timer_sessions;
CREATE TRIGGER trg_sync_timer_obligation
  AFTER UPDATE OF status, is_resumable ON public.task_timer_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_timer_obligation();

-- Timers already waiting for a log when this migration runs
INSERT INTO public.logging_obligations (
  tenant_id, user_id, attendance_id, timer_session_id, project_id, task_id,
  original_work_date, captured_seconds, status
)
SELECT tenant_id, user_id, attendance_id, id, project_id, task_id,
       work_date, accumulated_seconds, 'PENDING_LOG'
FROM public.task_timer_sessions
WHERE status IN ('paused', 'completed') AND accumulated_seconds > 0
ON CONFLICT (tenant_id, timer_session_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Internal: open session check, and starting a new timer segment
-- ----------------------------------------------------------------------------
-- Callers must already hold the employee lock.
CREATE OR REPLACE FUNCTION public._timer_require_open_session(p_tenant_id UUID, p_user_id UUID)
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.attendance;
BEGIN
  PERFORM public._enforce_employee_expiry(p_tenant_id, p_user_id);

  SELECT * INTO v_att
  FROM public.attendance
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND clock_in IS NOT NULL
    AND (status = 'CLOSING' OR (status = 'ACTIVE' AND clock_out IS NULL))
  ORDER BY clock_in DESC
  LIMIT 1;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error(
      'NO_ACTIVE_ATTENDANCE', 'Please clock in before starting or resuming a task timer.');
  END IF;

  IF v_att.status = 'CLOSING' THEN
    PERFORM public._raise_domain_error(
      'SESSION_CLOSING', 'Your session is closing. Finish your logs before starting another task.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendance_breaks
    WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND end_at IS NULL
  ) THEN
    PERFORM public._raise_domain_error('ON_BREAK', 'End your break before starting a task timer.');
  END IF;

  RETURN v_att;
END;
$$;

REVOKE ALL ON FUNCTION public._timer_require_open_session(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._timer_start_segment(
  p_tenant_id UUID,
  p_user_id UUID,
  p_task_id UUID
)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  v_att public.attendance;
  v_task RECORD;
  v_existing RECORD;
  v_created public.task_timer_sessions;
BEGIN
  v_att := public._timer_require_open_session(p_tenant_id, p_user_id);
  -- Role, account, timer setting and full-day leave
  PERFORM public._assert_task_timer_caller_can_run(p_user_id, p_tenant_id);

  -- Time already handed to a reviewer must not block new work
  UPDATE public.task_timer_sessions s
  SET status = 'stopped', is_resumable = false, updated_at = v_now
  FROM public.logging_obligations lo
  WHERE lo.tenant_id = s.tenant_id
    AND lo.timer_session_id = s.id
    AND lo.status IN ('MISSED_LOG', 'RECONCILED')
    AND s.tenant_id = p_tenant_id
    AND s.user_id = p_user_id
    AND s.status IN ('paused', 'completed');

  SELECT s.id, s.status, COALESCE(t.title, 'your task') AS title
    INTO v_existing
  FROM public.task_timer_sessions s
  LEFT JOIN public.tasks t ON t.id = s.task_id
  WHERE s.tenant_id = p_tenant_id
    AND s.user_id = p_user_id
    AND s.status IN ('running', 'paused', 'completed')
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.status = 'running' THEN
      PERFORM public._raise_domain_error(
        'TIMER_ALREADY_RUNNING',
        format('Only one task can run at a time. Please pause or finish "%s" first.', v_existing.title),
        jsonb_build_object('timer_session_id', v_existing.id));
    END IF;
    PERFORM public._raise_domain_error(
      'PENDING_LOG',
      format('Please first add the pending log entry for "%s" before starting another task.', v_existing.title),
      jsonb_build_object('timer_session_id', v_existing.id));
  END IF;

  SELECT t.id, t.project_id, t.assigned_to, ws.category AS status_category, p.status AS project_status
    INTO v_task
  FROM public.tasks t
  LEFT JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN public.workflow_statuses ws ON ws.id = t.status_id
  WHERE t.id = p_task_id AND t.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Task not found.');
  END IF;

  IF COALESCE(v_task.status_category, '') = 'done' THEN
    PERFORM public._raise_domain_error('TASK_UNAVAILABLE', 'Cannot start a timer on a completed task.');
  END IF;
  IF v_task.project_status IN ('completed', 'archived') THEN
    PERFORM public._raise_domain_error('TASK_UNAVAILABLE', 'This project is closed. You cannot start a timer on it.');
  END IF;

  IF v_task.assigned_to IS DISTINCT FROM p_user_id AND NOT EXISTS (
    SELECT 1 FROM public.task_collaborators tc
    WHERE tc.task_id = p_task_id AND tc.user_id = p_user_id AND tc.tenant_id = p_tenant_id
  ) THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You can only start a timer on tasks assigned to you.');
  END IF;

  UPDATE public.task_timer_sessions
  SET is_resumable = false, updated_at = v_now
  WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND task_id = p_task_id
    AND status = 'logged' AND is_resumable;

  -- Always a fresh segment from 0, so logged time is never counted twice
  INSERT INTO public.task_timer_sessions (
    tenant_id, user_id, project_id, task_id, attendance_id, work_date,
    status, is_resumable, started_at, last_resumed_at, accumulated_seconds
  )
  VALUES (
    p_tenant_id, p_user_id, v_task.project_id, p_task_id, v_att.id,
    (v_now AT TIME ZONE v_att.iana_timezone)::date,
    'running', false, v_now, v_now, 0
  )
  RETURNING * INTO v_created;

  PERFORM public._record_audit_event(
    p_tenant_id, p_user_id, 'timer.started', 'task_timer_sessions', v_created.id, 'START_TIMER',
    NULL, NULL, jsonb_build_object('status', 'running', 'task_id', p_task_id));

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public._timer_start_segment(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Identifies the caller and takes the employee lock. Returns the tenant.
CREATE OR REPLACE FUNCTION public._timer_begin_command()
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
BEGIN
  IF auth.uid() IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Access denied.');
  END IF;
  PERFORM public._acquire_employee_lock(v_tenant_id, auth.uid());
  RETURN v_tenant_id;
END;
$$;

REVOKE ALL ON FUNCTION public._timer_begin_command() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Commands. The old one-argument versions are dropped because two versions
--    with a default argument would be ambiguous to the API.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.start_task_timer(UUID);
CREATE OR REPLACE FUNCTION public.start_task_timer(p_task_id UUID, p_idempotency_key TEXT DEFAULT NULL)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public._timer_begin_command();
  v_hash TEXT := md5(COALESCE(p_task_id::text, ''));
  v_replay JSONB;
  v_result public.task_timer_sessions;
BEGIN
  v_replay := public._check_idempotency(v_tenant_id, v_user_id, 'START_TIMER', p_idempotency_key, v_hash);
  IF v_replay IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.task_timer_sessions, v_replay);
  END IF;

  v_result := public._timer_start_segment(v_tenant_id, v_user_id, p_task_id);

  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'START_TIMER', p_task_id::text, p_idempotency_key, v_hash, 200, to_jsonb(v_result));
  RETURN v_result;
END;
$$;

DROP FUNCTION IF EXISTS public.resume_task_timer(UUID);
CREATE OR REPLACE FUNCTION public.resume_task_timer(p_session_id UUID, p_idempotency_key TEXT DEFAULT NULL)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public._timer_begin_command();
  v_hash TEXT := md5(COALESCE(p_session_id::text, ''));
  v_replay JSONB;
  v_session public.task_timer_sessions;
  v_result public.task_timer_sessions;
BEGIN
  v_replay := public._check_idempotency(v_tenant_id, v_user_id, 'RESUME_TIMER', p_idempotency_key, v_hash);
  IF v_replay IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.task_timer_sessions, v_replay);
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id AND tenant_id = v_tenant_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Timer session not found.');
  END IF;
  IF v_session.status = 'paused' THEN
    PERFORM public._raise_domain_error(
      'PENDING_LOG', 'Please first add the pending log entry before resuming this task.',
      jsonb_build_object('timer_session_id', v_session.id));
  END IF;
  IF NOT (v_session.status = 'logged' AND v_session.is_resumable) THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This task is not in a resumable paused state.');
  END IF;

  v_result := public._timer_start_segment(v_tenant_id, v_user_id, v_session.task_id);

  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'RESUME_TIMER', p_session_id::text, p_idempotency_key, v_hash, 200, to_jsonb(v_result));
  RETURN v_result;
END;
$$;

-- Shared by pause and complete. Repeating either on a timer that has already
-- stopped returns that timer unchanged, so a second device gets no error.
CREATE OR REPLACE FUNCTION public._timer_stop(
  p_session_id UUID,
  p_command TEXT,
  p_reason TEXT,
  p_keep_resumable BOOLEAN,
  p_idempotency_key TEXT
)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public._timer_begin_command();
  v_hash TEXT := md5(COALESCE(p_session_id::text, ''));
  v_replay JSONB;
  v_result public.task_timer_sessions;
BEGIN
  v_replay := public._check_idempotency(v_tenant_id, v_user_id, p_command, p_idempotency_key, v_hash);
  IF v_replay IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.task_timer_sessions, v_replay);
  END IF;

  -- An overdue session freezes the timer at its cutoff, not at this click
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  SELECT * INTO v_result
  FROM public.task_timer_sessions
  WHERE id = p_session_id AND tenant_id = v_tenant_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Timer session not found.');
  END IF;
  IF v_result.status = 'logged' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This time has already been logged.');
  END IF;

  IF v_result.status = 'running' THEN
    PERFORM public._internal_freeze_active_timer(
      v_tenant_id, v_user_id, v_result.attendance_id, public._server_now(), p_reason, p_keep_resumable);
    SELECT * INTO v_result FROM public.task_timer_sessions WHERE id = p_session_id;
  END IF;

  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, p_command, p_session_id::text, p_idempotency_key, v_hash, 200, to_jsonb(v_result));
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public._timer_stop(UUID, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.pause_task_timer(UUID);
CREATE OR REPLACE FUNCTION public.pause_task_timer(p_session_id UUID, p_idempotency_key TEXT DEFAULT NULL)
RETURNS public.task_timer_sessions
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public._timer_stop(p_session_id, 'PAUSE_TIMER', 'PAUSE', true, p_idempotency_key);
$$;

DROP FUNCTION IF EXISTS public.complete_task_timer(UUID);
CREATE OR REPLACE FUNCTION public.complete_task_timer(p_session_id UUID, p_idempotency_key TEXT DEFAULT NULL)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result public.task_timer_sessions;
BEGIN
  v_result := public._timer_stop(p_session_id, 'COMPLETE_TIMER', 'FINISH', false, p_idempotency_key);
  IF v_result.status = 'paused' THEN
    PERFORM public._raise_domain_error(
      'PENDING_LOG', 'Please first add the pending log entry before finishing this task.',
      jsonb_build_object('timer_session_id', v_result.id));
  END IF;
  RETURN v_result;
END;
$$;

-- Stop A, save its draft log and start B. All of it happens, or none of it.
CREATE OR REPLACE FUNCTION public.switch_task_timer(
  p_from_session_id UUID,
  p_to_task_id UUID,
  p_category TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public._timer_begin_command();
  v_hash TEXT := md5(jsonb_build_array(p_from_session_id, p_to_task_id, p_category, p_description)::text);
  v_result JSONB;
  v_from public.task_timer_sessions;
  v_to public.task_timer_sessions;
  v_category TEXT;
  v_description TEXT := btrim(COALESCE(p_description, ''));
  v_log_id UUID;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'SWITCH_TIMER', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  PERFORM public._timer_require_open_session(v_tenant_id, v_user_id);

  SELECT * INTO v_from
  FROM public.task_timer_sessions
  WHERE id = p_from_session_id AND tenant_id = v_tenant_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Timer session not found.');
  END IF;
  IF v_from.status <> 'running' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This timer is no longer running. Refresh and try again.');
  END IF;
  IF v_from.task_id = p_to_task_id THEN
    PERFORM public._raise_domain_error('TIMER_ALREADY_RUNNING', 'This task is already running.');
  END IF;

  PERFORM public._internal_freeze_active_timer(
    v_tenant_id, v_user_id, v_from.attendance_id, public._server_now(), 'SWITCH', true);
  SELECT * INTO v_from FROM public.task_timer_sessions WHERE id = p_from_session_id;

  -- A timer stopped in its first second has nothing to log
  IF v_from.accumulated_seconds > 0 THEN
    IF char_length(v_description) NOT BETWEEN 10 AND 2000 THEN
      PERFORM public._raise_domain_error(
        'INVALID_DESCRIPTION', 'Describe what you did in 10 to 2,000 characters.');
    END IF;

    SELECT code INTO v_category
    FROM public.work_log_categories
    WHERE tenant_id = v_tenant_id AND is_active AND lower(btrim(code)) = lower(btrim(p_category));
    IF NOT FOUND THEN
      PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Please choose a valid category.');
    END IF;

    -- mark_task_timer_session_logged sets the real hours from the timer
    INSERT INTO public.daily_logs (
      tenant_id, user_id, project_id, task_id, category, hours, description, log_date, status, is_late
    )
    VALUES (
      v_tenant_id, v_user_id, v_from.project_id, v_from.task_id, v_category,
      GREATEST(1, ROUND(v_from.accumulated_seconds / 60.0)) / 60.0,
      v_description, v_from.work_date, 'draft', false
    )
    RETURNING id INTO v_log_id;

    v_from := public.mark_task_timer_session_logged(v_from.id, v_log_id, 0);
  END IF;

  v_to := public._timer_start_segment(v_tenant_id, v_user_id, p_to_task_id);

  v_result := jsonb_build_object(
    'stopped_session', to_jsonb(v_from), 'daily_log_id', v_log_id, 'session', to_jsonb(v_to));
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'SWITCH_TIMER', p_to_task_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.start_task_timer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resume_task_timer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pause_task_timer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_task_timer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.switch_task_timer(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_task_timer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_task_timer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pause_task_timer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_task_timer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.switch_task_timer(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
