-- ============================================================================
-- Ziel One (v1.4) — Chunk 4 (E1-T03): Working Policy Resolution, IANA Timezone
-- Engine & Configurable Work Log Categories
-- ----------------------------------------------------------------------------
-- Spec Sections: Sec. 2.1, 3, 4, 10.2 (A04–A08), 12.1, App. C (S23)
-- Depends On: Chunk 1 (E1-T01), Chunk 2 (E1-T02)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Resolve Employee Working Policy (employee override > group > org default)
--    Never picks arbitrarily on conflicting group policies (Sec. 12.1).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_employee_working_policy(
  p_tenant_id UUID,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user RECORD;
  v_policy public.working_policies;
  v_group_count INTEGER := 0;
  v_conflicts JSONB := '[]'::jsonb;
  v_source TEXT := NULL;
BEGIN
  SELECT id, department, status, role
    INTO v_user
  FROM public.users
  WHERE id = p_user_id
    AND tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'conflict', false,
      'error_code', 'NOT_FOUND',
      'message', 'Employee not found.'
    );
  END IF;

  -- Precedence 1: Explicit employee override
  SELECT wp.* INTO v_policy
  FROM public.working_policy_assignments wpa
  JOIN public.working_policies wp
    ON wp.id = wpa.policy_id
   AND wp.tenant_id = p_tenant_id
   AND wp.is_active = true
  WHERE wpa.tenant_id = p_tenant_id
    AND wpa.target_type = 'employee'
    AND wpa.target_user_id = p_user_id
  LIMIT 1;

  IF FOUND THEN
    v_source := 'employee_override';
  ELSE
    -- Precedence 2: Assigned group (department) policy
    IF NULLIF(btrim(COALESCE(v_user.department, '')), '') IS NOT NULL THEN
      SELECT COUNT(*) INTO v_group_count
      FROM public.working_policy_assignments wpa
      JOIN public.working_policies wp
        ON wp.id = wpa.policy_id
       AND wp.tenant_id = p_tenant_id
       AND wp.is_active = true
      WHERE wpa.tenant_id = p_tenant_id
        AND wpa.target_type = 'group'
        AND lower(btrim(wpa.target_department)) = lower(btrim(v_user.department));

      IF v_group_count > 1 THEN
        SELECT COALESCE(
          jsonb_agg(jsonb_build_object('id', wp.id, 'name', wp.name, 'version', wp.version)),
          '[]'::jsonb
        ) INTO v_conflicts
        FROM public.working_policy_assignments wpa
        JOIN public.working_policies wp
          ON wp.id = wpa.policy_id
         AND wp.tenant_id = p_tenant_id
         AND wp.is_active = true
        WHERE wpa.tenant_id = p_tenant_id
          AND wpa.target_type = 'group'
          AND lower(btrim(wpa.target_department)) = lower(btrim(v_user.department));

        RETURN jsonb_build_object(
          'ok', false,
          'conflict', true,
          'error_code', 'CONFIGURATION_ERROR',
          'message', format('Multiple conflicting working policies are assigned to department "%s". An administrator must select one effective policy before clock-in.', v_user.department),
          'conflicting_policies', v_conflicts
        );
      ELSIF v_group_count = 1 THEN
        SELECT wp.* INTO v_policy
        FROM public.working_policy_assignments wpa
        JOIN public.working_policies wp
          ON wp.id = wpa.policy_id
         AND wp.tenant_id = p_tenant_id
         AND wp.is_active = true
        WHERE wpa.tenant_id = p_tenant_id
          AND wpa.target_type = 'group'
          AND lower(btrim(wpa.target_department)) = lower(btrim(v_user.department))
        LIMIT 1;
        v_source := 'group';
      END IF;
    END IF;

    -- Precedence 3: Organisation default policy
    IF v_source IS NULL THEN
      SELECT wp.* INTO v_policy
      FROM public.working_policies wp
      WHERE wp.tenant_id = p_tenant_id
        AND wp.scope_type = 'org'
        AND wp.is_default = true
        AND wp.is_active = true
      LIMIT 1;

      IF FOUND THEN
        v_source := 'org_default';
      ELSE
        RETURN jsonb_build_object(
          'ok', false,
          'conflict', false,
          'error_code', 'CONFIGURATION_ERROR',
          'message', 'No active organisation default working policy is configured.'
        );
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'conflict', false,
    'source', v_source,
    'policy', to_jsonb(v_policy)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_employee_working_policy(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_employee_working_policy(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Admin RPC: Create or Update Working Policy (Versioned; Active Sessions Immutable)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_working_policy(
  p_id UUID DEFAULT NULL,
  p_name TEXT DEFAULT 'Working Policy',
  p_scope_type TEXT DEFAULT 'group',
  p_is_default BOOLEAN DEFAULT false,
  p_iana_timezone TEXT DEFAULT 'Asia/Karachi',
  p_planned_duration_seconds INTEGER DEFAULT 32400,
  p_max_continuous_seconds INTEGER DEFAULT 43200,
  p_allow_declared_end BOOLEAN DEFAULT true,
  p_extension_increments_minutes INTEGER[] DEFAULT ARRAY[30, 60],
  p_reminder_before_end_minutes INTEGER[] DEFAULT ARRAY[30, 10, 5],
  p_pending_reminder_minutes INTEGER[] DEFAULT ARRAY[5, 15],
  p_log_grace_minutes INTEGER DEFAULT 5,
  p_auto_submit_valid_drafts BOOLEAN DEFAULT true,
  p_approval_enabled BOOLEAN DEFAULT false,
  p_manual_logs_enabled BOOLEAN DEFAULT false,
  p_breaks_enabled BOOLEAN DEFAULT true,
  p_reference_shift_start TEXT DEFAULT NULL,
  p_reference_shift_end TEXT DEFAULT NULL,
  p_review_reminder_business_days INTEGER DEFAULT 1,
  p_review_escalation_business_days INTEGER DEFAULT 3,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS public.working_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor_role TEXT;
  v_existing public.working_policies;
  v_saved public.working_policies;
  v_clean_name TEXT := btrim(COALESCE(p_name, ''));
  v_clean_tz TEXT := btrim(COALESCE(p_iana_timezone, ''));
  v_val INTEGER;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator access required.');
  END IF;

  SELECT role INTO v_actor_role
  FROM public.users
  WHERE id = v_actor_id
    AND tenant_id = v_tenant_id
    AND status = 'active';

  IF COALESCE(v_actor_role, '') <> 'admin' THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Only workspace administrators can manage working policies.');
  END IF;

  -- Strict validation per Sec. 10.2 A06 & Sec. 12.1
  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 120 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Policy name must be between 1 and 120 characters.');
  END IF;

  IF p_scope_type NOT IN ('org', 'group', 'employee') THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Invalid policy scope type.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_clean_tz) THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', format('Invalid IANA time zone: "%s".', v_clean_tz));
  END IF;

  IF p_planned_duration_seconds IS NULL OR p_planned_duration_seconds <= 0 OR p_planned_duration_seconds > 86400 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Planned working duration must be between 1 second and 24 hours.');
  END IF;

  IF p_max_continuous_seconds IS NULL OR p_max_continuous_seconds < p_planned_duration_seconds OR p_max_continuous_seconds > 86400 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Maximum continuous duration must be greater than or equal to planned duration (up to 24 hours).');
  END IF;

  IF p_log_grace_minutes IS NULL OR p_log_grace_minutes < 0 OR p_log_grace_minutes > 15 THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Log closure grace window must be between 0 and 15 minutes.');
  END IF;

  IF p_review_reminder_business_days < 1 OR p_review_escalation_business_days < p_review_reminder_business_days THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Review escalation SLA must be greater than or equal to reminder SLA (minimum 1 business day).');
  END IF;

  -- Validate positive extension & reminder arrays
  IF p_extension_increments_minutes IS NOT NULL THEN
    FOREACH v_val IN ARRAY p_extension_increments_minutes LOOP
      IF v_val IS NULL OR v_val <= 0 OR v_val > 720 THEN
        PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Extension increments must be positive minutes (1–720).');
      END IF;
    END LOOP;
  END IF;

  IF p_reminder_before_end_minutes IS NOT NULL THEN
    FOREACH v_val IN ARRAY p_reminder_before_end_minutes LOOP
      IF v_val IS NULL OR v_val <= 0 OR v_val > 720 THEN
        PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Pre-end reminder timings must be positive minutes (1–720).');
      END IF;
    END LOOP;
  END IF;

  -- Ordinary employee next-day/backdated manual logs remain disabled by default (Sec. 10.2 A08)
  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.working_policies
    WHERE id = p_id
      AND tenant_id = v_tenant_id
    FOR UPDATE;

    IF NOT FOUND THEN
      PERFORM public._raise_domain_error('NOT_FOUND', 'Working policy not found.');
    END IF;

    -- Prevent deactivating the sole active org default policy
    IF v_existing.scope_type = 'org' AND v_existing.is_default AND NOT COALESCE(p_is_active, true) THEN
      PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Cannot deactivate the organisation default policy.');
    END IF;

    UPDATE public.working_policies
    SET name = v_clean_name,
        iana_timezone = v_clean_tz,
        planned_duration_seconds = p_planned_duration_seconds,
        max_continuous_seconds = p_max_continuous_seconds,
        allow_declared_end = COALESCE(p_allow_declared_end, true),
        extension_increments_minutes = COALESCE(p_extension_increments_minutes, ARRAY[30, 60]),
        reminder_before_end_minutes = COALESCE(p_reminder_before_end_minutes, ARRAY[30, 10, 5]),
        pending_reminder_minutes = COALESCE(p_pending_reminder_minutes, ARRAY[5, 15]),
        log_grace_minutes = p_log_grace_minutes,
        auto_submit_valid_drafts = COALESCE(p_auto_submit_valid_drafts, true),
        approval_enabled = COALESCE(p_approval_enabled, false),
        manual_logs_enabled = COALESCE(p_manual_logs_enabled, false),
        breaks_enabled = COALESCE(p_breaks_enabled, true),
        reference_shift_start = NULLIF(btrim(COALESCE(p_reference_shift_start, '')), ''),
        reference_shift_end = NULLIF(btrim(COALESCE(p_reference_shift_end, '')), ''),
        review_reminder_business_days = p_review_reminder_business_days,
        review_escalation_business_days = p_review_escalation_business_days,
        is_active = COALESCE(p_is_active, true),
        version = v_existing.version + 1,
        updated_by = v_actor_id,
        updated_at = public._server_now()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id,
      v_actor_id,
      'policy.updated',
      'working_policies',
      v_saved.id,
      'UPSERT_WORKING_POLICY',
      NULL,
      to_jsonb(v_existing),
      to_jsonb(v_saved),
      'Working policy updated (applies to future sessions; active sessions retain snapshot).'
    );
  ELSE
    IF p_scope_type = 'org' AND COALESCE(p_is_default, false) THEN
      IF EXISTS (
        SELECT 1 FROM public.working_policies
        WHERE tenant_id = v_tenant_id
          AND scope_type = 'org'
          AND is_default = true
          AND is_active = true
      ) THEN
        PERFORM public._raise_domain_error(
          'CONFIGURATION_ERROR',
          'An active organisation default policy already exists. Edit the existing default policy or create a group/employee policy instead.'
        );
      END IF;
    END IF;

    INSERT INTO public.working_policies (
      tenant_id,
      name,
      scope_type,
      is_default,
      iana_timezone,
      planned_duration_seconds,
      max_continuous_seconds,
      allow_declared_end,
      extension_increments_minutes,
      reminder_before_end_minutes,
      pending_reminder_minutes,
      log_grace_minutes,
      auto_submit_valid_drafts,
      approval_enabled,
      manual_logs_enabled,
      breaks_enabled,
      reference_shift_start,
      reference_shift_end,
      review_reminder_business_days,
      review_escalation_business_days,
      is_active,
      created_by,
      updated_by
    )
    VALUES (
      v_tenant_id,
      v_clean_name,
      p_scope_type,
      (p_scope_type = 'org' AND COALESCE(p_is_default, false)),
      v_clean_tz,
      p_planned_duration_seconds,
      p_max_continuous_seconds,
      COALESCE(p_allow_declared_end, true),
      COALESCE(p_extension_increments_minutes, ARRAY[30, 60]),
      COALESCE(p_reminder_before_end_minutes, ARRAY[30, 10, 5]),
      COALESCE(p_pending_reminder_minutes, ARRAY[5, 15]),
      p_log_grace_minutes,
      COALESCE(p_auto_submit_valid_drafts, true),
      COALESCE(p_approval_enabled, false),
      COALESCE(p_manual_logs_enabled, false),
      COALESCE(p_breaks_enabled, true),
      NULLIF(btrim(COALESCE(p_reference_shift_start, '')), ''),
      NULLIF(btrim(COALESCE(p_reference_shift_end, '')), ''),
      p_review_reminder_business_days,
      p_review_escalation_business_days,
      COALESCE(p_is_active, true),
      v_actor_id,
      v_actor_id
    )
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id,
      v_actor_id,
      'policy.created',
      'working_policies',
      v_saved.id,
      'UPSERT_WORKING_POLICY',
      NULL,
      NULL,
      to_jsonb(v_saved),
      'Working policy created.'
    );
  END IF;

  RETURN v_saved;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_working_policy(UUID, TEXT, TEXT, BOOLEAN, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER[], INTEGER[], INTEGER[], INTEGER, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_working_policy(UUID, TEXT, TEXT, BOOLEAN, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER[], INTEGER[], INTEGER[], INTEGER, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Admin RPC: Assign or Unassign Policy (Department Group or Employee Override)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_working_policy(
  p_policy_id UUID,
  p_target_type TEXT,
  p_target_department TEXT DEFAULT NULL,
  p_target_user_id UUID DEFAULT NULL,
  p_remove BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor_role TEXT;
  v_policy public.working_policies;
  v_assignment_id UUID;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator access required.');
  END IF;

  SELECT role INTO v_actor_role
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF COALESCE(v_actor_role, '') <> 'admin' THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Only workspace administrators can assign working policies.');
  END IF;

  IF p_target_type NOT IN ('group', 'employee') THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Assignment target type must be group or employee.');
  END IF;

  IF COALESCE(p_remove, false) THEN
    IF p_target_type = 'employee' THEN
      DELETE FROM public.working_policy_assignments
      WHERE tenant_id = v_tenant_id
        AND target_type = 'employee'
        AND target_user_id = p_target_user_id;
    ELSE
      DELETE FROM public.working_policy_assignments
      WHERE tenant_id = v_tenant_id
        AND target_type = 'group'
        AND policy_id = p_policy_id
        AND lower(btrim(target_department)) = lower(btrim(COALESCE(p_target_department, '')));
    END IF;

    PERFORM public._record_audit_event(
      v_tenant_id,
      v_actor_id,
      'policy.unassigned',
      'working_policy_assignments',
      COALESCE(p_target_user_id, p_policy_id),
      'ASSIGN_WORKING_POLICY',
      NULL,
      jsonb_build_object('policy_id', p_policy_id, 'target_type', p_target_type, 'target_department', p_target_department, 'target_user_id', p_target_user_id),
      NULL,
      'Policy assignment removed.'
    );

    RETURN jsonb_build_object('removed', true);
  END IF;

  SELECT * INTO v_policy
  FROM public.working_policies
  WHERE id = p_policy_id
    AND tenant_id = v_tenant_id
    AND is_active = true;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Active working policy not found.');
  END IF;

  IF p_target_type = 'employee' THEN
    IF p_target_user_id IS NULL THEN
      PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Target employee is required.');
    END IF;

    -- Replace any existing employee override atomically
    DELETE FROM public.working_policy_assignments
    WHERE tenant_id = v_tenant_id
      AND target_type = 'employee'
      AND target_user_id = p_target_user_id;

    INSERT INTO public.working_policy_assignments (
      tenant_id, policy_id, target_type, target_user_id, created_by
    )
    VALUES (v_tenant_id, v_policy.id, 'employee', p_target_user_id, v_actor_id)
    RETURNING id INTO v_assignment_id;
  ELSE
    IF NULLIF(btrim(COALESCE(p_target_department, '')), '') IS NULL THEN
      PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Target department is required.');
    END IF;

    INSERT INTO public.working_policy_assignments (
      tenant_id, policy_id, target_type, target_department, created_by
    )
    VALUES (v_tenant_id, v_policy.id, 'group', btrim(p_target_department), v_actor_id)
    ON CONFLICT (tenant_id, policy_id, lower(btrim(target_department)))
    WHERE target_type = 'group' AND target_department IS NOT NULL
    DO NOTHING
    RETURNING id INTO v_assignment_id;
  END IF;

  PERFORM public._record_audit_event(
    v_tenant_id,
    v_actor_id,
    'policy.assigned',
    'working_policy_assignments',
    COALESCE(p_target_user_id, v_policy.id),
    'ASSIGN_WORKING_POLICY',
    NULL,
    NULL,
    jsonb_build_object(
      'assignment_id', v_assignment_id,
      'policy_id', v_policy.id,
      'policy_name', v_policy.name,
      'target_type', p_target_type,
      'target_department', p_target_department,
      'target_user_id', p_target_user_id
    ),
    'Working policy assigned.'
  );

  RETURN jsonb_build_object('assigned', true, 'assignment_id', v_assignment_id);
END;
$$;

REVOKE ALL ON FUNCTION public.assign_working_policy(UUID, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_working_policy(UUID, TEXT, TEXT, UUID, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Policy Sample Effective-End Preview RPC (Sec. 10.2 A06)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_policy_effective_end(
  p_policy_id UUID,
  p_sample_clock_in TIMESTAMPTZ,
  p_declared_end_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := public.current_tenant_id();
  v_policy public.working_policies;
  v_clock_in TIMESTAMPTZ := date_trunc('second', COALESCE(p_sample_clock_in, public._server_now()));
  v_max_end TIMESTAMPTZ;
  v_expected_end TIMESTAMPTZ;
  v_tz TEXT;
BEGIN
  IF v_tenant_id IS NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_policy
  FROM public.working_policies
  WHERE id = p_policy_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Working policy not found.');
  END IF;

  v_tz := v_policy.iana_timezone;
  v_max_end := v_clock_in + make_interval(secs => v_policy.max_continuous_seconds);

  IF p_declared_end_at IS NOT NULL AND v_policy.allow_declared_end THEN
    IF p_declared_end_at <= v_clock_in THEN
      PERFORM public._raise_domain_error('EXTENSION_LIMIT', 'Declared end must be after clock-in time.');
    END IF;
    v_expected_end := LEAST(date_trunc('second', p_declared_end_at), v_max_end);
  ELSE
    v_expected_end := LEAST(v_clock_in + make_interval(secs => v_policy.planned_duration_seconds), v_max_end);
  END IF;

  RETURN jsonb_build_object(
    'policy_id', v_policy.id,
    'policy_version', v_policy.version,
    'iana_timezone', v_tz,
    'sample_clock_in_utc', v_clock_in,
    'initial_expected_end_utc', v_expected_end,
    'max_end_utc', v_max_end,
    'local_clock_in', to_char(v_clock_in AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI:SS'),
    'local_expected_end', to_char(v_expected_end AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI:SS'),
    'local_max_end', to_char(v_max_end AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI:SS'),
    'log_grace_minutes', v_policy.log_grace_minutes,
    'reference_shift_start', v_policy.reference_shift_start,
    'reference_shift_end', v_policy.reference_shift_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_policy_effective_end(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_policy_effective_end(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Admin RPC: Manage Configurable & Retirable Work Log Categories (A08, B93)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_work_log_category(
  p_action TEXT,
  p_category_id UUID DEFAULT NULL,
  p_code TEXT DEFAULT NULL,
  p_label TEXT DEFAULT NULL,
  p_sort_order INTEGER DEFAULT 0,
  p_translations JSONB DEFAULT '{}'::jsonb
)
RETURNS public.work_log_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor_role TEXT;
  v_existing public.work_log_categories;
  v_saved public.work_log_categories;
  v_clean_code TEXT := lower(regexp_replace(btrim(COALESCE(p_code, '')), '[^a-zA-Z0-9_]+', '_', 'g'));
  v_clean_label TEXT := btrim(COALESCE(p_label, ''));
  v_active_count INTEGER := 0;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator access required.');
  END IF;

  SELECT role INTO v_actor_role
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF COALESCE(v_actor_role, '') <> 'admin' THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Only workspace administrators can manage work log categories.');
  END IF;

  IF p_action = 'create' THEN
    IF char_length(v_clean_code) < 1 OR char_length(v_clean_code) > 64 THEN
      PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Category code is required (1–64 characters).');
    END IF;
    IF char_length(v_clean_label) < 1 OR char_length(v_clean_label) > 120 THEN
      PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Category label is required (1–120 characters).');
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.work_log_categories
      WHERE tenant_id = v_tenant_id
        AND lower(btrim(code)) = lower(v_clean_code)
    ) THEN
      PERFORM public._raise_domain_error('INVALID_CATEGORY', format('Category code "%s" already exists. Restore it if retired, or choose another code.', v_clean_code));
    END IF;

    INSERT INTO public.work_log_categories (
      tenant_id, code, label, translations, sort_order, is_active, created_by
    )
    VALUES (
      v_tenant_id, v_clean_code, v_clean_label, COALESCE(p_translations, '{}'::jsonb), COALESCE(p_sort_order, 0), true, v_actor_id
    )
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id, v_actor_id, 'category.created', 'work_log_categories', v_saved.id,
      'MANAGE_CATEGORY', NULL, NULL, to_jsonb(v_saved), 'Work log category created.'
    );
    RETURN v_saved;
  END IF;

  SELECT * INTO v_existing
  FROM public.work_log_categories
  WHERE id = p_category_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM public._raise_domain_error('NOT_FOUND', 'Work log category not found.');
  END IF;

  IF p_action = 'update' THEN
    IF char_length(v_clean_label) < 1 OR char_length(v_clean_label) > 120 THEN
      PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Category label is required (1–120 characters).');
    END IF;

    UPDATE public.work_log_categories
    SET label = v_clean_label,
        sort_order = COALESCE(p_sort_order, sort_order),
        translations = COALESCE(p_translations, translations),
        updated_at = public._server_now()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id, v_actor_id, 'category.updated', 'work_log_categories', v_saved.id,
      'MANAGE_CATEGORY', NULL, to_jsonb(v_existing), to_jsonb(v_saved), 'Work log category updated.'
    );
  ELSIF p_action = 'retire' THEN
    SELECT COUNT(*) INTO v_active_count
    FROM public.work_log_categories
    WHERE tenant_id = v_tenant_id AND is_active = true AND id <> v_existing.id;

    IF v_active_count = 0 THEN
      PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'At least one active work log category must remain enabled.');
    END IF;

    UPDATE public.work_log_categories
    SET is_active = false,
        retired_at = public._server_now(),
        updated_at = public._server_now()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id, v_actor_id, 'category.retired', 'work_log_categories', v_saved.id,
      'MANAGE_CATEGORY', NULL, to_jsonb(v_existing), to_jsonb(v_saved), 'Category retired (historical logs preserved).'
    );
  ELSIF p_action = 'restore' THEN
    UPDATE public.work_log_categories
    SET is_active = true,
        retired_at = NULL,
        updated_at = public._server_now()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;

    PERFORM public._record_audit_event(
      v_tenant_id, v_actor_id, 'category.restored', 'work_log_categories', v_saved.id,
      'MANAGE_CATEGORY', NULL, to_jsonb(v_existing), to_jsonb(v_saved), 'Category restored.'
    );
  ELSE
    PERFORM public._raise_domain_error('INVALID_CATEGORY', 'Unsupported category action.');
  END IF;

  RETURN v_saved;
END;
$$;

REVOKE ALL ON FUNCTION public.manage_work_log_category(TEXT, UUID, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_work_log_category(TEXT, UUID, TEXT, TEXT, INTEGER, JSONB) TO authenticated;
