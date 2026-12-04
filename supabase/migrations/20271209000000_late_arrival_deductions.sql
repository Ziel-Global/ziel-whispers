-- Migration: Late-Arrival Leave Deductions (tenant switch, off by default)
-- ---------------------------------------------------------------------------
-- Rules:
--   * Counted lateness = attendance.minutes_late on the day's first session (already
--     computed by trg_calculate_late_clockin: from shift start, grace included, holidays = 0).
--   * Only dates inside an enabled period count (nothing retroactive), minus waived rows.
--   * 1 day = get_tenant_working_day_minutes(tenant) (gross default shift, no break).
--   * Each time counted minutes reach a day -> one row in late_deductions (day length frozen
--     on the row). Leftover minutes carry forward. Leave year = June 1 - May 31.
--   * Balance 0 -> no negative: the row is flagged is_uncovered (stays uncovered forever).
--   * Recount is idempotent: totals are recomputed every time, never incremented blindly.
--   * Waivers / corrections / hourly-leave approvals that lower the total auto-restore days.
--   * Manual reversal (admin/HR, reason) keeps its minutes "used" so it is not re-deducted.
--
-- Safety:
--   * Additive only: no existing table, column, row or function body is changed.
--   * Until an admin switches the feature on, every new trigger returns immediately.
--   * The attendance trigger swallows its own errors: clock-in / logs can never be blocked.
--   * Rollback: supabase/rollback/late_arrival_deductions_rollback.sql

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- On/off history. An open row (disabled_on IS NULL) = feature is ON for the tenant.
CREATE TABLE IF NOT EXISTS public.late_deduction_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  enabled_on date NOT NULL,
  enabled_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  disabled_on date,
  disabled_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (disabled_on IS NULL OR disabled_on >= enabled_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_late_deduction_open_period
  ON public.late_deduction_periods (tenant_id) WHERE disabled_on IS NULL;

CREATE TABLE IF NOT EXISTS public.late_waivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  attendance_id uuid NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  minutes_waived integer NOT NULL,
  reason text NOT NULL CHECK (reason IN ('rain', 'traffic', 'other')),
  note text,
  waived_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  waived_at timestamptz NOT NULL DEFAULT now(),
  unwaived_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  unwaived_at timestamptz,
  unwaive_reason text
);
-- Only one active waiver per attendance row; unwaived rows stay as history.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_late_waiver_active
  ON public.late_waivers (attendance_id) WHERE unwaived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_late_waivers_user ON public.late_waivers (tenant_id, user_id, attendance_date);

CREATE TABLE IF NOT EXISTS public.late_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  leave_year integer NOT NULL,               -- 2026 = 2026-06-01 .. 2027-05-31
  day_length_minutes integer NOT NULL CHECK (day_length_minutes > 0),
  is_uncovered boolean NOT NULL DEFAULT false, -- balance was 0: flagged for HR, not deducted
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
  reversal_kind text CHECK (reversal_kind IN ('auto', 'manual')),
  reversal_reason text,
  reversed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  deducted_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'active') = (reversal_kind IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_late_deductions_user ON public.late_deductions (tenant_id, user_id, leave_year);

-- RLS: reads only, scoped to own tenant; writes happen only via SECURITY DEFINER functions.
ALTER TABLE public.late_deduction_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.late_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.late_deductions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS late_deduction_periods_select ON public.late_deduction_periods;
CREATE POLICY late_deduction_periods_select ON public.late_deduction_periods
  FOR SELECT TO authenticated
  USING (tenant_id = public.user_tenant_id());

DROP POLICY IF EXISTS late_waivers_select ON public.late_waivers;
CREATE POLICY late_waivers_select ON public.late_waivers
  FOR SELECT TO authenticated
  USING (
    tenant_id = public.user_tenant_id()
    AND (
      user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.users u
                 WHERE u.id = auth.uid() AND u.role IN ('admin', 'hr_manager') AND u.status = 'active')
    )
  );

DROP POLICY IF EXISTS late_deductions_select ON public.late_deductions;
CREATE POLICY late_deductions_select ON public.late_deductions
  FOR SELECT TO authenticated
  USING (
    tenant_id = public.user_tenant_id()
    AND (
      user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.users u
                 WHERE u.id = auth.uid() AND u.role IN ('admin', 'hr_manager') AND u.status = 'active')
    )
  );

