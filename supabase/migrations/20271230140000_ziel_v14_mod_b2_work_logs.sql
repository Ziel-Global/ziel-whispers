-- ============================================================================
-- Ziel One (v1.4) — Module B2 (E1-T07): Work Log Commands
-- ----------------------------------------------------------------------------
-- Depends On: 20271230120000 (timers)
--
-- - save_quick_log: save the draft and settle the timer in one step.
-- - void_draft_logs / void_work_logs: logs are kept as "voided", never deleted.
--   A voided log has 0 hours, so every existing hour total stays right, and
--   keeps its real time in exact_seconds.
-- - submit_work_logs: submit drafts, and only when asked also clock out.
-- - revise_work_log / review_work_log_approval: manager changes, with history.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._require_role(p_roles TEXT[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.platform_role() IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND tenant_id = public.current_tenant_id() AND status = 'active' AND role = ANY (p_roles)
  ) THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You do not have permission to perform this action.');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._require_role(TEXT[]) FROM PUBLIC, anon, authenticated;

-- Returns the stored category code, or refuses
CREATE OR REPLACE FUNCTION public._require_log_category(p_tenant_id UUID, p_category TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
BEGIN
  SELECT code INTO v_code
  FROM public.work_log_categories
  WHERE tenant_id = p_tenant_id AND is_active AND lower(btrim(code)) = lower(btrim(p_category));
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Please choose a valid category.');
  END IF;
  RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public._require_log_category(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- The editor sends HTML, so only the visible text is counted
CREATE OR REPLACE FUNCTION public._require_log_description(p_description TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF char_length(btrim(regexp_replace(replace(COALESCE(p_description, ''), '&nbsp;', ' '), '<[^>]*>', '', 'g')))
     NOT BETWEEN 10 AND 2000 THEN
    PERFORM public._raise_domain_error('INVALID_DESCRIPTION', 'Describe what you did in 10 to 2,000 characters.');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._require_log_description(TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Quick log: draft + timer settled together
-- ----------------------------------------------------------------------------
-- p_options may hold: is_overtime, hours_status_id, declared_outcome_status_id, translations
CREATE OR REPLACE FUNCTION public.save_quick_log(
  p_timer_session_id UUID,
  p_category TEXT,
  p_description TEXT,
  p_options JSONB DEFAULT '{}'::jsonb,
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
  v_options JSONB := COALESCE(p_options, '{}'::jsonb);
  v_hash TEXT := md5(jsonb_build_array(p_timer_session_id, p_category, p_description, v_options)::text);
  v_result JSONB;
  v_session public.task_timer_sessions;
  v_log_id UUID;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'SAVE_QUICK_LOG', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  -- Past the deadline this hands the time to a reviewer, and the save below refuses
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  SELECT * INTO v_session
  FROM public.task_timer_sessions
  WHERE id = p_timer_session_id AND tenant_id = v_tenant_id AND user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Timer session not found.');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.logging_obligations
    WHERE tenant_id = v_tenant_id AND timer_session_id = v_session.id AND status IN ('MISSED_LOG', 'RECONCILED')
  ) THEN
    PERFORM public._raise_domain_error(
      'LOG_DEADLINE_EXPIRED', 'The time to log this task has passed. It is now with your reviewer.');
  END IF;
  IF v_session.status = 'running' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'Pause or finish this task before adding its log.');
  END IF;
  IF v_session.status NOT IN ('paused', 'completed') THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This time has already been logged.');
  END IF;

  PERFORM public._require_log_description(p_description);

  INSERT INTO public.daily_logs (
    tenant_id, user_id, project_id, task_id, category, hours, description, log_date, status, is_late,
    is_overtime, hours_status_id, declared_transition_to, declared_outcome_status_id, translations
  )
  VALUES (
    v_tenant_id, v_user_id, v_session.project_id, v_session.task_id,
    public._require_log_category(v_tenant_id, p_category),
    LEAST(1440, GREATEST(1, ROUND(v_session.accumulated_seconds / 60.0))) / 60.0,
    btrim(p_description), v_session.work_date, 'draft', false,
    COALESCE((v_options->>'is_overtime')::boolean, false),
    (v_options->>'hours_status_id')::uuid,
    (v_options->>'declared_outcome_status_id')::uuid,
    (v_options->>'declared_outcome_status_id')::uuid,
    COALESCE(v_options->'translations', '{}'::jsonb)
  )
  RETURNING id INTO v_log_id;

  PERFORM public.mark_task_timer_session_logged(v_session.id, v_log_id, 0);
  -- The last log owed by a closing session closes it
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  SELECT jsonb_build_object('id', id, 'status', status, 'exact_seconds', exact_seconds)
    INTO v_result
  FROM public.daily_logs WHERE id = v_log_id;
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'SAVE_QUICK_LOG', p_timer_session_id::text, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Void my drafts. A timer's draft makes its time owed again.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_draft_logs(
  p_log_ids UUID[],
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
  v_hash TEXT := md5(COALESCE(p_log_ids::text, ''));
  v_result JSONB;
  v_log public.daily_logs;
  v_session public.task_timer_sessions;
  v_blocking TEXT;
  v_count INTEGER := 0;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'VOID_DRAFTS', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;
  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);

  FOR v_log IN
    SELECT * FROM public.daily_logs
    WHERE id = ANY (p_log_ids) AND tenant_id = v_tenant_id AND user_id = v_user_id AND status = 'draft'
    ORDER BY created_at
    FOR UPDATE
  LOOP
    SELECT * INTO v_session
    FROM public.task_timer_sessions
    WHERE tenant_id = v_tenant_id AND daily_log_id = v_log.id AND status = 'logged'
    FOR UPDATE;

    IF FOUND THEN
      -- Only one running or unlogged timer is allowed at a time
      SELECT status INTO v_blocking
      FROM public.task_timer_sessions
      WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND status IN ('running', 'paused', 'completed')
      LIMIT 1;
      IF v_blocking = 'running' THEN
        PERFORM public._raise_domain_error(
          'TIMER_ALREADY_RUNNING', 'Please pause or finish your running task before deleting this draft.');
      ELSIF v_blocking IS NOT NULL THEN
        PERFORM public._raise_domain_error(
          'PENDING_LOG', 'You already have recorded time without a log. Add that log before deleting another draft.');
      END IF;

      UPDATE public.task_timer_sessions
      SET status = CASE WHEN is_resumable THEN 'paused' ELSE 'completed' END,
          daily_log_id = NULL, logged_hours = NULL, logged_at = NULL, updated_at = public._server_now()
      WHERE id = v_session.id;
    END IF;

    UPDATE public.daily_logs
    SET status = 'voided', hours = 0, voided_at = public._server_now(), voided_by = v_user_id,
        void_reason = 'Draft deleted', version = version + 1
    WHERE id = v_log.id;
    PERFORM public._record_audit_event(
      v_tenant_id, v_user_id, 'log.voided', 'daily_logs', v_log.id, 'VOID_DRAFTS', p_idempotency_key,
      to_jsonb(v_log), jsonb_build_object('status', 'voided'), 'Draft deleted');
    v_count := v_count + 1;
  END LOOP;

  IF v_count = 0 THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'This draft no longer exists. Refresh and try again.');
  END IF;

  v_result := jsonb_build_object('voided', v_count);
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'VOID_DRAFTS', NULL, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Submit All, and Submit & Clock Out
-- ----------------------------------------------------------------------------
-- p_items: [{ "id", "is_late", "is_overtime" }]. Either every draft is submitted or none is.
CREATE OR REPLACE FUNCTION public.submit_work_logs(
  p_items JSONB,
  p_clock_out BOOLEAN DEFAULT false,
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
  v_hash TEXT := md5(jsonb_build_array(p_items, p_clock_out)::text);
  v_now TIMESTAMPTZ := public._server_now();
  v_result JSONB;
  v_att public.attendance;
  v_has_att BOOLEAN;
  v_approval BOOLEAN;
  v_log RECORD;
  v_other RECORD;
  v_task_id UUID;
  v_status_id UUID;
  v_target UUID;
  v_moves JSONB := '{}'::jsonb;
  v_move RECORD;
  v_errors JSONB := '[]'::jsonb;
  v_count INTEGER := 0;
BEGIN
  v_result := public._check_idempotency(v_tenant_id, v_user_id, 'SUBMIT_LOGS', p_idempotency_key, v_hash);
  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  PERFORM public._enforce_employee_expiry(v_tenant_id, v_user_id);
  SELECT * INTO v_att
  FROM public.attendance
  WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND clock_in IS NOT NULL
    AND (status = 'CLOSING' OR (status = 'ACTIVE' AND clock_out IS NULL))
  ORDER BY clock_in DESC LIMIT 1
  FOR UPDATE;
  v_has_att := FOUND;

  IF p_clock_out THEN
    IF NOT v_has_att THEN
      PERFORM public._raise_domain_error('NO_ACTIVE_ATTENDANCE', 'You are not clocked in.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.task_timer_sessions
               WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND status = 'running') THEN
      PERFORM public._raise_domain_error(
        'TIMER_ALREADY_RUNNING', 'Pause or finish your running task and add its log before clocking out.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.logging_obligations
               WHERE tenant_id = v_tenant_id AND user_id = v_user_id AND attendance_id = v_att.id
                 AND status = 'PENDING_LOG') THEN
      PERFORM public._raise_domain_error('PENDING_LOG', 'Add your pending log before clocking out.');
    END IF;
  END IF;

  v_approval := COALESCE(
    (v_att.policy_snapshot->>'approval_enabled')::boolean,
    (SELECT approval_enabled FROM public.working_policies
     WHERE tenant_id = v_tenant_id AND scope_type = 'org' AND is_default AND is_active LIMIT 1),
    false);

  FOR v_log IN
    SELECT dl.*, t.status_id AS task_status_id,
      COALESCE((i.item->>'is_late')::boolean, false) AS new_is_late,
      COALESCE((i.item->>'is_overtime')::boolean, false) AS new_is_overtime
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS i(item)
    JOIN public.daily_logs dl ON dl.id = (i.item->>'id')::uuid
    LEFT JOIN public.tasks t ON t.id = dl.task_id
    WHERE dl.tenant_id = v_tenant_id AND dl.user_id = v_user_id AND dl.status = 'draft'
    ORDER BY dl.created_at
    FOR UPDATE OF dl
  LOOP
    v_task_id := v_log.task_id;
    v_status_id := v_log.task_status_id;
    v_target := COALESCE(v_log.declared_transition_to, v_log.declared_outcome_status_id);

    -- "Other" work: create the task it belongs to
    IF v_task_id IS NULL AND v_log.project_id IS NOT NULL AND v_target IS NOT NULL THEN
      SELECT * INTO v_other
      FROM public.create_task_for_other_log(
        v_log.project_id, COALESCE(v_log.description, ''), COALESCE(v_log.declared_outcome_status_id, v_target));
      v_task_id := v_other.task_id;
      v_status_id := v_other.status_id;
    ELSIF v_task_id IS NOT NULL AND v_log.declared_outcome_status_id IS NOT NULL AND NOT v_moves ? v_log.task_id::text THEN
      v_moves := v_moves || jsonb_build_object(v_log.task_id::text, v_log.declared_outcome_status_id);
    END IF;

    UPDATE public.daily_logs
    SET status = 'submitted', submitted_at = v_now, submitted_by_actor = 'USER',
        approval_status = CASE WHEN v_approval THEN 'PENDING' ELSE 'NONE' END,
        is_late = v_log.new_is_late, is_overtime = v_log.new_is_overtime,
        task_id = v_task_id, status_id = v_status_id,
        hours_status_id = COALESCE(hours_status_id, v_status_id),
        declared_transition_to = v_target,
        version = version + 1
    WHERE id = v_log.id;
    v_count := v_count + 1;
  END LOOP;

  IF v_count = 0 AND NOT (p_clock_out AND jsonb_array_length(COALESCE(p_items, '[]'::jsonb)) = 0) THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'No drafts were found to submit. Refresh and try again.');
  END IF;

  -- A stage move that is not allowed is reported, but never loses the logs
  FOR v_move IN SELECT key::uuid AS task_id, value::uuid AS status_id FROM jsonb_each_text(v_moves) LOOP
    BEGIN
      PERFORM public.declare_stage_outcome(v_move.task_id, v_move.status_id);
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || to_jsonb(SQLERRM);
    END;
  END LOOP;

  PERFORM public._record_audit_event(
    v_tenant_id, v_user_id, 'log.bulk_submitted', 'daily_logs', NULL, 'SUBMIT_LOGS', p_idempotency_key,
    NULL, jsonb_build_object('count', v_count, 'clock_out', p_clock_out));

  IF p_clock_out THEN
    PERFORM public._internal_close_attendance(
      v_tenant_id, v_user_id, v_att.id, COALESCE(v_att.effective_end_at, v_now),
      COALESCE(v_att.closure_reason, 'EXPLICIT_CLOCK_OUT'), true, p_idempotency_key, v_user_id);
  END IF;

  v_result := jsonb_build_object('submittedCount', v_count, 'clockedOut', p_clock_out, 'outcomeErrors', v_errors);
  PERFORM public._save_idempotency(
    v_tenant_id, v_user_id, 'SUBMIT_LOGS', NULL, p_idempotency_key, v_hash, 200, v_result);
  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Manager changes. Before and after are kept in the audit log.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revise_work_log(
  p_log_id UUID,
  p_patch JSONB,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_old public.daily_logs;
  v_new public.daily_logs;
  v_keys TEXT[] := ARRAY['project_id', 'category', 'description', 'admin_comment', 'translations', 'admin_flagged', 'is_locked'];
  v_before JSONB;
  v_after JSONB;
BEGIN
  PERFORM public._require_role(ARRAY['admin', 'hr_manager', 'project_manager']);

  SELECT * INTO v_old FROM public.daily_logs WHERE id = p_log_id AND tenant_id = v_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Log not found.');
  END IF;
  IF v_old.status = 'voided' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This log was voided and cannot be changed.');
  END IF;

  SELECT * INTO v_new
  FROM jsonb_populate_record(v_old, (
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_patch) WHERE key = ANY (v_keys)));
  IF v_new.category IS DISTINCT FROM v_old.category THEN
    v_new.category := public._require_log_category(v_tenant_id, v_new.category);
  END IF;
  IF v_new.description IS DISTINCT FROM v_old.description THEN
    PERFORM public._require_log_description(v_new.description);
  END IF;
  IF v_new.project_id IS DISTINCT FROM v_old.project_id AND NOT EXISTS (
    SELECT 1 FROM public.projects WHERE id = v_new.project_id AND tenant_id = v_tenant_id
  ) THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Project not found.');
  END IF;

  UPDATE public.daily_logs
  SET project_id = v_new.project_id, category = v_new.category, description = v_new.description,
      admin_comment = v_new.admin_comment, translations = COALESCE(v_new.translations, '{}'::jsonb),
      admin_flagged = COALESCE(v_new.admin_flagged, false), is_locked = COALESCE(v_new.is_locked, false),
      revision = revision + CASE
        WHEN (v_new.project_id, v_new.category, v_new.description)
          IS DISTINCT FROM (v_old.project_id, v_old.category, v_old.description) THEN 1 ELSE 0 END,
      version = version + 1
  WHERE id = p_log_id
  RETURNING * INTO v_new;

  -- Record only what really changed
  SELECT jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, to_jsonb(v_new)->o.key)
    INTO v_before, v_after
  FROM jsonb_each(to_jsonb(v_old)) o
  WHERE o.key = ANY (v_keys) AND o.value IS DISTINCT FROM to_jsonb(v_new)->o.key;
  IF v_before IS NOT NULL THEN
    PERFORM public._record_audit_event(
      v_tenant_id, auth.uid(), 'log.revised', 'daily_logs', p_log_id, 'REVISE_LOG', NULL, v_before, v_after, p_reason);
  END IF;

  RETURN jsonb_build_object('id', p_log_id, 'revision', v_new.revision);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_work_logs(p_log_ids UUID[], p_reason TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_log public.daily_logs;
  v_count INTEGER := 0;
BEGIN
  PERFORM public._require_role(ARRAY['admin']);

  FOR v_log IN
    SELECT * FROM public.daily_logs
    WHERE id = ANY (p_log_ids) AND tenant_id = v_tenant_id AND status NOT IN ('draft', 'voided')
    ORDER BY id
    FOR UPDATE
  LOOP
    UPDATE public.daily_logs
    SET status = 'voided', hours = 0, voided_at = public._server_now(), voided_by = auth.uid(),
        void_reason = p_reason, version = version + 1
    WHERE id = v_log.id;
    PERFORM public._record_audit_event(
      v_tenant_id, auth.uid(), 'log.voided', 'daily_logs', v_log.id, 'VOID_LOGS', NULL,
      to_jsonb(v_log), jsonb_build_object('status', 'voided'), p_reason);
    v_count := v_count + 1;
  END LOOP;

  IF v_count = 0 THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Log not found, or already removed.');
  END IF;
  RETURN v_count;
END;
$$;

-- Only used when the working policy turns approval on
CREATE OR REPLACE FUNCTION public.review_work_log_approval(
  p_log_id UUID,
  p_approve BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_log public.daily_logs;
  v_new TEXT := CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END;
BEGIN
  PERFORM public._require_role(ARRAY['admin', 'hr_manager', 'project_manager']);
  SELECT * INTO v_log FROM public.daily_logs WHERE id = p_log_id AND tenant_id = v_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Log not found.');
  END IF;
  IF v_log.user_id = auth.uid() THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'You cannot approve your own log.');
  END IF;
  IF v_log.approval_status <> 'PENDING' OR v_log.status = 'voided' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This log is not waiting for approval.');
  END IF;
  IF NOT p_approve AND char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for rejecting this log.');
  END IF;

  UPDATE public.daily_logs
  SET approval_status = v_new, approved_by = auth.uid(), approved_at = public._server_now(), version = version + 1
  WHERE id = p_log_id;
  PERFORM public._record_audit_event(
    v_tenant_id, auth.uid(), 'log.' || lower(v_new), 'daily_logs', p_log_id, 'REVIEW_LOG', NULL,
    jsonb_build_object('approval_status', 'PENDING'), jsonb_build_object('approval_status', v_new), p_reason);
  PERFORM public._notify_user(
    v_tenant_id, v_log.user_id, 'log.' || lower(v_new),
    CASE WHEN p_approve THEN 'Work log approved' ELSE 'Work log rejected' END,
    format('Your work log for %s was %s.%s', v_log.log_date, lower(v_new),
      CASE WHEN p_approve THEN '' ELSE ' Reason: ' || btrim(p_reason) END),
    jsonb_build_object('daily_log_id', p_log_id));
  RETURN jsonb_build_object('id', p_log_id, 'approval_status', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.save_quick_log(UUID, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_draft_logs(UUID[], TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_work_logs(JSONB, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revise_work_log(UUID, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_work_logs(UUID[], TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_work_log_approval(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_quick_log(UUID, TEXT, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_draft_logs(UUID[], TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_work_logs(JSONB, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revise_work_log(UUID, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_work_logs(UUID[], TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_work_log_approval(UUID, BOOLEAN, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
