-- ============================================================================
-- Ziel One (v1.4) — A reason to edit or delete a log (E1-T07, Sec. 10.2 A08, A13, B75)
-- ----------------------------------------------------------------------------
-- Depends On: 20271230040000 (work logs)
--
-- Same functions as before, with a check that a reason was given.
-- ============================================================================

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

  -- Flags, locks and comments need no reason. A change to the log itself does.
  IF (v_new.project_id, v_new.category, v_new.description)
       IS DISTINCT FROM (v_old.project_id, v_old.category, v_old.description)
     AND char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for changing this log.');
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
  IF char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    PERFORM public._raise_domain_error('CONFIRM_REQUIRED', 'Please give a reason for deleting this log.');
  END IF;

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

NOTIFY pgrst, 'reload schema';
