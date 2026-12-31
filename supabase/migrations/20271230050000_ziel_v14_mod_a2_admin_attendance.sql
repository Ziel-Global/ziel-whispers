-- ============================================================================
-- Ziel One — Chunk 7 (E2-T10a): Admin Attendance Early Termination & Audited
-- Corrections (Preserving Originals + Overlap Revalidation)
-- ----------------------------------------------------------------------------
-- Depends On: Chunk 1 (E1-T01), Chunk 2 (E1-T02), Chunk 5 (E1-T04), Chunk 6 (E1-T05)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Admin / HR Early Termination of an Open Attendance Session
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

  -- Convert remaining pending obligations for this session into reconciliation cases
  v_reviewer_id := public._resolve_exception_reviewer(v_tenant_id, v_att.user_id);

  FOR v_ob IN
    SELECT * FROM public.logging_obligations
    WHERE tenant_id = v_tenant_id
      AND user_id = v_att.user_id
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
      v_att.user_id,
      v_att.id,
      v_ob.timer_session_id,
      v_ob.id,
      v_ob.project_id,
      v_ob.task_id,
      'ATTENDANCE_DISCREPANCY',
      v_ob.original_work_date,
      v_ob.captured_seconds,
      'Attendance session ended early by administrator: ' || v_clean_reason,
      'OPEN',
      v_reviewer_id
    )
    ON CONFLICT DO NOTHING;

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
-- 2. Admin / HR Audited Attendance Correction (Preserves Originals + Overlap Check)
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

  v_new_in := date_trunc('second', p_clock_in);
  v_new_out := CASE WHEN p_clock_out IS NOT NULL THEN date_trunc('second', p_clock_out) ELSE NULL END;
  v_clean_mode := COALESCE(NULLIF(lower(btrim(COALESCE(p_work_mode, ''))), ''), v_att.work_mode, 'onsite');

  IF v_clean_mode NOT IN ('onsite', 'remote') THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Work mode must be onsite or remote.');
  END IF;

  IF v_new_out IS NOT NULL AND v_new_out <= v_new_in THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Corrected clock-out time must be strictly after clock-in time.');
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

  v_now := public._server_now();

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