REVOKE ALL ON public.late_deduction_periods, public.late_waivers, public.late_deductions FROM anon;
GRANT SELECT ON public.late_deduction_periods, public.late_waivers, public.late_deductions TO authenticated;

-- ============================================================================
-- 2. INTERNAL HELPERS (not callable by clients)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._late_pkt_today()
RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'Asia/Karachi')::date;
$$;

CREATE OR REPLACE FUNCTION public._late_leave_year_of(p_date date)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN EXTRACT(MONTH FROM p_date) >= 6
              THEN EXTRACT(YEAR FROM p_date)::integer
              ELSE EXTRACT(YEAR FROM p_date)::integer - 1 END;
$$;

-- Lateness minutes that count toward deductions (in an enabled period, not waived).
CREATE OR REPLACE FUNCTION public._late_counted_minutes(p_tenant_id uuid, p_user_id uuid, p_year integer)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(SUM(a.minutes_late), 0)::integer
  FROM public.attendance a
  WHERE a.tenant_id = p_tenant_id
    AND a.user_id = p_user_id
    AND a.is_late
    AND a.minutes_late > 0
    AND a.date BETWEEN make_date(p_year, 6, 1) AND make_date(p_year + 1, 5, 31)
    AND EXISTS (SELECT 1 FROM public.late_deduction_periods p
                WHERE p.tenant_id = p_tenant_id
                  AND a.date >= p.enabled_on
                  AND (p.disabled_on IS NULL OR a.date < p.disabled_on))
    AND NOT EXISTS (SELECT 1 FROM public.late_waivers w
                    WHERE w.attendance_id = a.id AND w.unwaived_at IS NULL);
$$;

