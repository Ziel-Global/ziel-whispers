-- ============================================================================
-- Ziel One (v1.4) — Phase 1 QA Foundation Fixes
-- ----------------------------------------------------------------------------
-- Forward-only additive migration fixing database-layer QA issues:
--   - Issue #6  : Include case_id in missed-log notifications (dispatch_outbox_events)
--   - Issue #19 : Dispatch attendance.admin_terminated notifications to employee
--   - Issue #14 : Fix admin_terminate_attendance filing MISSED_LOG_AUTO_CUTOFF
--                 instead of ATTENDANCE_DISCREPANCY + enqueue missed-log outbox
--   - Issue #17 : Enqueue exception.missed_log_created in close_with_missed_log
--                 and confirm_clock_out (zero-grace branch)
--   - Issue #18 : Reject future and >24h corrections in admin_correct_attendance
--   - Issue #16 : Option B — block non-overtime clock-in / timer start on
--                 non-working days, while allowing overnight work started on a
--                 working day (and ADMIN_RECONCILED logs) to save cleanly
--   - Issue #15 : Exclude rejected submitted logs (approval_status = 'REJECTED')
--                 from report_attendance_vs_work and report_project_effort
--   - Issue #5  : Option A — enforce deleting timer drafts one at a time upfront
--                 in void_draft_logs
-- Depends On: 20271230000000–20271230210000
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1A. Outbox Dispatcher — Issue #6 (case_id) & Issue #19 (admin_terminated)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_outbox_events(p_limit INTEGER DEFAULT 200)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  e public.outbox_events;
  v_user UUID;
  v_name TEXT;
  v_tz TEXT;
  v_case_id UUID;
  v_reason TEXT;
  v_sent INTEGER := 0;
  v_failed INTEGER := 0;
