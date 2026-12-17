-- Migration: Fix Late-Arrival Deductions (audit_logs.target_id UUID cast, per-user leave balance, enable recount)
-- -------------------------------------------------------------------------------------------------------------
-- Fixes:
--   1. public.audit_logs.target_id is UUID, but _late_recount(), waive_late_attendance(),
--      unwaive_late_attendance(), and reverse_late_deduction() cast target_id to ::text,
--      causing _late_recount() to fail and silently roll back inside trg_fn_late_deduction_recount.
--   2. _late_leave_balance() now uses get_user_working_day_minutes(p_tenant_id, p_user_id)
--      so hourly leave conversion matches per-user custom shifts.
--   3. set_late_deduction_enabled(true) now recounts employees who already clocked in late
--      earlier on the same day (v_today).
--   4. Backfills _late_recount() for any existing eligible late attendance rows.

-- 1. _late_leave_balance (per-user working-day minutes)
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

  v_day_minutes := public.get_user_working_day_minutes(p_tenant_id, p_user_id);

  SELECT COALESCE(SUM(COALESCE(lr.days_count, 0)), 0), COALESCE(SUM(COALESCE(lr.hours, 0)), 0)
    INTO v_days, v_hours
  FROM public.leave_requests lr
  WHERE lr.tenant_id = p_tenant_id
    AND lr.user_id = p_user_id
    AND lr.status = 'approved'
    AND (p_exclude_request IS NULL OR lr.id <> p_exclude_request)
    AND lr.start_date BETWEEN make_date(p_year, 6, 1) AND make_date(p_year + 1, 5, 31);

  v_used := v_days + FLOOR(ROUND(v_hours * 60.0) / GREATEST(1, v_day_minutes));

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

-- 2. _late_recount (pass v_row.id directly as UUID to audit_logs.target_id)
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
  PERFORM pg_advisory_xact_lock(
    hashtext('leave_review:' || p_tenant_id::text || ':' || p_user_id::text)
  );

  v_counted := public._late_counted_minutes(p_tenant_id, p_user_id, p_year);
  v_day_minutes := public.get_user_working_day_minutes(p_tenant_id, p_user_id);
  SELECT full_name INTO v_name
  FROM public.users
  WHERE id = p_user_id AND tenant_id = p_tenant_id;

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
      v_row.id,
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
    v_uncovered := v_remaining < 1;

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
      v_row.id,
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

-- 3. set_late_deduction_enabled (recount same-day late arrivals when enabled)
CREATE OR REPLACE FUNCTION public.set_late_deduction_enabled(p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller public.users := public._late_caller();
  v_today date := public._late_pkt_today();
  v_rec record;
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

      -- Recount employees who already clocked in late earlier today
      FOR v_rec IN
        SELECT DISTINCT a.user_id
        FROM public.attendance a
        WHERE a.tenant_id = v_caller.tenant_id
          AND a.date = v_today
          AND a.is_late
          AND a.minutes_late > 0
      LOOP
        PERFORM public._late_recount(v_caller.tenant_id, v_rec.user_id, public._late_leave_year_of(v_today));
      END LOOP;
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

-- 4. waive_late_attendance (pass v_id directly as UUID)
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
    v_id,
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

-- 5. unwaive_late_attendance (pass v_w.id directly as UUID)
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
  VALUES (v_caller.tenant_id, v_caller.id, 'late.unwaived', 'late_waivers', v_w.id,
          jsonb_build_object('attendance_id', v_w.attendance_id, 'user_id', v_w.user_id,
                             'date', v_w.attendance_date, 'reason', v_reason));

  PERFORM public._late_notify(v_caller.tenant_id, v_w.user_id, 'late.unwaived', 'Late Arrival Waiver Removed',
    'The waiver on your late arrival of ' || to_char(v_w.attendance_date, 'DD Mon YYYY') || ' was removed: ' || v_reason);

  PERFORM public._late_recount(v_caller.tenant_id, v_w.user_id, public._late_leave_year_of(v_w.attendance_date));
END;
$$;

-- 6. reverse_late_deduction (pass v_d.id directly as UUID)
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
  VALUES (v_caller.tenant_id, v_caller.id, 'late_deduction.reversed', 'late_deductions', v_d.id,
          jsonb_build_object('user_id', v_d.user_id, 'leave_year', v_d.leave_year,
                             'was_uncovered', v_d.is_uncovered, 'reason', v_reason));

  IF NOT v_d.is_uncovered THEN
    PERFORM public._late_notify(v_caller.tenant_id, v_d.user_id, 'late_deduction.restored', 'Leave Day Restored',
      'A leave day deducted for late arrivals was restored: ' || v_reason);
  END IF;
END;
$$;

-- 7. Backfill: recount any existing eligible late attendance rows that were previously skipped
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT DISTINCT a.tenant_id, a.user_id, public._late_leave_year_of(a.date) AS leave_year
    FROM public.attendance a
    WHERE a.is_late
      AND a.minutes_late > 0
      AND EXISTS (
        SELECT 1 FROM public.late_deduction_periods p
        WHERE p.tenant_id = a.tenant_id
          AND a.date >= p.enabled_on
          AND (p.disabled_on IS NULL OR a.date < p.disabled_on)
      )
  LOOP
    PERFORM public._late_recount(v_rec.tenant_id, v_rec.user_id, v_rec.leave_year);
  END LOOP;
END;
$$;
