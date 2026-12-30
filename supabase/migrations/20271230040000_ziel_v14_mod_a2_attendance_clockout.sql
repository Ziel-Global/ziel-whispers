-- ============================================================================
-- Ziel One — Chunk 6 (E1-T05): Early Clock-Out (Wrap-Up Grace Window),
-- Breaks & Sign-Out Safe Pause
-- ----------------------------------------------------------------------------
-- Depends On: Chunk 1 (E1-T01), Chunk 2 (E1-T02), Chunk 4 (E1-T03), Chunk 5 (E1-T04)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Preview Clock-Out RPC (Shows running timer, active break, pending logs, drafts)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_clock_out(
  p_attendance_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_has_att BOOLEAN := false;
  v_timer public.task_timer_sessions;
  v_has_timer BOOLEAN := false;
  v_timer_task_title TEXT := NULL;
  v_timer_project_name TEXT := NULL;
  v_timer_live_secs INTEGER := 0;
  v_break public.attendance_breaks;
  v_has_break BOOLEAN := false;
  v_pending JSONB := '[]'::jsonb;
  v_pending_count INTEGER := 0;
  v_draft_count INTEGER := 0;
  v_valid_draft_count INTEGER := 0;
  v_cutoff TIMESTAMPTZ;
  v_grace_mins INTEGER := 5;
  v_auto_submit BOOLEAN := true;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  IF p_attendance_id IS NOT NULL THEN
    SELECT * INTO v_att
    FROM public.attendance
    WHERE id = p_attendance_id
      AND tenant_id = v_tenant_id
      AND user_id = v_user_id;
    v_has_att := FOUND;
  ELSE
    SELECT * INTO v_att
    FROM public.attendance
    WHERE tenant_id = v_tenant_id
      AND user_id = v_user_id
      AND status IN ('ACTIVE', 'CLOSING')
    ORDER BY clock_in DESC NULLS LAST
    LIMIT 1;
    v_has_att := FOUND;
  END IF;

  IF NOT v_has_att THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'No active working session found.');
  END IF;

  IF v_att.status = 'CLOSED' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'This working session is already closed.');
  END IF;

  v_cutoff := LEAST(
    COALESCE(v_att.effective_end_at, v_att.confirmed_end_at, v_att.max_end_at, v_now),
    COALESCE(v_att.max_end_at, v_att.confirmed_end_at, v_now),
    v_now
  );

  -- Running timer check
  SELECT * INTO v_timer
  FROM public.task_timer_sessions
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status = 'running'
  ORDER BY started_at DESC
  LIMIT 1;
  v_has_timer := FOUND;

  IF v_has_timer THEN
    SELECT t.title, p.name
      INTO v_timer_task_title, v_timer_project_name
    FROM public.tasks t
    LEFT JOIN public.projects p ON p.id = t.project_id
    WHERE t.id = v_timer.task_id;

    v_timer_live_secs := GREATEST(
      0,
      COALESCE(v_timer.accumulated_seconds, 0) +
      GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_cutoff - COALESCE(v_timer.last_resumed_at, v_timer.started_at))))::INTEGER)
    );
  END IF;

  -- Active break check
  SELECT * INTO v_break
  FROM public.attendance_breaks
  WHERE tenant_id = v_tenant_id
    AND attendance_id = v_att.id
    AND end_at IS NULL
  ORDER BY start_at DESC
  LIMIT 1;
  v_has_break := FOUND;

  -- Pending logging obligations for this session
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', lo.id,
          'timer_session_id', lo.timer_session_id,
          'project_id', lo.project_id,
          'task_id', lo.task_id,
          'task_title', t.title,
          'project_name', p.name,
          'original_work_date', lo.original_work_date,
          'captured_seconds', lo.captured_seconds,
          'deadline_at', lo.deadline_at
        )
        ORDER BY lo.created_at ASC
      ),
      '[]'::jsonb
    ),
    COUNT(*)
  INTO v_pending, v_pending_count
  FROM public.logging_obligations lo
  LEFT JOIN public.tasks t ON t.id = lo.task_id
  LEFT JOIN public.projects p ON p.id = lo.project_id
  WHERE lo.tenant_id = v_tenant_id
    AND lo.user_id = v_user_id
    AND lo.status = 'PENDING_LOG'
    AND (lo.attendance_id = v_att.id OR lo.attendance_id IS NULL);

  -- Drafts linked to this session
  SELECT
    COUNT(*),
    COUNT(*) FILTER (
      WHERE char_length(btrim(COALESCE(dl.category, ''))) > 0
        AND char_length(btrim(COALESCE(dl.description, ''))) >= 10
        AND COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER) > 0
    )
  INTO v_draft_count, v_valid_draft_count
  FROM public.daily_logs dl
  WHERE dl.tenant_id = v_tenant_id
    AND dl.user_id = v_user_id
    AND dl.status = 'draft'
    AND dl.voided_at IS NULL
    AND (
      dl.attendance_id = v_att.id
      OR dl.timer_session_id IN (
        SELECT s.id FROM public.task_timer_sessions s
        WHERE s.tenant_id = v_tenant_id AND s.attendance_id = v_att.id
      )
    );

  v_grace_mins := COALESCE((v_att.policy_snapshot ->> 'log_grace_minutes')::INTEGER, 5);
  v_auto_submit := COALESCE((v_att.policy_snapshot ->> 'auto_submit_valid_drafts')::BOOLEAN, true);

  RETURN jsonb_build_object(
    'server_now', v_now,
    'attendance_id', v_att.id,
    'status', v_att.status,
    'version', v_att.version,
    'clock_in', v_att.clock_in,
    'confirmed_end_at', v_att.confirmed_end_at,
    'max_end_at', v_att.max_end_at,
    'effective_end_at', v_att.effective_end_at,
    'logging_deadline_at', v_att.logging_deadline_at,
    'iana_timezone', COALESCE(v_att.iana_timezone, 'Asia/Karachi'),
    'has_running_timer', v_has_timer,
    'running_timer', CASE
      WHEN v_has_timer THEN jsonb_build_object(
        'id', v_timer.id,
        'task_id', v_timer.task_id,
        'project_id', v_timer.project_id,
        'task_title', v_timer_task_title,
        'project_name', v_timer_project_name,
        'live_seconds', v_timer_live_secs
      )
      ELSE NULL
    END,
    'has_active_break', v_has_break,
    'active_break', CASE
      WHEN v_has_break THEN jsonb_build_object(
        'id', v_break.id,
        'start_at', v_break.start_at,
        'elapsed_seconds', GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_cutoff - v_break.start_at)))::INTEGER)
      )
      ELSE NULL
    END,
    'pending_obligations', v_pending,
    'pending_count', v_pending_count,
    'draft_count', v_draft_count,
    'valid_draft_count', v_valid_draft_count,
    'log_grace_minutes', v_grace_mins,
    'auto_submit_valid_drafts', v_auto_submit,
    'requires_confirmation', (v_has_timer OR v_has_break OR v_pending_count > 0 OR v_att.status = 'CLOSING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_clock_out(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_clock_out(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Confirm Clock-Out RPC (Freezes at server instant -> CLOSING grace or CLOSED)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_clock_out(
  p_attendance_id UUID,
  p_expected_version INTEGER DEFAULT NULL,
  p_timer_action TEXT DEFAULT 'PAUSE',
  p_confirm BOOLEAN DEFAULT false,
  p_submit_drafts BOOLEAN DEFAULT false,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_has_timer BOOLEAN := false;
  v_has_break BOOLEAN := false;
  v_pending_before INTEGER := 0;
  v_pending_after INTEGER := 0;
  v_freeze_at TIMESTAMPTZ;
  v_frozen JSONB := NULL;
  v_grace_mins INTEGER := 5;
  v_deadline TIMESTAMPTZ;
  v_clean_timer_action TEXT := upper(btrim(COALESCE(p_timer_action, 'PAUSE')));
  v_payload_hash TEXT;
  v_cached JSONB;
  v_ob public.logging_obligations;
  v_reviewer_id UUID;
  v_missed_count INTEGER := 0;
  v_close_res JSONB := NULL;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  IF p_attendance_id IS NULL THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session ID is required.');
  END IF;

  IF v_clean_timer_action NOT IN ('PAUSE', 'STOP') THEN
    v_clean_timer_action := 'PAUSE';
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(
    p_attendance_id::text || '|' ||
    COALESCE(p_expected_version::text, '') || '|' ||
    v_clean_timer_action || '|' ||
    COALESCE(p_confirm::text, 'false') || '|' ||
    COALESCE(p_submit_drafts::text, 'false')
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_user_id,
    'CONFIRM_CLOCK_OUT',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session not found.');
  END IF;

  IF v_att.status = 'CLOSED' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'This working session is already closed.');
  END IF;

  IF p_expected_version IS NOT NULL AND v_att.version <> p_expected_version THEN
    PERFORM public._raise_domain_error(
      'STALE_STATE',
      'Your session changed on another tab or device. Refresh and try again.',
      jsonb_build_object('expected_version', p_expected_version, 'current_version', v_att.version)
    );
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.task_timer_sessions
    WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND status = 'running'
  ) INTO v_has_timer;

  SELECT EXISTS (
    SELECT 1 FROM public.attendance_breaks
    WHERE tenant_id = v_tenant_id AND attendance_id = v_att.id AND end_at IS NULL
  ) INTO v_has_break;

  SELECT COUNT(*) INTO v_pending_before
  FROM public.logging_obligations
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status = 'PENDING_LOG'
    AND (attendance_id = v_att.id OR attendance_id IS NULL);

  IF NOT COALESCE(p_confirm, false) AND (v_has_timer OR v_has_break OR v_pending_before > 0) THEN
    PERFORM public._raise_domain_error(
      'CONFIRM_REQUIRED',
      'Please review your active timer, break, or pending work logs before confirming clock-out.',
      jsonb_build_object(
        'attendance_id', v_att.id,
        'version', v_att.version,
        'has_running_timer', v_has_timer,
        'has_active_break', v_has_break,
        'pending_count', v_pending_before
      )
    );
  END IF;

  -- Compute exact authoritative freeze instant
  v_freeze_at := COALESCE(
    v_att.effective_end_at,
    LEAST(
      v_now,
      COALESCE(v_att.confirmed_end_at, v_now),
      COALESCE(v_att.max_end_at, v_now)
    )
  );
  IF v_att.clock_in IS NOT NULL AND v_freeze_at < v_att.clock_in THEN
    v_freeze_at := date_trunc('second', v_att.clock_in);
  END IF;

  -- Close any open break at exact freeze instant
  IF v_has_break THEN
    UPDATE public.attendance_breaks
    SET end_at = GREATEST(start_at, v_freeze_at),
        closure_reason = 'CLOCK_OUT',
        version = version + 1,
        updated_at = v_now
    WHERE tenant_id = v_tenant_id
      AND attendance_id = v_att.id
      AND end_at IS NULL;
  END IF;

  -- Freeze any running task timer at exact freeze instant
  IF v_has_timer THEN
    v_frozen := public._internal_freeze_active_timer(
      v_tenant_id,
      v_user_id,
      v_att.id,
      v_freeze_at,
      'CLOCK_OUT',
      (v_clean_timer_action <> 'STOP')
    );
  END IF;

  -- Re-count pending obligations after freezing active timer
  SELECT COUNT(*) INTO v_pending_after
  FROM public.logging_obligations
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status = 'PENDING_LOG'
    AND (attendance_id = v_att.id OR attendance_id IS NULL);

  v_grace_mins := COALESCE((v_att.policy_snapshot ->> 'log_grace_minutes')::INTEGER, 5);

  -- Branch A: No pending logs -> close immediately
  IF v_pending_after = 0 THEN
    v_close_res := public._internal_close_attendance(
      v_tenant_id,
      v_user_id,
      v_att.id,
      v_freeze_at,
      'EXPLICIT_CLOCK_OUT',
      COALESCE(p_submit_drafts, false),
      p_idempotency_key,
      v_user_id
    );

    v_response := jsonb_build_object(
      'status', 'CLOSED',
      'attendance_id', v_att.id,
      'effective_end_at', v_freeze_at,
      'frozen_timer', v_frozen,
      'closed_result', v_close_res,
      'state', public.get_canonical_work_state()
    );

  -- Branch B: Pending logs exist and grace window > 0 -> enter/stay in CLOSING grace window
  ELSIF v_grace_mins > 0 THEN
    v_deadline := COALESCE(v_att.logging_deadline_at, v_now + make_interval(mins => v_grace_mins));

    UPDATE public.attendance
    SET status = 'CLOSING',
        effective_end_at = v_freeze_at,
        logging_deadline_at = v_deadline,
        explicit_submit_flag = COALESCE(explicit_submit_flag, false) OR COALESCE(p_submit_drafts, false),
        closure_reason = COALESCE(closure_reason, 'EXPLICIT_CLOCK_OUT'),
        version = v_att.version + 1
    WHERE id = v_att.id;

    UPDATE public.logging_obligations
    SET attendance_id = COALESCE(attendance_id, v_att.id),
        deadline_at = LEAST(COALESCE(deadline_at, v_deadline), v_deadline),
        updated_at = v_now
    WHERE tenant_id = v_tenant_id
      AND user_id = v_user_id
      AND status = 'PENDING_LOG'
      AND (attendance_id = v_att.id OR attendance_id IS NULL);

    PERFORM public._record_audit_event(
      v_tenant_id,
      v_user_id,
      'attendance.entered_closing',
      'attendance',
      v_att.id,
      'CONFIRM_CLOCK_OUT',
      p_idempotency_key,
      jsonb_build_object('status', v_att.status, 'version', v_att.version),
      jsonb_build_object(
        'status', 'CLOSING',
        'effective_end_at', v_freeze_at,
        'logging_deadline_at', v_deadline,
        'pending_count', v_pending_after
      ),
      'Clock-out confirmed; wrap-up logging grace window started.'
    );

    PERFORM public._enqueue_outbox(
      v_tenant_id,
      'attendance.closing_started',
      'attendance',
      v_att.id::text,
      jsonb_build_object(
        'user_id', v_user_id,
        'attendance_id', v_att.id,
        'effective_end_at', v_freeze_at,
        'logging_deadline_at', v_deadline,
        'pending_count', v_pending_after
      )
    );

    v_response := jsonb_build_object(
      'status', 'CLOSING',
      'attendance_id', v_att.id,
      'effective_end_at', v_freeze_at,
      'logging_deadline_at', v_deadline,
      'pending_count', v_pending_after,
      'frozen_timer', v_frozen,
      'state', public.get_canonical_work_state()
    );

  -- Branch C: Grace window = 0 -> unresolved captures immediately become MISSED_LOG
  ELSE
    v_reviewer_id := public._resolve_exception_reviewer(v_tenant_id, v_user_id);

    FOR v_ob IN
      SELECT * FROM public.logging_obligations
      WHERE tenant_id = v_tenant_id
        AND user_id = v_user_id
        AND status = 'PENDING_LOG'
        AND (attendance_id = v_att.id OR attendance_id IS NULL)
      FOR UPDATE
    LOOP
      UPDATE public.logging_obligations
      SET status = 'MISSED_LOG',
          attendance_id = COALESCE(attendance_id, v_att.id),
          deadline_at = v_now,
          version = version + 1,
          updated_at = v_now
      WHERE id = v_ob.id;

      INSERT INTO public.reconciliation_cases (
        tenant_id,
        user_id,
        attendance_id,
        timer_session_id,
        obligation_id,
        project_id,
        task_id,
        exception_type,
        original_work_date,
        captured_seconds,
        capture_reason,
        review_state,
        assigned_reviewer_id
      )
      VALUES (
        v_tenant_id,
        v_user_id,
        v_att.id,
        v_ob.timer_session_id,
        v_ob.id,
        v_ob.project_id,
        v_ob.task_id,
        'MISSED_LOG_CLOCK_OUT',
        v_ob.original_work_date,
        v_ob.captured_seconds,
        'Clocked out with zero-minute grace window and pending work log.',
        'OPEN',
        v_reviewer_id
      )
      ON CONFLICT DO NOTHING;

      v_missed_count := v_missed_count + 1;
    END LOOP;

    v_close_res := public._internal_close_attendance(
      v_tenant_id,
      v_user_id,
      v_att.id,
      v_freeze_at,
      'EXCEPTION_CLOSURE',
      COALESCE(p_submit_drafts, false),
      p_idempotency_key,
      v_user_id
    );

    v_response := jsonb_build_object(
      'status', 'CLOSED',
      'attendance_id', v_att.id,
      'effective_end_at', v_freeze_at,
      'missed_count', v_missed_count,
      'frozen_timer', v_frozen,
      'closed_result', v_close_res,
      'state', public.get_canonical_work_state()
    );
  END IF;

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'CONFIRM_CLOCK_OUT',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_clock_out(UUID, INTEGER, TEXT, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_clock_out(UUID, INTEGER, TEXT, BOOLEAN, BOOLEAN, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Secondary Escape Hatch: Close With Missed Log (Destructive, Audited)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_with_missed_log(
  p_attendance_id UUID,
  p_expected_version INTEGER DEFAULT NULL,
  p_confirm BOOLEAN DEFAULT false,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_freeze_at TIMESTAMPTZ;
  v_frozen JSONB := NULL;
  v_ob public.logging_obligations;
  v_reviewer_id UUID;
  v_missed_count INTEGER := 0;
  v_close_res JSONB := NULL;
  v_payload_hash TEXT;
  v_cached JSONB;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  IF NOT COALESCE(p_confirm, false) THEN
    PERFORM public._raise_domain_error(
      'CONFIRM_REQUIRED',
      'Explicit confirmation is required to close your session with unresolved pending logs marked as Missed Logs.'
    );
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(
    COALESCE(p_attendance_id::text, '') || '|' ||
    COALESCE(p_expected_version::text, '') || '|close_with_missed_log'
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_user_id,
    'CLOSE_WITH_MISSED_LOG',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session not found.');
  END IF;

  IF v_att.status = 'CLOSED' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'This working session is already closed.');
  END IF;

  IF p_expected_version IS NOT NULL AND v_att.version <> p_expected_version THEN
    PERFORM public._raise_domain_error(
      'STALE_STATE',
      'Your session changed on another tab or device. Refresh and try again.',
      jsonb_build_object('expected_version', p_expected_version, 'current_version', v_att.version)
    );
  END IF;

  v_freeze_at := COALESCE(
    v_att.effective_end_at,
    LEAST(v_now, COALESCE(v_att.confirmed_end_at, v_now), COALESCE(v_att.max_end_at, v_now))
  );
  IF v_att.clock_in IS NOT NULL AND v_freeze_at < v_att.clock_in THEN
    v_freeze_at := date_trunc('second', v_att.clock_in);
  END IF;

  -- Close any open break and freeze any running timer
  UPDATE public.attendance_breaks
  SET end_at = GREATEST(start_at, v_freeze_at),
      closure_reason = 'CLOCK_OUT',
      version = version + 1,
      updated_at = v_now
  WHERE tenant_id = v_tenant_id
    AND attendance_id = v_att.id
    AND end_at IS NULL;

  v_frozen := public._internal_freeze_active_timer(
    v_tenant_id,
    v_user_id,
    v_att.id,
    v_freeze_at,
    'CLOCK_OUT',
    true
  );

  v_reviewer_id := public._resolve_exception_reviewer(v_tenant_id, v_user_id);

  FOR v_ob IN
    SELECT * FROM public.logging_obligations
    WHERE tenant_id = v_tenant_id
      AND user_id = v_user_id
      AND status = 'PENDING_LOG'
      AND (attendance_id = v_att.id OR attendance_id IS NULL)
    FOR UPDATE
  LOOP
    UPDATE public.logging_obligations
    SET status = 'MISSED_LOG',
        attendance_id = COALESCE(attendance_id, v_att.id),
        deadline_at = COALESCE(deadline_at, v_now),
        version = version + 1,
        updated_at = v_now
    WHERE id = v_ob.id;

    INSERT INTO public.reconciliation_cases (
      tenant_id,
      user_id,
      attendance_id,
      timer_session_id,
      obligation_id,
      project_id,
      task_id,
      exception_type,
      original_work_date,
      captured_seconds,
      capture_reason,
      review_state,
      assigned_reviewer_id
    )
    VALUES (
      v_tenant_id,
      v_user_id,
      v_att.id,
      v_ob.timer_session_id,
      v_ob.id,
      v_ob.project_id,
      v_ob.task_id,
      'MISSED_LOG_CLOCK_OUT',
      v_ob.original_work_date,
      v_ob.captured_seconds,
      'Employee explicitly closed session with unresolved pending work log.',
      'OPEN',
      v_reviewer_id
    )
    ON CONFLICT DO NOTHING;

    v_missed_count := v_missed_count + 1;
  END LOOP;

  v_close_res := public._internal_close_attendance(
    v_tenant_id,
    v_user_id,
    v_att.id,
    v_freeze_at,
    'EXCEPTION_CLOSURE',
    false,
    p_idempotency_key,
    v_user_id
  );

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_user_id,
    'attendance.closed_with_missed_log',
    'attendance',
    v_att.id,
    'CLOSE_WITH_MISSED_LOG',
    p_idempotency_key,
    jsonb_build_object('status', v_att.status, 'version', v_att.version),
    jsonb_build_object('status', 'CLOSED', 'missed_count', v_missed_count, 'effective_end_at', v_freeze_at),
    'Employee explicitly closed session with missed log(s).'
  );

  v_response := jsonb_build_object(
    'status', 'CLOSED',
    'attendance_id', v_att.id,
    'effective_end_at', v_freeze_at,
    'missed_count', v_missed_count,
    'frozen_timer', v_frozen,
    'closed_result', v_close_res,
    'state', public.get_canonical_work_state()
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'CLOSE_WITH_MISSED_LOG',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.close_with_missed_log(UUID, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_with_missed_log(UUID, INTEGER, BOOLEAN, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Start Break RPC (Pauses running task timer; deducts break from net attendance)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_break(
  p_attendance_id UUID DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_has_att BOOLEAN := false;
  v_existing_break public.attendance_breaks;
  v_break public.attendance_breaks;
  v_frozen JSONB := NULL;
  v_breaks_enabled BOOLEAN := true;
  v_payload_hash TEXT;
  v_cached JSONB;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(COALESCE(p_attendance_id::text, '') || '|' || COALESCE(p_expected_version::text, '') || '|start_break');
  v_cached := public._check_idempotency(v_tenant_id, v_user_id, 'START_BREAK', p_idempotency_key, v_payload_hash);
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  IF p_attendance_id IS NOT NULL THEN
    SELECT * INTO v_att
    FROM public.attendance
    WHERE id = p_attendance_id AND tenant_id = v_tenant_id AND user_id = v_user_id
    FOR UPDATE;
    v_has_att := FOUND;
  ELSE
    SELECT * INTO v_att
    FROM public.attendance
    WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND status IN ('ACTIVE', 'CLOSING')
    ORDER BY clock_in DESC NULLS LAST
    LIMIT 1
    FOR UPDATE;
    v_has_att := FOUND;
  END IF;

  IF NOT v_has_att THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'You must be clocked in to start a break.');
  END IF;

  IF v_att.status = 'CLOSING' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSING', 'Cannot start a break while your session is in its wrap-up logging window.');
  END IF;

  IF v_att.status = 'CLOSED' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'This working session is already closed.');
  END IF;

  IF p_expected_version IS NOT NULL AND v_att.version <> p_expected_version THEN
    PERFORM public._raise_domain_error(
      'STALE_STATE',
      'Your session changed on another tab or device. Refresh and try again.',
      jsonb_build_object('expected_version', p_expected_version, 'current_version', v_att.version)
    );
  END IF;

  v_breaks_enabled := COALESCE((v_att.policy_snapshot ->> 'breaks_enabled')::BOOLEAN, true);
  IF NOT v_breaks_enabled THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Break tracking is not enabled in your working policy.');
  END IF;

  SELECT * INTO v_existing_break
  FROM public.attendance_breaks
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND end_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    PERFORM public._raise_domain_error(
      'BREAK_ALREADY_OPEN',
      'You are already on an active break.',
      jsonb_build_object('break_id', v_existing_break.id, 'start_at', v_existing_break.start_at)
    );
  END IF;

  -- Safely pause any running task timer before starting the break
  v_frozen := public._internal_freeze_active_timer(
    v_tenant_id,
    v_user_id,
    v_att.id,
    v_now,
    'BREAK',
    true
  );

  INSERT INTO public.attendance_breaks (
    tenant_id,
    attendance_id,
    user_id,
    start_at
  )
  VALUES (
    v_tenant_id,
    v_att.id,
    v_user_id,
    v_now
  )
  RETURNING * INTO v_break;

  UPDATE public.attendance
  SET version = v_att.version + 1
  WHERE id = v_att.id;

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_user_id,
    'attendance.break_started',
    'attendance_breaks',
    v_break.id,
    'START_BREAK',
    p_idempotency_key,
    NULL,
    to_jsonb(v_break),
    NULL,
    jsonb_build_object('attendance_id', v_att.id, 'paused_timer', v_frozen)
  );

  v_response := jsonb_build_object(
    'break', to_jsonb(v_break),
    'frozen_timer', v_frozen,
    'state', public.get_canonical_work_state()
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'START_BREAK',
    v_break.id::text,
    p_idempotency_key,
    v_payload_hash,
    201,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.start_break(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_break(UUID, INTEGER, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. End Break RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.end_break(
  p_break_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_break public.attendance_breaks;
  v_has_break BOOLEAN := false;
  v_att public.attendance;
  v_has_att BOOLEAN := false;
  v_end_at TIMESTAMPTZ;
  v_duration_secs INTEGER := 0;
  v_payload_hash TEXT;
  v_cached JSONB;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(COALESCE(p_break_id::text, '') || '|end_break');
  v_cached := public._check_idempotency(v_tenant_id, v_user_id, 'END_BREAK', p_idempotency_key, v_payload_hash);
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  IF p_break_id IS NOT NULL THEN
    SELECT * INTO v_break
    FROM public.attendance_breaks
    WHERE id = p_break_id AND tenant_id = v_tenant_id AND user_id = v_user_id
    FOR UPDATE;
    v_has_break := FOUND;
  ELSE
    SELECT * INTO v_break
    FROM public.attendance_breaks
    WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND end_at IS NULL
    ORDER BY start_at DESC
    LIMIT 1
    FOR UPDATE;
    v_has_break := FOUND;
  END IF;

  IF NOT v_has_break OR v_break.end_at IS NOT NULL THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'No active break found to end.');
  END IF;

  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = v_break.attendance_id AND tenant_id = v_tenant_id
  FOR UPDATE;
  v_has_att := FOUND;

  v_end_at := v_now;
  IF v_has_att THEN
    v_end_at := LEAST(
      v_now,
      COALESCE(v_att.effective_end_at, v_now),
      COALESCE(v_att.confirmed_end_at, v_now),
      COALESCE(v_att.max_end_at, v_now)
    );
  END IF;
  v_end_at := GREATEST(v_break.start_at, date_trunc('second', v_end_at));

  UPDATE public.attendance_breaks
  SET end_at = v_end_at,
      closure_reason = 'MANUAL',
      version = v_break.version + 1,
      updated_at = v_now
  WHERE id = v_break.id
  RETURNING * INTO v_break;

  IF v_has_att THEN
    UPDATE public.attendance
    SET version = v_att.version + 1
    WHERE id = v_att.id;
  END IF;

  v_duration_secs := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_break.end_at - v_break.start_at)))::INTEGER);

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_user_id,
    'attendance.break_ended',
    'attendance_breaks',
    v_break.id,
    'END_BREAK',
    p_idempotency_key,
    jsonb_build_object('end_at', NULL),
    to_jsonb(v_break),
    NULL,
    jsonb_build_object('attendance_id', v_break.attendance_id, 'duration_seconds', v_duration_secs)
  );

  v_response := jsonb_build_object(
    'break', to_jsonb(v_break),
    'duration_seconds', v_duration_secs,
    'state', public.get_canonical_work_state()
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'END_BREAK',
    v_break.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.end_break(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_break(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Sign-Out Safe Pause RPC (Pauses running timer; does NOT silently clock out)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.safe_pause_on_signout(
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_has_att BOOLEAN := false;
  v_frozen JSONB := NULL;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RETURN jsonb_build_object('paused', false, 'attendance_remains_open', false);
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  SELECT * INTO v_att
  FROM public.attendance
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status IN ('ACTIVE', 'CLOSING')
  ORDER BY clock_in DESC NULLS LAST
  LIMIT 1;
  v_has_att := FOUND;

  v_frozen := public._internal_freeze_active_timer(
    v_tenant_id,
    v_user_id,
    CASE WHEN v_has_att THEN v_att.id ELSE NULL END,
    v_now,
    'SIGN_OUT',
    true
  );

  IF COALESCE((v_frozen ->> 'frozen')::BOOLEAN, false) THEN
    PERFORM public._record_audit_event(
      v_tenant_id,
      v_user_id,
      'session.safe_pause_on_signout',
      'task_timer_sessions',
      (v_frozen ->> 'timer_session_id')::UUID,
      'SAFE_PAUSE_ON_SIGNOUT',
      p_idempotency_key,
      jsonb_build_object('status', 'running'),
      v_frozen,
      'Employee signed out while a task timer was running; timer paused safely without silent attendance clock-out.'
    );
  END IF;

  RETURN jsonb_build_object(
    'paused_timer', v_frozen,
    'attendance_remains_open', v_has_att,
    'attendance_id', CASE WHEN v_has_att THEN v_att.id ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.safe_pause_on_signout(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.safe_pause_on_signout(TEXT) TO authenticated;
