-- ============================================================================
-- Task Based Logs (Phase 3): Single-Task Enforcement & Resumable Paused State
-- ----------------------------------------------------------------------------
-- 1. Adds `is_resumable` (boolean, default false) to `task_timer_sessions` so
--    paused-and-logged tasks can show Resume / Finish while finished tasks
--    return cleanly to Idle.
-- 2. Reconciles any legacy duplicate active/unlogged sessions per user and
--    enforces at most ONE active or unlogged timer session per user via
--    `uq_task_timer_single_active_per_user`.
-- 3. Updates RPCs:
--      - start_task_timer(p_task_id): blocks when user has any running OR
--        unlogged (paused/completed) session.
--      - pause_task_timer(p_session_id): freezes time and sets is_resumable = true.
--      - complete_task_timer(p_session_id): only allowed on a running session
--        (Finish while running -> completed, is_resumable = false); blocks on
--        unlogged paused sessions until their log entry is added.
--      - resume_task_timer(p_session_id): only allowed on a paused-and-logged
--        session (status = 'logged' AND is_resumable = true) with no other
--        running/unlogged session; starts a fresh running segment at 0 seconds
--        so previously logged hours are preserved in DB without double-counting.
--      - finish_paused_task_timer(p_task_id): closes a paused-and-logged task
--        cleanly back to Idle (is_resumable = false) without creating a 0m log.
-- 4. Updates auto-pause triggers to set `is_resumable` appropriately.
-- ============================================================================

-- 1. Add is_resumable column and backfill existing paused rows
ALTER TABLE public.task_timer_sessions
  ADD COLUMN IF NOT EXISTS is_resumable BOOLEAN NOT NULL DEFAULT false;

UPDATE public.task_timer_sessions
SET is_resumable = true
WHERE status = 'paused'
  AND is_resumable = false;

-- 2. Reconcile any legacy duplicate active/unlogged sessions per user safely
--    so creating the single-active-per-user unique index never fails.
WITH ranked_active AS (
  SELECT
    id,
    status,
    accumulated_seconds,
    started_at,
    last_resumed_at,
    ended_at,
    pause_reason,
    ROW_NUMBER() OVER (
      PARTITION BY user_id
      ORDER BY
        CASE status WHEN 'running' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END,
        updated_at DESC,
        created_at DESC
    ) AS rn
  FROM public.task_timer_sessions
  WHERE status IN ('running', 'paused', 'completed')
)
UPDATE public.task_timer_sessions s
SET accumulated_seconds = CASE
      WHEN r.status = 'running' THEN
        r.accumulated_seconds + GREATEST(
          0,
          FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(r.last_resumed_at, r.started_at))))::INTEGER
        )
      ELSE r.accumulated_seconds
    END,
    status = 'logged',
    last_resumed_at = NULL,
    ended_at = COALESCE(r.ended_at, now()),
    is_resumable = (r.status IN ('running', 'paused')),
    pause_reason = COALESCE(r.pause_reason, 'manual'),
    updated_at = now()
FROM ranked_active r
WHERE s.id = r.id
  AND r.rn > 1;

-- Enforce strictly ONE active or unlogged session per user at a time
DROP INDEX IF EXISTS public.uq_task_timer_active_per_user_task;
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_timer_single_active_per_user
  ON public.task_timer_sessions (user_id)
  WHERE status IN ('running', 'paused', 'completed');

-- Fast lookup for paused-and-logged resumable tasks per user
CREATE INDEX IF NOT EXISTS idx_task_timer_sessions_user_resumable
  ON public.task_timer_sessions (tenant_id, user_id, task_id)
  WHERE status = 'logged' AND is_resumable = true;

-- 3. RPC: start_task_timer(p_task_id) — single task + pending-log enforcement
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

  -- Strictly one active or pending-log timer per user across all tasks
  SELECT s.id, s.task_id, s.status, t.title AS task_title
    INTO v_existing
  FROM public.task_timer_sessions s
  LEFT JOIN public.tasks t ON t.id = s.task_id
  WHERE s.tenant_id = v_tenant_id
    AND s.user_id = v_user_id
    AND s.status IN ('running', 'paused', 'completed')
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.status = 'running' THEN
      RAISE EXCEPTION 'Only one task can run at a time. Please pause or finish "%" first.',
        COALESCE(v_existing.task_title, 'your active task')
        USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'Please first add the pending log entry for "%" before starting another task.',
        COALESCE(v_existing.task_title, 'your paused task')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Clear any prior resumable marker on this task since a fresh segment is starting
  UPDATE public.task_timer_sessions
  SET is_resumable = false,
      updated_at = now()
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND task_id = p_task_id
    AND status = 'logged'
    AND is_resumable = true;

  INSERT INTO public.task_timer_sessions (
    tenant_id,
    user_id,
    project_id,
    task_id,
    work_date,
    status,
    is_resumable,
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
    false,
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

-- 4. RPC: pause_task_timer(p_session_id) — freezes time and marks resumable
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
      is_resumable = true,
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

-- 5. RPC: complete_task_timer(p_session_id) — Finish while running only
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

  IF v_session.status = 'paused' THEN
    RAISE EXCEPTION 'Please first add the pending log entry before finishing this task.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_session.status <> 'running' THEN
    RAISE EXCEPTION 'Timer session is already finalized.' USING ERRCODE = 'P0001';
  END IF;

  v_delta := GREATEST(
    0,
    FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(v_session.last_resumed_at, v_session.started_at))))::INTEGER
  );

  -- Clear any older resumable markers on this task
  UPDATE public.task_timer_sessions
  SET is_resumable = false,
      updated_at = now()
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND task_id = v_session.task_id
    AND id <> p_session_id
    AND status = 'logged'
    AND is_resumable = true;

  UPDATE public.task_timer_sessions
  SET accumulated_seconds = v_session.accumulated_seconds + v_delta,
      status = 'completed',
      is_resumable = false,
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

