-- ============================================================================
-- Task Timer & Parallel Log Tracking
-- ----------------------------------------------------------------------------
-- 1. Adds `users.task_timer_enabled` (boolean, default true) — per-user toggle
--    managed by Admin in Employee/Manager Detail -> Access Controls.
-- 2. Creates `public.task_timer_sessions` with strict multi-tenant RLS and
--    eligible-role isolation (employee, project_manager, hr_manager ONLY;
--    admin, client, client member, and Platform SSAs strictly excluded).
-- 3. Provides SECURITY DEFINER RPCs anchored to PostgreSQL NOW():
--      - start_task_timer(p_task_id)
--      - pause_task_timer(p_session_id)
--      - resume_task_timer(p_session_id)
--      - complete_task_timer(p_session_id)
--      - mark_task_timer_session_logged(p_session_id, p_daily_log_id, p_logged_hours)
-- 4. Adds auto-pause triggers on:
--      - attendance.clock_out (manual, log-submit, and midnight auto clock-out)
--      - users.task_timer_enabled (when Admin turns toggle OFF mid-session)
--      - tasks.status_id (when a task enters a 'done' workflow status)
-- ============================================================================

-- 1. Per-user feature toggle on public.users (default ON)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS task_timer_enabled BOOLEAN NOT NULL DEFAULT true;

-- 2. Create public.task_timer_sessions table
CREATE TABLE IF NOT EXISTS public.task_timer_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'paused', 'completed', 'logged')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_resumed_at TIMESTAMPTZ NULL,
  ended_at TIMESTAMPTZ NULL,
  accumulated_seconds INTEGER NOT NULL DEFAULT 0 CHECK (accumulated_seconds >= 0),
  daily_log_id UUID NULL REFERENCES public.daily_logs(id) ON DELETE SET NULL,
  logged_hours NUMERIC(4,2) NULL,
  logged_at TIMESTAMPTZ NULL,
  pause_reason TEXT NULL CHECK (pause_reason IN ('manual', 'clock_out', 'auto_clock_out', 'feature_disabled', 'task_completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- At most one active/unlogged session per (user, task) at a time;
-- multiple different tasks may run in parallel.
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_timer_active_per_user_task
  ON public.task_timer_sessions (user_id, task_id)
  WHERE status IN ('running', 'paused', 'completed');

CREATE INDEX IF NOT EXISTS idx_task_timer_sessions_user_status
  ON public.task_timer_sessions (tenant_id, user_id, status);

CREATE INDEX IF NOT EXISTS idx_task_timer_sessions_task
  ON public.task_timer_sessions (tenant_id, task_id);

-- 3. Enable RLS & Strict Tenant + Eligible-Role Isolation
ALTER TABLE public.task_timer_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_task_timer_sessions" ON public.task_timer_sessions;
CREATE POLICY "tenant_isolation_task_timer_sessions"
  ON public.task_timer_sessions
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (
    tenant_id = public.current_tenant_id()
    AND public.platform_role() IS NULL
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.platform_role() IS NULL
  );

DROP POLICY IF EXISTS "users_select_own_task_timer_sessions" ON public.task_timer_sessions;
CREATE POLICY "users_select_own_task_timer_sessions"
  ON public.task_timer_sessions
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.platform_role() IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid()
        AND u.tenant_id = public.current_tenant_id()
        AND u.status = 'active'
        AND u.role IN ('employee', 'project_manager', 'hr_manager')
    )
  );

-- 4. Internal helper to assert caller eligibility and clock-in state
CREATE OR REPLACE FUNCTION public._assert_task_timer_caller_can_run(
  p_user_id UUID,
  p_tenant_id UUID
)
RETURNS DATE
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user RECORD;
  v_today_pkt DATE;
  v_has_open_attendance BOOLEAN := false;
  v_on_full_day_leave BOOLEAN := false;
