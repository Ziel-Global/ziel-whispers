-- Migration: Daily capacity limits (max employees on leave / on remote per day)
-- ---------------------------------------------------------------------------
-- Settings (no schema change, stored in public.system_settings per tenant):
--   leave_capacity_enabled  'true' | 'false'   leave_capacity_max  integer >= 1
--   remote_capacity_enabled 'true' | 'false'   remote_capacity_max integer >= 1
-- Missing keys = OFF, so the system works exactly as before until an admin turns a limit on.
--
-- Rules:
--   * Only APPROVED requests fill a date. Rejected / cancelled / deleted requests free the slot.
--   * Hourly leave counts as 1 person for that date.
--   * A person only counts on their own working days (public.is_user_working_day).
--   * Company-wide per tenant.
--   * Blocked: new applications (INSERT as pending) and approvals (status -> approved)
--     when any working day in the range is full. Whole request is blocked.
--   * Rows written directly as approved (admin "Mark as On Leave") override the limit.
--
-- Rollback: supabase/rollback/daily_capacity_limits_rollback.sql

-- 1. Core: dates in [p_from, p_to] that are full for p_user_id (their own requests not counted)
CREATE OR REPLACE FUNCTION public._capacity_full_dates(
  p_tenant_id uuid, p_kind text, p_from date, p_to date, p_user_id uuid
)
RETURNS SETOF date
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled boolean;
  v_max integer;
BEGIN
  IF p_kind NOT IN ('leave', 'remote') THEN
    RAISE EXCEPTION 'Invalid capacity kind: %. Expected leave or remote.', p_kind;
  END IF;
  IF p_tenant_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RETURN;
  END IF;

  SELECT s.value = 'true' INTO v_enabled
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id AND s.key = p_kind || '_capacity_enabled';
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN;
  END IF;

  SELECT CASE WHEN s.value ~ '^\d+$' THEN s.value::integer END INTO v_max
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id AND s.key = p_kind || '_capacity_max';
  v_max := GREATEST(COALESCE(v_max, 1), 1);

  RETURN QUERY
  WITH approved AS (
    SELECT lr.user_id, lr.start_date, lr.end_date
    FROM public.leave_requests lr
    WHERE p_kind = 'leave' AND lr.status = 'approved'
      AND lr.start_date <= p_to AND lr.end_date >= p_from
    UNION ALL
    SELECT rw.user_id, rw.start_date, rw.end_date
    FROM public.remote_work_requests rw
    WHERE p_kind = 'remote' AND rw.status = 'approved'
      AND rw.start_date <= p_to AND rw.end_date >= p_from
  )
  SELECT g.d::date
  FROM generate_series(p_from, p_to, interval '1 day') AS g(d)
  WHERE (p_user_id IS NULL OR public.is_user_working_day(p_tenant_id, p_user_id, g.d::date))
    AND (
      SELECT count(DISTINCT a.user_id)
      FROM approved a
      JOIN public.users u ON u.id = a.user_id AND u.tenant_id = p_tenant_id
      WHERE g.d::date BETWEEN a.start_date AND a.end_date
        AND a.user_id IS DISTINCT FROM p_user_id
        AND public.is_user_working_day(p_tenant_id, a.user_id, g.d::date)
    ) >= v_max;
END;
$$;

REVOKE ALL ON FUNCTION public._capacity_full_dates(uuid, text, date, date, uuid) FROM PUBLIC, anon, authenticated;

-- 2. RPC used by the frontend date pickers / submit checks / admin-grant warning
CREATE OR REPLACE FUNCTION public.get_capacity_full_dates(
  p_kind text, p_from date, p_to date, p_user_id uuid DEFAULT NULL
)
RETURNS SETOF date
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid := public.current_tenant_id();
  v_user uuid := COALESCE(p_user_id, auth.uid());
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RETURN;
  END IF;
  IF p_to - p_from > 400 THEN
    RAISE EXCEPTION 'Date range too large (max 400 days).';
  END IF;
  -- Target user must belong to the caller's organization
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_user AND u.tenant_id = v_tenant) THEN
    RETURN;
  END IF;

  RETURN QUERY SELECT * FROM public._capacity_full_dates(v_tenant, p_kind, p_from, p_to, v_user);
END;
$$;

REVOKE ALL ON FUNCTION public.get_capacity_full_dates(text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_capacity_full_dates(text, date, date, uuid) TO authenticated;

-- 3. Enforcement trigger (covers every path: employee apply, review_leave_request, WFH approve)
CREATE OR REPLACE FUNCTION public.trg_fn_enforce_daily_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kind text := CASE TG_TABLE_NAME WHEN 'leave_requests' THEN 'leave' ELSE 'remote' END;
  v_tenant uuid;
  v_full text;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status IS DISTINCT FROM 'pending' THEN
    RETURN NEW; -- inserted straight as approved = admin grant (override)
  END IF;
  IF TG_OP = 'UPDATE' AND NOT (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved') THEN
    RETURN NEW; -- only check the moment a request becomes approved
  END IF;

  SELECT u.tenant_id INTO v_tenant FROM public.users u WHERE u.id = NEW.user_id;
  IF v_tenant IS NULL THEN
    RETURN NEW;
  END IF;

  -- Serialize per tenant + kind so two approvals cannot both take the last slot
  PERFORM pg_advisory_xact_lock(hashtext('daily_capacity:' || v_tenant::text || ':' || v_kind));

  SELECT string_agg(to_char(d, 'DD Mon YYYY'), ', ' ORDER BY d) INTO v_full
  FROM public._capacity_full_dates(v_tenant, v_kind, NEW.start_date, NEW.end_date, NEW.user_id) AS d;

  IF v_full IS NOT NULL THEN
    RAISE EXCEPTION 'The daily % limit is reached on %. Please pick other dates.',
      CASE v_kind WHEN 'leave' THEN 'leave' ELSE 'remote' END, v_full
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_daily_capacity ON public.leave_requests;
CREATE TRIGGER trg_zz_daily_capacity
  BEFORE INSERT OR UPDATE OF status ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_daily_capacity();

DROP TRIGGER IF EXISTS trg_zz_daily_capacity ON public.remote_work_requests;
CREATE TRIGGER trg_zz_daily_capacity
  BEFORE INSERT OR UPDATE OF status ON public.remote_work_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_daily_capacity();
