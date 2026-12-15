-- Migration: Late-Arrival Deductions — Per-User Shift Working Day, Per-Day Cap & Guards
-- -------------------------------------------------------------------------------------
-- Changes (strictly tenant-isolated):
--   1. Adds public.get_user_working_day_minutes(p_tenant_id, p_user_id):
--        Uses the employee's custom shift length (gross, overnight-aware) when
--        users.has_custom_shift = true and shift_start/shift_end are set;
--        otherwise falls back to public.get_tenant_working_day_minutes(p_tenant_id).
--   2. Caps each day's counted late minutes at 1 working day for that employee:
--        LEAST(attendance.minutes_late, get_user_working_day_minutes(tenant_id, user_id)).
--   3. Uses the same per-(tenant_id, user_id) advisory lock key as review_leave_request()
--      in both _late_recount() and trg_fn_late_leave_guard() to eliminate race conditions.
--   4. Closes the 0-balance hourly-leave approval loophole in trg_fn_late_leave_guard().
--   5. Blocks waiving late arrivals on dates outside the tenant's late_deduction_periods.
--   6. Adds tenant-scoped triggers to recount when a user's custom shift or tenant
--      default shift changes.

-- ============================================================================
-- 1. PER-USER WORKING-DAY LENGTH RESOLVER (TENANT-ISOLATED)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_user_working_day_minutes(
  p_tenant_id uuid,
  p_user_id uuid
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_custom boolean := false;
  v_start time;
  v_end time;
  v_start_mins integer;
  v_end_mins integer;
  v_span integer;
BEGIN
  IF p_tenant_id IS NULL THEN
    RETURN 540;
  END IF;

  -- Prevent authenticated callers from probing another tenant's shift settings
  IF auth.uid() IS NOT NULL AND p_tenant_id IS DISTINCT FROM public.user_tenant_id() THEN
    RAISE EXCEPTION 'Access denied: cannot read shift settings for another organization.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NOT NULL THEN
    SELECT COALESCE(u.has_custom_shift, false),
           NULLIF(trim(COALESCE(u.shift_start::text, '')), '')::time,
           NULLIF(trim(COALESCE(u.shift_end::text, '')), '')::time
      INTO v_has_custom, v_start, v_end
    FROM public.users u
    WHERE u.id = p_user_id
      AND u.tenant_id = p_tenant_id
    LIMIT 1;

    IF v_has_custom AND v_start IS NOT NULL AND v_end IS NOT NULL THEN
      v_start_mins := EXTRACT(HOUR FROM v_start)::integer * 60 + EXTRACT(MINUTE FROM v_start)::integer;
      v_end_mins := EXTRACT(HOUR FROM v_end)::integer * 60 + EXTRACT(MINUTE FROM v_end)::integer;

      IF v_end_mins > v_start_mins THEN
        v_span := v_end_mins - v_start_mins;
      ELSE
        -- Overnight custom shift (e.g., 22:00 - 06:00 -> 480 min)
        v_span := (1440 - v_start_mins) + v_end_mins;
      END IF;

      IF v_span IS NOT NULL AND v_span > 0 THEN
        RETURN v_span;
      END IF;
    END IF;
  END IF;

  RETURN public.get_tenant_working_day_minutes(p_tenant_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_working_day_minutes(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_working_day_minutes(uuid, uuid) TO authenticated, service_role;

-- ============================================================================
-- 2. COUNTED LATE MINUTES (PER-USER WORKING DAY + 1-DAY PER-ATTENDANCE CAP)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._late_counted_minutes(p_tenant_id uuid, p_user_id uuid, p_year integer)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day_minutes integer;
  v_total integer := 0;
BEGIN
  v_day_minutes := public.get_user_working_day_minutes(p_tenant_id, p_user_id);

  SELECT COALESCE(SUM(LEAST(a.minutes_late, v_day_minutes)), 0)::integer
    INTO v_total
  FROM public.attendance a
  WHERE a.tenant_id = p_tenant_id
    AND a.user_id = p_user_id
    AND a.is_late
    AND a.minutes_late > 0
    AND a.date BETWEEN make_date(p_year, 6, 1) AND make_date(p_year + 1, 5, 31)
    AND EXISTS (
      SELECT 1 FROM public.late_deduction_periods p
      WHERE p.tenant_id = p_tenant_id
        AND a.date >= p.enabled_on
        AND (p.disabled_on IS NULL OR a.date < p.disabled_on)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.late_waivers w
      WHERE w.tenant_id = p_tenant_id
        AND w.attendance_id = a.id
        AND w.unwaived_at IS NULL
    );

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public._late_counted_minutes(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. IDEMPOTENT RECOUNT (SHARED ADVISORY LOCK + PER-USER WORKING DAY)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._late_recount(p_tenant_id uuid, p_user_id uuid, p_year integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
  -- Shared per-(tenant_id, user_id) lock with review_leave_request & trg_fn_late_leave_guard
  PERFORM pg_advisory_xact_lock(
    hashtext('leave_review:' || p_tenant_id::text || ':' || p_user_id::text)
  );

  v_counted := public._late_counted_minutes(p_tenant_id, p_user_id, p_year);
  v_day_minutes := public.get_user_working_day_minutes(p_tenant_id, p_user_id);
  SELECT full_name INTO v_name
  FROM public.users
  WHERE id = p_user_id AND tenant_id = p_tenant_id;

  -- Minutes already "used": active rows + manual reversals (forgiven, must not re-deduct).
  SELECT COALESCE(SUM(day_length_minutes), 0)::integer INTO v_consumed
  FROM public.late_deductions
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND leave_year = p_year
    AND (status = 'active' OR reversal_kind = 'manual');

  -- Restore: total dropped below what was deducted -> reverse newest active rows.
  WHILE v_consumed > v_counted AND v_guard < 500 LOOP
    v_guard := v_guard + 1;
    SELECT * INTO v_row
    FROM public.late_deductions
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND leave_year = p_year
      AND status = 'active'
    ORDER BY deducted_at DESC, id DESC
    LIMIT 1;
    EXIT WHEN NOT FOUND;

    UPDATE public.late_deductions
    SET status = 'reversed',
        reversal_kind = 'auto',
        reversed_at = now(),
        reversed_by = NULL,
        reversal_reason = 'Late minutes dropped below the deducted total (waiver, correction or leave)'
    WHERE id = v_row.id
      AND tenant_id = p_tenant_id;
    v_consumed := v_consumed - v_row.day_length_minutes;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
      p_tenant_id,
      auth.uid(),
      'late_deduction.auto_restored',
      'late_deductions',
      v_row.id::text,
      jsonb_build_object(
        'employee', v_name,
        'user_id', p_user_id,
        'leave_year', p_year,
        'was_uncovered', v_row.is_uncovered
      )
    );

    IF NOT v_row.is_uncovered THEN
      PERFORM public._late_notify(
        p_tenant_id,
        p_user_id,
        'late_deduction.restored',
        'Leave Day Restored',
        'A leave day deducted for late arrivals has been restored to your balance.'
      );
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
    VALUES (
      p_tenant_id,
      auth.uid(),
      CASE WHEN v_uncovered THEN 'late_deduction.uncovered' ELSE 'late_deduction.deducted' END,
      'late_deductions',
      v_row.id::text,
      jsonb_build_object(
        'employee', v_name,
        'user_id', p_user_id,
        'leave_year', p_year,
        'day_length_minutes', v_day_minutes
      )
    );

    IF v_uncovered THEN
      PERFORM public._late_notify_admins(
        p_tenant_id,
        NULL,
        'late_deduction.uncovered',
        'Late Deduction Not Covered',
        COALESCE(v_name, 'An employee') || ' reached a full day of late minutes but has no leave left. Marked as uncovered.'
      );
    ELSE
      PERFORM public._late_notify(
        p_tenant_id,
        p_user_id,
        'late_deduction.deducted',
        'Leave Day Deducted for Lateness',
        'Your late arrivals reached ' || v_day_minutes || ' minutes, so 1 leave day was deducted.'
      );
      PERFORM public._late_notify_admins(
        p_tenant_id,
        p_user_id,
        'late_deduction.deducted',
        'Leave Day Deducted for Lateness',
        '1 leave day was deducted from ' || COALESCE(v_name, 'an employee') || ' for late arrivals.'
      );
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public._late_recount(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. LEAVE REQUEST GUARD (0-BALANCE HOURLY CHECK + SHARED ADVISORY LOCK)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_late_leave_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    IF EXISTS (
      SELECT 1 FROM public.late_deduction_periods
      WHERE tenant_id = NEW.tenant_id AND disabled_on IS NULL
    ) THEN
      v_bal := public._late_leave_balance(NEW.tenant_id, NEW.user_id, v_year);
      IF (v_bal ->> 'remaining')::numeric <= 0 THEN
        RAISE EXCEPTION 'You have 0 leave days left for this leave year, so you cannot apply for leave.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE to approved: serialize with _late_recount and enforce balance when covered late deductions exist.
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
    PERFORM pg_advisory_xact_lock(
      hashtext('leave_review:' || NEW.tenant_id::text || ':' || NEW.user_id::text)
    );

    IF EXISTS (
      SELECT 1 FROM public.late_deductions d
      WHERE d.tenant_id = NEW.tenant_id
        AND d.user_id = NEW.user_id
        AND d.leave_year = v_year
        AND d.status = 'active'
        AND NOT d.is_uncovered
    ) THEN
      v_bal := public._late_leave_balance(NEW.tenant_id, NEW.user_id, v_year, NEW.id);

      -- Block approval if remaining balance is already 0 (closes hourly-leave loophole)
      IF (v_bal ->> 'remaining')::numeric <= 0 THEN
        RAISE EXCEPTION 'Cannot approve: employee has 0 leave days left after % day(s) deducted for lateness.',
          v_bal ->> 'late_deduction_days'
          USING ERRCODE = 'P0001';
      END IF;

      -- Projected usage including this request, hourly converted on the yearly total
      -- (same formula as review_leave_request).
      SELECT COALESCE(SUM(COALESCE(lr.days_count, 0)), 0) + COALESCE(NEW.days_count, 0),
             COALESCE(SUM(COALESCE(lr.hours, 0)), 0) + COALESCE(NEW.hours, 0)
        INTO v_days, v_hours
      FROM public.leave_requests lr
      WHERE lr.tenant_id = NEW.tenant_id
        AND lr.user_id = NEW.user_id
        AND lr.status = 'approved'
        AND lr.id <> NEW.id
        AND lr.start_date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31);

      v_req_days := v_days
                    + FLOOR(ROUND(v_hours * 60.0) / (v_bal ->> 'workday_minutes')::integer)
                    + (v_bal ->> 'late_deduction_days')::integer;

      IF v_req_days > (v_bal ->> 'entitlement')::numeric THEN
        RAISE EXCEPTION 'Cannot approve: only % leave day(s) left after % day(s) deducted for lateness.',
          v_bal ->> 'remaining', v_bal ->> 'late_deduction_days'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 5. WAIVE RPC (BLOCK PRE-ENABLEMENT / OUTSIDE-PERIOD DATES + CAP WAIVED MINS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.waive_late_attendance(p_attendance_id uuid, p_reason text, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_att record;
  v_reason text := lower(trim(COALESCE(p_reason, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_capped_minutes integer;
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

  -- Block waiving dates outside this tenant's late-deduction periods
  IF NOT EXISTS (
    SELECT 1 FROM public.late_deduction_periods p
    WHERE p.tenant_id = v_caller.tenant_id
      AND v_att.date >= p.enabled_on
      AND (p.disabled_on IS NULL OR v_att.date < p.disabled_on)
  ) THEN
    RAISE EXCEPTION 'This date is outside the active late-deduction period and is not counted.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public._late_assert_can_act(v_caller, v_att.user_id);

  IF EXISTS (
    SELECT 1 FROM public.late_waivers
    WHERE tenant_id = v_caller.tenant_id
      AND attendance_id = v_att.id
      AND unwaived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This late arrival is already waived.' USING ERRCODE = 'P0001';
  END IF;

  v_capped_minutes := LEAST(
    v_att.minutes_late,
    public.get_user_working_day_minutes(v_caller.tenant_id, v_att.user_id)
  );

  INSERT INTO public.late_waivers (tenant_id, attendance_id, user_id, attendance_date, minutes_waived, reason, note, waived_by)
  VALUES (v_caller.tenant_id, v_att.id, v_att.user_id, v_att.date, v_capped_minutes, v_reason, v_note, v_caller.id)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
  VALUES (
    v_caller.tenant_id,
    v_caller.id,
    'late.waived',
    'late_waivers',
    v_id::text,
    jsonb_build_object(
      'attendance_id', v_att.id,
      'user_id', v_att.user_id,
      'date', v_att.date,
      'minutes', v_capped_minutes,
      'reason', v_reason,
      'note', v_note
    )
  );

  PERFORM public._late_notify(
    v_caller.tenant_id,
    v_att.user_id,
    'late.waived',
    'Late Arrival Waived',
    'Your late arrival on ' || to_char(v_att.date, 'DD Mon YYYY') || ' (' || v_capped_minutes || ' min) was waived.'
  );

  PERFORM public._late_recount(v_caller.tenant_id, v_att.user_id, public._late_leave_year_of(v_att.date));
  RETURN v_id;
END;
$$;

-- ============================================================================
-- 6. SUMMARY & REPORT RPCs (PER-USER WORKING DAY + CAPPED MINUTES + TENANT SCOPE)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_late_deduction_summary(p_user_id uuid DEFAULT NULL, p_year integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_user uuid := COALESCE(p_user_id, v_caller.id);
  v_year integer := COALESCE(p_year, public._late_leave_year_of(public._late_pkt_today()));
  v_tenant uuid := v_caller.tenant_id;
  v_day_minutes integer;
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

  v_day_minutes := public.get_user_working_day_minutes(v_tenant, v_user);
  v_counted := public._late_counted_minutes(v_tenant, v_user, v_year);

  SELECT COALESCE(SUM(day_length_minutes), 0)::integer INTO v_consumed
  FROM public.late_deductions
  WHERE tenant_id = v_tenant
    AND user_id = v_user
    AND leave_year = v_year
    AND (status = 'active' OR reversal_kind = 'manual');

  SELECT COALESCE(SUM(LEAST(w.minutes_waived, v_day_minutes)), 0)::integer INTO v_waived
  FROM public.late_waivers w
  WHERE w.tenant_id = v_tenant
    AND w.user_id = v_user
    AND w.unwaived_at IS NULL
    AND w.attendance_date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31)
    AND EXISTS (
      SELECT 1 FROM public.late_deduction_periods p
      WHERE p.tenant_id = v_tenant
        AND w.attendance_date >= p.enabled_on
        AND (p.disabled_on IS NULL OR w.attendance_date < p.disabled_on)
    );

  RETURN jsonb_build_object(
    'leave_year', v_year,
    'settings', public.get_late_deduction_settings(),
    'day_length_minutes', v_day_minutes,
    'counted_minutes', v_counted,
    'carry_minutes', GREATEST(0, v_counted - v_consumed),
    'waived_minutes', v_waived,
    'days_deducted', (
      SELECT COUNT(*) FROM public.late_deductions
      WHERE tenant_id = v_tenant AND user_id = v_user AND leave_year = v_year
        AND status = 'active' AND NOT is_uncovered
    ),
    'days_uncovered', (
      SELECT COUNT(*) FROM public.late_deductions
      WHERE tenant_id = v_tenant AND user_id = v_user AND leave_year = v_year
        AND status = 'active' AND is_uncovered
    ),
    'days_restored', (
      SELECT COUNT(*) FROM public.late_deductions
      WHERE tenant_id = v_tenant AND user_id = v_user AND leave_year = v_year
        AND status = 'reversed'
    ),
    'history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'attendance_id', a.id,
               'date', a.date,
               'minutes_late', LEAST(a.minutes_late, v_day_minutes),
               'counted', EXISTS (
                 SELECT 1 FROM public.late_deduction_periods p
                 WHERE p.tenant_id = v_tenant
                   AND a.date >= p.enabled_on
                   AND (p.disabled_on IS NULL OR a.date < p.disabled_on)
               ),
               'waived', w.id IS NOT NULL,
               'waiver_reason', w.reason,
               'waiver_note', w.note,
               'waived_by', wb.full_name,
               'waived_at', w.waived_at
             ) ORDER BY a.date DESC)
      FROM public.attendance a
      LEFT JOIN public.late_waivers w
        ON w.tenant_id = v_tenant AND w.attendance_id = a.id AND w.unwaived_at IS NULL
      LEFT JOIN public.users wb
        ON wb.id = w.waived_by AND wb.tenant_id = v_tenant
      WHERE a.tenant_id = v_tenant
        AND a.user_id = v_user
        AND a.is_late
        AND a.minutes_late > 0
        AND a.date BETWEEN make_date(v_year, 6, 1) AND make_date(v_year + 1, 5, 31)
    ), '[]'::jsonb),
    'deductions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', d.id,
               'deducted_at', d.deducted_at,
               'day_length_minutes', d.day_length_minutes,
               'is_uncovered', d.is_uncovered,
               'status', d.status,
               'reversal_kind', d.reversal_kind,
               'reversal_reason', d.reversal_reason,
               'reversed_at', d.reversed_at
             ) ORDER BY d.deducted_at DESC)
      FROM public.late_deductions d
      WHERE d.tenant_id = v_tenant AND d.user_id = v_user AND d.leave_year = v_year
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_late_deduction_report(
  p_year integer DEFAULT NULL, p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_department text DEFAULT NULL
)
RETURNS TABLE (
  user_id uuid, full_name text, department text,
  counted_minutes integer, waived_minutes integer,
  days_deducted integer, days_restored integer, days_uncovered integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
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
    COALESCE((
      SELECT SUM(LEAST(a.minutes_late, public.get_user_working_day_minutes(u.tenant_id, u.id)))
      FROM public.attendance a
      WHERE a.tenant_id = u.tenant_id
        AND a.user_id = u.id
        AND a.is_late
        AND a.minutes_late > 0
        AND a.date BETWEEN v_from AND v_to
        AND EXISTS (
          SELECT 1 FROM public.late_deduction_periods p
          WHERE p.tenant_id = u.tenant_id
            AND a.date >= p.enabled_on
            AND (p.disabled_on IS NULL OR a.date < p.disabled_on)
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.late_waivers w
          WHERE w.tenant_id = u.tenant_id
            AND w.attendance_id = a.id
            AND w.unwaived_at IS NULL
        )
    ), 0)::integer,
    COALESCE((
      SELECT SUM(LEAST(w.minutes_waived, public.get_user_working_day_minutes(u.tenant_id, u.id)))
      FROM public.late_waivers w
      WHERE w.tenant_id = u.tenant_id
        AND w.user_id = u.id
        AND w.unwaived_at IS NULL
        AND w.attendance_date BETWEEN v_from AND v_to
        AND EXISTS (
          SELECT 1 FROM public.late_deduction_periods p
          WHERE p.tenant_id = u.tenant_id
            AND w.attendance_date >= p.enabled_on
            AND (p.disabled_on IS NULL OR w.attendance_date < p.disabled_on)
        )
    ), 0)::integer,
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

-- ============================================================================
-- 7. RECOUNT TRIGGERS ON SHIFT CHANGES (STRICTLY TENANT-SCOPED)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_late_recount_on_user_shift_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_yr record;
BEGIN
  IF OLD.shift_start IS NOT DISTINCT FROM NEW.shift_start
     AND OLD.shift_end IS NOT DISTINCT FROM NEW.shift_end
     AND OLD.has_custom_shift IS NOT DISTINCT FROM NEW.has_custom_shift
  THEN
    RETURN NEW;
  END IF;

  BEGIN
    IF EXISTS (SELECT 1 FROM public.late_deduction_periods WHERE tenant_id = NEW.tenant_id) THEN
      FOR v_yr IN
        SELECT DISTINCT public._late_leave_year_of(a.date) AS leave_year
        FROM public.attendance a
        WHERE a.tenant_id = NEW.tenant_id
          AND a.user_id = NEW.id
          AND a.is_late
          AND a.minutes_late > 0
      LOOP
        PERFORM public._late_recount(NEW.tenant_id, NEW.id, v_yr.leave_year);
      END LOOP;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'late deduction shift-change recount skipped: %', SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_late_recount_on_user_shift ON public.users;
CREATE TRIGGER trg_zz_late_recount_on_user_shift
  AFTER UPDATE OF shift_start, shift_end, has_custom_shift ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_late_recount_on_user_shift_change();

CREATE OR REPLACE FUNCTION public.trg_fn_late_recount_on_default_shift_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
BEGIN
  IF NEW.key NOT IN ('default_shift_start', 'default_shift_end') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.value IS NOT DISTINCT FROM NEW.value THEN
    RETURN NEW;
  END IF;

  BEGIN
    IF EXISTS (SELECT 1 FROM public.late_deduction_periods WHERE tenant_id = NEW.tenant_id) THEN
      FOR v_rec IN
        SELECT DISTINCT a.user_id, public._late_leave_year_of(a.date) AS leave_year
        FROM public.attendance a
        JOIN public.users u
          ON u.id = a.user_id
         AND u.tenant_id = a.tenant_id
        WHERE a.tenant_id = NEW.tenant_id
          AND COALESCE(u.has_custom_shift, false) = false
          AND a.is_late
          AND a.minutes_late > 0
      LOOP
        PERFORM public._late_recount(NEW.tenant_id, v_rec.user_id, v_rec.leave_year);
      END LOOP;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'late deduction default-shift recount skipped: %', SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_late_recount_on_default_shift ON public.system_settings;
CREATE TRIGGER trg_zz_late_recount_on_default_shift
  AFTER INSERT OR UPDATE OF value ON public.system_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_late_recount_on_default_shift_change();
