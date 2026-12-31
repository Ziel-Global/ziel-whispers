-- ============================================================================
-- Ziel One (v1.4) — Use the saved time zone, not always Pakistan (Sec. 2.1, 12.1, B67)
-- ----------------------------------------------------------------------------
-- Depends On: 20271230150000 (cutoff engine), 20271230160000 (reconciliation)
--
-- Same functions as before. Only the time zone they read has changed.
-- ============================================================================

-- shortcut: business days are Monday to Friday, use each tenant's working days if they need it.
CREATE OR REPLACE FUNCTION public._business_days_since(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_timezone TEXT)
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT count(*)::int
  FROM generate_series(p_from + interval '1 day', p_to, interval '1 day') d
  WHERE extract(isodow FROM d AT TIME ZONE p_timezone) < 6;
$$;

REVOKE ALL ON FUNCTION public._business_days_since(TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.run_session_reminders()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  r RECORD;
  v_admin UUID;
  v_sent INTEGER := 0;
BEGIN
  -- Session is about to end. Only the nearest step is sent, never a late pile.
  FOR r IN
    SELECT a.tenant_id, a.user_id, a.id, c.cutoff, min(m.mins::int) AS mins, a.iana_timezone
    FROM public.attendance a
    CROSS JOIN LATERAL (SELECT LEAST(a.confirmed_end_at, a.max_end_at) AS cutoff) c
    CROSS JOIN LATERAL jsonb_array_elements_text(
      COALESCE(a.policy_snapshot->'reminder_before_end_minutes', '[30, 10, 5]'::jsonb)) AS m(mins)
    WHERE a.status = 'ACTIVE' AND c.cutoff > v_now AND c.cutoff - make_interval(mins => m.mins::int) <= v_now
    GROUP BY a.tenant_id, a.user_id, a.id, c.cutoff, a.iana_timezone
  LOOP
    v_sent := v_sent + public._notify_user(
      r.tenant_id, r.user_id, 'session.ending_soon', 'Your session ends soon',
      format('Your work session ends at %s. Add your logs, or extend it if you are still working.',
        to_char(r.cutoff AT TIME ZONE r.iana_timezone, 'HH12:MI AM')),
      jsonb_build_object('dedupe_key', concat_ws(':', r.id, extract(epoch FROM r.cutoff)::bigint, r.mins),
        'attendance_id', r.id))::int;
  END LOOP;

  -- A stopped timer is still waiting for its log
  FOR r IN
    SELECT lo.tenant_id, lo.user_id, lo.id, lo.timer_session_id, t.title, max(m.mins::int) AS mins
    FROM public.logging_obligations lo
    JOIN public.attendance a ON a.id = lo.attendance_id AND a.status IN ('ACTIVE', 'CLOSING')
    JOIN public.task_timer_sessions s ON s.id = lo.timer_session_id
    LEFT JOIN public.tasks t ON t.id = lo.task_id
    CROSS JOIN LATERAL jsonb_array_elements_text(
      COALESCE(a.policy_snapshot->'pending_reminder_minutes', '[5, 15]'::jsonb)) AS m(mins)
    WHERE lo.status = 'PENDING_LOG'
      AND COALESCE(s.effective_end_at, lo.created_at) + make_interval(mins => m.mins::int) <= v_now
    GROUP BY lo.tenant_id, lo.user_id, lo.id, lo.timer_session_id, t.title
  LOOP
    v_sent := v_sent + public._notify_user(
      r.tenant_id, r.user_id, 'log.pending_reminder', 'Work log needed',
      format('Add a log for "%s" before you start another task.', COALESCE(r.title, 'your last task')),
      jsonb_build_object('dedupe_key', concat_ws(':', r.id, r.mins), 'timer_session_id', r.timer_session_id))::int;
  END LOOP;

  -- Reviews that wait too long: remind the reviewer, then hand over to an admin
  FOR r IN
    SELECT rc.*, u.full_name, rv.role AS reviewer_role,
      public._business_days_since(rc.created_at, v_now, COALESCE(p.iana_timezone, 'UTC')) AS days,
      COALESCE(p.review_reminder_business_days, 1) AS remind_after,
      COALESCE(p.review_escalation_business_days, 3) AS escalate_after
    FROM public.reconciliation_cases rc
    JOIN public.users u ON u.id = rc.user_id
    LEFT JOIN public.users rv ON rv.id = rc.assigned_reviewer_id
    LEFT JOIN public.working_policies p
      ON p.tenant_id = rc.tenant_id AND p.scope_type = 'org' AND p.is_default AND p.is_active
    WHERE rc.review_state IN ('OPEN', 'IN_REVIEW')
      AND rc.created_at < v_now - interval '1 day'
    ORDER BY rc.id
    FOR UPDATE OF rc SKIP LOCKED
  LOOP
    IF r.days >= r.escalate_after THEN
      v_admin := r.assigned_reviewer_id;
      IF r.reviewer_role IS DISTINCT FROM 'admin' THEN
        SELECT id INTO v_admin FROM public.users
        WHERE tenant_id = r.tenant_id AND role = 'admin' AND status = 'active' AND id <> r.user_id
        ORDER BY created_at LIMIT 1;
      END IF;
      UPDATE public.reconciliation_cases
      SET review_state = 'ESCALATED', escalated_at = v_now, updated_at = v_now, version = version + 1,
          assigned_reviewer_id = COALESCE(v_admin, assigned_reviewer_id)
      WHERE id = r.id;
      PERFORM public._record_audit_event(
        r.tenant_id, NULL, 'exception.escalated', 'reconciliation_cases', r.id, 'ESCALATE_CASE', NULL,
        jsonb_build_object('review_state', r.review_state, 'assigned_reviewer_id', r.assigned_reviewer_id),
        jsonb_build_object('review_state', 'ESCALATED', 'assigned_reviewer_id', COALESCE(v_admin, r.assigned_reviewer_id)));
      v_sent := v_sent + public._notify_user(
        r.tenant_id, COALESCE(v_admin, r.assigned_reviewer_id), 'exception.escalated', 'Overdue review',
        format('The request from %s for %s has waited %s working days.', r.full_name, r.original_work_date, r.days),
        jsonb_build_object('case_id', r.id, 'review', true))::int;
    ELSIF r.days >= r.remind_after AND r.reminder_sent_at IS NULL THEN
      UPDATE public.reconciliation_cases SET reminder_sent_at = v_now WHERE id = r.id;
      v_sent := v_sent + public._notify_user(
        r.tenant_id, r.assigned_reviewer_id, 'exception.review_reminder', 'Review waiting',
        format('The request from %s for %s is waiting for your review.', r.full_name, r.original_work_date),
        jsonb_build_object('case_id', r.id, 'review', true))::int;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('sent', v_sent);
END;
$$;

DROP FUNCTION IF EXISTS public._business_days_since(TIMESTAMPTZ, TIMESTAMPTZ);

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

      IF e.event_type = 'attendance.auto_cutoff' THEN
        SELECT iana_timezone INTO v_tz FROM public.attendance WHERE id = (e.payload->>'attendance_id')::uuid;
        PERFORM public._notify_user(
          e.tenant_id, v_user, e.event_type, 'Your session ended',
          format('Your work session ended at %s. Any missing log can be added until %s.',
            to_char((e.payload->>'effective_end_at')::timestamptz AT TIME ZONE COALESCE(v_tz, 'UTC'), 'HH12:MI AM'),
            to_char((e.payload->>'logging_deadline_at')::timestamptz AT TIME ZONE COALESCE(v_tz, 'UTC'), 'HH12:MI AM')),
          jsonb_build_object('dedupe_key', e.id, 'attendance_id', e.payload->>'attendance_id'));

      ELSIF e.event_type = 'attendance.closed' AND e.payload->>'submitted_by_actor' = 'SYSTEM' THEN
        PERFORM public._notify_user(
          e.tenant_id, v_user, 'log.auto_submitted', 'Logs submitted for you',
          format('%s saved log(s) were submitted when your session closed.', e.payload->>'submitted_drafts'),
          jsonb_build_object('dedupe_key', e.id));

      ELSIF e.event_type = 'exception.missed_log_created' THEN
        PERFORM public._notify_user(
          e.tenant_id, v_user, e.event_type, 'Missed work log',
          format('%s minute(s) of recorded work on %s had no log. Add an explanation for your reviewer.',
            GREATEST(1, round((e.payload->>'captured_seconds')::numeric / 60)), e.payload->>'original_work_date'),
          jsonb_build_object('dedupe_key', e.id, 'obligation_id', e.payload->>'obligation_id'));
        SELECT full_name INTO v_name FROM public.users WHERE id = v_user;
        PERFORM public._notify_user(
          e.tenant_id, (e.payload->>'reviewer_id')::uuid, 'exception.review_needed', 'Missed log to review',
          format('%s has recorded work on %s without a log.', v_name, e.payload->>'original_work_date'),
          jsonb_build_object('dedupe_key', e.id, 'obligation_id', e.payload->>'obligation_id', 'review', true));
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
  v_tz TEXT;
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
  -- "Today" is the employee's: the zone of their last session, or else the company's
  v_tz := COALESCE(
    (SELECT iana_timezone FROM public.attendance
     WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND clock_in IS NOT NULL
     ORDER BY clock_in DESC LIMIT 1),
    (SELECT iana_timezone FROM public.working_policies
     WHERE tenant_id = v_tenant_id AND scope_type = 'org' AND is_default AND is_active LIMIT 1),
    'UTC');
  IF v_date IS NULL OR v_date > (public._server_now() AT TIME ZONE v_tz)::date THEN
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

NOTIFY pgrst, 'reload schema';
