-- ============================================================================
-- Ziel One (v1.4) — Module B3 (E1-T10): Exceptions and Corrections
-- ----------------------------------------------------------------------------
-- Depends On: 20271230140000 (_require_role, _require_log_*), 20271230150000
--
-- Employee: explain a missed log, or ask for a correction.
-- Reviewer (the assigned person, or any admin; never for their own case):
--   CONFIRM, REDUCE, REJECT or ESCALATE.
-- Admin: end someone's session, or correct a closed attendance record.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._lock_open_case(p_case_id UUID, p_expected_version INTEGER)
RETURNS public.reconciliation_cases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_case public.reconciliation_cases;
BEGIN
  SELECT * INTO v_case
  FROM public.reconciliation_cases
  WHERE id = p_case_id AND tenant_id = public.current_tenant_id()
  FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Request not found.');
  END IF;
  IF v_case.review_state IN ('RESOLVED', 'REJECTED') THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This request has already been decided.');
  END IF;
  IF p_expected_version IS NOT NULL AND v_case.version <> p_expected_version THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This request changed while you had it open. Refresh and try again.');
  END IF;
  RETURN v_case;
END;
$$;

REVOKE ALL ON FUNCTION public._lock_open_case(UUID, INTEGER) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Employee
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_case_explanation(
  p_case_id UUID,
  p_explanation TEXT,
  p_evidence TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL
)
RETURNS public.reconciliation_cases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_case public.reconciliation_cases := public._lock_open_case(p_case_id, p_expected_version);
  v_before JSONB := jsonb_build_object('employee_explanation', v_case.employee_explanation);
BEGIN
  IF v_case.user_id IS DISTINCT FROM auth.uid() THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You can only explain your own requests.');
  END IF;
  PERFORM public._require_log_description(p_explanation);

  UPDATE public.reconciliation_cases
  SET employee_explanation = btrim(p_explanation), employee_evidence = NULLIF(btrim(p_evidence), ''),
      explanation_updated_at = public._server_now(), updated_at = public._server_now(), version = version + 1
  WHERE id = p_case_id
  RETURNING * INTO v_case;

  PERFORM public._record_audit_event(
    v_case.tenant_id, auth.uid(), 'exception.explained', 'reconciliation_cases', v_case.id, 'EXPLAIN_CASE', NULL,
    v_before, jsonb_build_object('employee_explanation', v_case.employee_explanation));
  PERFORM public._notify_user(
    v_case.tenant_id, v_case.assigned_reviewer_id, 'exception.explained', 'Explanation added',
    format('%s explained the request for %s.',
      (SELECT full_name FROM public.users WHERE id = v_case.user_id), v_case.original_work_date),
    jsonb_build_object('case_id', v_case.id, 'review', true));
  RETURN v_case;
END;
$$;