BEGIN
  IF p_user_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Task timer is not available for Platform Super Admins.' USING ERRCODE = '42501';
  END IF;

  SELECT id, role, status, COALESCE(task_timer_enabled, true) AS task_timer_enabled
    INTO v_user
  FROM public.users
  WHERE id = p_user_id
    AND tenant_id = p_tenant_id;

  IF NOT FOUND OR v_user.status <> 'active' THEN
    RAISE EXCEPTION 'Your account is not active.' USING ERRCODE = '42501';
  END IF;

  IF v_user.role NOT IN ('employee', 'project_manager', 'hr_manager') THEN
    RAISE EXCEPTION 'Task timer is only available for employees and managers.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_user.task_timer_enabled THEN
    RAISE EXCEPTION 'Task timer is disabled for your account. Please contact your administrator.' USING ERRCODE = '42501';
  END IF;

  v_today_pkt := (now() AT TIME ZONE 'Asia/Karachi')::date;

  -- Check approved full-day leave for today (PKT)
  SELECT EXISTS (
    SELECT 1
    FROM public.leave_requests lr
    WHERE lr.tenant_id = p_tenant_id
      AND lr.user_id = p_user_id
      AND lr.status = 'approved'
      AND lr.hours IS NULL
      AND COALESCE(lr.days_count, 0) > 0
      AND v_today_pkt BETWEEN lr.start_date AND lr.end_date
  ) INTO v_on_full_day_leave;

  IF v_on_full_day_leave THEN
    RAISE EXCEPTION 'Cannot run a task timer while on approved full-day leave.' USING ERRCODE = 'P0001';
  END IF;

  -- Must have an open attendance session (clock_in set, clock_out null)
  SELECT EXISTS (
    SELECT 1
    FROM public.attendance a
    WHERE a.tenant_id = p_tenant_id
      AND a.user_id = p_user_id
      AND a.clock_in IS NOT NULL
      AND a.clock_out IS NULL
  ) INTO v_has_open_attendance;

  IF NOT v_has_open_attendance THEN
    RAISE EXCEPTION 'Please clock in before starting or resuming a task timer.' USING ERRCODE = 'P0001';
  END IF;

  RETURN v_today_pkt;
END;
$$;

REVOKE ALL ON FUNCTION public._assert_task_timer_caller_can_run(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 5. RPC: start_task_timer(p_task_id)
CREATE OR REPLACE FUNCTION public.start_task_timer(p_task_id UUID)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_today_pkt DATE;
  v_task RECORD;
  v_is_assigned BOOLEAN := false;
  v_existing RECORD;
  v_created public.task_timer_sessions;
BEGIN
  v_today_pkt := public._assert_task_timer_caller_can_run(v_user_id, v_tenant_id);

  SELECT t.id, t.project_id, t.assigned_to, t.status_id, ws.category AS status_category
    INTO v_task
  FROM public.tasks t
  LEFT JOIN public.workflow_statuses ws ON ws.id = t.status_id
  WHERE t.id = p_task_id
    AND t.tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found.' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_task.status_category, '') = 'done' THEN
    RAISE EXCEPTION 'Cannot start a timer on a completed task.' USING ERRCODE = 'P0001';
  END IF;

  v_is_assigned := (v_task.assigned_to = v_user_id) OR EXISTS (
    SELECT 1
    FROM public.task_collaborators tc
    WHERE tc.task_id = p_task_id
      AND tc.user_id = v_user_id
      AND tc.tenant_id = v_tenant_id
  );

  IF NOT v_is_assigned THEN
    RAISE EXCEPTION 'You can only start a timer on tasks assigned to you.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.task_timer_sessions
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND task_id = p_task_id
    AND status IN ('running', 'paused', 'completed')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'An active or unlogged timer session already exists for this task.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.task_timer_sessions (
    tenant_id,
    user_id,
    project_id,
    task_id,
    work_date,
    status,
    started_at,
    last_resumed_at,
    accumulated_seconds
  )
  VALUES (
    v_tenant_id,
    v_user_id,
    v_task.project_id,
    p_task_id,
    v_today_pkt,
    'running',
    now(),
    now(),
    0
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.start_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_task_timer(UUID) TO authenticated;

-- 6. RPC: pause_task_timer(p_session_id)
CREATE OR REPLACE FUNCTION public.pause_task_timer(p_session_id UUID)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_session public.task_timer_sessions;
  v_delta INTEGER;
  v_updated public.task_timer_sessions;
BEGIN
  IF v_user_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status <> 'running' THEN
    RAISE EXCEPTION 'Only a running timer can be paused.' USING ERRCODE = 'P0001';
  END IF;

  v_delta := GREATEST(
    0,
    FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(v_session.last_resumed_at, v_session.started_at))))::INTEGER
  );

  UPDATE public.task_timer_sessions
  SET accumulated_seconds = v_session.accumulated_seconds + v_delta,
      status = 'paused',
      last_resumed_at = NULL,
      pause_reason = 'manual',
      updated_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.pause_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_task_timer(UUID) TO authenticated;