-- THE shared leave balance (days remaining). Same formula as review_leave_request
-- (approved days + floor(hourly minutes / tenant day)) minus covered active late deductions.
-- p_exclude_request lets the approval guard leave out the request being approved.
CREATE OR REPLACE FUNCTION public._late_leave_balance(
  p_tenant_id uuid, p_user_id uuid, p_year integer, p_exclude_request uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_entitlement numeric := 12;
  v_day_minutes integer;
  v_days numeric := 0;
  v_hours numeric := 0;
  v_used numeric := 0;
  v_late integer := 0;
BEGIN
  SELECT COALESCE(NULLIF(trim(s.value), '')::numeric, 12) INTO v_entitlement
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id AND s.key = 'annual_leave_entitlement'
  LIMIT 1;
  v_entitlement := COALESCE(v_entitlement, 12);

  v_day_minutes := public.get_tenant_working_day_minutes(p_tenant_id);

  SELECT COALESCE(SUM(COALESCE(lr.days_count, 0)), 0), COALESCE(SUM(COALESCE(lr.hours, 0)), 0)
    INTO v_days, v_hours
  FROM public.leave_requests lr
  WHERE lr.tenant_id = p_tenant_id
    AND lr.user_id = p_user_id
    AND lr.status = 'approved'
    AND (p_exclude_request IS NULL OR lr.id <> p_exclude_request)
    AND lr.start_date BETWEEN make_date(p_year, 6, 1) AND make_date(p_year + 1, 5, 31);

  v_used := v_days + FLOOR(ROUND(v_hours * 60.0) / v_day_minutes);

  SELECT COUNT(*) INTO v_late
  FROM public.late_deductions d
  WHERE d.tenant_id = p_tenant_id AND d.user_id = p_user_id AND d.leave_year = p_year
    AND d.status = 'active' AND NOT d.is_uncovered;

  RETURN jsonb_build_object(
    'leave_year', p_year,
    'entitlement', v_entitlement,
    'used_leave_days', v_used,
    'late_deduction_days', v_late,
    'remaining', GREATEST(0, v_entitlement - v_used - v_late),
    'workday_minutes', v_day_minutes
  );
END;
$$;

CREATE OR REPLACE FUNCTION public._late_notify(
  p_tenant_id uuid, p_user_id uuid, p_type text, p_title text, p_message text
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.notifications (tenant_id, user_id, type, channel, status, read, metadata)
  VALUES (p_tenant_id, p_user_id, p_type, 'in_app', 'sent', false,
          jsonb_build_object('title', p_title, 'message', p_message));
$$;

-- Notify every active admin + HR of the tenant (except p_exclude, e.g. the actor).
CREATE OR REPLACE FUNCTION public._late_notify_admins(
  p_tenant_id uuid, p_exclude uuid, p_type text, p_title text, p_message text
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.notifications (tenant_id, user_id, type, channel, status, read, metadata)
  SELECT p_tenant_id, u.id, p_type, 'in_app', 'sent', false,
         jsonb_build_object('title', p_title, 'message', p_message)
  FROM public.users u
  WHERE u.tenant_id = p_tenant_id
    AND u.role IN ('admin', 'hr_manager')
    AND u.status = 'active'
    AND u.id IS DISTINCT FROM p_exclude;
$$;

-- Idempotent recount for one employee + leave year.
CREATE OR REPLACE FUNCTION public._late_recount(p_tenant_id uuid, p_user_id uuid, p_year integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_counted integer;
  v_consumed integer;
  v_day_minutes integer;
  v_remaining numeric;
  v_row record;
  v_name text;
  v_guard integer := 0;
  v_uncovered boolean;
BEGIN
  -- Serialize recounts for the same employee/year.
  PERFORM pg_advisory_xact_lock(hashtext('late_recount:' || p_tenant_id || ':' || p_user_id || ':' || p_year));

  v_counted := public._late_counted_minutes(p_tenant_id, p_user_id, p_year);
  v_day_minutes := public.get_tenant_working_day_minutes(p_tenant_id);
  SELECT full_name INTO v_name FROM public.users WHERE id = p_user_id;

  -- Minutes already "used": active rows + manual reversals (forgiven, must not re-deduct).
  SELECT COALESCE(SUM(day_length_minutes), 0)::integer INTO v_consumed
  FROM public.late_deductions
  WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND leave_year = p_year
    AND (status = 'active' OR reversal_kind = 'manual');

  -- Restore: total dropped below what was deducted -> reverse newest active rows.
  WHILE v_consumed > v_counted AND v_guard < 500 LOOP
    v_guard := v_guard + 1;
    SELECT * INTO v_row FROM public.late_deductions
    WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND leave_year = p_year AND status = 'active'
    ORDER BY deducted_at DESC, id DESC
    LIMIT 1;
    EXIT WHEN NOT FOUND;

    UPDATE public.late_deductions
    SET status = 'reversed', reversal_kind = 'auto', reversed_at = now(), reversed_by = NULL,
        reversal_reason = 'Late minutes dropped below the deducted total (waiver, correction or leave)'
    WHERE id = v_row.id;
    v_consumed := v_consumed - v_row.day_length_minutes;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (p_tenant_id, auth.uid(), 'late_deduction.auto_restored', 'late_deductions', v_row.id::text,
            jsonb_build_object('employee', v_name, 'user_id', p_user_id, 'leave_year', p_year,
                               'was_uncovered', v_row.is_uncovered));
    IF NOT v_row.is_uncovered THEN
      PERFORM public._late_notify(p_tenant_id, p_user_id, 'late_deduction.restored',
        'Leave Day Restored', 'A leave day deducted for late arrivals has been restored to your balance.');
    END IF;
  END LOOP;

  -- Deduct: every full day of uncovered minutes -> one row.
  WHILE v_counted - v_consumed >= v_day_minutes AND v_guard < 500 LOOP
    v_guard := v_guard + 1;
    v_remaining := (public._late_leave_balance(p_tenant_id, p_user_id, p_year) ->> 'remaining')::numeric;
    v_uncovered := v_remaining < 1;  -- never go negative (also covers 0.5 left)

    INSERT INTO public.late_deductions (tenant_id, user_id, leave_year, day_length_minutes, is_uncovered)
    VALUES (p_tenant_id, p_user_id, p_year, v_day_minutes, v_uncovered)
    RETURNING * INTO v_row;
    v_consumed := v_consumed + v_day_minutes;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (p_tenant_id, auth.uid(),
            CASE WHEN v_uncovered THEN 'late_deduction.uncovered' ELSE 'late_deduction.deducted' END,
            'late_deductions', v_row.id::text,
            jsonb_build_object('employee', v_name, 'user_id', p_user_id, 'leave_year', p_year,
                               'day_length_minutes', v_day_minutes));

    IF v_uncovered THEN
      PERFORM public._late_notify_admins(p_tenant_id, NULL, 'late_deduction.uncovered',
        'Late Deduction Not Covered',
        COALESCE(v_name, 'An employee') || ' reached a full day of late minutes but has no leave left. Marked as uncovered.');
    ELSE
      PERFORM public._late_notify(p_tenant_id, p_user_id, 'late_deduction.deducted',
        'Leave Day Deducted for Lateness',
        'Your late arrivals reached ' || v_day_minutes || ' minutes, so 1 leave day was deducted.');
      PERFORM public._late_notify_admins(p_tenant_id, p_user_id, 'late_deduction.deducted',
        'Leave Day Deducted for Lateness',
        '1 leave day was deducted from ' || COALESCE(v_name, 'an employee') || ' for late arrivals.');
    END IF;
  END LOOP;
END;
$$;

-- Caller row; raises if not an active user.
CREATE OR REPLACE FUNCTION public._late_caller()
RETURNS public.users
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_caller public.users;
BEGIN
  SELECT * INTO v_caller FROM public.users WHERE id = auth.uid();
  IF NOT FOUND OR v_caller.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  RETURN v_caller;
END;
$$;

-- Admin/HR acting on another employee of the same tenant.
-- HR can't act on themselves; HR targets need an admin; admins may act on themselves.
CREATE OR REPLACE FUNCTION public._late_assert_can_act(p_caller public.users, p_target_user uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_target_role text;
BEGIN
  IF p_caller.role NOT IN ('admin', 'hr_manager') THEN
    RAISE EXCEPTION 'Only admins or HR can do this.' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO v_target_role FROM public.users
  WHERE id = p_target_user AND tenant_id = p_caller.tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found in your organization.' USING ERRCODE = 'P0001';
  END IF;
  -- Admins may act on their own lateness; HR may not.
  IF p_target_user = p_caller.id AND p_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'You cannot do this for your own lateness.' USING ERRCODE = '42501';
  END IF;
  IF v_target_role = 'hr_manager' AND p_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can do this for an HR manager.' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._late_pkt_today() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_leave_year_of(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_counted_minutes(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_leave_balance(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_notify(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_notify_admins(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_recount(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_caller() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._late_assert_can_act(public.users, uuid) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. TRIGGERS
-- ============================================================================

-- Attendance changed -> recount affected employee/year. Never blocks the write.
CREATE OR REPLACE FUNCTION public.trg_fn_late_deduction_recount()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE')
       AND EXISTS (SELECT 1 FROM public.late_deduction_periods WHERE tenant_id = OLD.tenant_id) THEN
      PERFORM public._late_recount(OLD.tenant_id, OLD.user_id, public._late_leave_year_of(OLD.date));
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE')
       AND EXISTS (SELECT 1 FROM public.late_deduction_periods WHERE tenant_id = NEW.tenant_id)
       AND (TG_OP = 'INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id
            OR public._late_leave_year_of(NEW.date) IS DISTINCT FROM public._late_leave_year_of(OLD.date)) THEN
      PERFORM public._late_recount(NEW.tenant_id, NEW.user_id, public._late_leave_year_of(NEW.date));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'late deduction recount skipped: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_late_deduction_recount ON public.attendance;
CREATE TRIGGER trg_late_deduction_recount
AFTER INSERT OR DELETE OR UPDATE OF minutes_late, is_late, date, user_id ON public.attendance
FOR EACH ROW EXECUTE FUNCTION public.trg_fn_late_deduction_recount();

-- Leave requests: block new requests at 0 balance (only while ON), and stop approvals
-- that would exceed the balance once late deductions are included.
CREATE OR REPLACE FUNCTION public.trg_fn_late_leave_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_year integer := public._late_leave_year_of(NEW.start_date);
  v_bal jsonb;
  v_req_days numeric;
  v_days numeric;
  v_hours numeric;
BEGIN
  -- INSERT: feature ON + 0 days left -> refuse.
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.late_deduction_periods
               WHERE tenant_id = NEW.tenant_id AND disabled_on IS NULL) THEN
      v_bal := public._late_leave_balance(NEW.tenant_id, NEW.user_id, v_year);
      IF (v_bal ->> 'remaining')::numeric <= 0 THEN
        RAISE EXCEPTION 'You have 0 leave days left for this leave year, so you cannot apply for leave.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE to approved: only matters if the employee has covered late deductions this year
  -- (otherwise review_leave_request's own check already decides; no behaviour change).
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.late_deductions d
                 WHERE d.tenant_id = NEW.tenant_id AND d.user_id = NEW.user_id AND d.leave_year = v_year
                   AND d.status = 'active' AND NOT d.is_uncovered) THEN
    v_bal := public._late_leave_balance(NEW.tenant_id, NEW.user_id, v_year, NEW.id);
    -- Projected usage including this request, hourly converted on the yearly total
    -- (same formula as review_leave_request).
    SELECT COALESCE(SUM(COALESCE(lr.days_count, 0)), 0) + COALESCE(NEW.days_count, 0),
           COALESCE(SUM(COALESCE(lr.hours, 0)), 0) + COALESCE(NEW.hours, 0)
      INTO v_days, v_hours
    FROM public.leave_requests lr
    WHERE lr.tenant_id = NEW.tenant_id AND lr.user_id = NEW.user_id AND lr.status = 'approved'
      AND lr.id <> NEW.id
      AND lr.start_date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31);
    v_req_days := v_days + FLOOR(ROUND(v_hours * 60.0) / (v_bal ->> 'workday_minutes')::integer)
                  + (v_bal ->> 'late_deduction_days')::integer;
    IF v_req_days > (v_bal ->> 'entitlement')::numeric THEN
      RAISE EXCEPTION 'Cannot approve: only % leave day(s) left after % day(s) deducted for lateness.',
        v_bal ->> 'remaining', v_bal ->> 'late_deduction_days'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_late_leave_guard ON public.leave_requests;
CREATE TRIGGER trg_zz_late_leave_guard
BEFORE INSERT OR UPDATE OF status ON public.leave_requests
FOR EACH ROW EXECUTE FUNCTION public.trg_fn_late_leave_guard();

-- ============================================================================
-- 4. CLIENT RPCs
-- ============================================================================

-- Admin-only on/off switch. ON counts from today (PKT); OFF keeps existing deductions.
CREATE OR REPLACE FUNCTION public.set_late_deduction_enabled(p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_today date := public._late_pkt_today();
BEGIN
  IF v_caller.role <> 'admin' THEN
    RAISE EXCEPTION 'Only admins can change this setting.' USING ERRCODE = '42501';
  END IF;

  IF p_enabled THEN
    IF NOT EXISTS (SELECT 1 FROM public.late_deduction_periods
                   WHERE tenant_id = v_caller.tenant_id AND disabled_on IS NULL) THEN
      INSERT INTO public.late_deduction_periods (tenant_id, enabled_on, enabled_by)
      VALUES (v_caller.tenant_id, v_today, v_caller.id);
      INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
      VALUES (v_caller.tenant_id, v_caller.id, 'late_deduction.enabled', 'late_deduction_periods', NULL,
              jsonb_build_object('enabled_on', v_today));
    END IF;
  ELSE
    UPDATE public.late_deduction_periods
    SET disabled_on = v_today, disabled_by = v_caller.id
    WHERE tenant_id = v_caller.tenant_id AND disabled_on IS NULL;
    IF FOUND THEN
      INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
      VALUES (v_caller.tenant_id, v_caller.id, 'late_deduction.disabled', 'late_deduction_periods', NULL,
              jsonb_build_object('disabled_on', v_today));
    END IF;
  END IF;

  RETURN public.get_late_deduction_settings();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_late_deduction_settings()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_open public.late_deduction_periods;
BEGIN
  SELECT * INTO v_open FROM public.late_deduction_periods
  WHERE tenant_id = v_caller.tenant_id AND disabled_on IS NULL;

  RETURN jsonb_build_object(
    'enabled', v_open.id IS NOT NULL,
    'enabled_on', v_open.enabled_on,
    'day_length_minutes', public.get_tenant_working_day_minutes(v_caller.tenant_id)
  );
END;
$$;

-- Waive one late attendance row (admin/HR, reason required).
CREATE OR REPLACE FUNCTION public.waive_late_attendance(p_attendance_id uuid, p_reason text, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_att record;
  v_reason text := lower(trim(COALESCE(p_reason, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_id uuid;
BEGIN
  IF v_reason NOT IN ('rain', 'traffic', 'other') THEN
    RAISE EXCEPTION 'Reason must be Rain, Traffic or Other.' USING ERRCODE = 'P0001';
  END IF;
  IF v_reason = 'other' AND v_note IS NULL THEN
    RAISE EXCEPTION 'Please describe the reason.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, tenant_id, user_id, date, is_late, minutes_late INTO v_att
  FROM public.attendance
  WHERE id = p_attendance_id AND tenant_id = v_caller.tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found in your organization.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_att.is_late OR v_att.minutes_late <= 0 THEN
    RAISE EXCEPTION 'This attendance record is not late.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public._late_assert_can_act(v_caller, v_att.user_id);

  IF EXISTS (SELECT 1 FROM public.late_waivers WHERE attendance_id = v_att.id AND unwaived_at IS NULL) THEN
    RAISE EXCEPTION 'This late arrival is already waived.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.late_waivers (tenant_id, attendance_id, user_id, attendance_date, minutes_waived, reason, note, waived_by)
  VALUES (v_caller.tenant_id, v_att.id, v_att.user_id, v_att.date, v_att.minutes_late, v_reason, v_note, v_caller.id)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (v_caller.tenant_id, v_caller.id, 'late.waived', 'late_waivers', v_id::text,
          jsonb_build_object('attendance_id', v_att.id, 'user_id', v_att.user_id, 'date', v_att.date,
                             'minutes', v_att.minutes_late, 'reason', v_reason, 'note', v_note));

  PERFORM public._late_notify(v_caller.tenant_id, v_att.user_id, 'late.waived', 'Late Arrival Waived',
    'Your late arrival on ' || to_char(v_att.date, 'DD Mon YYYY') || ' (' || v_att.minutes_late || ' min) was waived.');

  PERFORM public._late_recount(v_caller.tenant_id, v_att.user_id, public._late_leave_year_of(v_att.date));
  RETURN v_id;
END;
$$;

-- Undo a waiver (admin/HR, reason required). The history row is kept.
CREATE OR REPLACE FUNCTION public.unwaive_late_attendance(p_attendance_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_w public.late_waivers;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_w FROM public.late_waivers
  WHERE attendance_id = p_attendance_id AND tenant_id = v_caller.tenant_id AND unwaived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active waiver for this attendance record.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public._late_assert_can_act(v_caller, v_w.user_id);

  UPDATE public.late_waivers
  SET unwaived_at = now(), unwaived_by = v_caller.id, unwaive_reason = v_reason
  WHERE id = v_w.id;

  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (v_caller.tenant_id, v_caller.id, 'late.unwaived', 'late_waivers', v_w.id::text,
          jsonb_build_object('attendance_id', v_w.attendance_id, 'user_id', v_w.user_id,
                             'date', v_w.attendance_date, 'reason', v_reason));

  PERFORM public._late_notify(v_caller.tenant_id, v_w.user_id, 'late.unwaived', 'Late Arrival Waiver Removed',
    'The waiver on your late arrival of ' || to_char(v_w.attendance_date, 'DD Mon YYYY') || ' was removed: ' || v_reason);

  PERFORM public._late_recount(v_caller.tenant_id, v_w.user_id, public._late_leave_year_of(v_w.attendance_date));
END;
$$;

-- Manual reversal of one deduction (admin/HR, reason required).
CREATE OR REPLACE FUNCTION public.reverse_late_deduction(p_deduction_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_d public.late_deductions;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_d FROM public.late_deductions
  WHERE id = p_deduction_id AND tenant_id = v_caller.tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deduction not found in your organization.' USING ERRCODE = 'P0001';
  END IF;
  IF v_d.status <> 'active' THEN
    RAISE EXCEPTION 'This deduction is already reversed.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public._late_assert_can_act(v_caller, v_d.user_id);

  UPDATE public.late_deductions
  SET status = 'reversed', reversal_kind = 'manual', reversal_reason = v_reason,
      reversed_by = v_caller.id, reversed_at = now()
  WHERE id = v_d.id;

  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (v_caller.tenant_id, v_caller.id, 'late_deduction.reversed', 'late_deductions', v_d.id::text,
          jsonb_build_object('user_id', v_d.user_id, 'leave_year', v_d.leave_year,
                             'was_uncovered', v_d.is_uncovered, 'reason', v_reason));

  IF NOT v_d.is_uncovered THEN
    PERFORM public._late_notify(v_caller.tenant_id, v_d.user_id, 'late_deduction.restored', 'Leave Day Restored',
      'A leave day deducted for late arrivals was restored: ' || v_reason);
  END IF;
END;
$$;

-- Shared leave balance for every screen. Default: caller, current leave year.
CREATE OR REPLACE FUNCTION public.get_leave_balance(p_user_id uuid DEFAULT NULL, p_year integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_user uuid := COALESCE(p_user_id, v_caller.id);
BEGIN
  IF v_user <> v_caller.id THEN
    IF v_caller.role NOT IN ('admin', 'hr_manager') THEN
      RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_user AND tenant_id = v_caller.tenant_id) THEN
      RAISE EXCEPTION 'Employee not found in your organization.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN public._late_leave_balance(v_caller.tenant_id, v_user,
                                    COALESCE(p_year, public._late_leave_year_of(public._late_pkt_today())));
END;
$$;

-- My Leave card: counted vs day length, waived, deductions and per-day history.
CREATE OR REPLACE FUNCTION public.get_late_deduction_summary(p_user_id uuid DEFAULT NULL, p_year integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_user uuid := COALESCE(p_user_id, v_caller.id);
  v_year integer := COALESCE(p_year, public._late_leave_year_of(public._late_pkt_today()));
  v_tenant uuid := v_caller.tenant_id;
  v_counted integer;
  v_consumed integer;
  v_waived integer;
BEGIN
  IF v_user <> v_caller.id THEN
    IF v_caller.role NOT IN ('admin', 'hr_manager') THEN
      RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_user AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'Employee not found in your organization.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_counted := public._late_counted_minutes(v_tenant, v_user, v_year);

  SELECT COALESCE(SUM(day_length_minutes), 0)::integer INTO v_consumed
  FROM public.late_deductions
  WHERE tenant_id = v_tenant AND user_id = v_user AND leave_year = v_year
    AND (status = 'active' OR reversal_kind = 'manual');

  SELECT COALESCE(SUM(w.minutes_waived), 0)::integer INTO v_waived
  FROM public.late_waivers w
  WHERE w.tenant_id = v_tenant AND w.user_id = v_user AND w.unwaived_at IS NULL
    AND w.attendance_date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31);

  RETURN jsonb_build_object(
    'leave_year', v_year,
    'settings', public.get_late_deduction_settings(),
    'day_length_minutes', public.get_tenant_working_day_minutes(v_tenant),
    'counted_minutes', v_counted,
    'carry_minutes', GREATEST(0, v_counted - v_consumed),   -- progress toward the next day
    'waived_minutes', v_waived,
    'days_deducted', (SELECT COUNT(*) FROM public.late_deductions WHERE tenant_id = v_tenant AND user_id = v_user
                      AND leave_year = v_year AND status = 'active' AND NOT is_uncovered),
    'days_uncovered', (SELECT COUNT(*) FROM public.late_deductions WHERE tenant_id = v_tenant AND user_id = v_user
                       AND leave_year = v_year AND status = 'active' AND is_uncovered),
    'days_restored', (SELECT COUNT(*) FROM public.late_deductions WHERE tenant_id = v_tenant AND user_id = v_user
                      AND leave_year = v_year AND status = 'reversed'),
    'history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'attendance_id', a.id,
               'date', a.date,
               'minutes_late', a.minutes_late,
               'counted', EXISTS (SELECT 1 FROM public.late_deduction_periods p
                                  WHERE p.tenant_id = v_tenant AND a.date >= p.enabled_on
                                    AND (p.disabled_on IS NULL OR a.date < p.disabled_on)),
               'waived', w.id IS NOT NULL,
               'waiver_reason', w.reason,
               'waiver_note', w.note,
               'waived_by', wb.full_name,
               'waived_at', w.waived_at
             ) ORDER BY a.date DESC)
      FROM public.attendance a
      LEFT JOIN public.late_waivers w ON w.attendance_id = a.id AND w.unwaived_at IS NULL
      LEFT JOIN public.users wb ON wb.id = w.waived_by
      WHERE a.tenant_id = v_tenant AND a.user_id = v_user AND a.is_late AND a.minutes_late > 0
        AND a.date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31)
    ), '[]'::jsonb),
    'deductions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', d.id, 'deducted_at', d.deducted_at, 'day_length_minutes', d.day_length_minutes,
               'is_uncovered', d.is_uncovered, 'status', d.status, 'reversal_kind', d.reversal_kind,
               'reversal_reason', d.reversal_reason, 'reversed_at', d.reversed_at
             ) ORDER BY d.deducted_at DESC)
      FROM public.late_deductions d
      WHERE d.tenant_id = v_tenant AND d.user_id = v_user AND d.leave_year = v_year
    ), '[]'::jsonb)
  );
