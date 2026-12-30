-- ============================================================================
-- Ziel One (v1.4) — Module B1 (E1-T08): Stop Timers When Work Is Taken Away
-- ----------------------------------------------------------------------------
-- Depends On: 20271230020000 (timers)
--
-- - Reassigning a task, removing a collaborator, closing a project or
--   deactivating a person stops the affected running timer at that moment.
--   The captured time is kept, a log is owed, and the person is told.
-- - A deactivated person cannot log in to add a log, so their unlogged time
--   goes straight to a reviewer (OFFBOARDING_PENDING).
-- - complete_project_task: stop my timer on the task and move the task to done.
-- ============================================================================

-- In-app notice. A dedupe_key in p_data sends the same notice only once.
CREATE OR REPLACE FUNCTION public._notify_user(
  p_tenant_id UUID,
  p_user_id UUID,
  p_type TEXT,
  p_title TEXT,
  p_message TEXT,
  p_data JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR (p_data ? 'dedupe_key' AND EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.tenant_id = p_tenant_id AND n.user_id = p_user_id AND n.type = p_type
      AND n.metadata->>'dedupe_key' = p_data->>'dedupe_key'
  )) THEN
    RETURN false;
  END IF;

  INSERT INTO public.notifications (tenant_id, user_id, type, channel, metadata, read)
  VALUES (p_tenant_id, p_user_id, p_type, 'in_app',
    p_data || jsonb_build_object('title', p_title, 'message', p_message), false);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public._notify_user(UUID, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON public.notifications (user_id, type, (metadata->>'dedupe_key'))
  WHERE metadata ? 'dedupe_key';

-- One person loses one task
CREATE OR REPLACE FUNCTION public._revoke_task_timer(
  p_tenant_id UUID,
  p_user_id UUID,
  p_task_id UUID,
  p_why TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_frozen JSONB;
  v_title TEXT;
BEGIN
  PERFORM public._acquire_employee_lock(p_tenant_id, p_user_id);

  IF EXISTS (
    SELECT 1 FROM public.task_timer_sessions
    WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND task_id = p_task_id AND status = 'running'
  ) THEN
    v_frozen := public._internal_freeze_active_timer(
      p_tenant_id, p_user_id, NULL, public._server_now(), 'REVOKED', false);

    SELECT title INTO v_title FROM public.tasks WHERE id = p_task_id;
    PERFORM public._record_audit_event(
      p_tenant_id, auth.uid(), 'timer.revoked', 'task_timer_sessions',
      (v_frozen->>'timer_session_id')::uuid, 'REVOKE_TIMER', NULL, NULL, v_frozen, p_why);
    PERFORM public._notify_user(
      p_tenant_id, p_user_id, 'timer.revoked', 'Task timer stopped',
      format('Your timer on "%s" was stopped: %s.%s', COALESCE(v_title, 'a task'), p_why,
        CASE WHEN (v_frozen->>'captured_seconds')::int > 0 THEN ' Please add a log for the recorded time.' ELSE '' END),
      jsonb_build_object('timer_session_id', v_frozen->>'timer_session_id'));
  END IF;

  -- Nothing on this task can be resumed any more
  UPDATE public.task_timer_sessions
  SET is_resumable = false, updated_at = public._server_now()
  WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND task_id = p_task_id AND is_resumable;

  UPDATE public.task_continuations
  SET state = 'ENDED', version = version + 1, updated_at = public._server_now()
  WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND task_id = p_task_id AND state = 'RESUMABLE';
END;
$$;

REVOKE ALL ON FUNCTION public._revoke_task_timer(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_revoke_timer_on_reassign()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.task_collaborators WHERE task_id = NEW.id AND user_id = OLD.assigned_to
  ) THEN
    PERFORM public._revoke_task_timer(NEW.tenant_id, OLD.assigned_to, NEW.id, 'the task was given to someone else');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_timer_on_reassign ON public.tasks;
CREATE TRIGGER trg_revoke_timer_on_reassign
  AFTER UPDATE OF assigned_to ON public.tasks
  FOR EACH ROW
  WHEN (OLD.assigned_to IS NOT NULL AND OLD.assigned_to IS DISTINCT FROM NEW.assigned_to)
  EXECUTE FUNCTION public.trg_fn_revoke_timer_on_reassign();

CREATE OR REPLACE FUNCTION public.trg_fn_revoke_timer_on_collaborator_removed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- No task row means the task itself is being deleted
  IF EXISTS (
    SELECT 1 FROM public.tasks WHERE id = OLD.task_id AND assigned_to IS DISTINCT FROM OLD.user_id
  ) THEN
    PERFORM public._revoke_task_timer(OLD.tenant_id, OLD.user_id, OLD.task_id, 'you were removed from the task');
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_timer_on_collaborator_removed ON public.task_collaborators;
CREATE TRIGGER trg_revoke_timer_on_collaborator_removed
  AFTER DELETE ON public.task_collaborators
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_revoke_timer_on_collaborator_removed();

CREATE OR REPLACE FUNCTION public.trg_fn_revoke_timers_on_project_closed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
BEGIN
  -- Always in the same order, so two closings cannot lock each other
  FOR r IN
    SELECT DISTINCT user_id, task_id
    FROM public.task_timer_sessions
    WHERE tenant_id = NEW.tenant_id AND project_id = NEW.id AND (status = 'running' OR is_resumable)
    ORDER BY user_id, task_id
  LOOP
    PERFORM public._revoke_task_timer(NEW.tenant_id, r.user_id, r.task_id, format('the project was %s', NEW.status));
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_timers_on_project_closed ON public.projects;
CREATE TRIGGER trg_revoke_timers_on_project_closed
  AFTER UPDATE OF status ON public.projects
  FOR EACH ROW
  WHEN (NEW.status IN ('completed', 'archived') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.trg_fn_revoke_timers_on_project_closed();

CREATE OR REPLACE FUNCTION public.trg_fn_close_work_on_offboarding()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := public._server_now();
  v_reviewer UUID;
  v_ob public.logging_obligations;
  v_att_id UUID;
BEGIN
  PERFORM public._enforce_employee_expiry(NEW.tenant_id, NEW.id);
  PERFORM public._internal_freeze_active_timer(NEW.tenant_id, NEW.id, NULL, v_now, 'ADMIN', false);

  UPDATE public.task_timer_sessions
  SET is_resumable = false, updated_at = v_now
  WHERE tenant_id = NEW.tenant_id AND user_id = NEW.id AND is_resumable;

  v_reviewer := public._resolve_exception_reviewer(NEW.tenant_id, NEW.id);
  FOR v_ob IN
    UPDATE public.logging_obligations
    SET status = 'MISSED_LOG', version = version + 1, updated_at = v_now
    WHERE tenant_id = NEW.tenant_id AND user_id = NEW.id AND status = 'PENDING_LOG'
    RETURNING *
  LOOP
    INSERT INTO public.reconciliation_cases (
      tenant_id, user_id, attendance_id, timer_session_id, obligation_id, project_id, task_id,
      exception_type, original_work_date, captured_seconds, capture_reason, assigned_reviewer_id
    )
    VALUES (
      NEW.tenant_id, NEW.id, v_ob.attendance_id, v_ob.timer_session_id, v_ob.id, v_ob.project_id, v_ob.task_id,
      'OFFBOARDING_PENDING', v_ob.original_work_date, v_ob.captured_seconds, 'ADMIN_TERMINATION', v_reviewer
    );
    PERFORM public._enqueue_outbox(
      NEW.tenant_id, 'exception.missed_log_created', 'logging_obligations', v_ob.id::text,
      jsonb_build_object(
        'user_id', NEW.id, 'reviewer_id', v_reviewer, 'obligation_id', v_ob.id,
        'timer_session_id', v_ob.timer_session_id, 'captured_seconds', v_ob.captured_seconds,
        'original_work_date', v_ob.original_work_date, 'closure_reason', 'ADMIN_TERMINATION'));
  END LOOP;

  SELECT id INTO v_att_id
  FROM public.attendance
  WHERE tenant_id = NEW.tenant_id AND user_id = NEW.id AND status IN ('ACTIVE', 'CLOSING');
  IF FOUND THEN
    PERFORM public._internal_close_attendance(
      NEW.tenant_id, NEW.id, v_att_id, NULL, 'ADMIN_TERMINATION', false, NULL, auth.uid());
  END IF;

  -- Cases this person was reviewing go to the next reviewer
  UPDATE public.reconciliation_cases
  SET assigned_reviewer_id = public._resolve_exception_reviewer(tenant_id, user_id),
      version = version + 1, updated_at = v_now
  WHERE tenant_id = NEW.tenant_id AND assigned_reviewer_id = NEW.id
    AND review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_close_work_on_offboarding ON public.users;
CREATE TRIGGER trg_close_work_on_offboarding
  AFTER UPDATE OF status ON public.users
  FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status <> 'active')
  EXECUTE FUNCTION public.trg_fn_close_work_on_offboarding();

-- ----------------------------------------------------------------------------
-- Complete the project task itself (not just the timer)
-- ----------------------------------------------------------------------------
-- Moves the task along an allowed workflow step into a "done" stage. The caller's
-- running timer stops first and still owes its log. Anyone else's timer on the
-- task is paused by the existing task-done trigger.
CREATE OR REPLACE FUNCTION public.complete_project_task(
  p_task_id UUID,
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
  v_hash TEXT := md5(COALESCE(p_task_id::text, ''));
  v_result JSONB;
  v_task RECORD;
  v_done_id UUID;
  v_session public.task_timer_sessions;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'COMPLETE_TASK', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  SELECT t.id, t.project_id, t.assigned_to, t.status_id, t.is_flagged, ws.category, p.workflow_template_id
    INTO v_task
  FROM public.tasks t
  JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN public.workflow_statuses ws ON ws.id = t.status_id
  WHERE t.id = p_task_id AND t.tenant_id = v_tenant_id
  FOR UPDATE OF t;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Task not found.');
  END IF;
  IF v_task.assigned_to IS DISTINCT FROM v_user_id AND NOT EXISTS (
    SELECT 1 FROM public.task_collaborators WHERE task_id = p_task_id AND user_id = v_user_id
  ) THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You can only complete tasks assigned to you.');
  END IF;
  IF v_task.category = 'done' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This task is already completed.');
  END IF;

  IF v_task.is_flagged THEN
    PERFORM public._raise_domain_error('TASK_UNAVAILABLE', 'This task has an open blocker. Resolve it before completing the task.');
  END IF;

  -- Same rules as the stage picker: retired stages and role-limited steps are left out
  SELECT ws.id INTO v_done_id
  FROM public.workflow_transitions wt
  JOIN public.workflow_statuses ws ON ws.id = wt.to_status_id
  WHERE wt.workflow_template_id = v_task.workflow_template_id
    AND wt.from_status_id = v_task.status_id
    AND ws.category = 'done'
    AND NOT COALESCE(ws.retired, false)
    AND (
      COALESCE(cardinality(wt.allowed_role_ids), 0) = 0
      OR EXISTS (SELECT 1 FROM public.users WHERE id = v_user_id AND role IN ('admin', 'project_manager'))
      OR EXISTS (
        SELECT 1 FROM public.project_members pm
        WHERE pm.project_id = v_task.project_id AND pm.user_id = v_user_id AND pm.removed_at IS NULL
          AND pm.project_role_id = ANY (wt.allowed_role_ids))
    )
  ORDER BY ws.sort_order
  LIMIT 1;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error(
      'TASK_UNAVAILABLE', 'This task cannot be completed from its current stage. Move it to the next stage in your log first.');
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND task_id = p_task_id AND status = 'running';
  IF FOUND THEN
    PERFORM public._internal_freeze_active_timer(
      v_tenant_id, v_user_id, v_session.attendance_id, public._server_now(), 'FINISH', false);
    SELECT * INTO v_session FROM public.task_timer_sessions WHERE id = v_session.id;
  END IF;

  UPDATE public.task_timer_sessions
  SET is_resumable = false, updated_at = public._server_now()
  WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND task_id = p_task_id AND is_resumable;

  PERFORM public.declare_stage_outcome(p_task_id, v_done_id);
  PERFORM public._record_audit_event(
    v_tenant_id, v_user_id, 'task.completed', 'tasks', p_task_id, 'COMPLETE_TASK', p_idempotency_key,
    jsonb_build_object('status_id', v_task.status_id), jsonb_build_object('status_id', v_done_id));

  v_result := jsonb_build_object(
    'task_id', p_task_id, 'status_id', v_done_id,
    'session', CASE WHEN v_session.id IS NULL THEN NULL ELSE to_jsonb(v_session) END);
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'COMPLETE_TASK', p_task_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_project_task(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_project_task(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
