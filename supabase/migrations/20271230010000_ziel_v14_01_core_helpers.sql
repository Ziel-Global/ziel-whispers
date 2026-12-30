-- ============================================================================
-- Ziel One (v1.4) — Chunk 2 (E1-T02): Core DB Helpers, Locks, Idempotency,
-- Lazy Expiry Engine & Structured Section 12.7 Error Contract
-- ----------------------------------------------------------------------------
-- Spec Sections: Sec. 2, 3.2, 12.3, 12.4 (GET current state), 12.7
-- Depends On: 20271230000000_ziel_v14_00_core_schema.sql (Chunk 1)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Authoritative Server Clock (UTC Second Precision, Test-Overrideable)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._server_now()
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_frozen TIMESTAMPTZ;
BEGIN
  SELECT frozen_now INTO v_frozen
  FROM public.system_clock_overrides
  WHERE id = true;

  RETURN date_trunc('second', COALESCE(v_frozen, now()));
END;
$$;

REVOKE ALL ON FUNCTION public._server_now() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Employee-Level Transaction Lock (Sec. 12.3 #3)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._acquire_employee_lock(
  p_tenant_id UUID,
  p_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_tenant_id IS NULL OR p_user_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_tenant_id::text || ':' || p_user_id::text, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public._acquire_employee_lock(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Structured Section 12.7 Domain Error Helper
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._raise_domain_error(
  p_code TEXT,
  p_message TEXT,
  p_details JSONB DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload JSONB;
BEGIN
  v_payload := jsonb_build_object(
    'code', COALESCE(NULLIF(btrim(p_code), ''), 'BUSINESS_RULE_VIOLATION'),
    'message', COALESCE(NULLIF(btrim(p_message), ''), 'Operation could not be completed.')
  );
  IF p_details IS NOT NULL THEN
    v_payload := v_payload || jsonb_build_object('details', p_details);
  END IF;

  RAISE EXCEPTION 'ZIEL_ERR::%', v_payload::text USING ERRCODE = 'P0001';
END;
$$;

REVOKE ALL ON FUNCTION public._raise_domain_error(TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Idempotency Ledger Check & Save (Sec. 3.2, 12.3 #2, 12.7)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._check_idempotency(
  p_tenant_id UUID,
  p_actor_id UUID,
  p_command TEXT,
  p_key TEXT,
  p_payload_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.operation_ledger;
BEGIN
  IF p_key IS NULL OR btrim(p_key) = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_row
  FROM public.operation_ledger
  WHERE tenant_id = p_tenant_id
    AND actor_id = p_actor_id
    AND command = p_command
    AND idempotency_key = btrim(p_key)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_row.payload_hash IS DISTINCT FROM COALESCE(p_payload_hash, '') THEN
    PERFORM public._raise_domain_error(
      'IDEMPOTENCY_CONFLICT',
      'This action could not be repeated safely. Refresh and try again.',
      jsonb_build_object('command', p_command, 'idempotency_key', btrim(p_key))
    );
  END IF;

  RETURN v_row.response_body;
END;
$$;

REVOKE ALL ON FUNCTION public._check_idempotency(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._save_idempotency(
  p_tenant_id UUID,
  p_actor_id UUID,
  p_command TEXT,
  p_target_id TEXT,
  p_key TEXT,
  p_payload_hash TEXT,
  p_status_code INTEGER,
  p_response_body JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_key IS NULL OR btrim(p_key) = '' THEN
    RETURN;
  END IF;

  INSERT INTO public.operation_ledger (
    tenant_id,
    actor_id,
    command,
    target_id,
    idempotency_key,
    payload_hash,
    status_code,
    response_body
  )
  VALUES (
    p_tenant_id,
    p_actor_id,
    p_command,
    p_target_id,
    btrim(p_key),
    COALESCE(p_payload_hash, ''),
    COALESCE(p_status_code, 200),
    COALESCE(p_response_body, '{}'::jsonb)
  )
  ON CONFLICT (tenant_id, actor_id, command, idempotency_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public._save_idempotency(UUID, UUID, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Structured Immutable Audit & Transactional Outbox Helpers (Sec. 12.3 #6)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._record_audit_event(
  p_tenant_id UUID,
  p_actor_id UUID,
  p_action TEXT,
  p_entity TEXT,
  p_target_id UUID,
  p_command TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_before JSONB DEFAULT NULL,
  p_after JSONB DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    tenant_id,
    actor_id,
    action,
    target_entity,
    target_id,
    command,
    idempotency_key,
    before_state,
    after_state,
    reason,
    metadata
  )
  VALUES (
    p_tenant_id,
    p_actor_id,
    p_action,
    p_entity,
    p_target_id,
    p_command,
    NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''),
    p_before,
    p_after,
    p_reason,
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public._record_audit_event(UUID, UUID, TEXT, TEXT, UUID, TEXT, TEXT, JSONB, JSONB, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._enqueue_outbox(
  p_tenant_id UUID,
  p_event_type TEXT,
  p_aggregate_type TEXT,
  p_aggregate_id TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.outbox_events (
    tenant_id,
    event_type,
    aggregate_type,
    aggregate_id,
    payload,
    status,
    next_retry_at
  )
  VALUES (
    p_tenant_id,
    p_event_type,
    p_aggregate_type,
    COALESCE(p_aggregate_id, ''),
    COALESCE(p_payload, '{}'::jsonb),
    'PENDING',
    public._server_now()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public._enqueue_outbox(UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Resolve Exception Reviewer with Admin Fallback (Sec. 12.8 #1, D37)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._resolve_exception_reviewer(
  p_tenant_id UUID,
  p_user_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manager_id UUID;
  v_admin_id UUID;
BEGIN
  -- 1. Active direct line manager (reports_to) who is not the employee themselves
  SELECT mgr.id INTO v_manager_id
  FROM public.users emp
  JOIN public.users mgr
    ON mgr.id = emp.reports_to
   AND mgr.tenant_id = p_tenant_id
   AND mgr.status = 'active'
   AND mgr.id <> emp.id
  WHERE emp.id = p_user_id
    AND emp.tenant_id = p_tenant_id
  LIMIT 1;

  IF v_manager_id IS NOT NULL THEN
    RETURN v_manager_id;
  END IF;

  -- 2. Fallback to an active tenant admin (never leave an unassigned orphan)
  SELECT u.id INTO v_admin_id
  FROM public.users u
  WHERE u.tenant_id = p_tenant_id
    AND u.status = 'active'
    AND u.role = 'admin'
    AND u.id <> p_user_id
  ORDER BY u.created_at ASC
  LIMIT 1;

  RETURN v_admin_id;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_exception_reviewer(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. Cross-Module Stable Internal Hook A: Freeze Active Timer (Dev A <-> Dev B)
-- ----------------------------------------------------------------------------
-- Freezes any currently running task timer at p_freeze_at (UTC seconds).
-- - Zero-second stop closes silently with closure_reason='ZERO_DURATION' and
--   creates NO logging obligation (Sec. 5.2, 12.2, B18).
-- - Positive-duration stop persists exact captured seconds, updates
--   task_continuations, and inserts the 1:1 logging_obligations row atomically.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._internal_freeze_active_timer(
  p_tenant_id UUID,
  p_user_id UUID,
  p_attendance_id UUID,
  p_freeze_at TIMESTAMPTZ,
  p_reason TEXT DEFAULT 'PAUSE',
  p_keep_resumable BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_timer public.task_timer_sessions;
  v_att RECORD;
  v_stop_at TIMESTAMPTZ;
  v_delta INTEGER;
  v_total_seconds INTEGER;
  v_pause_reason TEXT;
  v_continuation_id UUID;
  v_obligation_id UUID;
  v_work_date DATE;
  v_tz TEXT := 'Asia/Karachi';
BEGIN
  SELECT * INTO v_timer
  FROM public.task_timer_sessions
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND status = 'running'
  ORDER BY started_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('frozen', false);
  END IF;

  -- Clamp stop timestamp to attendance cutoff if applicable
  v_stop_at := date_trunc('second', COALESCE(p_freeze_at, public._server_now()));
  IF COALESCE(p_attendance_id, v_timer.attendance_id) IS NOT NULL THEN
    SELECT id, iana_timezone, confirmed_end_at, max_end_at, effective_end_at
      INTO v_att
    FROM public.attendance
    WHERE id = COALESCE(p_attendance_id, v_timer.attendance_id)
      AND tenant_id = p_tenant_id;

    IF FOUND THEN
      v_tz := COALESCE(NULLIF(v_att.iana_timezone, ''), 'Asia/Karachi');
      IF v_att.effective_end_at IS NOT NULL THEN
        v_stop_at := LEAST(v_stop_at, date_trunc('second', v_att.effective_end_at));
      END IF;
      IF v_att.confirmed_end_at IS NOT NULL THEN
        v_stop_at := LEAST(v_stop_at, date_trunc('second', v_att.confirmed_end_at));
      END IF;
      IF v_att.max_end_at IS NOT NULL THEN
        v_stop_at := LEAST(v_stop_at, date_trunc('second', v_att.max_end_at));
      END IF;
    END IF;
  END IF;

  v_delta := GREATEST(
    0,
    FLOOR(EXTRACT(EPOCH FROM (v_stop_at - COALESCE(v_timer.last_resumed_at, v_timer.started_at))))::INTEGER
  );
  v_total_seconds := GREATEST(0, COALESCE(v_timer.accumulated_seconds, 0) + v_delta);

  -- Map uppercase closure reason to backwards-compatible lowercase pause_reason
  v_pause_reason := CASE upper(COALESCE(p_reason, 'PAUSE'))
    WHEN 'CLOCK_OUT'   THEN 'clock_out'
    WHEN 'AUTO_CUTOFF' THEN 'auto_cutoff'
    WHEN 'SWITCH'      THEN 'switch'
    WHEN 'BREAK'       THEN 'break'
    WHEN 'ADMIN'       THEN 'admin'
    WHEN 'REVOKED'     THEN 'revoked'
    WHEN 'SIGN_OUT'    THEN 'sign_out'
    WHEN 'FINISH'      THEN 'finish'
    WHEN 'STOP'        THEN 'finish'
    ELSE 'manual'
  END;

  -- Zero-duration stop: close silently without creating a logging obligation (Sec. 5.2, 12.2, B18)
  IF v_total_seconds = 0 THEN
    UPDATE public.task_timer_sessions
    SET accumulated_seconds = 0,
        status = 'stopped',
        is_resumable = false,
        last_resumed_at = NULL,
        ended_at = v_stop_at,
        effective_end_at = v_stop_at,
        pause_reason = v_pause_reason,
        closure_reason = 'ZERO_DURATION',
        attendance_id = COALESCE(attendance_id, p_attendance_id),
        version = COALESCE(version, 1) + 1,
        updated_at = public._server_now()
    WHERE id = v_timer.id;

    PERFORM public._record_audit_event(
      p_tenant_id,
      p_user_id,
      'timer.stopped_zero_duration',
      'task_timer_sessions',
      v_timer.id,
      'FREEZE_TIMER',
      NULL,
      jsonb_build_object('status', 'running'),
      jsonb_build_object('status', 'stopped', 'captured_seconds', 0, 'closure_reason', 'ZERO_DURATION'),
      p_reason
    );

    RETURN jsonb_build_object(
      'frozen', true,
      'timer_session_id', v_timer.id,
      'task_id', v_timer.task_id,
      'captured_seconds', 0,
      'obligation_id', NULL,
      'zero_duration', true
    );
  END IF;

  -- Upsert canonical task_continuations state
  INSERT INTO public.task_continuations (
    tenant_id,
    user_id,
    project_id,
    task_id,
    state,
    latest_timer_session_id
  )
  VALUES (
    p_tenant_id,
    p_user_id,
    v_timer.project_id,
    v_timer.task_id,
    CASE WHEN p_keep_resumable THEN 'RESUMABLE' ELSE 'ENDED' END,
    v_timer.id
  )
  ON CONFLICT (tenant_id, user_id, task_id)
  DO UPDATE SET
    state = CASE WHEN p_keep_resumable THEN 'RESUMABLE' ELSE 'ENDED' END,
    latest_timer_session_id = EXCLUDED.latest_timer_session_id,
    version = public.task_continuations.version + 1,
    updated_at = public._server_now()
  RETURNING id INTO v_continuation_id;

  -- Freeze timer segment with exact seconds
  UPDATE public.task_timer_sessions
  SET accumulated_seconds = v_total_seconds,
      status = CASE WHEN p_keep_resumable THEN 'paused' ELSE 'completed' END,
      is_resumable = p_keep_resumable,
      last_resumed_at = NULL,
      ended_at = v_stop_at,
      effective_end_at = v_stop_at,
      pause_reason = v_pause_reason,
      closure_reason = upper(COALESCE(p_reason, CASE WHEN p_keep_resumable THEN 'PAUSE' ELSE 'STOP' END)),
      attendance_id = COALESCE(attendance_id, p_attendance_id),
      continuation_id = v_continuation_id,
      version = COALESCE(version, 1) + 1,
      updated_at = public._server_now()
  WHERE id = v_timer.id;

  -- Determine original local work date using snapshotted IANA timezone
  v_work_date := COALESCE(
    v_timer.work_date,
    (v_timer.started_at AT TIME ZONE v_tz)::date
  );

  -- Create 1:1 logging obligation atomically
  INSERT INTO public.logging_obligations (
    tenant_id,
    user_id,
    attendance_id,
    timer_session_id,
    project_id,
    task_id,
    original_work_date,
    captured_seconds,
    status
  )
  VALUES (
    p_tenant_id,
    p_user_id,
    COALESCE(v_timer.attendance_id, p_attendance_id),
    v_timer.id,
    v_timer.project_id,
    v_timer.task_id,
    v_work_date,
    v_total_seconds,
    'PENDING_LOG'
  )
  ON CONFLICT (tenant_id, timer_session_id)
  DO UPDATE SET
    captured_seconds = EXCLUDED.captured_seconds,
    attendance_id = COALESCE(public.logging_obligations.attendance_id, EXCLUDED.attendance_id),
    updated_at = public._server_now()
  RETURNING id INTO v_obligation_id;

  PERFORM public._record_audit_event(
    p_tenant_id,
    p_user_id,
    'timer.frozen',
    'task_timer_sessions',
    v_timer.id,
    'FREEZE_TIMER',
    NULL,
    jsonb_build_object('status', 'running'),
    jsonb_build_object(
      'status', CASE WHEN p_keep_resumable THEN 'paused' ELSE 'completed' END,
      'captured_seconds', v_total_seconds,
      'effective_end_at', v_stop_at,
      'closure_reason', upper(COALESCE(p_reason, 'PAUSE')),
      'obligation_id', v_obligation_id
    ),
    p_reason
  );

  RETURN jsonb_build_object(
    'frozen', true,
    'timer_session_id', v_timer.id,
    'task_id', v_timer.task_id,
    'project_id', v_timer.project_id,
    'captured_seconds', v_total_seconds,
    'effective_end_at', v_stop_at,
    'obligation_id', v_obligation_id,
    'zero_duration', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public._internal_freeze_active_timer(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Cross-Module Stable Internal Hook B: Close Attendance (Dev A <-> Dev B)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._internal_close_attendance(
  p_tenant_id UUID,
  p_user_id UUID,
  p_attendance_id UUID,
  p_effective_end_at TIMESTAMPTZ,
  p_reason TEXT DEFAULT 'EXPLICIT_CLOCK_OUT',
  p_explicit_submit BOOLEAN DEFAULT false,
  p_op_id TEXT DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.attendance;
  v_now TIMESTAMPTZ := public._server_now();
  v_eff_end TIMESTAMPTZ;
  v_auto_submit BOOLEAN := true;
  v_approval_enabled BOOLEAN := false;
  v_submitted_count INTEGER := 0;
  v_submit_actor TEXT;
BEGIN
  SELECT * INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id
    AND tenant_id = p_tenant_id
    AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('closed', false, 'reason', 'NOT_FOUND');
  END IF;

  IF v_att.status = 'CLOSED' THEN
    RETURN jsonb_build_object(
      'closed', true,
      'already_closed', true,
      'attendance_id', v_att.id,
      'effective_end_at', v_att.effective_end_at,
      'finalised_at', v_att.finalised_at,
      'submitted_drafts', 0
    );
  END IF;

  v_eff_end := date_trunc('second', COALESCE(p_effective_end_at, v_att.effective_end_at, v_att.clock_out, v_now));
  IF v_att.clock_in IS NOT NULL AND v_eff_end < v_att.clock_in THEN
    v_eff_end := date_trunc('second', v_att.clock_in);
  END IF;

  -- Close any open break at exact effective end
  UPDATE public.attendance_breaks
  SET end_at = GREATEST(start_at, v_eff_end),
      closure_reason = CASE
        WHEN p_reason = 'AUTO_CUTOFF' THEN 'AUTO_CUTOFF'
        WHEN p_reason = 'ADMIN_TERMINATION' THEN 'ADMIN_TERMINATION'
        ELSE 'CLOCK_OUT'
      END,
      version = version + 1,
      updated_at = v_now
  WHERE tenant_id = p_tenant_id
    AND attendance_id = v_att.id
    AND end_at IS NULL;

  -- Determine draft auto-submission & approval rules from session policy snapshot
  v_auto_submit := COALESCE((v_att.policy_snapshot->>'auto_submit_valid_drafts')::boolean, true);
  v_approval_enabled := COALESCE((v_att.policy_snapshot->>'approval_enabled')::boolean, false);

  IF p_explicit_submit OR v_att.explicit_submit_flag OR v_auto_submit THEN
    v_submit_actor := CASE
      WHEN p_explicit_submit OR v_att.explicit_submit_flag THEN 'USER'
      ELSE 'SYSTEM'
    END;

    -- Submit complete, valid, non-voided drafts belonging to this closing attendance session
    UPDATE public.daily_logs dl
    SET status = 'submitted',
        submitted_at = v_now,
        submitted_by_actor = v_submit_actor,
        approval_status = CASE WHEN v_approval_enabled THEN 'PENDING' ELSE 'NONE' END,
        version = COALESCE(dl.version, 1) + 1
    WHERE dl.tenant_id = p_tenant_id
      AND dl.user_id = p_user_id
      AND dl.status = 'draft'
      AND dl.voided_at IS NULL
      AND (
        dl.attendance_id = v_att.id
        OR (
          dl.attendance_id IS NULL
          AND dl.timer_session_id IN (
            SELECT s.id FROM public.task_timer_sessions s
            WHERE s.tenant_id = p_tenant_id AND s.attendance_id = v_att.id
          )
        )
      )
      AND char_length(btrim(COALESCE(dl.category, ''))) > 0
      AND char_length(btrim(COALESCE(dl.description, ''))) >= 10
      AND COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER) > 0;

    GET DIAGNOSTICS v_submitted_count = ROW_COUNT;
  END IF;

  UPDATE public.attendance
  SET status = 'CLOSED',
      clock_out = v_eff_end,
      effective_end_at = v_eff_end,
      finalised_at = v_now,
      closure_reason = COALESCE(p_reason, closure_reason, 'EXPLICIT_CLOCK_OUT'),
      auto_clocked_out = (COALESCE(p_reason, closure_reason) = 'AUTO_CUTOFF'),
      closure_operation_id = COALESCE(p_op_id, closure_operation_id),
      version = COALESCE(version, 1) + 1
  WHERE id = v_att.id;

  PERFORM public._record_audit_event(
    p_tenant_id,
    p_actor_id,
    'attendance.closed',
    'attendance',
    v_att.id,
    'CLOSE_ATTENDANCE',
    p_op_id,
    jsonb_build_object('status', v_att.status, 'version', v_att.version),
    jsonb_build_object(
      'status', 'CLOSED',
      'effective_end_at', v_eff_end,
      'finalised_at', v_now,
      'closure_reason', COALESCE(p_reason, v_att.closure_reason, 'EXPLICIT_CLOCK_OUT'),
      'submitted_drafts', v_submitted_count,
      'submitted_by_actor', CASE WHEN v_submitted_count > 0 THEN v_submit_actor ELSE NULL END
    ),
    p_reason
  );

  PERFORM public._enqueue_outbox(
    p_tenant_id,
    'attendance.closed',
    'attendance',
    v_att.id::text,
    jsonb_build_object(
      'user_id', p_user_id,
      'attendance_id', v_att.id,
      'effective_end_at', v_eff_end,
      'finalised_at', v_now,
      'closure_reason', COALESCE(p_reason, v_att.closure_reason, 'EXPLICIT_CLOCK_OUT'),
      'submitted_drafts', v_submitted_count,
      'submitted_by_actor', CASE WHEN v_submitted_count > 0 THEN v_submit_actor ELSE NULL END
    )
  );

  RETURN jsonb_build_object(
    'closed', true,
    'already_closed', false,
    'attendance_id', v_att.id,
    'effective_end_at', v_eff_end,
    'finalised_at', v_now,
    'closure_reason', COALESCE(p_reason, v_att.closure_reason, 'EXPLICIT_CLOCK_OUT'),
    'submitted_drafts', v_submitted_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public._internal_close_attendance(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Idempotent Lazy & Scheduled Expiry Enforcement Engine (Sec. 3.2, 7.2, 12.3 #4, 12.6)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._enforce_employee_expiry(
  p_tenant_id UUID,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  v_att public.attendance;
  v_cutoff TIMESTAMPTZ;
  v_grace_mins INTEGER := 5;
  v_deadline TIMESTAMPTZ;
  v_frozen JSONB := NULL;
  v_pending_count INTEGER := 0;
  v_ob RECORD;
  v_reviewer_id UUID;
  v_missed_count INTEGER := 0;
  v_close_res JSONB := NULL;
  v_transitioned BOOLEAN := false;
BEGIN
  PERFORM public._acquire_employee_lock(p_tenant_id, p_user_id);

  SELECT * INTO v_att
  FROM public.attendance
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND status IN ('ACTIVE', 'CLOSING')
  ORDER BY clock_in DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('transitioned', false);
  END IF;

  -- Step A: ACTIVE session reached or passed effective cutoff -> freeze & transition to CLOSING
  IF v_att.status = 'ACTIVE' THEN
    IF v_att.confirmed_end_at IS NOT NULL OR v_att.max_end_at IS NOT NULL THEN
      v_cutoff := LEAST(
        COALESCE(v_att.confirmed_end_at, v_att.max_end_at),
        COALESCE(v_att.max_end_at, v_att.confirmed_end_at)
      );
      v_cutoff := date_trunc('second', v_cutoff);

      IF v_now >= v_cutoff THEN
        -- 1. Close any open break at cutoff
        UPDATE public.attendance_breaks
        SET end_at = GREATEST(start_at, v_cutoff),
            closure_reason = 'AUTO_CUTOFF',
            version = version + 1,
            updated_at = v_now
        WHERE tenant_id = p_tenant_id
          AND attendance_id = v_att.id
          AND end_at IS NULL;

        -- 2. Freeze any running timer at exact cutoff (never at delayed job execution time)
        v_frozen := public._internal_freeze_active_timer(
          p_tenant_id,
          p_user_id,
          v_att.id,
          v_cutoff,
          'AUTO_CUTOFF',
          true
        );

        -- 3. Calculate immutable logging deadline from snapshotted grace minutes
        v_grace_mins := GREATEST(0, LEAST(15, COALESCE((v_att.policy_snapshot->>'log_grace_minutes')::integer, 5)));
        v_deadline := v_cutoff + make_interval(mins => v_grace_mins);

        UPDATE public.attendance
        SET status = 'CLOSING',
            effective_end_at = v_cutoff,
            clock_out = v_cutoff,
            logging_deadline_at = v_deadline,
            closure_reason = 'AUTO_CUTOFF',
            auto_clocked_out = true,
            auto_clockout_notes = format('Automatic session cutoff enforced at %s UTC.', to_char(v_cutoff AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
            version = COALESCE(version, 1) + 1
        WHERE id = v_att.id
        RETURNING * INTO v_att;

        -- Stamp deadline on all pending obligations for this attendance session
        UPDATE public.logging_obligations
        SET deadline_at = v_deadline,
            updated_at = v_now
        WHERE tenant_id = p_tenant_id
          AND user_id = p_user_id
          AND attendance_id = v_att.id
          AND status = 'PENDING_LOG';

        PERFORM public._record_audit_event(
          p_tenant_id,
          NULL,
          'attendance.auto_cutoff',
          'attendance',
          v_att.id,
          'ENFORCE_EXPIRY',
          NULL,
          jsonb_build_object('status', 'ACTIVE'),
          jsonb_build_object(
            'status', 'CLOSING',
            'effective_end_at', v_cutoff,
            'logging_deadline_at', v_deadline,
            'frozen_timer', v_frozen
          ),
          'AUTO_CUTOFF'
        );

        PERFORM public._enqueue_outbox(
          p_tenant_id,
          'attendance.auto_cutoff',
          'attendance',
          v_att.id::text,
          jsonb_build_object(
            'user_id', p_user_id,
            'attendance_id', v_att.id,
            'effective_end_at', v_cutoff,
            'logging_deadline_at', v_deadline
          )
        );

        v_transitioned := true;
      END IF;
    END IF;
  END IF;

  -- Step B: CLOSING session — if zero pending obligations OR deadline reached, finalize to CLOSED
  IF v_att.status = 'CLOSING' THEN
    SELECT COUNT(*) INTO v_pending_count
    FROM public.logging_obligations
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND attendance_id = v_att.id
      AND status = 'PENDING_LOG';

    IF v_pending_count = 0 THEN
      v_close_res := public._internal_close_attendance(
        p_tenant_id,
        p_user_id,
        v_att.id,
        v_att.effective_end_at,
        COALESCE(v_att.closure_reason, 'AUTO_CUTOFF'),
        v_att.explicit_submit_flag,
        v_att.closure_operation_id,
        NULL
      );
      v_transitioned := true;
    ELSIF v_att.logging_deadline_at IS NULL OR v_now >= v_att.logging_deadline_at THEN
      v_reviewer_id := public._resolve_exception_reviewer(p_tenant_id, p_user_id);

      FOR v_ob IN
        SELECT *
        FROM public.logging_obligations
        WHERE tenant_id = p_tenant_id
          AND user_id = p_user_id
          AND attendance_id = v_att.id
          AND status = 'PENDING_LOG'
        ORDER BY created_at ASC
        FOR UPDATE
      LOOP
        UPDATE public.logging_obligations
        SET status = 'MISSED_LOG',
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
          p_tenant_id,
          p_user_id,
          v_att.id,
          v_ob.timer_session_id,
          v_ob.id,
          v_ob.project_id,
          v_ob.task_id,
          CASE
            WHEN COALESCE(v_att.closure_reason, 'AUTO_CUTOFF') = 'AUTO_CUTOFF' THEN 'MISSED_LOG_AUTO_CUTOFF'
            ELSE 'MISSED_LOG_CLOCK_OUT'
          END,
          v_ob.original_work_date,
          v_ob.captured_seconds,
          COALESCE(v_att.closure_reason, 'AUTO_CUTOFF'),
          'OPEN',
          v_reviewer_id
        )
        ON CONFLICT (tenant_id, obligation_id)
        WHERE obligation_id IS NOT NULL AND review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
        DO NOTHING;

        PERFORM public._enqueue_outbox(
          p_tenant_id,
          'exception.missed_log_created',
          'logging_obligations',
          v_ob.id::text,
          jsonb_build_object(
            'user_id', p_user_id,
            'reviewer_id', v_reviewer_id,
            'obligation_id', v_ob.id,
            'timer_session_id', v_ob.timer_session_id,
            'captured_seconds', v_ob.captured_seconds,
            'original_work_date', v_ob.original_work_date,
            'closure_reason', COALESCE(v_att.closure_reason, 'AUTO_CUTOFF')
          )
        );

        v_missed_count := v_missed_count + 1;
      END LOOP;

      v_close_res := public._internal_close_attendance(
        p_tenant_id,
        p_user_id,
        v_att.id,
        v_att.effective_end_at,
        COALESCE(v_att.closure_reason, 'AUTO_CUTOFF'),
        v_att.explicit_submit_flag,
        v_att.closure_operation_id,
        NULL
      );
      v_transitioned := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'transitioned', v_transitioned,
    'missed_count', v_missed_count,
    'closed', v_close_res
  );
END;
$$;

REVOKE ALL ON FUNCTION public._enforce_employee_expiry(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. Canonical State Read RPC: get_canonical_work_state() (Sec. 12.4, 12.7)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_canonical_work_state()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_user RECORD;
  v_now TIMESTAMPTZ;
  v_att public.attendance;
  v_break public.attendance_breaks;
  v_timer RECORD;
  v_policy public.working_policies;
  v_has_att BOOLEAN := false;
  v_has_break BOOLEAN := false;
  v_has_timer BOOLEAN := false;
  v_has_policy BOOLEAN := false;
  v_group_policy_count INTEGER := 0;
  v_policy_conflict TEXT := NULL;
  v_pending JSONB := '[]'::jsonb;
  v_resumable JSONB := '[]'::jsonb;
  v_exceptions JSONB := '[]'::jsonb;
  v_drafts_count INTEGER := 0;
  v_effective_cutoff TIMESTAMPTZ := NULL;
BEGIN
  IF v_user_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT id, role, status, department, full_name
    INTO v_user
  FROM public.users
  WHERE id = v_user_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND OR v_user.status <> 'active' THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Your account is not active.');
  END IF;

  -- Enforce any overdue cutoff or grace-deadline transitions before reading state (Sec. 3.2, 12.3 #4, D21)
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  v_now := public._server_now();

  -- Resolve policy (employee override > single group policy > org default)
  SELECT wp.* INTO v_policy
  FROM public.working_policy_assignments wpa
  JOIN public.working_policies wp
    ON wp.id = wpa.policy_id
   AND wp.tenant_id = v_tenant_id
   AND wp.is_active = true
  WHERE wpa.tenant_id = v_tenant_id
    AND wpa.target_type = 'employee'
    AND wpa.target_user_id = v_user_id
  LIMIT 1;

  IF FOUND THEN
    v_has_policy := true;
  ELSE
    SELECT COUNT(*) INTO v_group_policy_count
    FROM public.working_policy_assignments wpa
    JOIN public.working_policies wp
      ON wp.id = wpa.policy_id
     AND wp.tenant_id = v_tenant_id
     AND wp.is_active = true
    WHERE wpa.tenant_id = v_tenant_id
      AND wpa.target_type = 'group'
      AND lower(btrim(wpa.target_department)) = lower(btrim(COALESCE(v_user.department, '')));

    IF v_group_policy_count > 1 THEN
      v_policy_conflict := 'Multiple conflicting group working policies are assigned to your department. Please contact your administrator.';
    ELSIF v_group_policy_count = 1 THEN
      SELECT wp.* INTO v_policy
      FROM public.working_policy_assignments wpa
      JOIN public.working_policies wp
        ON wp.id = wpa.policy_id
       AND wp.tenant_id = v_tenant_id
       AND wp.is_active = true
      WHERE wpa.tenant_id = v_tenant_id
        AND wpa.target_type = 'group'
        AND lower(btrim(wpa.target_department)) = lower(btrim(COALESCE(v_user.department, '')))
      LIMIT 1;
      v_has_policy := FOUND;
    ELSE
      SELECT wp.* INTO v_policy
      FROM public.working_policies wp
      WHERE wp.tenant_id = v_tenant_id
        AND wp.scope_type = 'org'
        AND wp.is_default = true
        AND wp.is_active = true
      LIMIT 1;
      v_has_policy := FOUND;
    END IF;
  END IF;

  -- Active or CLOSING attendance session
  SELECT * INTO v_att
  FROM public.attendance
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status IN ('ACTIVE', 'CLOSING')
  ORDER BY clock_in DESC NULLS LAST
  LIMIT 1;

  v_has_att := FOUND;

  IF v_has_att THEN
    v_effective_cutoff := LEAST(
      COALESCE(v_att.confirmed_end_at, v_att.max_end_at),
      COALESCE(v_att.max_end_at, v_att.confirmed_end_at)
    );

    -- Active break (if any)
    SELECT * INTO v_break
    FROM public.attendance_breaks
    WHERE tenant_id = v_tenant_id
      AND attendance_id = v_att.id
      AND end_at IS NULL
    LIMIT 1;
    v_has_break := FOUND;

    -- Current-session pending obligations
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', lo.id,
          'timer_session_id', lo.timer_session_id,
          'attendance_id', lo.attendance_id,
          'project_id', lo.project_id,
          'project_name', p.name,
          'task_id', lo.task_id,
          'task_title', t.title,
          'original_work_date', lo.original_work_date,
          'captured_seconds', lo.captured_seconds,
          'status', lo.status,
          'deadline_at', lo.deadline_at,
          'version', lo.version,
          'created_at', lo.created_at
        ) ORDER BY lo.created_at ASC
      ),
      '[]'::jsonb
    ) INTO v_pending
    FROM public.logging_obligations lo
    LEFT JOIN public.projects p ON p.id = lo.project_id
    LEFT JOIN public.tasks t ON t.id = lo.task_id
    WHERE lo.tenant_id = v_tenant_id
      AND lo.user_id = v_user_id
      AND lo.attendance_id = v_att.id
      AND lo.status = 'PENDING_LOG';

    -- Complete valid drafts belonging to this attendance session
    SELECT COUNT(*) INTO v_drafts_count
    FROM public.daily_logs dl
    WHERE dl.tenant_id = v_tenant_id
      AND dl.user_id = v_user_id
      AND dl.status = 'draft'
      AND dl.voided_at IS NULL
      AND (dl.attendance_id = v_att.id OR (dl.attendance_id IS NULL AND dl.log_date = v_att.date));
  END IF;

  -- Active running timer (if any)
  SELECT s.*, t.title AS task_title, p.name AS project_name
    INTO v_timer
  FROM public.task_timer_sessions s
  LEFT JOIN public.tasks t ON t.id = s.task_id
  LEFT JOIN public.projects p ON p.id = s.project_id
  WHERE s.tenant_id = v_tenant_id
    AND s.user_id = v_user_id
    AND s.status = 'running'
  ORDER BY s.started_at DESC
  LIMIT 1;
  v_has_timer := FOUND;

  -- Resumable continuations
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', tc.id,
        'task_id', tc.task_id,
        'task_title', t.title,
        'project_id', tc.project_id,
        'project_name', p.name,
        'latest_timer_session_id', tc.latest_timer_session_id,
        'updated_at', tc.updated_at
      ) ORDER BY tc.updated_at DESC
    ),
    '[]'::jsonb
  ) INTO v_resumable
  FROM public.task_continuations tc
  LEFT JOIN public.tasks t ON t.id = tc.task_id
  LEFT JOIN public.projects p ON p.id = tc.project_id
  WHERE tc.tenant_id = v_tenant_id
    AND tc.user_id = v_user_id
    AND tc.state = 'RESUMABLE';

  -- Historical unresolved exceptions (read-only notices; never block next day's clock-in)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', rc.id,
        'exception_type', rc.exception_type,
        'original_work_date', rc.original_work_date,
        'captured_seconds', rc.captured_seconds,
        'review_state', rc.review_state,
        'task_id', rc.task_id,
        'task_title', t.title,
        'project_id', rc.project_id,
        'project_name', p.name,
        'employee_explanation', rc.employee_explanation,
        'created_at', rc.created_at
      ) ORDER BY rc.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_exceptions
  FROM public.reconciliation_cases rc
  LEFT JOIN public.tasks t ON t.id = rc.task_id
  LEFT JOIN public.projects p ON p.id = rc.project_id
  WHERE rc.tenant_id = v_tenant_id
    AND rc.user_id = v_user_id
    AND rc.review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED');

  RETURN jsonb_build_object(
    'server_now', v_now,
    'policy_conflict', v_policy_conflict,
    'policy', CASE WHEN v_has_policy THEN jsonb_build_object(
      'id', v_policy.id,
      'name', v_policy.name,
      'scope_type', v_policy.scope_type,
      'version', v_policy.version,
      'iana_timezone', v_policy.iana_timezone,
      'planned_duration_seconds', v_policy.planned_duration_seconds,
      'max_continuous_seconds', v_policy.max_continuous_seconds,
      'allow_declared_end', v_policy.allow_declared_end,
      'extension_increments_minutes', v_policy.extension_increments_minutes,
      'reminder_before_end_minutes', v_policy.reminder_before_end_minutes,
      'log_grace_minutes', v_policy.log_grace_minutes,
      'auto_submit_valid_drafts', v_policy.auto_submit_valid_drafts,
      'approval_enabled', v_policy.approval_enabled,
      'manual_logs_enabled', v_policy.manual_logs_enabled,
      'breaks_enabled', v_policy.breaks_enabled,
      'reference_shift_start', v_policy.reference_shift_start,
      'reference_shift_end', v_policy.reference_shift_end
    ) ELSE NULL END,
    'attendance', CASE WHEN v_has_att THEN jsonb_build_object(
      'id', v_att.id,
      'date', v_att.date,
      'status', v_att.status,
      'work_mode', v_att.work_mode,
      'clock_in', v_att.clock_in,
      'initial_expected_end_at', v_att.initial_expected_end_at,
      'confirmed_end_at', v_att.confirmed_end_at,
      'max_end_at', v_att.max_end_at,
      'effective_cutoff_at', v_effective_cutoff,
      'effective_end_at', v_att.effective_end_at,
      'logging_deadline_at', v_att.logging_deadline_at,
      'closure_reason', v_att.closure_reason,
      'iana_timezone', v_att.iana_timezone,
      'policy_version', v_att.policy_version,
      'version', v_att.version
    ) ELSE NULL END,
    'active_break', CASE WHEN v_has_break THEN jsonb_build_object(
      'id', v_break.id,
      'attendance_id', v_break.attendance_id,
      'start_at', v_break.start_at,
      'version', v_break.version
    ) ELSE NULL END,
    'running_timer', CASE WHEN v_has_timer THEN jsonb_build_object(
      'id', v_timer.id,
      'attendance_id', v_timer.attendance_id,
      'project_id', v_timer.project_id,
      'project_name', v_timer.project_name,
      'task_id', v_timer.task_id,
      'task_title', v_timer.task_title,
      'started_at', v_timer.started_at,
      'last_resumed_at', v_timer.last_resumed_at,
      'accumulated_seconds', v_timer.accumulated_seconds,
      'version', v_timer.version
    ) ELSE NULL END,
    'pending_obligations', v_pending,
    'pending_count', jsonb_array_length(v_pending),
    'resumable_continuations', v_resumable,
    'drafts_count', v_drafts_count,
    'open_exceptions', v_exceptions,
    'allowed_actions', jsonb_build_object(
      'can_clock_in', (NOT v_has_att AND v_policy_conflict IS NULL),
      'can_extend', (v_has_att AND v_att.status = 'ACTIVE' AND v_att.confirmed_end_at IS NOT NULL AND v_att.max_end_at IS NOT NULL AND v_now < v_att.confirmed_end_at AND v_att.confirmed_end_at < v_att.max_end_at),
      'can_start_break', (v_has_att AND v_att.status = 'ACTIVE' AND NOT v_has_break AND COALESCE((v_att.policy_snapshot->>'breaks_enabled')::boolean, CASE WHEN v_has_policy THEN v_policy.breaks_enabled ELSE true END)),
      'can_end_break', v_has_break,
      'can_clock_out', (v_has_att AND v_att.status = 'ACTIVE'),
      'can_start_timer', (v_has_att AND v_att.status = 'ACTIVE' AND NOT v_has_break AND NOT v_has_timer AND jsonb_array_length(v_pending) = 0)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_canonical_work_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_canonical_work_state() TO authenticated;