-- 6. RPC: resume_task_timer(p_session_id) — allowed only AFTER paused log is added
CREATE OR REPLACE FUNCTION public.resume_task_timer(p_session_id UUID)
RETURNS public.task_timer_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_today_pkt DATE;
  v_session public.task_timer_sessions;
  v_task RECORD;
  v_is_assigned BOOLEAN := false;
  v_existing RECORD;
  v_created public.task_timer_sessions;
BEGIN
  v_today_pkt := public._assert_task_timer_caller_can_run(v_user_id, v_tenant_id);

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_session_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timer session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_session.status = 'paused' THEN
    RAISE EXCEPTION 'Please first add the pending log entry before resuming this task.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT (v_session.status = 'logged' AND v_session.is_resumable = true) THEN
    RAISE EXCEPTION 'This task is not in a resumable paused state.' USING ERRCODE = 'P0001';
  END IF;

  -- Enforce single active / pending-log timer across all tasks
  SELECT s.id, s.task_id, s.status, t.title AS task_title
    INTO v_existing
  FROM public.task_timer_sessions s
  LEFT JOIN public.tasks t ON t.id = s.task_id
  WHERE s.tenant_id = v_tenant_id
    AND s.user_id = v_user_id
    AND s.status IN ('running', 'paused', 'completed')
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.status = 'running' THEN
      RAISE EXCEPTION 'Only one task can run at a time. Please pause or finish "%" first.',
        COALESCE(v_existing.task_title, 'your active task')
        USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'Please first add the pending log entry for "%" before resuming another task.',
        COALESCE(v_existing.task_title, 'your paused task')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT t.id, t.project_id, t.assigned_to, ws.category AS status_category
    INTO v_task
  FROM public.tasks t
  LEFT JOIN public.workflow_statuses ws ON ws.id = t.status_id
  WHERE t.id = v_session.task_id
    AND t.tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found.' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_task.status_category, '') = 'done' THEN
    RAISE EXCEPTION 'Cannot resume a timer on a completed task.' USING ERRCODE = 'P0001';
  END IF;

  v_is_assigned := (v_task.assigned_to = v_user_id) OR EXISTS (
    SELECT 1
    FROM public.task_collaborators tc
    WHERE tc.task_id = v_session.task_id
      AND tc.user_id = v_user_id
      AND tc.tenant_id = v_tenant_id
  );

  IF NOT v_is_assigned THEN
    RAISE EXCEPTION 'You are no longer assigned to this task.' USING ERRCODE = '42501';
  END IF;

  -- Clear resumable flag on the already-logged segment(s)
  UPDATE public.task_timer_sessions
  SET is_resumable = false,
      updated_at = now()
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND task_id = v_session.task_id
    AND status = 'logged'
    AND is_resumable = true;

  -- Start a fresh segment at 0 seconds so previously logged hours are never double-counted
  INSERT INTO public.task_timer_sessions (
    tenant_id,
    user_id,
    project_id,
    task_id,
    work_date,
    status,
    is_resumable,
    started_at,
    last_resumed_at,
    accumulated_seconds
  )
  VALUES (
    v_tenant_id,
    v_user_id,
    v_task.project_id,
    v_session.task_id,
    v_today_pkt,
    'running',
    false,
    now(),
    now(),
    0
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.resume_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_task_timer(UUID) TO authenticated;

-- 7. RPC: finish_paused_task_timer(p_task_id) — close a paused-and-logged task to Idle
CREATE OR REPLACE FUNCTION public.finish_paused_task_timer(p_task_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_has_pending BOOLEAN := false;
  v_updated_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL OR public.platform_role() IS NOT NULL THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.task_timer_sessions s
    WHERE s.tenant_id = v_tenant_id
      AND s.user_id = v_user_id
      AND s.task_id = p_task_id
      AND s.status IN ('paused', 'completed')
  ) INTO v_has_pending;

  IF v_has_pending THEN
    RAISE EXCEPTION 'Please first add the pending log entry before finishing this task.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.task_timer_sessions
  SET is_resumable = false,
      updated_at = now()
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND task_id = p_task_id
    AND status = 'logged'
    AND is_resumable = true;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_paused_task_timer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_paused_task_timer(UUID) TO authenticated;

-- 8. Update auto-pause triggers so is_resumable stays consistent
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
        is_resumable = true,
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
        is_resumable = true,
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
          is_resumable = false,
          last_resumed_at = NULL,
          pause_reason = 'task_completed',
          updated_at = now()
      WHERE s.tenant_id = NEW.tenant_id
        AND s.task_id = NEW.id
        AND s.status = 'running';

      -- Also clear resumable flag on any previously paused-and-logged session for this done task
      UPDATE public.task_timer_sessions s
      SET is_resumable = false,
          updated_at = now()
      WHERE s.tenant_id = NEW.tenant_id
        AND s.task_id = NEW.id
        AND s.status = 'logged'
        AND s.is_resumable = true;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
