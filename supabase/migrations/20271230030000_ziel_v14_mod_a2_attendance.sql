-- ============================================================================
-- Ziel One — Chunk 5 (E1-T04): Flexible Clock-In, Split Shifts & Self-Extension
-- ----------------------------------------------------------------------------
-- Covers: Server-authoritative UTC clock-in, policy snapshot on start, optional
-- declared expected end clamped to max_end_at, non-overlapping split shifts,
-- and self-service session extensions within max_end_at (no approval/overtime).
-- Depends On: Chunk 1 (E1-T01), Chunk 2 (E1-T02), Chunk 4 (E1-T03)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Authoritative Flexible Clock-In RPC (Server UTC, Policy Snapshot, Splits)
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

-- ----------------------------------------------------------------------------
-- 2. Authoritative Self-Service Session Extension RPC (No Approval / Overtime)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.extend_attendance_session(
  p_attendance_id UUID,
  p_expected_version INTEGER DEFAULT NULL,
  p_add_minutes INTEGER DEFAULT NULL,
  p_new_end_at TIMESTAMPTZ DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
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
  v_updated public.attendance;
  v_base_end TIMESTAMPTZ;
  v_max_end TIMESTAMPTZ;
  v_target_end TIMESTAMPTZ;
  v_clean_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_payload_hash TEXT;
  v_cached JSONB;
  v_ext_id UUID;
  v_response JSONB;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  IF p_attendance_id IS NULL THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance session ID is required.');
  END IF;

  PERFORM public._acquire_employee_lock(v_tenant_id, v_user_id);

  v_payload_hash := md5(
    p_attendance_id::text || '|' ||
    COALESCE(p_expected_version::text, '') || '|' ||
    COALESCE(p_add_minutes::text, '') || '|' ||
    COALESCE(p_new_end_at::text, '') || '|' ||
    COALESCE(v_clean_reason, '')
  );

  v_cached := public._check_idempotency(
    v_tenant_id,
    v_user_id,
    'EXTEND_SESSION',
    p_idempotency_key,
    v_payload_hash
  );
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  -- Enforce lazy cutoff first so an already-expired session cannot be extended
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

  IF v_att.status = 'CLOSING' THEN
    PERFORM public._raise_domain_error(
      'SESSION_CLOSING',
      'This session is already in its wrap-up logging window and can no longer be extended.',
      jsonb_build_object('attendance_id', v_att.id, 'logging_deadline_at', v_att.logging_deadline_at)
    );
  END IF;

  IF v_att.status = 'CLOSED' OR v_att.clock_out IS NOT NULL THEN
    PERFORM public._raise_domain_error(
      'SESSION_CLOSED',
      'This working session has already closed and cannot be extended.',
      jsonb_build_object('attendance_id', v_att.id, 'effective_end_at', COALESCE(v_att.effective_end_at, v_att.clock_out))
    );
  END IF;

  IF p_expected_version IS NOT NULL AND v_att.version <> p_expected_version THEN
    PERFORM public._raise_domain_error(
      'STALE_STATE',
      'Your session changed on another tab or device. Refresh and try again.',
      jsonb_build_object('expected_version', p_expected_version, 'current_version', v_att.version)
    );
  END IF;

  v_base_end := COALESCE(v_att.confirmed_end_at, v_att.initial_expected_end_at, v_now);
  v_max_end := COALESCE(v_att.max_end_at, v_att.clock_in + interval '12 hours');

  IF p_new_end_at IS NOT NULL THEN
    v_target_end := date_trunc('second', p_new_end_at);
  ELSIF p_add_minutes IS NOT NULL AND p_add_minutes > 0 THEN
    v_target_end := GREATEST(v_base_end, v_now) + make_interval(mins => p_add_minutes);
  ELSE
    PERFORM public._raise_domain_error(
      'EXTENSION_LIMIT',
      'Provide either a positive number of minutes or a later expected end time.'
    );
  END IF;

  IF v_target_end <= GREATEST(v_base_end, v_now) THEN
    PERFORM public._raise_domain_error(
      'EXTENSION_LIMIT',
      'New expected end time must be later than the current expected end time.',
      jsonb_build_object('current_confirmed_end_at', v_base_end, 'max_end_at', v_max_end)
    );
  END IF;

  IF v_target_end > v_max_end THEN
    PERFORM public._raise_domain_error(
      'EXTENSION_LIMIT',
      'Cannot extend past the maximum continuous session cap.',
      jsonb_build_object(
        'requested_end_at', v_target_end,
        'max_end_at', v_max_end,
        'remaining_seconds', GREATEST(0, EXTRACT(EPOCH FROM (v_max_end - v_base_end))::integer)
      )
    );
  END IF;

  UPDATE public.attendance
  SET confirmed_end_at = v_target_end,
      version = v_att.version + 1,
      log_reminder_time = v_target_end - interval '15 minutes'
  WHERE id = v_att.id
  RETURNING * INTO v_updated;

  INSERT INTO public.attendance_extensions (
    tenant_id,
    attendance_id,
    user_id,
    actor_id,
    old_confirmed_end_at,
    new_confirmed_end_at,
    reason,
    idempotency_key
  )
  VALUES (
    v_tenant_id,
    v_att.id,
    v_user_id,
    v_user_id,
    v_base_end,
    v_target_end,
    v_clean_reason,
    NULLIF(btrim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING id INTO v_ext_id;

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_user_id,
    'attendance.session_extended',
    'attendance',
    v_att.id,
    'EXTEND_SESSION',
    p_idempotency_key,
    jsonb_build_object('confirmed_end_at', v_base_end, 'version', v_att.version),
    jsonb_build_object('confirmed_end_at', v_updated.confirmed_end_at, 'version', v_updated.version),
    v_clean_reason,
    jsonb_build_object(
      'extension_id', v_ext_id,
      'added_seconds', EXTRACT(EPOCH FROM (v_target_end - v_base_end))::integer,
      'max_end_at', v_max_end
    )
  );

  PERFORM public._enqueue_outbox(
    v_tenant_id,
    'attendance.reminders_rescheduled',
    'attendance',
    v_att.id::text,
    jsonb_build_object(
      'attendance_id', v_att.id,
      'user_id', v_user_id,
      'old_confirmed_end_at', v_base_end,
      'new_confirmed_end_at', v_target_end,
      'max_end_at', v_max_end,
      'version', v_updated.version
    )
  );

  v_response := jsonb_build_object(
    'extended', true,
    'extension_id', v_ext_id,
    'attendance', to_jsonb(v_updated),
    'state', public.get_canonical_work_state()
  );

  PERFORM public._save_idempotency(
    v_tenant_id,
    v_user_id,
    'EXTEND_SESSION',
    v_att.id::text,
    p_idempotency_key,
    v_payload_hash,
    200,
    v_response
  );

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.extend_attendance_session(UUID, INTEGER, INTEGER, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extend_attendance_session(UUID, INTEGER, INTEGER, TIMESTAMPTZ, TEXT, TEXT) TO authenticated;
