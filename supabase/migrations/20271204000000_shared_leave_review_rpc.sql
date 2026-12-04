-- Migration: Shared Leave Review & Delete RPCs (Atomic Balance Check Including Hourly Leave, Tenant & Role Scoped)
-- -----------------------------------------------------------------------------------------------------------------
-- Fixes:
--   1. One shared DB function `public.review_leave_request(p_request_id, p_action, p_admin_comment)` used by
--      both LeaveAdmin and Dashboard quick actions.
--   2. Approval balance check counts BOTH full-day `days_count` AND hourly `hours` (preserving 8 hours = 1 day),
--      blocks approval when balance is already 0 or would exceed `annual_leave_entitlement`, and serializes
--      concurrent approvals per (tenant_id, user_id).
--   3. Rejection requires a non-empty `p_admin_comment`.
--   4. Writes `leave_requests`, `audit_logs`, and in-app `notifications` atomically with strict `tenant_id`
--      and role (`admin` / `hr_manager`) enforcement.
--   5. Stops writing to legacy `public.leave_balances` (unused by active UI; avoids drift with cancel/delete).
--   6. Adds `public.delete_leave_request(p_request_id)` with strict `tenant_id`, role/ownership checks, and
--      audit logging for cancel/delete flows.
--
-- Note: Does NOT alter or repair any existing `leave_requests` or `leave_balances` rows.

-- ============================================================================
-- 1. SHARED LEAVE REVIEW RPC (APPROVE / REJECT)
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

  -- 4. On approve, serialize per (tenant_id, user_id) and enforce balance including hourly leave (8h = 1 day)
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

    -- Preserve existing 8 hours = 1 day conversion
    v_current_used := v_existing_days + FLOOR(v_existing_hours / 8.0)::integer;
    v_projected_used := (v_existing_days + v_req_days) + FLOOR((v_existing_hours + v_req_hours) / 8.0)::integer;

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

REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;

-- ============================================================================
-- 2. SHARED LEAVE CANCEL / DELETE RPC (STRICT TENANT + ROLE / OWNERSHIP CHECKS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_leave_request(
  p_request_id uuid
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
  v_is_privileged boolean := false;
  v_audit_action text;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.id, u.tenant_id, u.role, u.status
    INTO v_caller
  FROM public.users u
  WHERE u.id = v_caller_id
  LIMIT 1;

  IF NOT FOUND OR v_caller.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Active user account required.'
      USING ERRCODE = '42501';
  END IF;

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

  v_is_privileged := v_caller.role IN ('admin', 'hr_manager');

  IF NOT v_is_privileged AND NOT (v_req.user_id = v_caller_id AND v_req.status IN ('pending', 'cancelled')) THEN
    RAISE EXCEPTION 'You do not have permission to delete this leave request.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.leave_requests
  WHERE id = v_req.id
    AND tenant_id = v_caller.tenant_id;

  v_audit_action := CASE
    WHEN NOT v_is_privileged THEN 'leave.cancelled'
    ELSE 'leave.deleted'
  END;

  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (
    v_caller.tenant_id,
    v_caller_id,
    v_audit_action,
    'leave_requests',
    v_req.id,
    jsonb_build_object(
      'user_id', v_req.user_id,
      'previous_status', v_req.status,
      'start_date', v_req.start_date,
      'end_date', v_req.end_date,
      'days_count', v_req.days_count,
      'hours', v_req.hours
    )
  );

  RETURN jsonb_build_object(
    'deleted', true,
    'id', v_req.id,
    'action', v_audit_action
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_leave_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_leave_request(uuid) TO authenticated;