-- p_seconds is the total time the employee says is right
CREATE OR REPLACE FUNCTION public.request_correction(
  p_type TEXT,
  p_work_date DATE,
  p_explanation TEXT,
  p_evidence TEXT DEFAULT NULL,
  p_task_id UUID DEFAULT NULL,
  p_log_id UUID DEFAULT NULL,
  p_seconds INTEGER DEFAULT 0,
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
  v_hash TEXT := md5(jsonb_build_array(p_type, p_work_date, p_explanation, p_evidence, p_task_id, p_log_id, p_seconds)::text);
  v_result JSONB;
  v_project_id UUID;
  v_task_id UUID := p_task_id;
  v_date DATE := p_work_date;
  v_att_id UUID;
  v_log public.daily_logs;
  v_case public.reconciliation_cases;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'REQUEST_CORRECTION', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  IF p_type IS NULL OR p_type NOT IN ('FORGOTTEN_START', 'ATTENDANCE_DISCREPANCY', 'SUBMITTED_LOG_CORRECTION') THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please choose what you want corrected.');
  END IF;
  PERFORM public._require_log_description(p_explanation);

  IF p_type = 'SUBMITTED_LOG_CORRECTION' THEN
    SELECT * INTO v_log FROM public.daily_logs
    WHERE id = p_log_id AND tenant_id = v_tenant_id AND user_id = v_user_id AND status = 'submitted';
    IF NOT FOUND THEN
      PERFORM public._raise_domain_error('NOT_FOUND', 'Submitted log not found.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.reconciliation_cases WHERE tenant_id = v_tenant_id
               AND reconciled_log_id = p_log_id AND review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED')) THEN
      PERFORM public._raise_domain_error('STALE_STATE', 'A correction for this log is already waiting for review.');
    END IF;
    v_date := v_log.log_date;
    v_project_id := v_log.project_id;
    v_task_id := v_log.task_id;
    v_att_id := v_log.attendance_id;
  ELSIF p_type = 'FORGOTTEN_START' THEN
    SELECT t.project_id INTO v_project_id
    FROM public.tasks t
    WHERE t.id = p_task_id AND t.tenant_id = v_tenant_id
      AND (t.assigned_to = v_user_id OR EXISTS (
        SELECT 1 FROM public.task_collaborators tc WHERE tc.task_id = t.id AND tc.user_id = v_user_id));
    IF NOT FOUND THEN
      PERFORM public._raise_domain_error('NOT_FOUND', 'Choose one of your tasks.');
    END IF;
  END IF;

  IF p_type <> 'ATTENDANCE_DISCREPANCY' AND COALESCE(p_seconds, 0) NOT BETWEEN 60 AND 86400 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Enter the correct time, from 1 minute to 24 hours.');
  END IF;
  IF v_date IS NULL OR v_date > (public._server_now() AT TIME ZONE 'Asia/Karachi')::date THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Choose today or an earlier date.');
  END IF;

  IF v_att_id IS NULL THEN
    SELECT id INTO v_att_id FROM public.attendance
    WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND date = v_date
    ORDER BY clock_in DESC NULLS LAST LIMIT 1;
  END IF;

  INSERT INTO public.reconciliation_cases (
    tenant_id, user_id, attendance_id, project_id, task_id, exception_type, original_work_date, captured_seconds,
    capture_reason, assigned_reviewer_id, employee_explanation, employee_evidence, explanation_updated_at, reconciled_log_id
  )
  VALUES (
    v_tenant_id, v_user_id, v_att_id, v_project_id, v_task_id, p_type, v_date,
    CASE WHEN p_type = 'ATTENDANCE_DISCREPANCY' THEN 0 ELSE p_seconds END,
    'EMPLOYEE_REQUEST', public._resolve_exception_reviewer(v_tenant_id, v_user_id),
    btrim(p_explanation), NULLIF(btrim(p_evidence), ''), public._server_now(),
    CASE WHEN p_type = 'SUBMITTED_LOG_CORRECTION' THEN p_log_id END
  )
  RETURNING * INTO v_case;

  PERFORM public._record_audit_event(
    v_tenant_id, v_user_id, 'exception.requested', 'reconciliation_cases', v_case.id, 'REQUEST_CORRECTION',
    p_idempotency_key, NULL, to_jsonb(v_case));
  PERFORM public._notify_user(
    v_tenant_id, v_case.assigned_reviewer_id, 'exception.review_needed', 'Correction to review',
    format('%s asked for a correction for %s.', (SELECT full_name FROM public.users WHERE id = v_user_id), v_date),
    jsonb_build_object('case_id', v_case.id, 'review', true));

  v_result := to_jsonb(v_case);
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'REQUEST_CORRECTION', v_case.id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Reviewer decision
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
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_hash TEXT := md5(jsonb_build_array(p_case_id, p_decision, p_reason, p_accepted_seconds, p_category, p_summary, p_evidence)::text);
  v_now TIMESTAMPTZ := public._server_now();
  v_result JSONB;
  v_employee UUID;
  v_case public.reconciliation_cases;
  v_old_log public.daily_logs;
  v_role TEXT;
  v_seconds INTEGER;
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
  IF p_decision <> 'CONFIRM' AND char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for this decision.');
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
        decision_reason = btrim(p_reason), updated_at = v_now, version = version + 1
    WHERE id = p_case_id;
    PERFORM public._notify_user(
      v_tenant_id, v_admin, 'exception.escalated', 'Review passed to you',
      format('A request for %s needs your decision: %s', v_case.original_work_date, btrim(p_reason)),
      jsonb_build_object('case_id', p_case_id, 'review', true, 'dedupe_key', concat_ws(':', p_case_id, v_case.version)));

  ELSE
    IF v_accepted AND v_case.exception_type <> 'ATTENDANCE_DISCREPANCY' THEN
      v_seconds := CASE WHEN p_decision = 'CONFIRM' THEN v_case.captured_seconds ELSE p_accepted_seconds END;
      IF p_decision = 'REDUCE' AND (v_seconds IS NULL OR v_seconds < 1 OR v_seconds >= v_case.captured_seconds) THEN
        PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Enter less time than was recorded, or confirm it in full.');
      END IF;
      v_hours := LEAST(1440, GREATEST(1, ROUND(v_seconds / 60.0))) / 60.0;

      IF v_case.exception_type = 'SUBMITTED_LOG_CORRECTION' THEN
        SELECT * INTO v_old_log FROM public.daily_logs WHERE id = v_case.reconciled_log_id FOR UPDATE;
        IF NOT FOUND OR v_old_log.status = 'voided' THEN
          PERFORM public._raise_domain_error('STALE_STATE', 'This log was removed. Reject the request instead.');
        END IF;
        v_log_id := v_old_log.id;
        UPDATE public.daily_logs
        SET hours = v_hours, exact_seconds = v_seconds, revision = revision + 1, version = version + 1
        WHERE id = v_log_id;
        PERFORM public._record_audit_event(
          v_tenant_id, v_actor, 'log.revised', 'daily_logs', v_log_id, 'DECIDE_CASE', p_idempotency_key,
          jsonb_build_object('hours', v_old_log.hours, 'exact_seconds', v_old_log.exact_seconds),
          jsonb_build_object('hours', v_hours, 'exact_seconds', v_seconds), p_reason);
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
        decision = p_decision, decision_reason = NULLIF(btrim(p_reason), ''), decision_evidence = NULLIF(btrim(p_evidence), ''),
        accepted_seconds = COALESCE(v_seconds, 0), reviewer_category = p_category, reviewer_summary = NULLIF(btrim(p_summary), ''),
        decided_by = v_actor, decided_at = v_now, reconciled_log_id = COALESCE(v_log_id, reconciled_log_id),
        updated_at = v_now, version = version + 1
    WHERE id = p_case_id;

    PERFORM public._notify_user(
      v_tenant_id, v_case.user_id, 'exception.decided',
      CASE p_decision WHEN 'CONFIRM' THEN 'Request approved' WHEN 'REDUCE' THEN 'Request approved with less time' ELSE 'Request rejected' END,
      format('Your request for %s was decided.%s', v_case.original_work_date,
        COALESCE(' Reason: ' || NULLIF(btrim(p_reason), ''), '')),
      jsonb_build_object('case_id', p_case_id));
  END IF;

  SELECT to_jsonb(rc) INTO v_result FROM public.reconciliation_cases rc WHERE id = p_case_id;
  PERFORM public._record_audit_event(
    v_tenant_id, v_actor, 'exception.' || lower(p_decision), 'reconciliation_cases', p_case_id, 'DECIDE_CASE',
    p_idempotency_key, to_jsonb(v_case), v_result, p_reason);
  PERFORM public._save_idempotency(
    v_tenant_id, v_actor, 'DECIDE_CASE', p_case_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Admin
-- ----------------------------------------------------------------------------
-- The employee still gets the normal grace period to add a pending log
CREATE OR REPLACE FUNCTION public.admin_terminate_session(p_attendance_id UUID, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_now TIMESTAMPTZ := date_trunc('second', public._server_now());
  v_att public.attendance;
  v_deadline TIMESTAMPTZ;
BEGIN
  PERFORM public._require_role(ARRAY['admin', 'hr_manager']);
  IF char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for ending this session.');
  END IF;

  SELECT * INTO v_att FROM public.attendance WHERE id = p_attendance_id AND tenant_id = v_tenant_id;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Session not found.');
  END IF;
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_att.user_id);
  SELECT * INTO v_att FROM public.attendance WHERE id = p_attendance_id FOR UPDATE;
  IF v_att.status <> 'ACTIVE' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This session has already ended.');
  END IF;

  PERFORM public._internal_freeze_active_timer(v_tenant_id, v_att.user_id, v_att.id, v_now, 'ADMIN', true);
  v_deadline := v_now + make_interval(
    mins => LEAST(15, GREATEST(0, COALESCE((v_att.policy_snapshot->>'log_grace_minutes')::int, 5))));
  UPDATE public.attendance
  SET status = 'CLOSING', clock_out = GREATEST(v_now, clock_in), effective_end_at = GREATEST(v_now, clock_in),
      logging_deadline_at = v_deadline, closure_reason = 'ADMIN_TERMINATION', version = version + 1
  WHERE id = p_attendance_id;
  UPDATE public.logging_obligations
  SET deadline_at = v_deadline, updated_at = v_now
  WHERE tenant_id = v_tenant_id AND attendance_id = p_attendance_id AND status = 'PENDING_LOG';

  PERFORM public._record_audit_event(
    v_tenant_id, auth.uid(), 'attendance.terminated', 'attendance', p_attendance_id, 'TERMINATE_SESSION', NULL,
    jsonb_build_object('status', 'ACTIVE'), jsonb_build_object('effective_end_at', v_now), p_reason);
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_att.user_id);
  PERFORM public._notify_user(
    v_tenant_id, v_att.user_id, 'attendance.terminated', 'Your session was ended',
    format('An administrator ended your work session. Reason: %s', btrim(p_reason)),
    jsonb_build_object('attendance_id', p_attendance_id));

  SELECT * INTO v_att FROM public.attendance WHERE id = p_attendance_id;
  RETURN jsonb_build_object('id', v_att.id, 'status', v_att.status, 'effective_end_at', v_att.effective_end_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_attendance(
  p_attendance_id UUID,
  p_clock_in TIMESTAMPTZ,
  p_clock_out TIMESTAMPTZ,
  p_reason TEXT,
  p_evidence TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_old public.attendance;
  v_new public.attendance;
BEGIN
  PERFORM public._require_role(ARRAY['admin']);
  IF char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for this correction.');
  END IF;
  SELECT * INTO v_old FROM public.attendance WHERE id = p_attendance_id AND tenant_id = v_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Attendance record not found.');
  END IF;
  IF v_old.user_id = auth.uid() THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You cannot correct your own attendance.');
  END IF;
  IF v_old.status <> 'CLOSED' OR (p_expected_version IS NOT NULL AND v_old.version <> p_expected_version) THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This record is still open or has changed. Refresh and try again.');
  END IF;
  IF p_clock_in IS NULL OR p_clock_out IS NULL OR p_clock_out <= p_clock_in
     OR p_clock_out > public._server_now() OR p_clock_out - p_clock_in > interval '24 hours' THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Clock-out must be after clock-in, in the past, and within 24 hours.');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.attendance a
    WHERE a.tenant_id = v_tenant_id AND a.user_id = v_old.user_id AND a.id <> v_old.id
      AND a.clock_in < p_clock_out AND COALESCE(a.clock_out, 'infinity') > p_clock_in
  ) THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'These times overlap another session.');
  END IF;

  UPDATE public.attendance
  SET original_clock_in = COALESCE(original_clock_in, clock_in), original_clock_out = COALESCE(original_clock_out, clock_out),
      clock_in = p_clock_in, clock_out = p_clock_out, effective_end_at = p_clock_out,
      correction_reason = btrim(p_reason), correction_evidence = NULLIF(btrim(p_evidence), ''), version = version + 1
  WHERE id = p_attendance_id
  RETURNING * INTO v_new;

  PERFORM public._record_audit_event(
    v_tenant_id, auth.uid(), 'attendance.corrected', 'attendance', p_attendance_id, 'CORRECT_ATTENDANCE', NULL,
    jsonb_build_object('clock_in', v_old.clock_in, 'clock_out', v_old.clock_out),
    jsonb_build_object('clock_in', p_clock_in, 'clock_out', p_clock_out), p_reason);
  PERFORM public._notify_user(
    v_tenant_id, v_old.user_id, 'attendance.corrected', 'Attendance corrected',
    format('Your attendance for %s was corrected. Reason: %s', v_old.date, btrim(p_reason)),
    jsonb_build_object('attendance_id', p_attendance_id));
  RETURN jsonb_build_object('id', v_new.id, 'version', v_new.version);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_case_explanation(UUID, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_correction(TEXT, DATE, TEXT, TEXT, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_terminate_session(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.correct_attendance(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_case_explanation(UUID, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_correction(TEXT, DATE, TEXT, TEXT, UUID, UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_terminate_session(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.correct_attendance(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
