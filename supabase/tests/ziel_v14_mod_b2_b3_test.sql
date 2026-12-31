-- Self-check for E1-T08, E1-T07, E1-T09 and E1-T10. Run on DEV only, after 20271230200000.
-- Everything is rolled back. A failed check stops with "FAILED: ...".
-- Run it on a working day: the log rules refuse logs on days off.
BEGIN;

CREATE FUNCTION pg_temp.ok(p_ok BOOLEAN, p_name TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_name; END IF;
END $$;

CREATE FUNCTION pg_temp.fails(p_sql TEXT, p_code TEXT, p_name TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'NO_ERROR';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'ZIEL_ERR::%"code": "' || p_code || '"%' THEN
    RAISE EXCEPTION 'FAILED: % (expected %, got %)', p_name, p_code, SQLERRM;
  END IF;
END $$;

CREATE FUNCTION pg_temp.at(p_ts TIMESTAMPTZ) RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO public.system_clock_overrides (id, frozen_now) VALUES (true, p_ts)
  ON CONFLICT (id) DO UPDATE SET frozen_now = EXCLUDED.frozen_now;
$$;

CREATE FUNCTION pg_temp.be(p_user UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
END $$;

DO $$
DECLARE
  t0 TIMESTAMPTZ := ((now() AT TIME ZONE 'Asia/Karachi')::date - 1 + TIME '10:00') AT TIME ZONE 'Asia/Karachi';
  txt TEXT := 'Self-check log entry text';
  u RECORD; adm UUID; a UUID; b UUID; pa UUID; att UUID; l UUID; l2 UUID; done_id UUID; n INT; j JSONB; j2 JSONB;
  s public.task_timer_sessions; c public.reconciliation_cases;
BEGIN
  SELECT usr.id, usr.tenant_id INTO u
  FROM public.users usr
  WHERE usr.role = 'employee' AND usr.status = 'active' AND usr.task_timer_enabled
    AND EXISTS (SELECT 1 FROM public.users x WHERE x.tenant_id = usr.tenant_id AND x.role = 'admin' AND x.status = 'active')
    AND NOT EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.user_id = usr.id
      AND lr.status = 'approved' AND t0::date BETWEEN lr.start_date - 1 AND lr.end_date + 1)
    AND (SELECT count(*) FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
      JOIN public.workflow_statuses ws ON ws.id = t.status_id
      WHERE t.tenant_id = usr.tenant_id AND ws.category <> 'done' AND p.status NOT IN ('completed', 'archived')) >= 2
  LIMIT 1;
  PERFORM pg_temp.ok(u.id IS NOT NULL, 'setup: needs an active employee, an admin and two open tasks');
  SELECT id INTO adm FROM public.users WHERE tenant_id = u.tenant_id AND role = 'admin' AND status = 'active' LIMIT 1;
  SELECT min(id::text)::uuid, max(id::text)::uuid INTO a, b FROM (
    SELECT t.id FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
    JOIN public.workflow_statuses ws ON ws.id = t.status_id
    WHERE t.tenant_id = u.tenant_id AND ws.category <> 'done' AND p.status NOT IN ('completed', 'archived') LIMIT 2) x;

  PERFORM pg_temp.be(adm);
  UPDATE public.users SET overtime_enabled = true, reports_to = NULL WHERE id = u.id; -- so any weekday works
  UPDATE public.tasks SET assigned_to = u.id WHERE id IN (a, b);
  SELECT project_id INTO pa FROM public.tasks WHERE id = a;
  UPDATE public.attendance SET status = 'CLOSED' WHERE user_id = u.id AND status <> 'CLOSED';
  UPDATE public.task_timer_sessions SET status = 'stopped', is_resumable = false
  WHERE user_id = u.id AND status IN ('running', 'paused', 'completed');
  DELETE FROM public.logging_obligations WHERE user_id = u.id;
  UPDATE public.outbox_events SET status = 'SENT' WHERE status <> 'SENT';

  -- ==== E1-T07: work logs ====
  PERFORM pg_temp.be(u.id);
  PERFORM pg_temp.at(t0);
  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0, 'onsite') RETURNING id INTO att;

  s := public.start_task_timer(a);
  PERFORM pg_temp.fails(format('SELECT public.save_quick_log(%L, ''development'', %L)', s.id, txt), 'STALE_STATE', 'no log while running');
  PERFORM pg_temp.at(t0 + interval '1 hour 7 seconds');
  s := public.pause_task_timer(s.id);
  PERFORM pg_temp.fails(format('SELECT public.save_quick_log(%L, ''nope'', %L)', s.id, txt), 'INVALID_CATEGORY', 'quick log checks the category');
  PERFORM pg_temp.fails(format('SELECT public.save_quick_log(%L, ''development'', ''<p>short</p>'')', s.id), 'INVALID_DESCRIPTION', 'HTML tags do not count as text');
  j := public.save_quick_log(s.id, 'Development', txt, '{}', 'q1');
  j2 := public.save_quick_log(s.id, 'Development', txt, '{}', 'q1');
  PERFORM pg_temp.ok(j = j2, 'same save twice makes one log');
  l := (j->>'id')::uuid;
  PERFORM pg_temp.ok((SELECT exact_seconds = 3607 AND hours = 1 AND category = 'development' AND status = 'draft'
    FROM public.daily_logs WHERE id = l), 'quick log keeps the exact time');

  -- Void a draft: kept as a record, counts as zero, and the log is owed again
  PERFORM public.void_draft_logs(ARRAY[l]);
  PERFORM pg_temp.ok((SELECT status = 'voided' AND hours = 0 AND exact_seconds = 3607 AND voided_by = u.id
    FROM public.daily_logs WHERE id = l), 'a deleted draft is kept as voided with no hours');
  PERFORM pg_temp.ok((SELECT status = 'PENDING_LOG' FROM public.logging_obligations WHERE timer_session_id = s.id), 'its log is owed again');
  PERFORM pg_temp.fails(format('SELECT public.submit_work_logs(''[]'', true)'), 'PENDING_LOG', 'no clock-out while a log is owed');
  l := (public.save_quick_log(s.id, 'development', txt)->>'id')::uuid;

  -- Submit All keeps the session open; Submit & Clock Out closes it
  PERFORM pg_temp.fails('SELECT public.submit_work_logs(''[]'')', 'NOT_FOUND', 'nothing to submit');
  j := public.submit_work_logs(jsonb_build_array(jsonb_build_object('id', l)), false, 's1');
  j2 := public.submit_work_logs(jsonb_build_array(jsonb_build_object('id', l)), false, 's1');
  PERFORM pg_temp.ok(j = j2 AND (j->>'submittedCount')::int = 1, 'same submit twice happens once');
  PERFORM pg_temp.ok((SELECT status = 'submitted' AND submitted_by_actor = 'USER' FROM public.daily_logs WHERE id = l), 'the log is submitted by the user');
  PERFORM pg_temp.ok((SELECT status = 'ACTIVE' AND clock_out IS NULL FROM public.attendance WHERE id = att), 'Submit All does not clock out');
  s := public.start_task_timer(b);
  PERFORM pg_temp.fails('SELECT public.submit_work_logs(''[]'', true)', 'TIMER_ALREADY_RUNNING', 'no clock-out while a timer runs');
  PERFORM pg_temp.at(t0 + interval '2 hours');
  PERFORM public.pause_task_timer(s.id);
  l2 := (public.save_quick_log(s.id, 'development', txt)->>'id')::uuid;
  PERFORM public.submit_work_logs(jsonb_build_array(jsonb_build_object('id', l2)), true);
  PERFORM pg_temp.ok((SELECT status = 'CLOSED' AND clock_out = t0 + interval '2 hours' AND closure_reason = 'EXPLICIT_CLOCK_OUT'
    FROM public.attendance WHERE id = att), 'Submit & Clock Out closes the session');

  -- Manager changes keep history
  PERFORM pg_temp.fails(format('SELECT public.revise_work_log(%L, ''{}'')', l), 'FORBIDDEN', 'an employee cannot revise logs');
  PERFORM pg_temp.fails(format('SELECT public.void_work_logs(ARRAY[%L]::uuid[])', l), 'FORBIDDEN', 'an employee cannot void submitted logs');
  PERFORM pg_temp.be(adm);
  PERFORM pg_temp.fails(format('SELECT public.revise_work_log(%L, ''{"description": "Another description"}'')', l), 'CONFIRM_REQUIRED', 'a changed log needs a reason');
  PERFORM pg_temp.fails(format('SELECT public.void_work_logs(ARRAY[%L]::uuid[])', l), 'CONFIRM_REQUIRED', 'a delete needs a reason');
  j := public.revise_work_log(l, jsonb_build_object('description', txt || ' changed', 'hours', 9), 'Typo');
  PERFORM pg_temp.ok((SELECT revision = 2 AND hours = 1 FROM public.daily_logs WHERE id = l), 'a revision is counted and cannot change hours');
  PERFORM pg_temp.ok((SELECT before_state->>'description' = txt FROM public.audit_logs WHERE action = 'log.revised' AND target_id::text = l::text), 'the old text is in the history');
  PERFORM pg_temp.fails(format('SELECT public.review_work_log_approval(%L, true)', l), 'STALE_STATE', 'approval only when it is waiting');
  UPDATE public.daily_logs SET approval_status = 'PENDING' WHERE id = l;
  PERFORM pg_temp.fails(format('SELECT public.review_work_log_approval(%L, false)', l), 'CONFIRM_REQUIRED', 'a rejection needs a reason');
  PERFORM public.review_work_log_approval(l, true);
  PERFORM public.void_work_logs(ARRAY[l2], 'Duplicate');
  PERFORM pg_temp.ok((SELECT status = 'voided' AND hours = 0 FROM public.daily_logs WHERE id = l2), 'an admin delete voids the log');

  -- ==== The old clock-out path must not block the next clock-in ====
  PERFORM pg_temp.be(u.id);
  PERFORM pg_temp.at(t0 + interval '3 hours');
  UPDATE public.attendance SET date = date - 400 WHERE id = att;
  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0 + interval '3 hours', 'onsite') RETURNING id INTO att;
  PERFORM pg_temp.at(t0 + interval '4 hours');
  UPDATE public.attendance SET clock_out = t0 + interval '4 hours' WHERE id = att;
  PERFORM pg_temp.ok((SELECT status = 'CLOSED' AND closure_reason = 'EXPLICIT_CLOCK_OUT' FROM public.attendance WHERE id = att), 'a plain clock-out closes the session');
  UPDATE public.attendance SET date = date - 401 WHERE id = att;
  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0 + interval '5 hours', 'onsite') RETURNING id INTO att;

  -- ==== E1-T08: work taken away ====
  PERFORM pg_temp.at(t0 + interval '5 hours');
  s := public.start_task_timer(a);
  PERFORM pg_temp.at(t0 + interval '5 hours 10 minutes');
  UPDATE public.tasks SET assigned_to = adm WHERE id = a;
  SELECT * INTO s FROM public.task_timer_sessions WHERE id = s.id;
  PERFORM pg_temp.ok(s.status = 'completed' AND s.closure_reason = 'REVOKED' AND s.accumulated_seconds = 600, 'reassigning stops the timer and keeps the time');
  PERFORM pg_temp.ok(EXISTS (SELECT 1 FROM public.notifications WHERE user_id = u.id AND type = 'timer.revoked'), 'the person is told');
  l := (public.save_quick_log(s.id, 'development', txt)->>'id')::uuid;
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', a), 'FORBIDDEN', 'no start on a task given away');

  INSERT INTO public.task_collaborators (tenant_id, task_id, user_id) VALUES (u.tenant_id, a, u.id);
  s := public.start_task_timer(a);
  PERFORM pg_temp.at(t0 + interval '5 hours 20 minutes');
  DELETE FROM public.task_collaborators WHERE task_id = a AND user_id = u.id;
  PERFORM pg_temp.ok((SELECT status = 'completed' FROM public.task_timer_sessions WHERE id = s.id), 'removing a collaborator stops the timer');
  PERFORM public.save_quick_log(s.id, 'development', txt);

  UPDATE public.tasks SET assigned_to = u.id WHERE id = a;
  s := public.start_task_timer(a);
  PERFORM pg_temp.at(t0 + interval '5 hours 30 minutes');
  UPDATE public.projects SET status = 'completed' WHERE id = pa;
  PERFORM pg_temp.ok((SELECT status = 'completed' FROM public.task_timer_sessions WHERE id = s.id), 'closing a project stops its timers');
  PERFORM public.save_quick_log(s.id, 'development', txt);
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', a), 'TASK_UNAVAILABLE', 'no start in a closed project');
  UPDATE public.projects SET status = 'active' WHERE id = pa;

  -- Complete the task itself
  SELECT ws.id INTO done_id FROM public.workflow_statuses ws JOIN public.projects p ON p.workflow_template_id = ws.workflow_template_id
  WHERE p.id = pa AND ws.category = 'done' AND NOT ws.retired LIMIT 1;
  IF done_id IS NOT NULL THEN
    DELETE FROM public.workflow_transitions wt USING public.tasks t WHERE t.id = a AND wt.from_status_id = t.status_id;
    UPDATE public.tasks SET is_flagged = false, require_subtasks_done = false WHERE id = a;
    PERFORM pg_temp.fails(format('SELECT public.complete_project_task(%L)', a), 'TASK_UNAVAILABLE', 'only an allowed stage move');
    INSERT INTO public.workflow_transitions (workflow_template_id, from_status_id, to_status_id)
    SELECT p.workflow_template_id, t.status_id, done_id FROM public.tasks t JOIN public.projects p ON p.id = t.project_id WHERE t.id = a;
    s := public.start_task_timer(a);
    PERFORM pg_temp.at(t0 + interval '5 hours 40 minutes');
    j := public.complete_project_task(a, 'c1');
    PERFORM pg_temp.ok(j = public.complete_project_task(a, 'c1'), 'same complete twice happens once');
    PERFORM pg_temp.ok((SELECT status_id = done_id FROM public.tasks WHERE id = a), 'the task moved to done');
    PERFORM pg_temp.ok(j->'session'->>'status' = 'completed' AND (j->'session'->>'accumulated_seconds')::int = 600, 'its timer stopped and owes a log');
    PERFORM public.save_quick_log(s.id, 'development', txt);
  END IF;

  -- ==== E1-T09: cutoff ====
  UPDATE public.attendance SET confirmed_end_at = t0 + interval '7 hours', max_end_at = t0 + interval '9 hours' WHERE id = att;
  PERFORM pg_temp.at(t0 + interval '6 hours');
  s := public.start_task_timer(b);
  PERFORM pg_temp.at(t0 + interval '6 hours 52 minutes');
  PERFORM public.run_session_jobs();
  PERFORM public.run_session_jobs();
  PERFORM pg_temp.ok((SELECT count(*) = 1 FROM public.notifications WHERE user_id = u.id AND type = 'session.ending_soon'
    AND metadata->>'attendance_id' = att::text), 'one reminder for one step');
  PERFORM pg_temp.at(t0 + interval '7 hours 3 minutes');
  j := public.run_session_jobs();
  PERFORM pg_temp.ok(j::text NOT LIKE '%"error"%' AND (j->'run_session_expiry'->>'failed')::int = 0, 'the job runs clean: ' || j::text);
  PERFORM pg_temp.ok((SELECT status = 'CLOSING' AND clock_out = t0 + interval '7 hours' FROM public.attendance WHERE id = att), 'a late job still cuts off on time');
  PERFORM pg_temp.ok((SELECT accumulated_seconds = 3600 FROM public.task_timer_sessions WHERE id = s.id), 'no time after the cutoff');
  PERFORM pg_temp.at(t0 + interval '7 hours 5 minutes');
  PERFORM public.run_session_jobs();
  PERFORM pg_temp.ok((SELECT status = 'CLOSED' FROM public.attendance WHERE id = att), 'closed after the grace period');
  SELECT * INTO c FROM public.reconciliation_cases WHERE timer_session_id = s.id;
  PERFORM pg_temp.ok(c.review_state = 'OPEN' AND c.captured_seconds = 3600 AND c.assigned_reviewer_id IS NOT NULL, 'the unlogged time goes to a reviewer');
  PERFORM pg_temp.ok((SELECT status = 'stopped' FROM public.task_timer_sessions WHERE id = s.id), 'and no longer blocks the timer');
  PERFORM pg_temp.fails(format('SELECT public.save_quick_log(%L, ''development'', %L)', s.id, txt), 'LOG_DEADLINE_EXPIRED', 'too late to log it');
  PERFORM pg_temp.ok((SELECT count(*) = 1 FROM public.notifications WHERE user_id = c.assigned_reviewer_id
    AND metadata->>'obligation_id' = c.obligation_id::text), 'the reviewer is told once');
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.outbox_events WHERE tenant_id = u.tenant_id AND status <> 'SENT'), 'no event is left behind');
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.daily_logs WHERE attendance_id = att AND status = 'draft')
    AND EXISTS (SELECT 1 FROM public.daily_logs WHERE attendance_id = att AND submitted_by_actor = 'SYSTEM'), 'saved drafts were submitted by the system');

  -- ==== E1-T10: review ====
  PERFORM public.submit_case_explanation(c.id, 'I forgot to add this log, sorry', 'Commit link', c.version);
  PERFORM pg_temp.fails(format('SELECT public.submit_case_explanation(%L, ''Another explanation'', NULL, %s)', c.id, c.version), 'STALE_STATE', 'an old copy cannot overwrite');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''CONFIRM'', NULL)', c.id), 'FORBIDDEN', 'nobody decides their own case');
  PERFORM pg_temp.be(adm);
  PERFORM pg_temp.fails(format('SELECT public.submit_case_explanation(%L, ''Not mine to explain'')', c.id), 'FORBIDDEN', 'only the employee explains');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''REDUCE'', NULL, ''Too long'', NULL, ''development'', %L, ''Link'', NULL, %L, %L)', c.id, txt, t0 + interval '6 hours', t0 + interval '7 hours'), 'CONFIRM_REQUIRED', 'reduce means less time');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''REDUCE'', NULL, ''Too long'', NULL, ''development'', %L, ''Link'', NULL, %L, %L)', c.id, txt, t0 + interval '5 hours 50 minutes', t0 + interval '6 hours 20 minutes'), 'CONFIRM_REQUIRED', 'only time inside the timer');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''REJECT'', NULL, ''Not real'')', c.id), 'CONFIRM_REQUIRED', 'a decision needs evidence');
  j := public.decide_case(c.id, 'REDUCE', c.version + 1, 'Includes lunch', NULL, 'development', txt, 'Link', 'd1', t0 + interval '6 hours', t0 + interval '6 hours 30 minutes');
  PERFORM pg_temp.ok(j = public.decide_case(c.id, 'REDUCE', c.version + 1, 'Includes lunch', NULL, 'development', txt, 'Link', 'd1', t0 + interval '6 hours', t0 + interval '6 hours 30 minutes'), 'same decision twice happens once');
  PERFORM pg_temp.ok((SELECT source = 'ADMIN_RECONCILED' AND status = 'submitted' AND hours = 0.5 AND exact_seconds = 1800 AND user_id = u.id
    FROM public.daily_logs WHERE id = (j->>'reconciled_log_id')::uuid), 'the accepted time becomes a log');
  PERFORM pg_temp.ok((SELECT status = 'RECONCILED' AND reconciled_outcome = 'ADJUSTED' FROM public.logging_obligations WHERE id = c.obligation_id), 'the owed log is settled');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''REJECT'', NULL, ''x'')', c.id), 'STALE_STATE', 'a decision is final');

  -- Correction requests
  PERFORM pg_temp.be(u.id);
  PERFORM pg_temp.fails(format('SELECT public.request_correction(''FORGOTTEN_START'', %L, %L)', t0::date, txt), 'NOT_FOUND', 'a forgotten start needs a task');
  j := public.request_correction('FORGOTTEN_START', t0::date, 'Forgot to press start', NULL, b, NULL, 1200, 'r1');
  PERFORM pg_temp.be(adm);
  j2 := public.decide_case((j->>'id')::uuid, 'CONFIRM', NULL, 'Seen in the chat', NULL, 'development', txt, 'Link');
  PERFORM pg_temp.ok((SELECT exact_seconds = 1200 FROM public.daily_logs WHERE id = (j2->>'reconciled_log_id')::uuid), 'a forgotten start becomes a log');
  l := (j2->>'reconciled_log_id')::uuid;
  PERFORM pg_temp.be(u.id);
  j := public.request_correction('SUBMITTED_LOG_CORRECTION', NULL, 'It took longer than that', NULL, NULL, l, 2400);
  PERFORM pg_temp.fails(format('SELECT public.request_correction(''SUBMITTED_LOG_CORRECTION'', NULL, %L, NULL, NULL, %L, 2400)', txt, l), 'STALE_STATE', 'one open correction for a log');
  PERFORM pg_temp.be(adm);
  j := public.decide_case((j->>'id')::uuid, 'CONFIRM', NULL, 'Checked', NULL, NULL, NULL, 'Link');
  PERFORM pg_temp.ok((SELECT exact_seconds = 2400 AND revision = 2 AND parent_log_id = l AND status = 'submitted' FROM public.daily_logs WHERE id = (j->>'reconciled_log_id')::uuid), 'the correction is a new version');
  PERFORM pg_temp.ok((SELECT status = 'voided' AND exact_seconds = 1200 FROM public.daily_logs WHERE id = l), 'the old version is kept');

  -- Slow reviews
  PERFORM pg_temp.be(u.id);
  j := public.request_correction('ATTENDANCE_DISCREPANCY', t0::date, 'I left at six, not five');
  UPDATE public.reconciliation_cases SET created_at = t0 - interval '10 days' WHERE id = (j->>'id')::uuid;
  PERFORM public.run_session_jobs();
  PERFORM pg_temp.ok((SELECT review_state = 'ESCALATED' FROM public.reconciliation_cases WHERE id = (j->>'id')::uuid), 'an old request is escalated');

  PERFORM pg_temp.be(adm);
  j := public.request_correction('ATTENDANCE_DISCREPANCY', t0::date, 'I left at six, not five');
  PERFORM pg_temp.fails(format('SELECT public.decide_case(%L, ''CONFIRM'', NULL)', j->>'id'), 'FORBIDDEN', 'an admin cannot decide their own request');
  PERFORM pg_temp.be(u.id);

  -- Admin corrects attendance
  PERFORM pg_temp.fails(format('SELECT public.correct_attendance(%L, now(), now(), ''x'')', att), 'FORBIDDEN', 'only an admin corrects attendance');
  PERFORM pg_temp.be(adm);
  PERFORM public.correct_attendance(att, t0 + interval '5 hours', t0 + interval '6 hours', 'Left early');
  PERFORM public.correct_attendance(att, t0 + interval '5 hours', t0 + interval '6 hours 30 minutes', 'Checked again');
  PERFORM pg_temp.ok((SELECT original_clock_out = t0 + interval '7 hours' AND effective_end_at = t0 + interval '6 hours 30 minutes'
    FROM public.attendance WHERE id = att), 'the first recorded time is kept');

  -- Admin ends a session; the pending log still gets its grace period
  PERFORM pg_temp.be(u.id);
  PERFORM pg_temp.at(t0 + interval '10 hours');
  UPDATE public.attendance SET date = date - 402 WHERE id = att;
  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0 + interval '10 hours', 'onsite') RETURNING id INTO att;
  s := public.start_task_timer(b);
  PERFORM pg_temp.at(t0 + interval '10 hours 30 minutes');
  PERFORM pg_temp.fails(format('SELECT public.admin_terminate_session(%L, ''x'')', att), 'FORBIDDEN', 'only an admin ends a session');
  PERFORM pg_temp.be(adm);
  j := public.admin_terminate_session(att, 'Left the building');
  PERFORM pg_temp.ok(j->>'status' = 'CLOSING', 'an ended session waits for the log');
  PERFORM pg_temp.be(u.id);
  PERFORM public.save_quick_log(s.id, 'development', txt);
  PERFORM pg_temp.ok((SELECT status = 'CLOSED' AND closure_reason = 'ADMIN_TERMINATION' FROM public.attendance WHERE id = att), 'the last log closes it');

  -- Deactivated with a running timer
  UPDATE public.attendance SET date = date - 403 WHERE id = att;
  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0 + interval '11 hours', 'onsite') RETURNING id INTO att;
  PERFORM pg_temp.at(t0 + interval '11 hours');
  s := public.start_task_timer(b);
  PERFORM pg_temp.at(t0 + interval '11 hours 5 minutes');
  PERFORM pg_temp.be(adm);
  UPDATE public.users SET status = 'inactive' WHERE id = u.id;
  PERFORM pg_temp.ok((SELECT exception_type = 'OFFBOARDING_PENDING' AND captured_seconds = 300 FROM public.reconciliation_cases WHERE timer_session_id = s.id), 'a leaver''s time goes to a reviewer');
  PERFORM pg_temp.ok((SELECT status = 'CLOSED' AND closure_reason = 'ADMIN_TERMINATION' FROM public.attendance WHERE id = att), 'and the session is closed');
END $$;

ROLLBACK;
SELECT 'E1-T07 to E1-T10: all checks passed' AS result;