-- 7. RPC: resume_task_timer(p_session_id)
CREATE OR REPLACE FUNCTION public.resume_task_timer(p_session_id UUID)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_session public.task_timer_sessions;
  v_status_category TEXT;
  v_updated public.task_timer_sessions;
BEGIN
  PERFORM public._assert_task_timer_caller_can_run(v_user_id, v_tenant_id);

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status <> 'paused' THEN
    RAISE EXCEPTION 'Only a paused timer can be resumed.' USING ERRCODE = 'P0001';
  END IF;

  SELECT ws.category INTO v_status_category
  FROM public.tasks t
  LEFT JOIN public.workflow_statuses ws ON ws.id = t.status_id
  WHERE t.id = v_session.task_id
    AND t.tenant_id = v_tenant_id;

  IF COALESCE(v_status_category, '') = 'done' THEN
    RAISE EXCEPTION 'Cannot resume a timer on a completed task. You can still submit the tracked time.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.task_timer_sessions
  SET status = 'running',
      last_resumed_at = now(),
      pause_reason = NULL,
      updated_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.resume_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_task_timer(UUID) TO authenticated;

-- 8. RPC: complete_task_timer(p_session_id)
CREATE OR REPLACE FUNCTION public.complete_task_timer(p_session_id UUID)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_session public.task_timer_sessions;
  v_delta INTEGER := 0;
  v_updated public.task_timer_sessions;
BEGIN
  IF v_user_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status NOT IN ('running', 'paused') THEN
    RAISE EXCEPTION 'Timer session is already finalized.' USING ERRCODE = 'P0001';
  END IF;

  IF v_session.status = 'running' THEN
    v_delta := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(v_session.last_resumed_at, v_session.started_at))))::INTEGER
    );
  END IF;

  UPDATE public.task_timer_sessions
  SET accumulated_seconds = v_session.accumulated_seconds + v_delta,
      status = 'completed',
      last_resumed_at = NULL,
      ended_at = now(),
      updated_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_task_timer(UUID) TO authenticated;

-- 9. RPC: mark_task_timer_session_logged(p_session_id, p_daily_log_id, p_logged_hours)
CREATE OR REPLACE FUNCTION public.mark_task_timer_session_logged(
  p_session_id UUID,
  p_daily_log_id UUID,
  p_logged_hours NUMERIC
)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_session public.task_timer_sessions;
  v_log_exists BOOLEAN := false;
  v_updated public.task_timer_sessions;
