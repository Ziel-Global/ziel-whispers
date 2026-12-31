-- ============================================================================
-- Ziel One (v1.4) — Module B3 (E1-T09): Cutoff Engine, Reminders, Notifications
-- ----------------------------------------------------------------------------
-- Depends On: 20271230130000 (_notify_user)
--
-- - Every clock-out path now closes the session properly. Older paths only set
--   clock_out and left status ACTIVE, which blocked the next clock-in.
-- - run_session_jobs runs once a minute (pg_cron): cutoffs and grace periods,
--   reminders, and turning outbox events into in-app notifications.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Settle sessions whose clock_out was set without a status
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_settle_clock_out()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deadline TIMESTAMPTZ := public._server_now();
  v_leave_end TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A finished day added by an admin
    NEW.status := 'CLOSED';
    NEW.effective_end_at := NEW.clock_out;
    NEW.finalised_at := public._server_now();
    NEW.closure_reason := COALESCE(NEW.closure_reason, 'EXPLICIT_CLOCK_OUT');
    RETURN NEW;
  END IF;

  -- Logs cannot be added during hourly leave, so the grace period starts after it
  IF NEW.clockout_leave_request_id IS NOT NULL THEN
    SELECT w.win_end INTO v_leave_end
    FROM public.leave_requests lr
    CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
    WHERE lr.id = NEW.clockout_leave_request_id;
    v_deadline := GREATEST(v_deadline, v_leave_end);
  END IF;
  v_deadline := v_deadline + make_interval(
    mins => LEAST(15, GREATEST(0, COALESCE((NEW.policy_snapshot->>'log_grace_minutes')::int, 5))));

  -- Pending time that was recorded without a session belongs to this one
  UPDATE public.logging_obligations
  SET attendance_id = COALESCE(attendance_id, NEW.id), deadline_at = v_deadline, updated_at = public._server_now()
  WHERE tenant_id = NEW.tenant_id AND user_id = NEW.user_id AND status = 'PENDING_LOG'
    AND (attendance_id = NEW.id OR (attendance_id IS NULL AND original_work_date = NEW.date));

  UPDATE public.attendance
  SET status = 'CLOSING', effective_end_at = NEW.clock_out, logging_deadline_at = v_deadline,
      closure_reason = CASE
        WHEN NEW.clockout_leave_request_id IS NOT NULL THEN 'HOURLY_LEAVE'
        WHEN NEW.auto_clocked_out THEN 'AUTO_CUTOFF'
        ELSE 'EXPLICIT_CLOCK_OUT' END
  WHERE id = NEW.id;

  -- Closes it now when no log is owed
  PERFORM public._enforce_employee_expiry(NEW.tenant_id, NEW.user_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_settle_clock_out_insert ON public.attendance;
CREATE TRIGGER trg_settle_clock_out_insert
  BEFORE INSERT ON public.attendance
  FOR EACH ROW
  WHEN (NEW.clock_out IS NOT NULL AND NEW.status = 'ACTIVE')
  EXECUTE FUNCTION public.trg_fn_settle_clock_out();

-- Runs after trg_auto_pause_task_timers_on_clock_out (same event, name order),
-- so a timer stopped by the clock-out already owes its log here.
DROP TRIGGER IF EXISTS trg_settle_clock_out ON public.attendance;
CREATE TRIGGER trg_settle_clock_out
  AFTER UPDATE OF clock_out ON public.attendance
  FOR EACH ROW
  WHEN (OLD.clock_out IS NULL AND NEW.clock_out IS NOT NULL AND NEW.status = 'ACTIVE')
  EXECUTE FUNCTION public.trg_fn_settle_clock_out();

-- Rows already left in that state
UPDATE public.attendance
SET status = 'CLOSED', effective_end_at = clock_out, finalised_at = now(),
    closure_reason = COALESCE(closure_reason, 'LEGACY_MIGRATION')
WHERE status = 'ACTIVE' AND clock_out IS NOT NULL;

-- Time handed to a reviewer no longer waits on the employee's timer
CREATE OR REPLACE FUNCTION public.trg_fn_release_timer_on_missed_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.task_timer_sessions
  SET status = 'stopped', is_resumable = false, updated_at = public._server_now()
  WHERE id = NEW.timer_session_id AND status IN ('paused', 'completed');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_release_timer_on_missed_log ON public.logging_obligations;
CREATE TRIGGER trg_release_timer_on_missed_log
  AFTER UPDATE OF status ON public.logging_obligations
  FOR EACH ROW
  WHEN (NEW.status = 'MISSED_LOG' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.trg_fn_release_timer_on_missed_log();

-- ----------------------------------------------------------------------------
-- 2. Cutoffs and grace periods
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_session_expiry()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  r RECORD;
  v_done INTEGER := 0;
  v_failed INTEGER := 0;
BEGIN
  FOR r IN
    SELECT tenant_id, user_id
    FROM public.attendance
    WHERE (status = 'ACTIVE' AND LEAST(confirmed_end_at, max_end_at) <= v_now) OR status = 'CLOSING'
    ORDER BY user_id
  LOOP
    -- One person's failure must not stop the rest
    BEGIN
      IF (public._enforce_employee_expiry(r.tenant_id, r.user_id)->>'transitioned')::boolean THEN
        v_done := v_done + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      RAISE WARNING 'run_session_expiry: user % failed: %', r.user_id, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('transitioned', v_done, 'failed', v_failed);
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Reminders. Each one is sent once (see _notify_user).
-- ----------------------------------------------------------------------------
-- shortcut: business days are Monday to Friday, use each tenant's working days if they need it.
CREATE OR REPLACE FUNCTION public._business_days_since(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT count(*)::int
  FROM generate_series(p_from + interval '1 day', p_to, interval '1 day') d
  WHERE extract(isodow FROM d AT TIME ZONE 'Asia/Karachi') < 6;
$$;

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
      public._business_days_since(rc.created_at, v_now) AS days,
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

-- ----------------------------------------------------------------------------
-- 4. Outbox worker: events become in-app notifications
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
        PERFORM public._notify_user(
          e.tenant_id, v_user, e.event_type, 'Your session ended',
          format('Your work session ended at %s. Any missing log can be added until %s.',
            to_char((e.payload->>'effective_end_at')::timestamptz AT TIME ZONE 'Asia/Karachi', 'HH12:MI AM'),
            to_char((e.payload->>'logging_deadline_at')::timestamptz AT TIME ZONE 'Asia/Karachi', 'HH12:MI AM')),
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

-- ----------------------------------------------------------------------------
-- 5. One job, once a minute
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_session_jobs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_step TEXT;
  v_part JSONB;
  v_result JSONB := '{}'::jsonb;
BEGIN
  -- Each step stands alone, so a failed reminder cannot undo a cutoff
  FOREACH v_step IN ARRAY ARRAY['run_session_expiry', 'run_session_reminders', 'dispatch_outbox_events'] LOOP
    BEGIN
      EXECUTE format('SELECT public.%I()', v_step) INTO v_part;
    EXCEPTION WHEN OTHERS THEN
      v_part := jsonb_build_object('error', SQLERRM);
      RAISE WARNING '% failed: %', v_step, SQLERRM;
    END;
    v_result := v_result || jsonb_build_object(v_step, v_part);
  END LOOP;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public._business_days_since(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_session_expiry() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_session_reminders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispatch_outbox_events(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_session_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_session_jobs() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('ziel-session-jobs');
    EXCEPTION WHEN OTHERS THEN
    END;
    PERFORM cron.schedule('ziel-session-jobs', '* * * * *', 'SELECT public.run_session_jobs();');
  ELSE
    RAISE WARNING 'pg_cron is off: sessions will only be closed when their owner opens the app.';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
