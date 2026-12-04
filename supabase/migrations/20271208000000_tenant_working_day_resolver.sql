-- Migration: Shared Tenant Working-Day Resolver & Tenant-Based Hourly Leave Conversion
-- ------------------------------------------------------------------------------------
-- Rule: 1 working day = tenant's gross shift length (default_shift_end - default_shift_start,
-- break NOT deducted, overnight-aware), independent of per-employee custom shifts.
--
-- Changes:
--   1. Adds `public.get_tenant_working_day_minutes(p_tenant_id uuid)` as the single DB source
--      of truth for a tenant's working-day length in minutes (fallback 540 = 09:00-18:00).
--   2. Updates `public.review_leave_request()` to convert hourly leave hours to days using
--      `get_tenant_working_day_minutes(v_caller.tenant_id) / 60.0` instead of hardcoded `8.0`.
--
-- Note: Does NOT change daily log caps (net work hours) or alter any existing leave rows.

-- ============================================================================
-- 1. SHARED TENANT WORKING-DAY LENGTH RESOLVER (GROSS SHIFT MINUTES)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_tenant_working_day_minutes(
  p_tenant_id uuid
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start time;
  v_end time;
  v_start_mins integer;
  v_end_mins integer;
  v_span integer;
BEGIN
  IF p_tenant_id IS NULL THEN
    RETURN 540;
  END IF;

  -- Prevent authenticated callers from probing another tenant's shift length
  IF auth.uid() IS NOT NULL AND p_tenant_id IS DISTINCT FROM public.user_tenant_id() THEN
    RAISE EXCEPTION 'Access denied: cannot read shift settings for another organization.'
      USING ERRCODE = '42501';
  END IF;

  SELECT NULLIF(trim(s.value), '')::time
    INTO v_start
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id
    AND s.key = 'default_shift_start'
  LIMIT 1;

  SELECT NULLIF(trim(s.value), '')::time
    INTO v_end
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id
    AND s.key = 'default_shift_end'
  LIMIT 1;

  v_start := COALESCE(v_start, '09:00'::time);
  v_end := COALESCE(v_end, '18:00'::time);

  v_start_mins := EXTRACT(HOUR FROM v_start)::integer * 60 + EXTRACT(MINUTE FROM v_start)::integer;
  v_end_mins := EXTRACT(HOUR FROM v_end)::integer * 60 + EXTRACT(MINUTE FROM v_end)::integer;

  IF v_end_mins > v_start_mins THEN
    v_span := v_end_mins - v_start_mins;
  ELSE
    -- Overnight tenant shift (e.g., 22:00 - 06:00 -> 480 min)
    v_span := (1440 - v_start_mins) + v_end_mins;
  END IF;

  IF v_span IS NULL OR v_span <= 0 THEN
    RETURN 540;
  END IF;

  RETURN v_span;
END;
$$;

REVOKE ALL ON FUNCTION public.get_tenant_working_day_minutes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_tenant_working_day_minutes(uuid) TO authenticated, service_role;

-- ============================================================================
-- 2. UPDATE review_leave_request() TO USE TENANT WORKING-DAY HOURS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_request_id uuid,
  p_action text,
  p_admin_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_caller record;
  v_req record;
  v_employee_name text;
  v_leave_type_name text;
  v_action text;
  v_new_status text;
  v_comment text;
  v_leave_year integer;
  v_year_start date;
  v_year_end date;
  v_entitlement integer := 12;
  v_workday_minutes integer := 540;
  v_existing_days integer := 0;
  v_existing_hours numeric := 0;
  v_req_days integer := 0;
  v_req_hours numeric := 0;
  v_current_used integer := 0;
  v_projected_used integer := 0;
  v_duration_label text;
  v_other_admin record;
BEGIN
  -- 1. Require authenticated active admin or hr_manager
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.id, u.tenant_id, u.role, u.status, u.full_name
    INTO v_caller
  FROM public.users u
  WHERE u.id = v_caller_id
  LIMIT 1;

  IF NOT FOUND OR v_caller.status IS DISTINCT FROM 'active' OR v_caller.role NOT IN ('admin', 'hr_manager') THEN
    RAISE EXCEPTION 'Only active admins or HR managers can review leave requests.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Normalize and validate action
  v_action := lower(trim(COALESCE(p_action, '')));
  IF v_action IN ('approve', 'approved') THEN
    v_new_status := 'approved';
  ELSIF v_action IN ('reject', 'rejected') THEN
    v_new_status := 'rejected';
  ELSE
    RAISE EXCEPTION 'Invalid leave review action: %. Expected approve or reject.', p_action
      USING ERRCODE = 'P0001';
  END IF;

  v_comment := NULLIF(trim(COALESCE(p_admin_comment, '')), '');
  IF v_new_status = 'rejected' AND v_comment IS NULL THEN
    RAISE EXCEPTION 'Rejection reason is required.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Lock and load target request strictly scoped to caller's tenant_id
  SELECT lr.*
    INTO v_req
  FROM public.leave_requests lr
  WHERE lr.id = p_request_id
    AND lr.tenant_id = v_caller.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave request not found in your organization.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_req.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Only pending leave requests can be reviewed (current status: %).', v_req.status
      USING ERRCODE = 'P0001';
  END IF;

  -- Resolve employee & leave type names for audit/notifications
  SELECT u.full_name INTO v_employee_name
  FROM public.users u
  WHERE u.id = v_req.user_id AND u.tenant_id = v_caller.tenant_id
  LIMIT 1;

  SELECT lt.name INTO v_leave_type_name
  FROM public.leave_types lt
  WHERE lt.id = v_req.leave_type_id AND lt.tenant_id = v_caller.tenant_id
  LIMIT 1;

  IF v_leave_type_name IS NULL THEN
    IF v_req.hours IS NOT NULL THEN
      v_leave_type_name := 'Hourly Leave';
    ELSE
      v_leave_type_name := 'Leave';
    END IF;
  END IF;

  -- 4. On approve, serialize per (tenant_id, user_id) and enforce balance using tenant working-day hours
  IF v_new_status = 'approved' THEN
    PERFORM pg_advisory_xact_lock(
      hashtext('leave_review:' || v_caller.tenant_id::text || ':' || v_req.user_id::text)
    );

    -- June 1 – May 31 leave year for the request's start_date
    v_leave_year := CASE
      WHEN EXTRACT(MONTH FROM v_req.start_date) >= 6 THEN EXTRACT(YEAR FROM v_req.start_date)::integer
      ELSE EXTRACT(YEAR FROM v_req.start_date)::integer - 1
    END;
    v_year_start := make_date(v_leave_year, 6, 1);
    v_year_end := make_date(v_leave_year + 1, 5, 31);

    SELECT COALESCE(NULLIF(s.value, '')::integer, 12)
      INTO v_entitlement
    FROM public.system_settings s
    WHERE s.tenant_id = v_caller.tenant_id
      AND s.key = 'annual_leave_entitlement'
    LIMIT 1;
    IF v_entitlement IS NULL THEN
      v_entitlement := 12;
    END IF;

    v_workday_minutes := public.get_tenant_working_day_minutes(v_caller.tenant_id);

    SELECT
      COALESCE(SUM(COALESCE(lr.days_count, 0)), 0)::integer,
      COALESCE(SUM(COALESCE(lr.hours, 0)), 0)
      INTO v_existing_days, v_existing_hours
    FROM public.leave_requests lr
    WHERE lr.tenant_id = v_caller.tenant_id
      AND lr.user_id = v_req.user_id
      AND lr.status = 'approved'
      AND lr.id <> v_req.id
      AND lr.start_date >= v_year_start
      AND lr.start_date <= v_year_end;

    v_req_days := COALESCE(v_req.days_count, 0);
    v_req_hours := COALESCE(v_req.hours, 0);

    -- Convert hourly leave to days using exact integer minutes (1 day = tenant gross shift minutes)
    v_current_used := v_existing_days + FLOOR(ROUND(v_existing_hours * 60.0) / v_workday_minutes)::integer;
    v_projected_used := (v_existing_days + v_req_days) + FLOOR(ROUND((v_existing_hours + v_req_hours) * 60.0) / v_workday_minutes)::integer;

    IF v_current_used >= v_entitlement THEN
      RAISE EXCEPTION 'Cannot approve — employee has 0 leave days remaining (% of % days used in this leave year).',
        v_current_used, v_entitlement
        USING ERRCODE = 'P0001';
    END IF;

    IF v_projected_used > v_entitlement THEN
      RAISE EXCEPTION 'Cannot approve — employee would exceed annual entitlement (% used -> % projected > % allowed).',
        v_current_used, v_projected_used, v_entitlement
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 5. Update leave_requests strictly scoped to caller's tenant_id
  UPDATE public.leave_requests
  SET status = v_new_status,
      admin_comment = v_comment,
      reviewed_by = v_caller_id,
      reviewed_at = now()
  WHERE id = v_req.id
    AND tenant_id = v_caller.tenant_id;

  -- Format duration for notification copy
  IF v_req.hours IS NOT NULL THEN
    v_duration_label := trim(to_char(v_req.hours, 'FM999990.##')) || 'h';
  ELSE
    v_duration_label := COALESCE(v_req.days_count, 0)::text || ' day' || CASE WHEN COALESCE(v_req.days_count, 0) = 1 THEN '' ELSE 's' END;
  END IF;

  -- 6. Audit log (scoped to caller's tenant_id)
  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (
    v_caller.tenant_id,
    v_caller_id,
    'leave.' || v_new_status,
    'leave_requests',
    v_req.id,
    jsonb_build_object(
      'employee', COALESCE(v_employee_name, v_req.user_id::text),
      'days', COALESCE(v_req.days_count, 0),
      'hours', v_req.hours,
      'leave_type', v_leave_type_name,
      'admin_comment', v_comment
    )
  );

  -- 7. In-app notification to employee (scoped to caller's tenant_id)
  INSERT INTO public.notifications (tenant_id, user_id, type, channel, status, read, metadata)
  VALUES (
    v_caller.tenant_id,
    v_req.user_id,
    'leave.' || v_new_status,
    'in_app',
    'sent',
    false,
    jsonb_build_object(
      'title', 'Leave Request ' || CASE WHEN v_new_status = 'approved' THEN 'Approved' ELSE 'Rejected' END,
      'message', 'Your ' || v_leave_type_name || ' request (' || v_duration_label || ') was ' || v_new_status ||
                 CASE WHEN v_comment IS NOT NULL THEN ': ' || v_comment ELSE '' END,
      'leave_type', v_leave_type_name,
      'days', COALESCE(v_req.days_count, 0),
      'hours', v_req.hours
    )
  );

  -- 8. In-app notification to other active admins in the same tenant
  FOR v_other_admin IN
    SELECT u.id
    FROM public.users u
    WHERE u.tenant_id = v_caller.tenant_id
      AND u.role = 'admin'
      AND u.status = 'active'
      AND u.id <> v_caller_id
      AND u.id <> v_req.user_id
  LOOP
    INSERT INTO public.notifications (tenant_id, user_id, type, channel, status, read, metadata)
    VALUES (
      v_caller.tenant_id,
      v_other_admin.id,
      'leave.' || v_new_status,
      'in_app',
      'sent',
      false,
      jsonb_build_object(
        'title', 'Leave Request ' || CASE WHEN v_new_status = 'approved' THEN 'Approved' ELSE 'Rejected' END,
        'message', COALESCE(v_caller.full_name, 'HR/Admin') || ' ' || v_new_status || ' ' ||
                   COALESCE(v_employee_name, 'an employee') || '''s ' || v_leave_type_name ||
                   ' request (' || v_duration_label || ')',
        'leave_type', v_leave_type_name,
        'days', COALESCE(v_req.days_count, 0),
        'hours', v_req.hours
      )
    );
  END LOOP;

  -- 9. Balance exhausted notification when approval brings remaining days to 0
  IF v_new_status = 'approved' AND v_projected_used >= v_entitlement THEN
    INSERT INTO public.notifications (tenant_id, user_id, type, channel, status, read, metadata)
    VALUES (
      v_caller.tenant_id,
      v_req.user_id,
      'leave.balance_exhausted',
      'in_app',
      'sent',
      false,
      jsonb_build_object(
        'title', 'Leave Balance Exhausted',
        'message', 'You have used all of your annual leave days for this leave year. Please contact your admin.'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_req.id,
    'status', v_new_status,
    'user_id', v_req.user_id,
    'used_days_after', CASE WHEN v_new_status = 'approved' THEN v_projected_used ELSE NULL END,
    'entitlement', CASE WHEN v_new_status = 'approved' THEN v_entitlement ELSE NULL END,
    'balance_exhausted', (v_new_status = 'approved' AND v_projected_used >= v_entitlement)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;