END;
$$;

-- Leave Admin "Late Deductions" tab (admin/HR). Dates filter lateness and deductions.
CREATE OR REPLACE FUNCTION public.get_late_deduction_report(
  p_year integer DEFAULT NULL, p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_department text DEFAULT NULL
)
RETURNS TABLE (
  user_id uuid, full_name text, department text,
  counted_minutes integer, waived_minutes integer,
  days_deducted integer, days_restored integer, days_uncovered integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_year integer := COALESCE(p_year, public._late_leave_year_of(public._late_pkt_today()));
  v_from date := GREATEST(COALESCE(p_from, make_date(v_year, 6, 1)), make_date(v_year, 6, 1));
  v_to date := LEAST(COALESCE(p_to, make_date(v_year + 1, 5, 31)), make_date(v_year + 1, 5, 31));
BEGIN
  IF v_caller.role NOT IN ('admin', 'hr_manager') THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT u.id, u.full_name, u.department,
    COALESCE((SELECT SUM(a.minutes_late) FROM public.attendance a
              WHERE a.tenant_id = u.tenant_id AND a.user_id = u.id AND a.is_late AND a.minutes_late > 0
                AND a.date BETWEEN v_from AND v_to
                AND EXISTS (SELECT 1 FROM public.late_deduction_periods p
                            WHERE p.tenant_id = u.tenant_id AND a.date >= p.enabled_on
                              AND (p.disabled_on IS NULL OR a.date < p.disabled_on))
                AND NOT EXISTS (SELECT 1 FROM public.late_waivers w
                                WHERE w.attendance_id = a.id AND w.unwaived_at IS NULL)), 0)::integer,
    COALESCE((SELECT SUM(w.minutes_waived) FROM public.late_waivers w
              WHERE w.tenant_id = u.tenant_id AND w.user_id = u.id AND w.unwaived_at IS NULL
                AND w.attendance_date BETWEEN v_from AND v_to), 0)::integer,
    (SELECT COUNT(*) FROM public.late_deductions d
     WHERE d.tenant_id = u.tenant_id AND d.user_id = u.id AND d.leave_year = v_year
       AND d.status = 'active' AND NOT d.is_uncovered
       AND (d.deducted_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN v_from AND v_to)::integer,
    (SELECT COUNT(*) FROM public.late_deductions d
     WHERE d.tenant_id = u.tenant_id AND d.user_id = u.id AND d.leave_year = v_year
       AND d.status = 'reversed'
       AND (d.deducted_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN v_from AND v_to)::integer,
    (SELECT COUNT(*) FROM public.late_deductions d
     WHERE d.tenant_id = u.tenant_id AND d.user_id = u.id AND d.leave_year = v_year
       AND d.status = 'active' AND d.is_uncovered
       AND (d.deducted_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN v_from AND v_to)::integer
  FROM public.users u
  WHERE u.tenant_id = v_caller.tenant_id
    AND u.status = 'active'
    AND u.role NOT IN ('client', 'client member')
    AND (p_department IS NULL OR p_department = '' OR u.department = p_department)
  ORDER BY u.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.set_late_deduction_enabled(boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_late_deduction_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.waive_late_attendance(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unwaive_late_attendance(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reverse_late_deduction(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_leave_balance(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_late_deduction_summary(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_late_deduction_report(integer, date, date, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_late_deduction_enabled(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_late_deduction_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.waive_late_attendance(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unwaive_late_attendance(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_late_deduction(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leave_balance(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_late_deduction_summary(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_late_deduction_report(integer, date, date, text) TO authenticated;
