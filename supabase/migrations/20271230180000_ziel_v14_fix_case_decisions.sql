-- ============================================================================
-- Ziel One (v1.4) — Safer request decisions (E1-T10, Sec. 8, 12.8, A16, D34, D36)
-- ----------------------------------------------------------------------------
-- Depends On: 20271230160000 (reconciliation)
--
-- - Every decision needs a reason and evidence.
-- - Accepted time must fit the recorded timer, the attendance and the other logs.
-- - A log correction adds a new version. The old log is kept as voided.
-- ============================================================================

-- Attendance without breaks, and the time already credited, for the day of a case.
-- For a log correction, the log being corrected is current_seconds, not credited.
CREATE OR REPLACE FUNCTION public._case_day_totals(
  p_case_id UUID,
  OUT attendance_seconds INTEGER,
  OUT credited_seconds INTEGER,
  OUT current_seconds INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH c AS (
    SELECT *, CASE WHEN exception_type = 'SUBMITTED_LOG_CORRECTION' THEN reconciled_log_id END AS old_log_id
    FROM public.reconciliation_cases WHERE id = p_case_id
  ), att AS (
    SELECT a.id, date_trunc('second', a.clock_in) AS s,
      date_trunc('second', COALESCE(a.effective_end_at, a.clock_out,
        LEAST(public._server_now(), a.confirmed_end_at, a.max_end_at))) AS e
    FROM public.attendance a
    JOIN c ON a.tenant_id = c.tenant_id AND a.user_id = c.user_id
    WHERE a.clock_in IS NOT NULL AND (a.id = c.attendance_id OR a.date = c.original_work_date)
  ), logs AS (
    SELECT dl.id = c.old_log_id AS is_old,
      CASE WHEN dl.source IN ('TIMER', 'ADMIN_RECONCILED')
        THEN COALESCE(dl.exact_seconds, dl.hours * 3600) ELSE dl.hours * 3600 END AS secs
    FROM public.daily_logs dl
    JOIN c ON dl.tenant_id = c.tenant_id AND dl.user_id = c.user_id
    WHERE dl.status NOT IN ('voided', 'rejected') AND dl.approval_status <> 'REJECTED'
      AND (dl.id = c.old_log_id OR dl.attendance_id IN (SELECT id FROM att)
        OR (dl.attendance_id IS NULL AND dl.log_date = c.original_work_date))
  )
  SELECT
    (COALESCE((SELECT sum(extract(epoch FROM GREATEST(e - s, interval '0'))) FROM att), 0)
      - COALESCE((
        SELECT sum(extract(epoch FROM GREATEST(LEAST(att.e, COALESCE(b.end_at, att.e)) - GREATEST(att.s, b.start_at), interval '0')))
        FROM att JOIN public.attendance_breaks b ON b.attendance_id = att.id), 0))::int,
    COALESCE((SELECT sum(secs) FROM logs WHERE is_old IS NOT TRUE), 0)::int,
    COALESCE((SELECT sum(secs) FROM logs WHERE is_old), 0)::int;
$$;

REVOKE ALL ON FUNCTION public._case_day_totals(UUID) FROM PUBLIC, anon, authenticated;

-- The same numbers for the reviewer's before and after view
CREATE OR REPLACE FUNCTION public.get_case_day_totals(p_case_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.platform_role() IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM public.reconciliation_cases rc
    JOIN public.users u ON u.id = auth.uid() AND u.tenant_id = rc.tenant_id AND u.status = 'active'
    WHERE rc.id = p_case_id AND rc.tenant_id = public.current_tenant_id()
      AND (u.role = 'admin' OR rc.assigned_reviewer_id = u.id)
  ) THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You do not have permission to perform this action.');
  END IF;
  RETURN (SELECT to_jsonb(d) FROM public._case_day_totals(p_case_id) d);
END;
$$;

-- The old version is dropped because two versions with default arguments would be
-- ambiguous to the API. Calls without the two new arguments still work.
DROP FUNCTION IF EXISTS public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT);

-- p_accepted_start and p_accepted_end: the part of a timer to accept (REDUCE)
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
  v_hash TEXT := md5(jsonb_build_array(p_case_id, p_decision, p_reason, p_accepted_seconds, p_category, p_summary, p_evidence,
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
  IF char_length(btrim(COALESCE(p_reason, ''))) = 0 OR char_length(btrim(COALESCE(p_evidence, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason and proof for this decision.');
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
        decision_reason = btrim(p_reason), decision_evidence = btrim(p_evidence), updated_at = v_now, version = version + 1
    WHERE id = p_case_id;
    PERFORM public._notify_user(
      v_tenant_id, v_admin, 'exception.escalated', 'Review passed to you',
      format('A request for %s needs your decision: %s', v_case.original_work_date, btrim(p_reason)),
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
            voided_at = v_now, voided_by = v_actor, void_reason = 'Replaced by a correction: ' || btrim(p_reason),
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
          to_jsonb(v_old_log), jsonb_build_object('status', 'voided', 'replaced_by', v_log_id), btrim(p_reason));
        PERFORM public._record_audit_event(
          v_tenant_id, v_actor, 'log.revised', 'daily_logs', v_log_id, 'DECIDE_CASE', p_idempotency_key,
          jsonb_build_object('hours', v_old_log.hours, 'exact_seconds', v_old_log.exact_seconds),
          jsonb_build_object('hours', v_hours, 'exact_seconds', v_seconds), btrim(p_reason));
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
        decision = p_decision, decision_reason = btrim(p_reason), decision_evidence = btrim(p_evidence),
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
      format('Your request for %s was decided. Reason: %s', v_case.original_work_date, btrim(p_reason)),
      jsonb_build_object('case_id', p_case_id));
  END IF;

  SELECT to_jsonb(rc) INTO v_result FROM public.reconciliation_cases rc WHERE id = p_case_id;
  PERFORM public._record_audit_event(
    v_tenant_id, v_actor, 'exception.' || lower(p_decision), 'reconciliation_cases', p_case_id, 'DECIDE_CASE',
    p_idempotency_key, to_jsonb(v_case), v_result, btrim(p_reason));
  PERFORM public._save_idempotency(
    v_tenant_id, v_actor, 'DECIDE_CASE', p_case_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_case_day_totals(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_case_day_totals(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_case(UUID, TEXT, INTEGER, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

NOTIFY pgrst, 'reload schema';
