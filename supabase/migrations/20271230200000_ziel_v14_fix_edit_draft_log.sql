-- ============================================================================
-- Ziel One (v1.4) — Editing a draft log (E1-T07, Sec. 6, 12.1)
-- ----------------------------------------------------------------------------
-- Depends On: 20271230040000 (_require_log_*)
--
-- Only the category and the description can change, and only before the logging
-- deadline. Adds one command; nothing that exists is changed.
-- ============================================================================

-- p_patch may hold: category, description, translations (of the description)
CREATE OR REPLACE FUNCTION public.edit_draft_log(p_log_id UUID, p_patch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tenant_id UUID := public._timer_begin_command();
  v_old public.daily_logs;
  v_new public.daily_logs;
BEGIN
  SELECT * INTO v_old FROM public.daily_logs
  WHERE id = p_log_id AND tenant_id = v_tenant_id AND user_id = v_user_id AND status <> 'voided'
  FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'This draft no longer exists. Refresh and try again.');
  END IF;
  IF v_old.status <> 'draft' THEN
    PERFORM public._raise_domain_error('STALE_STATE', 'This log was already submitted. Ask for a correction instead.');
  END IF;
  -- A draft from before v1.4 has no session, so it has no deadline
  IF EXISTS (
    SELECT 1 FROM public.attendance
    WHERE id = v_old.attendance_id
      AND (status = 'CLOSED' OR LEAST(logging_deadline_at,
        LEAST(confirmed_end_at, max_end_at) + make_interval(
          mins => LEAST(15, GREATEST(0, COALESCE((policy_snapshot->>'log_grace_minutes')::int, 5))))) <= public._server_now())
  ) THEN
    PERFORM public._raise_domain_error(
      'LOG_DEADLINE_EXPIRED', 'The time to change this log has passed. Ask for a correction instead.');
  END IF;

  SELECT * INTO v_new
  FROM jsonb_populate_record(v_old, (
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_patch)
    WHERE key IN ('category', 'description', 'translations')));
  IF v_new.category IS DISTINCT FROM v_old.category THEN
    v_new.category := public._require_log_category(v_tenant_id, v_new.category);
  END IF;
  PERFORM public._require_log_description(v_new.description);

  UPDATE public.daily_logs
  SET category = v_new.category, description = btrim(v_new.description),
      translations = COALESCE(v_new.translations, '{}'::jsonb), version = version + 1
  WHERE id = p_log_id;
  PERFORM public._record_audit_event(
    v_tenant_id, v_user_id, 'log.draft_edited', 'daily_logs', p_log_id, 'EDIT_DRAFT', NULL,
    jsonb_build_object('category', v_old.category, 'description', v_old.description),
    jsonb_build_object('category', v_new.category, 'description', v_new.description));
  RETURN jsonb_build_object('id', p_log_id);
END;
$$;

REVOKE ALL ON FUNCTION public.edit_draft_log(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_draft_log(UUID, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