BEGIN
  IF v_user_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status NOT IN ('paused', 'completed') THEN
    RAISE EXCEPTION 'Only a paused or completed timer session can be marked as logged.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.daily_logs dl
    WHERE dl.id = p_daily_log_id
      AND dl.tenant_id = v_tenant_id
      AND dl.user_id = v_user_id
  ) INTO v_log_exists;

  IF NOT v_log_exists THEN
    RAISE EXCEPTION 'Associated daily log not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.task_timer_sessions
  SET status = 'logged',
      daily_log_id = p_daily_log_id,
      logged_hours = p_logged_hours,
      logged_at = now(),
      ended_at = COALESCE(ended_at, now()),
      updated_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_task_timer_session_logged(UUID, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_task_timer_session_logged(UUID, UUID, NUMERIC) TO authenticated;

-- 10. Trigger 1: Auto-pause all running timers when a user clocks out
CREATE OR REPLACE FUNCTION public.trg_fn_auto_pause_task_timers_on_clock_out()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pause_ts TIMESTAMPTZ;
  v_reason TEXT;
BEGIN
  IF OLD.clock_out IS NULL AND NEW.clock_out IS NOT NULL THEN
    v_pause_ts := LEAST(now(), NEW.clock_out);
    v_reason := CASE WHEN COALESCE(NEW.auto_clocked_out, false) THEN 'auto_clock_out' ELSE 'clock_out' END;

    UPDATE public.task_timer_sessions s
    SET accumulated_seconds = s.accumulated_seconds + GREATEST(
          0,
          FLOOR(EXTRACT(EPOCH FROM (v_pause_ts - COALESCE(s.last_resumed_at, s.started_at))))::INTEGER
        ),
        status = 'paused',
        last_resumed_at = NULL,
        pause_reason = v_reason,
        updated_at = now()
    WHERE s.tenant_id = NEW.tenant_id
      AND s.user_id = NEW.user_id
      AND s.status = 'running';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_pause_task_timers_on_clock_out ON public.attendance;
CREATE TRIGGER trg_auto_pause_task_timers_on_clock_out
  AFTER UPDATE OF clock_out ON public.attendance
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_auto_pause_task_timers_on_clock_out();

-- 11. Trigger 2: Auto-pause running timers when Admin disables task_timer_enabled
CREATE OR REPLACE FUNCTION public.trg_fn_auto_pause_task_timers_on_disable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(OLD.task_timer_enabled, true) = true
     AND COALESCE(NEW.task_timer_enabled, true) = false THEN
    UPDATE public.task_timer_sessions s
    SET accumulated_seconds = s.accumulated_seconds + GREATEST(
          0,
          FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(s.last_resumed_at, s.started_at))))::INTEGER
        ),
        status = 'paused',
        last_resumed_at = NULL,
        pause_reason = 'feature_disabled',
        updated_at = now()
    WHERE s.tenant_id = NEW.tenant_id
      AND s.user_id = NEW.id
      AND s.status = 'running';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_pause_task_timers_on_disable ON public.users;
CREATE TRIGGER trg_auto_pause_task_timers_on_disable
  AFTER UPDATE OF task_timer_enabled ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_auto_pause_task_timers_on_disable();

-- 12. Trigger 3: Auto-pause running timers if a task moves into a 'done' workflow status
CREATE OR REPLACE FUNCTION public.trg_fn_auto_pause_task_timers_on_task_done()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_category TEXT;
BEGIN
  IF NEW.status_id IS DISTINCT FROM OLD.status_id AND NEW.status_id IS NOT NULL THEN
    SELECT ws.category INTO v_new_category
    FROM public.workflow_statuses ws
    WHERE ws.id = NEW.status_id;

    IF v_new_category = 'done' THEN
      UPDATE public.task_timer_sessions s
      SET accumulated_seconds = s.accumulated_seconds + GREATEST(
            0,
            FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(s.last_resumed_at, s.started_at))))::INTEGER
          ),
          status = 'paused',
          last_resumed_at = NULL,
          pause_reason = 'task_completed',
          updated_at = now()
      WHERE s.tenant_id = NEW.tenant_id
        AND s.task_id = NEW.id
        AND s.status = 'running';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_pause_task_timers_on_task_done ON public.tasks;
CREATE TRIGGER trg_auto_pause_task_timers_on_task_done
  AFTER UPDATE OF status_id ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_auto_pause_task_timers_on_task_done();