BEGIN
  FOR e IN
    SELECT * FROM public.outbox_events
    WHERE status IN ('PENDING', 'FAILED') AND next_retry_at <= v_now AND attempts < 5
    ORDER BY created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      v_user := (e.payload->>'user_id')::uuid;
      v_tz := NULL;
      v_case_id := NULL;
      v_reason := NULL;

      IF e.event_type = 'attendance.auto_cutoff' THEN
        SELECT iana_timezone INTO v_tz FROM public.attendance WHERE id = (e.payload->>'attendance_id')::uuid;
        PERFORM public._notify_user(
          e.tenant_id, v_user, e.event_type, 'Your session ended',
          format('Your work session ended at %s. Any missing log can be added until %s.',
            to_char((e.payload->>'effective_end_at')::timestamptz AT TIME ZONE COALESCE(v_tz, 'UTC'), 'HH12:MI AM'),
            to_char((e.payload->>'logging_deadline_at')::timestamptz AT TIME ZONE COALESCE(v_tz, 'UTC'), 'HH12:MI AM')),
          jsonb_build_object('dedupe_key', e.id, 'attendance_id', e.payload->>'attendance_id'));

      ELSIF e.event_type = 'attendance.admin_terminated' THEN
        SELECT iana_timezone INTO v_tz FROM public.attendance WHERE id = (e.payload->>'attendance_id')::uuid;
        v_reason := NULLIF(btrim(COALESCE(e.payload->>'reason', '')), '');
        PERFORM public._notify_user(
          e.tenant_id, v_user, 'attendance.terminated', 'Your session was ended',
          format('An administrator ended your work session at %s.%s',
            to_char((e.payload->>'effective_end_at')::timestamptz AT TIME ZONE COALESCE(v_tz, 'UTC'), 'HH12:MI AM'),
            CASE WHEN v_reason IS NOT NULL THEN ' Reason: ' || v_reason ELSE '' END),
          jsonb_build_object('dedupe_key', e.id, 'attendance_id', e.payload->>'attendance_id'));

      ELSIF e.event_type = 'attendance.closed' AND e.payload->>'submitted_by_actor' = 'SYSTEM' THEN
        PERFORM public._notify_user(
          e.tenant_id, v_user, 'log.auto_submitted', 'Logs submitted for you',
          format('%s saved log(s) were submitted when your session closed.', e.payload->>'submitted_drafts'),
          jsonb_build_object('dedupe_key', e.id));

      ELSIF e.event_type = 'exception.missed_log_created' THEN
        v_case_id := NULLIF(e.payload->>'case_id', '')::uuid;
        IF v_case_id IS NULL AND NULLIF(e.payload->>'obligation_id', '') IS NOT NULL THEN
          SELECT rc.id INTO v_case_id
          FROM public.reconciliation_cases rc
          WHERE rc.tenant_id = e.tenant_id
            AND rc.obligation_id = (e.payload->>'obligation_id')::uuid
          ORDER BY rc.created_at DESC
          LIMIT 1;
        END IF;

        PERFORM public._notify_user(
          e.tenant_id, v_user, e.event_type, 'Missed work log',
          format('%s minute(s) of recorded work on %s had no log. Add an explanation for your reviewer.',
            GREATEST(1, round((e.payload->>'captured_seconds')::numeric / 60)), e.payload->>'original_work_date'),
          jsonb_strip_nulls(jsonb_build_object(
            'dedupe_key', e.id,
            'obligation_id', e.payload->>'obligation_id',
            'case_id', v_case_id
          )));

        SELECT full_name INTO v_name FROM public.users WHERE id = v_user;
        PERFORM public._notify_user(
          e.tenant_id, (e.payload->>'reviewer_id')::uuid, 'exception.review_needed', 'Missed log to review',
          format('%s has recorded work on %s without a log.', v_name, e.payload->>'original_work_date'),
          jsonb_strip_nulls(jsonb_build_object(
            'dedupe_key', e.id,
            'obligation_id', e.payload->>'obligation_id',
            'case_id', v_case_id,
            'review', true
          )));
      END IF;
      -- Events with no notification are simply marked as handled

      UPDATE public.outbox_events
      SET status = 'SENT', attempts = attempts + 1, processed_at = v_now, last_error = NULL
      WHERE id = e.id;
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.outbox_events
      SET status = 'FAILED', attempts = attempts + 1, last_error = left(SQLERRM, 500),
          next_retry_at = v_now + make_interval(mins => power(2, attempts)::int)
      WHERE id = e.id;
      v_failed := v_failed + 1;
    END;
  END LOOP;
  RETURN jsonb_build_object('sent', v_sent, 'failed', v_failed);
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_outbox_events(INTEGER) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1B.1. Admin Terminate Attendance — Issue #14 (Critical) & Issue #19
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_terminate_attendance(
  p_attendance_id UUID,
  p_effective_end_at TIMESTAMPTZ DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_evidence TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_target_user public.users;
  v_att public.attendance;
  v_now TIMESTAMPTZ;
  v_eff_end TIMESTAMPTZ;
  v_clean_reason TEXT := btrim(COALESCE(p_reason, ''));
  v_clean_evidence TEXT := NULLIF(btrim(COALESCE(p_evidence, '')), '');
  v_frozen JSONB := NULL;
  v_ob public.logging_obligations;
  v_reviewer_id UUID;
  v_case_id UUID;
  v_missed_count INTEGER := 0;
  v_close_res JSONB := NULL;
  v_payload_hash TEXT;
  v_cached JSONB;
  v_response JSONB;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator or HR access required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Only workspace administrators or HR managers can end sessions early.');
  END IF;

  IF char_length(v_clean_reason) < 5 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'A clear reason (at least 5 characters) is required to end a session early.');
  END IF;

  IF p_attendance_id IS NULL THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session ID is required.');
  END IF;

  -- Locate target session to acquire employee-level advisory lock
  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session not found.');
  END IF;

  -- HR managers cannot terminate their own session or another HR manager's
  IF v_actor.role = 'hr_manager' THEN
    SELECT * INTO v_target_user
    FROM public.users
    WHERE id = v_att.user_id AND tenant_id = v_tenant_id;

    IF v_att.user_id = v_actor_id OR COALESCE(v_target_user.role, '') IN ('admin', 'hr_manager') THEN
      PERFORM public._raise_domain_error('FORBIDDEN', 'HR managers cannot terminate their own session or an administrator/HR session.');
    END IF;
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_att.user_id);

  v_payload_hash := md5(
    p_attendance_id::text || '|' ||
    COALESCE(p_effective_end_at::text, '') || '|' ||
    v_clean_reason || '|' ||
    COALESCE(v_clean_evidence, '')
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_actor_id,
    'ADMIN_TERMINATE_ATTENDANCE',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_att.user_id);
  v_now := public._server_now();

  -- Reload row FOR UPDATE after lock + expiry
  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF v_att.status = 'CLOSED' THEN
    PERFORM public._raise_domain_error('SESSION_CLOSED', 'This working session is already closed.');
  END IF;

  v_eff_end := date_trunc('second', COALESCE(p_effective_end_at, v_att.effective_end_at, v_now));
  IF v_eff_end > v_now THEN
    v_eff_end := v_now;
  END IF;
  IF v_att.clock_in IS NOT NULL AND v_eff_end < v_att.clock_in THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Termination end time cannot be earlier than the session clock-in time.');
  END IF;

  -- Close open breaks at exact termination instant
  UPDATE public.attendance_breaks
  SET end_at = GREATEST(start_at, v_eff_end),
      closure_reason = 'ADMIN_TERMINATION',
      version = version + 1,
      updated_at = v_now
  WHERE tenant_id = v_tenant_id
    AND attendance_id = v_att.id
    AND end_at IS NULL;

  -- Freeze any running task timer at termination instant
  v_frozen := public._internal_freeze_active_timer(
    v_tenant_id,
    v_att.user_id,
    v_att.id,
    v_eff_end,
    'ADMIN',
    false
  );

  -- Convert remaining pending obligations for this session into missed-log reconciliation cases
  v_reviewer_id := public._resolve_exception_reviewer(v_tenant_id, v_att.user_id);

  FOR v_ob IN
    SELECT * FROM public.logging_obligations
    WHERE tenant_id = v_tenant_id
      AND user_id = v_att.user_id
      AND status = 'PENDING_LOG'
      AND (attendance_id = v_att.id OR attendance_id IS NULL)
    FOR UPDATE
  LOOP
    v_case_id := NULL;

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
      v_att.user_id,
      v_att.id,
      v_ob.timer_session_id,
      v_ob.id,
      v_ob.project_id,
      v_ob.task_id,
      'MISSED_LOG_AUTO_CUTOFF',
      v_ob.original_work_date,
      v_ob.captured_seconds,
      'Attendance session ended early by administrator: ' || v_clean_reason,
      'OPEN',
      v_reviewer_id
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_case_id;

    IF v_case_id IS NULL THEN
      SELECT id INTO v_case_id
      FROM public.reconciliation_cases
      WHERE tenant_id = v_tenant_id
        AND obligation_id = v_ob.id
      ORDER BY created_at DESC
      LIMIT 1;
    END IF;

    PERFORM public._enqueue_outbox(
      v_tenant_id,
      'exception.missed_log_created',
      'logging_obligations',
      v_ob.id::text,
      jsonb_strip_nulls(jsonb_build_object(
        'user_id', v_att.user_id,
        'reviewer_id', v_reviewer_id,
        'obligation_id', v_ob.id,
        'case_id', v_case_id,
        'timer_session_id', v_ob.timer_session_id,
        'captured_seconds', v_ob.captured_seconds,
        'original_work_date', v_ob.original_work_date,
        'closure_reason', 'ADMIN_TERMINATION'
      ))
    );

    v_missed_count := v_missed_count + 1;
  END LOOP;

  -- Record administrative reason/evidence on the session before closing
  UPDATE public.attendance
  SET original_clock_in = COALESCE(original_clock_in, clock_in),
      correction_reason = v_clean_reason,
      correction_evidence = v_clean_evidence,
      edited_by = v_actor_id
  WHERE id = v_att.id;

  v_close_res := public._internal_close_attendance(
    v_tenant_id,
    v_att.user_id,
    v_att.id,
    v_eff_end,
    'ADMIN_TERMINATION',
    false,
    p_idempotency_key,
    v_actor_id
  );

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_actor_id,
    'attendance.admin_terminated',
    'attendance',
    v_att.id,
    'ADMIN_TERMINATE_ATTENDANCE',
    p_idempotency_key,
    to_jsonb(v_att),
    jsonb_build_object(
      'status', 'CLOSED',
      'effective_end_at', v_eff_end,
      'closure_reason', 'ADMIN_TERMINATION',
      'missed_count', v_missed_count
    ),
    v_clean_reason,
    jsonb_strip_nulls(
      jsonb_build_object(
        'target_user_id', v_att.user_id,
        'evidence', v_clean_evidence,
        'frozen_timer', v_frozen
      )
    )
  );

  PERFORM public._enqueue_outbox(
    v_tenant_id,
    'attendance.admin_terminated',
    'attendance',
    v_att.id::text,
    jsonb_build_object(
      'user_id', v_att.user_id,
      'actor_id', v_actor_id,
      'attendance_id', v_att.id,
      'effective_end_at', v_eff_end,
      'reason', v_clean_reason,
      'missed_count', v_missed_count
    )
  );

  SELECT * INTO v_att FROM public.attendance WHERE id = p_attendance_id;

  v_response := jsonb_build_object(
    'terminated', true,
    'attendance', to_jsonb(v_att),
    'missed_count', v_missed_count,
    'frozen_timer', v_frozen,
    'closed_result', v_close_res
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_actor_id,
    'ADMIN_TERMINATE_ATTENDANCE',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_terminate_attendance(UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_terminate_attendance(UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 1B.2. Close With Missed Log & Confirm Clock-Out (Zero Grace) — Issue #17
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
  v_case_id UUID;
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
      v_case_id := NULL;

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
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_case_id;

      IF v_case_id IS NULL THEN
        SELECT id INTO v_case_id
        FROM public.reconciliation_cases
        WHERE tenant_id = v_tenant_id
          AND obligation_id = v_ob.id
        ORDER BY created_at DESC
        LIMIT 1;
      END IF;

      PERFORM public._enqueue_outbox(
        v_tenant_id,
        'exception.missed_log_created',
        'logging_obligations',
        v_ob.id::text,
        jsonb_strip_nulls(jsonb_build_object(
          'user_id', v_user_id,
          'reviewer_id', v_reviewer_id,
          'obligation_id', v_ob.id,
          'case_id', v_case_id,
          'timer_session_id', v_ob.timer_session_id,
          'captured_seconds', v_ob.captured_seconds,
          'original_work_date', v_ob.original_work_date,
          'closure_reason', 'EXCEPTION_CLOSURE'
        ))
      );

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
  v_case_id UUID;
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
    v_case_id := NULL;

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
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_case_id;

    IF v_case_id IS NULL THEN
      SELECT id INTO v_case_id
      FROM public.reconciliation_cases
      WHERE tenant_id = v_tenant_id
        AND obligation_id = v_ob.id
      ORDER BY created_at DESC
      LIMIT 1;
    END IF;

    PERFORM public._enqueue_outbox(
      v_tenant_id,
      'exception.missed_log_created',
      'logging_obligations',
      v_ob.id::text,
      jsonb_strip_nulls(jsonb_build_object(
        'user_id', v_user_id,
        'reviewer_id', v_reviewer_id,
        'obligation_id', v_ob.id,
        'case_id', v_case_id,
        'timer_session_id', v_ob.timer_session_id,
        'captured_seconds', v_ob.captured_seconds,
        'original_work_date', v_ob.original_work_date,
        'closure_reason', 'EXCEPTION_CLOSURE'
      ))
    );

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
-- 1C. Admin Attendance Correction — Issue #18 (No future or >24h clock-out)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_correct_attendance(
  p_attendance_id UUID,
  p_clock_in TIMESTAMPTZ,
  p_clock_out TIMESTAMPTZ DEFAULT NULL,
  p_work_mode TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_translations JSONB DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_evidence TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_target_user public.users;
  v_att public.attendance;
  v_updated public.attendance;
  v_overlap public.attendance;
  v_now TIMESTAMPTZ;
  v_new_in TIMESTAMPTZ;
  v_new_out TIMESTAMPTZ;
  v_clean_mode TEXT;
  v_clean_reason TEXT := btrim(COALESCE(p_reason, ''));
  v_clean_evidence TEXT := NULLIF(btrim(COALESCE(p_evidence, '')), '');
  v_clean_notes TEXT := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_tz TEXT;
  v_new_date DATE;
  v_payload_hash TEXT;
  v_cached JSONB;
  v_response JSONB;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator or HR access required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Only workspace administrators or HR managers can correct attendance records.');
  END IF;

  IF char_length(v_clean_reason) < 5 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'A correction reason (at least 5 characters) is required for audit compliance.');
  END IF;

  IF p_attendance_id IS NULL OR p_clock_in IS NULL THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Attendance session ID and clock-in time are required.');
  END IF;

  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session not found.');
  END IF;

  -- HR managers cannot correct their own attendance or another HR/Admin's
  IF v_actor.role = 'hr_manager' THEN
    SELECT * INTO v_target_user
    FROM public.users
    WHERE id = v_att.user_id AND tenant_id = v_tenant_id;

    IF v_att.user_id = v_actor_id OR COALESCE(v_target_user.role, '') IN ('admin', 'hr_manager') THEN
      PERFORM public._raise_domain_error('FORBIDDEN', 'HR managers cannot edit their own attendance or an administrator/HR record.');
    END IF;
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_att.user_id);

  v_now := public._server_now();
  v_new_in := date_trunc('second', p_clock_in);
  v_new_out := CASE WHEN p_clock_out IS NOT NULL THEN date_trunc('second', p_clock_out) ELSE NULL END;
  v_clean_mode := COALESCE(NULLIF(lower(btrim(COALESCE(p_work_mode, ''))), ''), v_att.work_mode, 'onsite');

  IF v_clean_mode NOT IN ('onsite', 'remote') THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Work mode must be onsite or remote.');
  END IF;

  IF v_new_in > v_now THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Corrected clock-in time cannot be in the future.');
  END IF;

  IF v_new_out IS NOT NULL AND v_new_out <= v_new_in THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Corrected clock-out time must be strictly after clock-in time.');
  END IF;

  IF v_new_out IS NOT NULL AND v_new_out > v_now THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Corrected clock-out time cannot be in the future.');
  END IF;

  IF v_new_out IS NOT NULL AND (v_new_out - v_new_in) > interval '24 hours' THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Corrected attendance session duration cannot exceed 24 hours.');
  END IF;

  v_payload_hash := md5(
    p_attendance_id::text || '|' ||
    v_new_in::text || '|' ||
    COALESCE(v_new_out::text, '') || '|' ||
    v_clean_mode || '|' ||
    v_clean_reason || '|' ||
    COALESCE(v_clean_evidence, '')
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_actor_id,
    'ADMIN_CORRECT_ATTENDANCE',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF p_expected_version IS NOT NULL AND v_att.version <> p_expected_version THEN
    PERFORM public._raise_domain_error(
      'STALE_STATE',
      'This attendance record was updated by someone else. Refresh and review before saving.',
      jsonb_build_object('expected_version', p_expected_version, 'current_version', v_att.version)
    );
  END IF;

  -- Overlap revalidation against every other attendance session of this employee
  SELECT * INTO v_overlap
  FROM public.attendance other
  WHERE other.tenant_id = v_tenant_id
    AND other.user_id = v_att.user_id
    AND other.id <> v_att.id
    AND other.clock_in IS NOT NULL
    AND other.clock_in < COALESCE(v_new_out, v_now + interval '100 years')
    AND COALESCE(other.effective_end_at, other.clock_out, v_now + interval '100 years') > v_new_in
  ORDER BY other.clock_in ASC
  LIMIT 1;

  IF FOUND THEN
    PERFORM public._raise_domain_error(
      'OVERLAP_CONFLICT',
      'The corrected time range overlaps another attendance session for this employee.',
      jsonb_build_object(
        'conflicting_attendance_id', v_overlap.id,
        'conflicting_clock_in', v_overlap.clock_in,
        'conflicting_end_at', COALESCE(v_overlap.effective_end_at, v_overlap.clock_out)
      )
    );
  END IF;

  -- If closing an open session via correction, close any open break & freeze any running timer at v_new_out
  IF v_att.status IN ('ACTIVE', 'CLOSING') AND v_new_out IS NOT NULL THEN
    UPDATE public.attendance_breaks
    SET end_at = GREATEST(start_at, v_new_out),
        closure_reason = 'ADMIN_TERMINATION',
        version = version + 1,
        updated_at = v_now
    WHERE tenant_id = v_tenant_id
      AND attendance_id = v_att.id
      AND end_at IS NULL;

    PERFORM public._internal_freeze_active_timer(
      v_tenant_id,
      v_att.user_id,
      v_att.id,
      v_new_out,
      'ADMIN',
      false
    );
  END IF;

  v_tz := COALESCE(NULLIF(v_att.iana_timezone, ''), 'Asia/Karachi');
  v_new_date := (v_new_in AT TIME ZONE v_tz)::date;

  UPDATE public.attendance
  SET original_clock_in = COALESCE(v_att.original_clock_in, v_att.clock_in),
      original_clock_out = COALESCE(v_att.original_clock_out, v_att.effective_end_at, v_att.clock_out),
      date = v_new_date,
      clock_in = v_new_in,
      clock_out = v_new_out,
      effective_end_at = v_new_out,
      finalised_at = CASE WHEN v_new_out IS NOT NULL THEN COALESCE(v_att.finalised_at, v_now) ELSE NULL END,
      status = CASE WHEN v_new_out IS NOT NULL THEN 'CLOSED' ELSE v_att.status END,
      closure_reason = CASE
        WHEN v_new_out IS NOT NULL THEN COALESCE(v_att.closure_reason, 'EXPLICIT_CLOCK_OUT')
        ELSE v_att.closure_reason
      END,
      work_mode = v_clean_mode,
      notes = v_clean_notes,
      translations = COALESCE(p_translations, v_att.translations, '{}'::jsonb),
      correction_reason = v_clean_reason,
      correction_evidence = v_clean_evidence,
      edited_by = v_actor_id,
      version = v_att.version + 1
  WHERE id = v_att.id
  RETURNING * INTO v_updated;

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_actor_id,
    'attendance.admin_corrected',
    'attendance',
    v_att.id,
    'ADMIN_CORRECT_ATTENDANCE',
    p_idempotency_key,
    to_jsonb(v_att),
    to_jsonb(v_updated),
    v_clean_reason,
    jsonb_strip_nulls(
      jsonb_build_object(
        'target_user_id', v_att.user_id,
        'evidence', v_clean_evidence,
        'original_clock_in', v_updated.original_clock_in,
        'original_clock_out', v_updated.original_clock_out
      )
    )
  );

  PERFORM public._enqueue_outbox(
    v_tenant_id,
    'attendance.admin_corrected',
    'attendance',
    v_att.id::text,
    jsonb_build_object(
      'user_id', v_att.user_id,
      'actor_id', v_actor_id,
      'attendance_id', v_att.id,
      'clock_in', v_updated.clock_in,
      'clock_out', v_updated.clock_out,
      'reason', v_clean_reason
    )
  );

  v_response := jsonb_build_object(
    'corrected', true,
    'id', v_updated.id,
    'attendance', to_jsonb(v_updated)
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_actor_id,
    'ADMIN_CORRECT_ATTENDANCE',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_correct_attendance(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, JSONB, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_correct_attendance(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, JSONB, TEXT, TEXT, INTEGER, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 1D.1. Issue #16 (Option B) — Block non-overtime weekend clock-in/timers,
--       while allowing overnight work started on a working day & reconciled logs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clock_in_session(
  p_work_mode TEXT,
  p_declared_end_at TIMESTAMPTZ DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_translations JSONB DEFAULT '{}'::jsonb,
  p_ip_address TEXT DEFAULT NULL,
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
  v_user public.users;
  v_open_att public.attendance;
  v_overlap_att public.attendance;
  v_policy_res JSONB;
  v_policy public.working_policies;
  v_tz TEXT;
  v_local_date DATE;
  v_working_days SMALLINT[];
  v_max_end TIMESTAMPTZ;
  v_initial_end TIMESTAMPTZ;
  v_clean_mode TEXT := lower(btrim(COALESCE(p_work_mode, '')));
  v_clean_notes TEXT := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_payload_hash TEXT;
  v_cached JSONB;
  v_has_remote BOOLEAN := false;
  v_att public.attendance;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  IF v_clean_mode NOT IN ('onsite', 'remote') THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Work mode must be onsite or remote.');
  END IF;

  -- Serialize all commands for this employee
  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(
    COALESCE(v_clean_mode, '') || '|' ||
    COALESCE(p_declared_end_at::text, '') || '|' ||
    COALESCE(v_clean_notes, '')
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_user_id,
    'CLOCK_IN',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  -- Enforce lazy cutoff / grace expiry first so expired sessions close cleanly
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  v_now := public._server_now();

  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_user_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND OR v_user.status <> 'active' THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Your account is not active for attendance tracking.');
  END IF;

  IF v_user.role NOT IN ('employee', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Attendance clock-in is only available for workforce roles.');
  END IF;

  -- Strictly at most one open (ACTIVE or CLOSING) session at a time
  SELECT * INTO v_open_att
  FROM public.attendance
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND (status IN ('ACTIVE', 'CLOSING') OR (status IS NULL AND clock_out IS NULL))
  ORDER BY clock_in DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_open_att.status = 'CLOSING' THEN
      PERFORM public._raise_domain_error(
        'SESSION_CLOSING',
        'Your previous session is still in its wrap-up logging window. Complete or close it before starting a new session.',
        jsonb_build_object('attendance_id', v_open_att.id, 'logging_deadline_at', v_open_att.logging_deadline_at)
      );
    END IF;

    PERFORM public._raise_domain_error(
      'SESSION_ALREADY_OPEN',
      'You already have an active working session.',
      jsonb_build_object('attendance_id', v_open_att.id, 'clock_in', v_open_att.clock_in)
    );
  END IF;

  -- Resolve effective working policy (blocks deterministically on conflicting group policies)
  v_policy_res := public.resolve_employee_working_policy(v_tenant_id, v_user_id);
  IF COALESCE((v_policy_res ->> 'ok')::boolean, false) = false THEN
    PERFORM public._raise_domain_error(
      COALESCE(v_policy_res ->> 'error_code', 'CONFIGURATION_ERROR'),
      COALESCE(v_policy_res ->> 'message', 'Working policy could not be resolved.'),
      CASE
        WHEN v_policy_res ? 'conflicting_policies'
        THEN jsonb_build_object('conflicting_policies', v_policy_res -> 'conflicting_policies')
        ELSE NULL
      END
    );
  END IF;

  SELECT * INTO v_policy
  FROM public.working_policies
  WHERE id = (v_policy_res -> 'policy' ->> 'id')::uuid
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Resolved working policy was not found.');
  END IF;

  v_tz := v_policy.iana_timezone;
  v_local_date := (v_now AT TIME ZONE v_tz)::date;

  -- Option B (Issue #16): Non-overtime employees cannot start a new session on a non-working day
  IF NOT COALESCE(v_user.overtime_enabled, false) THEN
    v_working_days := CASE
      WHEN v_user.working_days_of_week IS NULL OR cardinality(v_user.working_days_of_week) = 0
        THEN ARRAY[1,2,3,4,5]::smallint[]
      ELSE v_user.working_days_of_week
    END;

    IF NOT (EXTRACT(DOW FROM v_local_date)::smallint = ANY(v_working_days)) THEN
      PERFORM public._raise_domain_error(
        'FORBIDDEN',
        'Clock-in is not allowed on a non-working day unless overtime is enabled for your account.'
      );
    END IF;
  END IF;

  -- Validate remote work eligibility when clocking in remotely
  IF v_clean_mode = 'remote' THEN
    IF COALESCE(v_user.remote_access, false) THEN
      IF (v_user.remote_access_from IS NULL OR v_local_date >= v_user.remote_access_from)
         AND (v_user.remote_access_to IS NULL OR v_local_date <= v_user.remote_access_to) THEN
        v_has_remote := true;
      END IF;
    END IF;

    IF NOT v_has_remote THEN
      IF EXISTS (
        SELECT 1
        FROM public.remote_work_requests rwr
        WHERE rwr.tenant_id = v_tenant_id
          AND rwr.user_id = v_user_id
          AND rwr.status = 'approved'
          AND rwr.start_date <= v_local_date
          AND rwr.end_date >= v_local_date
      ) THEN
        v_has_remote := true;
      END IF;
    END IF;

    IF NOT v_has_remote THEN
      PERFORM public._raise_domain_error(
        'FORBIDDEN',
        'Remote clock-in is not enabled for your account today.'
      );
    END IF;
  END IF;

  -- Compute server-authoritative session bounds (clamped to max continuous cap)
  v_max_end := v_now + make_interval(secs => v_policy.max_continuous_seconds);

  IF p_declared_end_at IS NOT NULL THEN
    IF NOT v_policy.allow_declared_end THEN
      PERFORM public._raise_domain_error(
        'CONFIGURATION_ERROR',
        'Your working policy does not allow setting a custom expected end time at clock-in.'
      );
    END IF;
    IF date_trunc('second', p_declared_end_at) <= v_now THEN
      PERFORM public._raise_domain_error(
        'EXTENSION_LIMIT',
        'Declared expected end time must be after the current time.'
      );
    END IF;
    v_initial_end := LEAST(date_trunc('second', p_declared_end_at), v_max_end);
  ELSE
    v_initial_end := LEAST(
      v_now + make_interval(secs => v_policy.planned_duration_seconds),
      v_max_end
    );
  END IF;

  -- Allow multiple non-overlapping split sessions per day, but block any time overlap
  SELECT * INTO v_overlap_att
  FROM public.attendance a
  WHERE a.tenant_id = v_tenant_id
    AND a.user_id = v_user_id
    AND a.clock_in IS NOT NULL
    AND COALESCE(a.effective_end_at, a.clock_out) IS NOT NULL
    AND a.clock_in < v_initial_end
    AND COALESCE(a.effective_end_at, a.clock_out) > v_now
  ORDER BY a.clock_in DESC
  LIMIT 1;

  IF FOUND THEN
    PERFORM public._raise_domain_error(
      'OVERLAP_CONFLICT',
      'Cannot start a new session that overlaps an already recorded attendance block.',
      jsonb_build_object(
        'conflicting_attendance_id', v_overlap_att.id,
        'conflicting_clock_in', v_overlap_att.clock_in,
        'conflicting_end_at', COALESCE(v_overlap_att.effective_end_at, v_overlap_att.clock_out)
      )
    );
  END IF;

  INSERT INTO public.attendance (
    tenant_id,
    user_id,
    date,
    clock_in,
    work_mode,
    notes,
    translations,
    status,
    policy_id,
    policy_version,
    policy_snapshot,
    iana_timezone,
    initial_expected_end_at,
    confirmed_end_at,
    max_end_at,
    version,
    log_reminder_time
  )
  VALUES (
    v_tenant_id,
    v_user_id,
    v_local_date,
    v_now,
    v_clean_mode,
    v_clean_notes,
    COALESCE(p_translations, '{}'::jsonb),
    'ACTIVE',
    v_policy.id,
    v_policy.version,
    to_jsonb(v_policy),
    v_tz,
    v_initial_end,
    v_initial_end,
    v_max_end,
    1,
    v_initial_end - interval '15 minutes'
  )
  RETURNING * INTO v_att;

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_user_id,
    'attendance.clocked_in',
    'attendance',
    v_att.id,
    'CLOCK_IN',
    p_idempotency_key,
    NULL,
    to_jsonb(v_att),
    NULL,
    jsonb_strip_nulls(
      jsonb_build_object(
        'work_mode', v_clean_mode,
        'policy_id', v_policy.id,
        'policy_version', v_policy.version,
        'policy_source', v_policy_res ->> 'source',
        'declared_end_requested', p_declared_end_at,
        'clamped_to_cap', (p_declared_end_at IS NOT NULL AND date_trunc('second', p_declared_end_at) > v_max_end),
        'ip_address', NULLIF(btrim(COALESCE(p_ip_address, '')), '')
      )
    )
  );

  PERFORM public._enqueue_outbox(
    v_tenant_id,
    'attendance.reminders_scheduled',
    'attendance',
    v_att.id::text,
    jsonb_build_object(
      'attendance_id', v_att.id,
      'user_id', v_user_id,
      'confirmed_end_at', v_att.confirmed_end_at,
      'max_end_at', v_att.max_end_at,
      'reminder_before_end_minutes', v_policy.reminder_before_end_minutes,
      'iana_timezone', v_tz
    )
  );

  v_response := jsonb_build_object(
    'clockedIn', true,
    'attendance', to_jsonb(v_att),
    'clamped_to_cap', (p_declared_end_at IS NOT NULL AND date_trunc('second', p_declared_end_at) > v_max_end),
    'state', public.get_canonical_work_state()
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'CLOCK_IN',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    201,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.clock_in_session(TEXT, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_in_session(TEXT, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public._timer_require_open_session(p_tenant_id UUID, p_user_id UUID)
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.attendance;
  v_overtime_enabled BOOLEAN := false;
  v_working_days SMALLINT[];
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

  -- Option B (Issue #16): Block starting timers on an attendance session whose start date
  -- is a non-working day (without overtime), while allowing overnight work started on a working day.
  SELECT COALESCE(u.overtime_enabled, false), u.working_days_of_week
    INTO v_overtime_enabled, v_working_days
  FROM public.users u
  WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id
  LIMIT 1;

  IF NOT v_overtime_enabled AND v_att.date IS NOT NULL THEN
    IF v_working_days IS NULL OR cardinality(v_working_days) = 0 THEN
      v_working_days := ARRAY[1,2,3,4,5]::smallint[];
    END IF;
    IF NOT (EXTRACT(DOW FROM v_att.date)::smallint = ANY(v_working_days)) THEN
      PERFORM public._raise_domain_error(
        'FORBIDDEN',
        'Task timers cannot be started on a non-working day unless overtime is enabled for your account.'
      );
    END IF;
  END IF;

  RETURN v_att;
END;
$$;

REVOKE ALL ON FUNCTION public._timer_require_open_session(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Stamp timer_session_id, attendance_id, exact_seconds, and source='TIMER' directly on INSERT
-- so BEFORE INSERT triggers (including non-working-day check) see the authoritative source & session.
CREATE OR REPLACE FUNCTION public.save_quick_log(
  p_timer_session_id UUID,
  p_category TEXT,
  p_description TEXT,
  p_options JSONB DEFAULT '{}'::jsonb,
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
  v_options JSONB := COALESCE(p_options, '{}'::jsonb);
  v_hash TEXT := md5(jsonb_build_array(p_timer_session_id, p_category, p_description, v_options)::text);
  v_result JSONB;
  v_session public.task_timer_sessions;
  v_log_id UUID;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'SAVE_QUICK_LOG', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  -- Past the deadline this hands the time to a reviewer, and the save below refuses
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_timer_session_id AND tenant_id = v_tenant_id AND user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Timer session not found.');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.logging_obligations
    WHERE tenant_id = v_tenant_id AND timer_session_id = v_session.id AND status IN ('MISSED_LOG', 'RECONCILED')
  ) THEN
    PERFORM public._raise_domain_error(
      'LOG_DEADLINE_EXPIRED', 'The time to log this task has passed. It is now with your reviewer.');
  END IF;
  IF v_session.status = 'running' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'Pause or finish this task before adding its log.');
  END IF;
  IF v_session.status NOT IN ('paused', 'completed') THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This time has already been logged.');
  END IF;

  PERFORM public._require_log_description(p_description);

  INSERT INTO public.daily_logs (
    tenant_id, user_id, project_id, task_id, category, hours, exact_seconds, source,
    timer_session_id, attendance_id, description, log_date, status, is_late,
    is_overtime, hours_status_id, declared_transition_to, declared_outcome_status_id, translations
  )
  VALUES (
    v_tenant_id, v_user_id, v_session.project_id, v_session.task_id,
    public._require_log_category(v_tenant_id, p_category),
    LEAST(1440, GREATEST(1, ROUND(v_session.accumulated_seconds / 60.0))) / 60.0,
    v_session.accumulated_seconds, 'TIMER',
    v_session.id, v_session.attendance_id,
    btrim(p_description), v_session.work_date, 'draft', false,
    COALESCE((v_options->>'is_overtime')::boolean, false),
    (v_options->>'hours_status_id')::uuid,
    (v_options->>'declared_outcome_status_id')::uuid,
    (v_options->>'declared_outcome_status_id')::uuid,
    COALESCE(v_options->'translations', '{}'::jsonb)
  )
  RETURNING id INTO v_log_id;

  PERFORM public.mark_task_timer_session_logged(v_session.id, v_log_id, 0);
  -- The last log owed by a closing session closes it
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  SELECT jsonb_build_object('id', id, 'status', status, 'exact_seconds', exact_seconds)
    INTO v_result
  FROM public.daily_logs WHERE id = v_log_id;
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'SAVE_QUICK_LOG', p_timer_session_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_quick_log(UUID, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_quick_log(UUID, TEXT, TEXT, JSONB, TEXT) TO authenticated;

-- Allow ADMIN_RECONCILED logs and TIMER logs belonging to an attendance session that
-- started on a working day (e.g., Friday night work crossing past midnight into Saturday).
CREATE OR REPLACE FUNCTION public.prevent_daily_log_on_non_working_day()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_working_days_of_week smallint[];
  v_overtime_enabled boolean := false;
  v_dow smallint;
  v_att_date date;
BEGIN
  -- On UPDATE, only enforce if log_date or user_id is actually changing
  IF TG_OP = 'UPDATE'
     AND OLD.log_date IS NOT DISTINCT FROM NEW.log_date
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
  THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS NULL OR NEW.log_date IS NULL THEN
    RETURN NEW;
  END IF;

  -- Admin-reconciled logs were explicitly reviewed and approved against attendance
  IF NEW.source = 'ADMIN_RECONCILED' THEN
    RETURN NEW;
  END IF;

  SELECT u.working_days_of_week, COALESCE(u.overtime_enabled, false)
    INTO v_working_days_of_week, v_overtime_enabled
  FROM public.users u
  WHERE u.id = NEW.user_id
  LIMIT 1;

  -- Keep Overtime Enabled synced with the custom working-days schedule
  IF v_overtime_enabled THEN
    RETURN NEW;
  END IF;

  IF v_working_days_of_week IS NULL OR cardinality(v_working_days_of_week) = 0 THEN
    v_working_days_of_week := ARRAY[1,2,3,4,5]::smallint[];
  END IF;

  v_dow := EXTRACT(DOW FROM NEW.log_date)::smallint;

  IF v_dow = ANY(v_working_days_of_week) THEN
    RETURN NEW;
  END IF;

  -- Allow overnight timer work whose attendance session started on a working day
  IF NEW.source = 'TIMER' THEN
    IF NEW.attendance_id IS NOT NULL THEN
      SELECT a.date INTO v_att_date
      FROM public.attendance a
      WHERE a.id = NEW.attendance_id
      LIMIT 1;
    ELSIF NEW.timer_session_id IS NOT NULL THEN
      SELECT a.date INTO v_att_date
      FROM public.task_timer_sessions s
      JOIN public.attendance a ON a.id = s.attendance_id
      WHERE s.id = NEW.timer_session_id
      LIMIT 1;
    END IF;

    IF v_att_date IS NOT NULL AND (EXTRACT(DOW FROM v_att_date)::smallint = ANY(v_working_days_of_week)) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Cannot add work logs on a non-working day (%).', NEW.log_date
    USING ERRCODE = 'P0001';
END;
$$;

-- ----------------------------------------------------------------------------
-- 1D.2. Reporting RPCs — Issue #15 (Exclude rejected logs from worked time)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_attendance_vs_work(
  p_from DATE,
  p_to DATE,
  p_department TEXT DEFAULT NULL,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_now TIMESTAMPTZ := public._server_now();
  v_rows JSONB := '[]'::jsonb;
  v_totals JSONB := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Manager or administrator access required for reports.');
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Valid from and to dates are required (from <= to).');
  END IF;

  WITH scoped_users AS (
    SELECT u.id, u.full_name, u.department, u.designation, u.role
    FROM public.users u
    WHERE u.tenant_id = v_tenant_id
      AND u.role IN ('employee', 'hr_manager', 'project_manager')
      AND (p_user_id IS NULL OR u.id = p_user_id)
      AND (NULLIF(btrim(COALESCE(p_department, '')), '') IS NULL OR lower(btrim(COALESCE(u.department, ''))) = lower(btrim(p_department)))
      AND public._can_supervise_employee(v_actor_id, u.id)
  ),
  att_segments AS (
    SELECT
      a.user_id,
      a.id AS attendance_id,
      a.iana_timezone,
      a.closure_reason,
      s.local_date,
      s.seconds
    FROM public.attendance a
    JOIN scoped_users su ON su.id = a.user_id
    CROSS JOIN LATERAL public._split_interval_by_local_date(
      a.clock_in,
      COALESCE(
        a.effective_end_at,
        a.clock_out,
        LEAST(v_now, COALESCE(a.confirmed_end_at, v_now), COALESCE(a.max_end_at, v_now))
      ),
      COALESCE(a.iana_timezone, 'Asia/Karachi')
    ) s
    WHERE a.tenant_id = v_tenant_id
      AND a.clock_in IS NOT NULL
      AND a.date >= (p_from - 2)
      AND a.date <= (p_to + 1)
      AND s.local_date BETWEEN p_from AND p_to
  ),
  att_by_day AS (
    SELECT
      user_id,
      local_date,
      SUM(seconds)::INTEGER AS gross_attendance_seconds,
      COUNT(DISTINCT attendance_id)::INTEGER AS session_count,
      MAX(iana_timezone) AS iana_timezone,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'AUTO_CUTOFF')::INTEGER AS auto_cutoff_sessions,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'EXCEPTION_CLOSURE')::INTEGER AS exception_closure_sessions,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'ADMIN_TERMINATION')::INTEGER AS admin_terminated_sessions
    FROM att_segments
    GROUP BY user_id, local_date
  ),
  brk_by_day AS (
    SELECT
      b.user_id,
      s.local_date,
      SUM(s.seconds)::INTEGER AS break_seconds
    FROM public.attendance_breaks b
    JOIN scoped_users su ON su.id = b.user_id
    JOIN public.attendance a ON a.id = b.attendance_id
    CROSS JOIN LATERAL public._split_interval_by_local_date(
      b.start_at,
      COALESCE(b.end_at, LEAST(v_now, COALESCE(a.effective_end_at, a.confirmed_end_at, a.max_end_at, v_now))),
      COALESCE(a.iana_timezone, 'Asia/Karachi')
    ) s
    WHERE b.tenant_id = v_tenant_id
      AND a.date >= (p_from - 2)
      AND a.date <= (p_to + 1)
      AND s.local_date BETWEEN p_from AND p_to
    GROUP BY b.user_id, s.local_date
  ),
  ext_by_day AS (
    SELECT
      a.user_id,
      a.date AS local_date,
      COUNT(*)::INTEGER AS extension_count
    FROM public.attendance_extensions ae
    JOIN public.attendance a ON a.id = ae.attendance_id
    JOIN scoped_users su ON su.id = a.user_id
    WHERE ae.tenant_id = v_tenant_id
      AND a.date BETWEEN p_from AND p_to
    GROUP BY a.user_id, a.date
  ),
  logs_by_day AS (
    SELECT
      dl.user_id,
      dl.log_date AS local_date,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'draft'), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'submitted' AND dl.source <> 'ADMIN_RECONCILED'), 0)::INTEGER AS submitted_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'approved' AND dl.source <> 'ADMIN_RECONCILED'), 0)::INTEGER AS approved_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status IN ('submitted', 'approved') AND dl.source = 'ADMIN_RECONCILED'), 0)::INTEGER AS reconciled_seconds
    FROM public.daily_logs dl
    JOIN scoped_users su ON su.id = dl.user_id
    WHERE dl.tenant_id = v_tenant_id
      AND dl.voided_at IS NULL
      AND dl.status IN ('draft', 'submitted', 'approved')
      AND COALESCE(dl.approval_status, 'NONE') <> 'REJECTED'
      AND dl.log_date BETWEEN p_from AND p_to
    GROUP BY dl.user_id, dl.log_date
  ),
  obs_by_day AS (
    SELECT
      lo.user_id,
      lo.original_work_date AS local_date,
      COALESCE(SUM(lo.captured_seconds) FILTER (WHERE lo.status = 'PENDING_LOG'), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(lo.captured_seconds) FILTER (WHERE lo.status = 'MISSED_LOG'), 0)::INTEGER AS missed_unverified_seconds,
      COALESCE(SUM(lo.captured_seconds), 0)::INTEGER AS captured_obligation_seconds
    FROM public.logging_obligations lo
    JOIN scoped_users su ON su.id = lo.user_id
    WHERE lo.tenant_id = v_tenant_id
      AND lo.original_work_date BETWEEN p_from AND p_to
    GROUP BY lo.user_id, lo.original_work_date
  ),
  all_keys AS (
    SELECT user_id, local_date FROM att_by_day
    UNION
    SELECT user_id, local_date FROM logs_by_day
    UNION
    SELECT user_id, local_date FROM obs_by_day
  ),
  combined AS (
    SELECT
      k.user_id,
      su.full_name,
      su.department,
      k.local_date,
      COALESCE(a.iana_timezone, 'Asia/Karachi') AS iana_timezone,
      COALESCE(a.session_count, 0) AS session_count,
      COALESCE(e.extension_count, 0) AS extension_count,
      COALESCE(a.gross_attendance_seconds, 0) AS gross_attendance_seconds,
      COALESCE(b.break_seconds, 0) AS break_seconds,
      GREATEST(0, COALESCE(a.gross_attendance_seconds, 0) - COALESCE(b.break_seconds, 0)) AS net_attendance_seconds,
      COALESCE(l.draft_seconds, 0) AS draft_seconds,
      COALESCE(l.submitted_seconds, 0) AS submitted_seconds,
      COALESCE(l.approved_seconds, 0) AS approved_seconds,
      COALESCE(l.reconciled_seconds, 0) AS reconciled_seconds,
      (COALESCE(l.submitted_seconds, 0) + COALESCE(l.approved_seconds, 0) + COALESCE(l.reconciled_seconds, 0)) AS confirmed_work_seconds,
      COALESCE(o.pending_unverified_seconds, 0) AS pending_unverified_seconds,
      COALESCE(o.missed_unverified_seconds, 0) AS missed_unverified_seconds,
      COALESCE(a.auto_cutoff_sessions, 0) AS auto_cutoff_sessions,
      COALESCE(a.exception_closure_sessions, 0) AS exception_closure_sessions,
      COALESCE(a.admin_terminated_sessions, 0) AS admin_terminated_sessions
    FROM all_keys k
    JOIN scoped_users su ON su.id = k.user_id
    LEFT JOIN att_by_day a ON a.user_id = k.user_id AND a.local_date = k.local_date
    LEFT JOIN brk_by_day b ON b.user_id = k.user_id AND b.local_date = k.local_date
    LEFT JOIN ext_by_day e ON e.user_id = k.user_id AND e.local_date = k.local_date
    LEFT JOIN logs_by_day l ON l.user_id = k.user_id AND l.local_date = k.local_date
    LEFT JOIN obs_by_day o ON o.user_id = k.user_id AND o.local_date = k.local_date
  ),
  final_rows AS (
    SELECT
      c.*,
      (c.net_attendance_seconds - (c.confirmed_work_seconds + c.draft_seconds + c.pending_unverified_seconds + c.missed_unverified_seconds)) AS unallocated_net_seconds,
      ((c.net_attendance_seconds - (c.confirmed_work_seconds + c.draft_seconds + c.pending_unverified_seconds + c.missed_unverified_seconds)) < 0) AS unallocated_integrity_flag
    FROM combined c
  )
  SELECT
    COALESCE(
      jsonb_agg(
        to_jsonb(fr)
        ORDER BY fr.local_date DESC, fr.full_name ASC
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'row_count', COUNT(*),
      'gross_attendance_seconds', COALESCE(SUM(fr.gross_attendance_seconds), 0),
      'break_seconds', COALESCE(SUM(fr.break_seconds), 0),
      'net_attendance_seconds', COALESCE(SUM(fr.net_attendance_seconds), 0),
      'confirmed_work_seconds', COALESCE(SUM(fr.confirmed_work_seconds), 0),
      'submitted_seconds', COALESCE(SUM(fr.submitted_seconds), 0),
      'approved_seconds', COALESCE(SUM(fr.approved_seconds), 0),
      'reconciled_seconds', COALESCE(SUM(fr.reconciled_seconds), 0),
      'draft_seconds', COALESCE(SUM(fr.draft_seconds), 0),
      'pending_unverified_seconds', COALESCE(SUM(fr.pending_unverified_seconds), 0),
      'missed_unverified_seconds', COALESCE(SUM(fr.missed_unverified_seconds), 0),
      'unallocated_net_seconds', COALESCE(SUM(fr.unallocated_net_seconds), 0),
      'integrity_anomaly_rows', COUNT(*) FILTER (WHERE fr.unallocated_integrity_flag)
    )
  INTO v_rows, v_totals
  FROM final_rows fr;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'units', 'exact_seconds',
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_attendance_vs_work(DATE, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_attendance_vs_work(DATE, DATE, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_project_effort(
  p_from DATE,
  p_to DATE,
  p_project_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_rows JSONB := '[]'::jsonb;
  v_totals JSONB := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Manager or administrator access required for reports.');
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Valid from and to dates are required (from <= to).');
  END IF;

  WITH scoped_logs AS (
    SELECT
      dl.project_id,
      dl.user_id,
      COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER) AS secs,
      dl.status,
      dl.source
    FROM public.daily_logs dl
    WHERE dl.tenant_id = v_tenant_id
      AND dl.voided_at IS NULL
      AND dl.log_date BETWEEN p_from AND p_to
      AND dl.status IN ('draft', 'submitted', 'approved')
      AND COALESCE(dl.approval_status, 'NONE') <> 'REJECTED'
      AND (p_project_id IS NULL OR dl.project_id = p_project_id)
      AND public._can_supervise_employee(v_actor_id, dl.user_id)
  ),
  scoped_obs AS (
    SELECT
      lo.project_id,
      lo.user_id,
      lo.captured_seconds AS secs,
      lo.status
    FROM public.logging_obligations lo
    WHERE lo.tenant_id = v_tenant_id
      AND lo.original_work_date BETWEEN p_from AND p_to
      AND lo.status IN ('PENDING_LOG', 'MISSED_LOG')
      AND (p_project_id IS NULL OR lo.project_id = p_project_id)
      AND public._can_supervise_employee(v_actor_id, lo.user_id)
  ),
  per_proj_user AS (
    SELECT
      project_id,
      user_id,
      COALESCE(SUM(confirmed_secs), 0)::INTEGER AS confirmed_seconds,
      COALESCE(SUM(reconciled_secs), 0)::INTEGER AS reconciled_seconds,
      COALESCE(SUM(draft_secs), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(pending_secs), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(missed_secs), 0)::INTEGER AS missed_unverified_seconds
    FROM (
      SELECT
        project_id,
        user_id,
        CASE WHEN status IN ('submitted', 'approved') THEN secs ELSE 0 END AS confirmed_secs,
        CASE WHEN status IN ('submitted', 'approved') AND source = 'ADMIN_RECONCILED' THEN secs ELSE 0 END AS reconciled_secs,
        CASE WHEN status = 'draft' THEN secs ELSE 0 END AS draft_secs,
        0 AS pending_secs,
        0 AS missed_secs
      FROM scoped_logs
      UNION ALL
      SELECT
        project_id,
        user_id,
        0,
        0,
        0,
        CASE WHEN status = 'PENDING_LOG' THEN secs ELSE 0 END,
        CASE WHEN status = 'MISSED_LOG' THEN secs ELSE 0 END
      FROM scoped_obs
    ) u
    GROUP BY project_id, user_id
  ),
  per_project AS (
    SELECT
      p.id AS project_id,
      p.name AS project_name,
      COALESCE(cl.name, 'Internal') AS client_name,
      COUNT(DISTINCT ppu.user_id)::INTEGER AS contributor_count,
      COALESCE(SUM(ppu.confirmed_seconds), 0)::INTEGER AS confirmed_seconds,
      COALESCE(SUM(ppu.reconciled_seconds), 0)::INTEGER AS reconciled_seconds,
      COALESCE(SUM(ppu.draft_seconds), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(ppu.pending_unverified_seconds), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(ppu.missed_unverified_seconds), 0)::INTEGER AS missed_unverified_seconds,
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'user_id', ppu.user_id,
            'full_name', usr.full_name,
            'department', usr.department,
            'confirmed_seconds', ppu.confirmed_seconds,
            'reconciled_seconds', ppu.reconciled_seconds,
            'draft_seconds', ppu.draft_seconds,
            'pending_unverified_seconds', ppu.pending_unverified_seconds,
            'missed_unverified_seconds', ppu.missed_unverified_seconds
          )
          ORDER BY ppu.confirmed_seconds DESC, usr.full_name ASC
        ),
        '[]'::jsonb
      ) AS contributors
    FROM per_proj_user ppu
    JOIN public.projects p ON p.id = ppu.project_id
    LEFT JOIN public.clients cl ON cl.id = p.client_id
    JOIN public.users usr ON usr.id = ppu.user_id
    GROUP BY p.id, p.name, cl.name
  )
  SELECT
    COALESCE(jsonb_agg(to_jsonb(pp) ORDER BY pp.confirmed_seconds DESC, pp.project_name ASC), '[]'::jsonb),
    jsonb_build_object(
      'project_count', COUNT(*),
      'confirmed_seconds', COALESCE(SUM(pp.confirmed_seconds), 0),
      'reconciled_seconds', COALESCE(SUM(pp.reconciled_seconds), 0),
      'draft_seconds', COALESCE(SUM(pp.draft_seconds), 0),
      'pending_unverified_seconds', COALESCE(SUM(pp.pending_unverified_seconds), 0),
      'missed_unverified_seconds', COALESCE(SUM(pp.missed_unverified_seconds), 0)
    )
  INTO v_rows, v_totals
  FROM per_project pp;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'units', 'exact_seconds',
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_project_effort(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_project_effort(DATE, DATE, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 1E. Void Draft Logs — Issue #5 (Option A: Delete timer drafts one at a time)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_draft_logs(
  p_log_ids UUID[],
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
  v_hash TEXT := md5(COALESCE(p_log_ids::text, ''));
  v_result JSONB;
  v_log public.daily_logs;
  v_session public.task_timer_sessions;
  v_blocking TEXT;
  v_timer_draft_count INTEGER := 0;
  v_count INTEGER := 0;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'VOID_DRAFTS', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  -- Option A (Issue #5): Enforce single-pending-log rule upfront before voiding any row
  SELECT COUNT(*) INTO v_timer_draft_count
  FROM public.daily_logs dl
  WHERE dl.id = ANY (p_log_ids)
    AND dl.tenant_id = v_tenant_id
    AND dl.user_id = v_user_id
    AND dl.status = 'draft'
    AND (
      dl.timer_session_id IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM public.task_timer_sessions s
        WHERE s.tenant_id = v_tenant_id AND s.daily_log_id = dl.id AND s.status = 'logged'
      )
    );

  IF v_timer_draft_count > 1 THEN
    PERFORM public._raise_domain_error(
      'PENDING_LOG',
      'Delete timer drafts one at a time so each recorded time can be logged before removing another.'
    );
  END IF;

  FOR v_log IN
    SELECT * FROM public.daily_logs
    WHERE id = ANY (p_log_ids) AND tenant_id = v_tenant_id AND user_id = v_user_id AND status = 'draft'
    ORDER BY created_at
    FOR UPDATE
  LOOP
    SELECT * INTO v_session
    FROM public.task_timer_sessions
    WHERE tenant_id = v_tenant_id AND daily_log_id = v_log.id AND status = 'logged'
    FOR UPDATE;

    IF FOUND THEN
      -- Only one running or unlogged timer is allowed at a time
      SELECT status INTO v_blocking
      FROM public.task_timer_sessions
      WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND status IN ('running', 'paused', 'completed')
      LIMIT 1;
      IF v_blocking = 'running' THEN
        PERFORM public._raise_domain_error(
          'TIMER_ALREADY_RUNNING', 'Please pause or finish your running task before deleting this draft.');
      ELSIF v_blocking IS NOT NULL THEN
        PERFORM public._raise_domain_error(
          'PENDING_LOG', 'You already have recorded time without a log. Add that log before deleting another draft.');
      END IF;

      UPDATE public.task_timer_sessions
      SET status = CASE WHEN is_resumable THEN 'paused' ELSE 'completed' END,
          daily_log_id = NULL, logged_hours = NULL, logged_at = NULL, updated_at = public._server_now()
      WHERE id = v_session.id;
    END IF;

    UPDATE public.daily_logs
    SET status = 'voided', hours = 0, voided_at = public._server_now(), voided_by = v_user_id,
        void_reason = 'Draft deleted', version = version + 1
    WHERE id = v_log.id;
    PERFORM public._record_audit_event(
      v_tenant_id, v_user_id, 'log.voided', 'daily_logs', v_log.id, 'VOID_DRAFTS', p_idempotency_key,
      to_jsonb(v_log), jsonb_build_object('status', 'voided'), 'Draft deleted');
    v_count := v_count + 1;
  END LOOP;

  IF v_count = 0 THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'This draft no longer exists. Refresh and try again.');
  END IF;

  v_result := jsonb_build_object('voided', v_count);
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'VOID_DRAFTS', NULL, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.void_draft_logs(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_draft_logs(UUID[], TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 1F. Reconciliation Decision — Make reason & link/proof optional safely
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decide_case(
  p_case_id UUID,
  p_decision TEXT,
  p_expected_version INTEGER,
  p_reason TEXT DEFAULT NULL,
  p_accepted_seconds INTEGER DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_summary TEXT DEFAULT NULL,
  p_evidence TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_accepted_start TIMESTAMPTZ DEFAULT NULL,
  p_accepted_end TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_clean_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_clean_evidence TEXT := NULLIF(btrim(COALESCE(p_evidence, '')), '');
  v_hash TEXT := md5(jsonb_build_array(p_case_id, p_decision, v_clean_reason, p_accepted_seconds, p_category, p_summary, v_clean_evidence,
    p_accepted_start, p_accepted_end)::text);
  v_now TIMESTAMPTZ := public._server_now();
  v_result JSONB;
  v_employee UUID;
  v_case public.reconciliation_cases;
  v_old_log public.daily_logs;
  v_new_log public.daily_logs;
  v_timer public.task_timer_sessions;
  v_day RECORD;
  v_role TEXT;
  v_seconds INTEGER;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_timer_end TIMESTAMPTZ;
  v_hours NUMERIC(6,4);
  v_log_id UUID;
  v_admin UUID;
  v_accepted BOOLEAN := p_decision IN ('CONFIRM', 'REDUCE');
BEGIN
  SELECT role INTO v_role FROM public.users WHERE id = v_actor AND tenant_id = v_tenant_id AND status = 'active';
  IF v_role IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You do not have permission to perform this action.');
  END IF;

  -- The employee's lock comes first, as in every other command
  SELECT user_id INTO v_employee FROM public.reconciliation_cases WHERE id = p_case_id AND tenant_id = v_tenant_id;
  IF FOUND THEN
    PERFORM public._acquire_employee_lock(v_tenant_id, v_employee);
  END IF;
  v_result := public._check_idempotency(v_tenant_id, v_actor, 'DECIDE_CASE', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  v_case := public._lock_open_case(p_case_id, p_expected_version);
  IF v_case.user_id = v_actor THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You cannot review your own request.');
  END IF;
  IF v_role <> 'admin' AND v_case.assigned_reviewer_id IS DISTINCT FROM v_actor THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'This request is assigned to another reviewer.');
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('CONFIRM', 'REDUCE', 'REJECT', 'ESCALATE') THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please choose a decision.');
  END IF;

  IF p_decision = 'ESCALATE' THEN
    SELECT id INTO v_admin FROM public.users
    WHERE tenant_id = v_tenant_id AND role = 'admin' AND status = 'active' AND id NOT IN (v_actor, v_case.user_id)
    ORDER BY created_at LIMIT 1;
    IF NOT FOUND THEN
      PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'There is no other admin to pass this to.');
    END IF;
    UPDATE public.reconciliation_cases
    SET review_state = 'ESCALATED', escalated_at = v_now, assigned_reviewer_id = v_admin, decision = 'ESCALATE',
        decision_reason = v_clean_reason, decision_evidence = v_clean_evidence, updated_at = v_now, version = version + 1
    WHERE id = p_case_id;
    PERFORM public._notify_user(
      v_tenant_id, v_admin, 'exception.escalated', 'Review passed to you',
      format('A request for %s needs your decision.%s', v_case.original_work_date, COALESCE(' Reason: ' || v_clean_reason, '')),
      jsonb_build_object('case_id', p_case_id, 'review', true, 'dedupe_key', concat_ws(':', p_case_id, v_case.version)));

  ELSE
    IF v_accepted AND v_case.exception_type <> 'ATTENDANCE_DISCREPANCY' THEN
      v_seconds := CASE WHEN p_decision = 'CONFIRM' THEN v_case.captured_seconds ELSE p_accepted_seconds END;

      -- A recorded timer: the accepted part must lie inside it, inside attendance, and be free
      IF v_case.timer_session_id IS NOT NULL AND v_case.exception_type <> 'SUBMITTED_LOG_CORRECTION' THEN
        SELECT * INTO v_timer FROM public.task_timer_sessions WHERE id = v_case.timer_session_id;
        v_timer_end := COALESCE(v_timer.effective_end_at, v_timer.ended_at,
          v_timer.started_at + make_interval(secs => v_case.captured_seconds));
        v_start := v_timer.started_at;
        v_end := v_timer_end;
        IF p_decision = 'REDUCE' THEN
          v_start := p_accepted_start;
          v_end := p_accepted_end;
          IF v_start IS NULL OR v_end IS NULL OR v_end <= v_start
             OR v_start < date_trunc('second', v_timer.started_at) OR v_end > v_timer_end THEN
            PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Choose a start and end inside the recorded timer.');
          END IF;
          v_seconds := extract(epoch FROM v_end - v_start)::int;
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM public.attendance a
          WHERE a.tenant_id = v_tenant_id AND a.user_id = v_case.user_id
            AND date_trunc('second', a.clock_in) <= date_trunc('second', v_start)
            AND date_trunc('second', COALESCE(a.effective_end_at, a.clock_out, v_now)) >= date_trunc('second', v_end)
        ) THEN
          PERFORM public._raise_domain_error('CONFIRM_REQUIRED',
            'This time is outside the recorded attendance. Approve less time, or have an admin correct the attendance first.');
        END IF;

        -- An older timer can hold gaps where it was paused, so its start and end say nothing about them
        IF p_decision = 'REDUCE' OR v_end - v_start <= make_interval(secs => v_case.captured_seconds + 1) THEN
          IF EXISTS (
            SELECT 1 FROM public.attendance_breaks b
            WHERE b.tenant_id = v_tenant_id AND b.user_id = v_case.user_id
              AND b.start_at < v_end AND COALESCE(b.end_at, 'infinity') > v_start AND b.end_at IS DISTINCT FROM b.start_at
          ) THEN
            PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'This time overlaps a break. Approve less time.');
          END IF;
          IF EXISTS (
            SELECT 1
            FROM public.daily_logs dl
            JOIN public.task_timer_sessions s ON s.id = dl.timer_session_id
            CROSS JOIN LATERAL (SELECT COALESCE(s.effective_end_at, s.ended_at, s.started_at) AS ended) x
            WHERE dl.tenant_id = v_tenant_id AND dl.user_id = v_case.user_id AND s.id <> v_timer.id
              AND dl.status NOT IN ('voided', 'rejected') AND dl.approval_status <> 'REJECTED'
              AND s.started_at < v_end AND x.ended > v_start
              AND x.ended - s.started_at <= make_interval(secs => s.accumulated_seconds + 1)
          ) THEN
            PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'This time overlaps another work log.');
          END IF;
        ELSE
          v_start := NULL;
        END IF;
      END IF;

      IF p_decision = 'REDUCE' AND (v_seconds IS NULL OR v_seconds < 1 OR v_seconds >= v_case.captured_seconds) THEN
        PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Enter less time than was recorded, or confirm it in full.');
      END IF;

      SELECT * INTO v_day FROM public._case_day_totals(p_case_id);
      IF v_day.attendance_seconds <= 0 THEN
        PERFORM public._raise_domain_error('CONFIRM_REQUIRED',
          'There is no attendance for this day. Correct the attendance first.');
      END IF;
      IF v_day.credited_seconds + v_seconds > v_day.attendance_seconds THEN
        PERFORM public._raise_domain_error('CONFIRM_REQUIRED',
          'With the other logs, this is more than the attendance for that day. Approve less time, or have the attendance corrected first.');
      END IF;
      v_hours := LEAST(1440, GREATEST(1, ROUND(v_seconds / 60.0))) / 60.0;

      IF v_case.exception_type = 'SUBMITTED_LOG_CORRECTION' THEN
        SELECT * INTO v_old_log FROM public.daily_logs WHERE id = v_case.reconciled_log_id FOR UPDATE;
        IF NOT FOUND OR v_old_log.status = 'voided' THEN
          PERFORM public._raise_domain_error('STALE_STATE', 'This log was removed. Reject the request instead.');
        END IF;

        -- The old log keeps its real time in exact_seconds and has 0 hours, as every voided log does
        UPDATE public.daily_logs
        SET status = 'voided', hours = 0, exact_seconds = COALESCE(exact_seconds, ROUND(v_old_log.hours * 3600)::int),
            voided_at = v_now, voided_by = v_actor,
            void_reason = COALESCE('Replaced by a correction: ' || v_clean_reason, 'Replaced by a correction'),
            version = version + 1
        WHERE id = v_old_log.id;

        v_new_log := v_old_log;
        v_new_log.id := gen_random_uuid();
        v_new_log.parent_log_id := v_old_log.id;
        v_new_log.revision := v_old_log.revision + 1;
        v_new_log.version := 1;
        v_new_log.source := 'ADMIN_RECONCILED';
        v_new_log.submitted_by_actor := 'ADMIN';
        v_new_log.hours := v_hours;
        v_new_log.exact_seconds := v_seconds;
        v_new_log.created_at := v_now;
        INSERT INTO public.daily_logs VALUES (v_new_log.*);
        v_log_id := v_new_log.id;
        UPDATE public.task_timer_sessions SET daily_log_id = v_log_id
        WHERE tenant_id = v_tenant_id AND daily_log_id = v_old_log.id;

        PERFORM public._record_audit_event(
          v_tenant_id, v_actor, 'log.voided', 'daily_logs', v_old_log.id, 'DECIDE_CASE', p_idempotency_key,
          to_jsonb(v_old_log), jsonb_build_object('status', 'voided', 'replaced_by', v_log_id), v_clean_reason);
        PERFORM public._record_audit_event(
          v_tenant_id, v_actor, 'log.revised', 'daily_logs', v_log_id, 'DECIDE_CASE', p_idempotency_key,
          jsonb_build_object('hours', v_old_log.hours, 'exact_seconds', v_old_log.exact_seconds),
          jsonb_build_object('hours', v_hours, 'exact_seconds', v_seconds), v_clean_reason);
      ELSE
        IF v_case.project_id IS NULL THEN
          PERFORM public._raise_domain_error('TASK_UNAVAILABLE', 'The project was deleted, so this time cannot be logged. Reject the request instead.');
        END IF;
        PERFORM public._require_log_description(p_summary);
        INSERT INTO public.daily_logs (
          tenant_id, user_id, project_id, task_id, category, hours, exact_seconds, description, log_date,
          status, is_late, submitted_at, submitted_by_actor, source, approval_status,
          timer_session_id, attendance_id, obligation_id
        )
        VALUES (
          v_tenant_id, v_case.user_id, v_case.project_id, v_case.task_id,
          public._require_log_category(v_tenant_id, p_category), v_hours, v_seconds, btrim(p_summary),
          v_case.original_work_date, 'submitted', false, v_now, 'ADMIN', 'ADMIN_RECONCILED', 'NONE',
          v_case.timer_session_id, v_case.attendance_id, v_case.obligation_id
        )
        RETURNING id INTO v_log_id;
      END IF;
    ELSIF p_decision = 'REDUCE' THEN
      PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'An attendance request can be confirmed or rejected.');
    END IF;

    UPDATE public.logging_obligations
    SET status = 'RECONCILED', updated_at = v_now, version = version + 1,
        reconciled_outcome = CASE p_decision WHEN 'CONFIRM' THEN 'ACCEPTED' WHEN 'REDUCE' THEN 'ADJUSTED' ELSE 'REJECTED' END
    WHERE id = v_case.obligation_id;

    UPDATE public.reconciliation_cases
    SET review_state = CASE WHEN v_accepted THEN 'RESOLVED' ELSE 'REJECTED' END,
        decision = p_decision, decision_reason = v_clean_reason, decision_evidence = v_clean_evidence,
        accepted_seconds = COALESCE(v_seconds, 0),
        accepted_intervals = CASE WHEN v_start IS NOT NULL
          THEN jsonb_build_array(jsonb_build_object('start', v_start, 'end', v_end)) END,
        reviewer_category = p_category, reviewer_summary = NULLIF(btrim(p_summary), ''),
        decided_by = v_actor, decided_at = v_now, reconciled_log_id = COALESCE(v_log_id, reconciled_log_id),
        updated_at = v_now, version = version + 1
    WHERE id = p_case_id;

    PERFORM public._notify_user(
      v_tenant_id, v_case.user_id, 'exception.decided',
      CASE p_decision WHEN 'CONFIRM' THEN 'Request approved' WHEN 'REDUCE' THEN 'Request approved with less time' ELSE 'Request rejected' END,
      format('Your request for %s was decided.%s', v_case.original_work_date, COALESCE(' Reason: ' || v_clean_reason, '')),
      jsonb_build_object('case_id', p_case_id));
  END IF;

  SELECT to_jsonb(rc) INTO v_result FROM public.reconciliation_cases rc WHERE id = p_case_id;
  PERFORM public._record_audit_event(
    v_tenant_id, v_actor, 'exception.' || lower(p_decision), 'reconciliation_cases', p_case_id, 'DECIDE_CASE',
    p_idempotency_key, to_jsonb(v_case), v_result, v_clean_reason);
  PERFORM public._save_idempotency(
    v_tenant_id, v_actor, 'DECIDE_CASE', p_case_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

NOTIFY pgrst, 'reload schema';
