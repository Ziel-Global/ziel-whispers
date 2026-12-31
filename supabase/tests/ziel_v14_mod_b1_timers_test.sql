-- E1-T06 self-check. Run on DEV only, after 20271230120000_ziel_v14_mod_b1_timers.sql.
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

DO $$
DECLARE
  t0 TIMESTAMPTZ := ((now() AT TIME ZONE 'Asia/Karachi')::date + TIME '10:00') AT TIME ZONE 'Asia/Karachi';
  u RECORD; a UUID; b UUID; att UUID; l UUID; j JSONB; j2 JSONB;
  s public.task_timer_sessions; s2 public.task_timer_sessions;
BEGIN
  -- Any active employee whose tenant has two open tasks
  SELECT usr.id, usr.tenant_id INTO u
  FROM public.users usr
  WHERE usr.role = 'employee' AND usr.status = 'active' AND usr.task_timer_enabled
    AND NOT EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.user_id = usr.id
      AND lr.status = 'approved' AND t0::date BETWEEN lr.start_date - 1 AND lr.end_date + 1)
    AND (SELECT count(*) FROM public.tasks t JOIN public.workflow_statuses ws ON ws.id = t.status_id
      WHERE t.tenant_id = usr.tenant_id AND ws.category <> 'done') >= 2
  LIMIT 1;
  PERFORM pg_temp.ok(u.id IS NOT NULL, 'setup: needs an active employee and two open tasks');

  SELECT min(id::text)::uuid, max(id::text)::uuid INTO a, b FROM (
    SELECT t.id FROM public.tasks t JOIN public.workflow_statuses ws ON ws.id = t.status_id
    WHERE t.tenant_id = u.tenant_id AND ws.category <> 'done' LIMIT 2) x;
  INSERT INTO public.task_collaborators (tenant_id, task_id, user_id)
  VALUES (u.tenant_id, a, u.id), (u.tenant_id, b, u.id) ON CONFLICT DO NOTHING;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', u.id::text, true);
  UPDATE public.attendance SET status = 'CLOSED' WHERE user_id = u.id AND status <> 'CLOSED';
  UPDATE public.task_timer_sessions SET status = 'stopped', is_resumable = false
  WHERE user_id = u.id AND status IN ('running', 'paused', 'completed');

  PERFORM pg_temp.at(t0);
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', a), 'NO_ACTIVE_ATTENDANCE', 'start needs clock-in');

  INSERT INTO public.attendance (tenant_id, user_id, date, clock_in, work_mode)
  VALUES (u.tenant_id, u.id, t0::date, t0, 'onsite') RETURNING id INTO att;

  INSERT INTO public.attendance_breaks (tenant_id, attendance_id, user_id, start_at) VALUES (u.tenant_id, att, u.id, t0);
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', a), 'ON_BREAK', 'no start on a break');
  DELETE FROM public.attendance_breaks WHERE attendance_id = att;

  -- Start, and the same click sent twice
  s := public.start_task_timer(a, 'k1');
  s2 := public.start_task_timer(a, 'k1');
  PERFORM pg_temp.ok(s.id = s2.id AND s.attendance_id = att, 'same click twice gives one timer');
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L, ''k1'')', b), 'IDEMPOTENCY_CONFLICT', 'a key cannot be reused for another task');
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', b), 'TIMER_ALREADY_RUNNING', 'one timer at a time');

  -- Pause keeps exact seconds and owes one log
  PERFORM pg_temp.at(t0 + interval '1 hour 13 minutes 7 seconds');
  s := public.pause_task_timer(s.id);
  PERFORM pg_temp.ok(s.status = 'paused' AND s.accumulated_seconds = 4387, 'pause keeps exact seconds');
  PERFORM pg_temp.at(t0 + interval '2 hours');
  s := public.pause_task_timer(s.id);
  PERFORM pg_temp.ok(s.accumulated_seconds = 4387, 'pause from a second device changes nothing');
  PERFORM pg_temp.ok((SELECT count(*) = 1 AND min(status) = 'PENDING_LOG' AND min(captured_seconds) = 4387
    FROM public.logging_obligations WHERE timer_session_id = s.id), 'pause owes one log');
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', b), 'PENDING_LOG', 'no start while a log is owed');
  PERFORM pg_temp.fails(format('SELECT public.resume_task_timer(%L)', s.id), 'PENDING_LOG', 'no resume while a log is owed');
  PERFORM pg_temp.fails(format('SELECT public.complete_task_timer(%L)', s.id), 'PENDING_LOG', 'no finish while a log is owed');

  -- Save the draft the way the app does today, delete it, save it again
  FOR i IN 1..2 LOOP
    INSERT INTO public.daily_logs (tenant_id, user_id, project_id, task_id, category, hours, description, log_date, status)
    VALUES (u.tenant_id, u.id, s.project_id, a, 'development', 1, 'Self-check log entry text', s.work_date, 'draft') RETURNING id INTO l;
    s := public.mark_task_timer_session_logged(s.id, l, 1);
    PERFORM pg_temp.ok((SELECT status = 'DRAFT_SAVED' FROM public.logging_obligations WHERE timer_session_id = s.id), 'saving the log settles it');
    PERFORM pg_temp.ok((SELECT exact_seconds = 4387 AND source = 'TIMER' FROM public.daily_logs WHERE id = l), 'the log keeps exact seconds');
    IF i = 1 THEN
      DELETE FROM public.daily_logs WHERE id = l;
      PERFORM pg_temp.ok((SELECT status = 'PENDING_LOG' FROM public.logging_obligations WHERE timer_session_id = s.id), 'deleting the draft owes the log again');
    END IF;
  END LOOP;

  -- Resume starts a fresh segment
  s := public.resume_task_timer(s.id);
  PERFORM pg_temp.ok(s.status = 'running' AND s.accumulated_seconds = 0 AND s.task_id = a, 'resume starts from zero');
  PERFORM pg_temp.ok((SELECT state = 'ENDED' FROM public.task_continuations WHERE user_id = u.id AND task_id = a), 'a running task is not listed as resumable');

  -- A failed switch leaves the first timer running
  PERFORM pg_temp.at(t0 + interval '2 hours 30 minutes 1 second');
  PERFORM pg_temp.fails(format('SELECT public.switch_task_timer(%L, %L, ''development'', ''short'')', s.id, b), 'INVALID_DESCRIPTION', 'switch needs a description');
  PERFORM pg_temp.fails(format('SELECT public.switch_task_timer(%L, %L, ''nope'', ''Long enough text'')', s.id, b), 'INVALID_CATEGORY', 'switch needs a category');
  PERFORM pg_temp.fails(format('SELECT public.switch_task_timer(%L, %L, ''development'', ''Long enough text'')', s.id, gen_random_uuid()), 'NOT_FOUND', 'switch needs a real task');
  PERFORM pg_temp.ok((SELECT status = 'running' FROM public.task_timer_sessions WHERE id = s.id), 'a failed switch keeps the first timer');

  j := public.switch_task_timer(s.id, b, 'development', 'Long enough text', 'k2');
  j2 := public.switch_task_timer(s.id, b, 'development', 'Long enough text', 'k2');
  PERFORM pg_temp.ok(j = j2, 'same switch twice happens once');
  PERFORM pg_temp.ok(j->'session'->>'task_id' = b::text AND j->'session'->>'status' = 'running', 'switch starts the new task');
  PERFORM pg_temp.ok((SELECT status = 'draft' AND exact_seconds = 1801 FROM public.daily_logs WHERE id = (j->>'daily_log_id')::uuid), 'switch saves the first task as a draft');

  -- Stopped in the first second: nothing to log
  s := public.pause_task_timer((j->'session'->>'id')::uuid);
  PERFORM pg_temp.ok(s.status = 'stopped' AND NOT EXISTS (SELECT 1 FROM public.logging_obligations WHERE timer_session_id = s.id), 'a zero-second timer owes nothing');

  -- Finish
  s := public.start_task_timer(b);
  PERFORM pg_temp.at(t0 + interval '3 hours');
  s := public.complete_task_timer(s.id);
  PERFORM pg_temp.ok(s.status = 'completed' AND s.accumulated_seconds = 1799 AND NOT s.is_resumable, 'finish keeps exact seconds');

  -- Clocking out the old way still owes a log for the running task
  INSERT INTO public.daily_logs (tenant_id, user_id, project_id, task_id, category, hours, description, log_date, status)
  VALUES (u.tenant_id, u.id, s.project_id, b, 'development', 1, 'Self-check log entry text', s.work_date, 'draft') RETURNING id INTO l;
  PERFORM public.mark_task_timer_session_logged(s.id, l, 1);
  s := public.start_task_timer(a);
  UPDATE public.task_timer_sessions SET started_at = now() - interval '1 hour', last_resumed_at = now() - interval '1 hour' WHERE id = s.id;
  UPDATE public.attendance SET clock_out = now() WHERE id = att;
  PERFORM pg_temp.ok((SELECT status = 'PENDING_LOG' FROM public.logging_obligations WHERE timer_session_id = s.id), 'clock-out owes a log');
  -- NO_ACTIVE_ATTENDANCE, or SESSION_CLOSING once 20271230150000 is applied
  PERFORM pg_temp.fails(format('SELECT public.start_task_timer(%L)', b), '%', 'no start after clock-out');
END $$;

ROLLBACK;
SELECT 'E1-T06: all checks passed' AS result;
