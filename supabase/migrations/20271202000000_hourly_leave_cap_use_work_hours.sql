-- Migration: Base Hourly Leave Daily Regular Log Cap on Work Hours (Shift Length - Break Minutes)
-- ------------------------------------------------------------------------------------------------
-- Updates enforce_daily_log_hours_cap() and reconcile_daily_logs_hours_cap() to subtract
-- approved hourly leave from working hours:
--   work_hours = GREATEST(0, shift_hours - (default_break_minutes / 60.0))
--   max_regular = GREATEST(0, work_hours - approved_leave_hours_in_shift)
-- Reads default_break_minutes per tenant from public.system_settings (fallback 60).

CREATE OR REPLACE FUNCTION public.enforce_daily_log_hours_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shift_hours numeric(5,2);
  v_break_minutes numeric := 60;
  v_work_hours numeric(5,2);
  v_leave_hours numeric(5,2);
  v_max_regular numeric(5,2);
  v_other_regular numeric(6,2);
  v_new_total numeric(6,2);
  v_overtime_enabled boolean := false;
BEGIN
  -- Allow service-role / internal trigger updates (e.g., late-approval flagging)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Allow admin/hr_manager review/comment/lock updates that do not change hours/status/date/overtime
  IF TG_OP = 'UPDATE'
     AND OLD.hours IS NOT DISTINCT FROM NEW.hours
     AND OLD.log_date IS NOT DISTINCT FROM NEW.log_date
     AND OLD.status IS NOT DISTINCT FROM NEW.status
     AND OLD.is_overtime IS NOT DISTINCT FROM NEW.is_overtime
  THEN
    RETURN NEW;
  END IF;

  -- Serialize concurrent writes for the same tenant + user + log_date
  PERFORM pg_advisory_xact_lock(
    hashtext('daily_log_cap:' || COALESCE(NEW.tenant_id::text, '') || ':' || COALESCE(NEW.user_id::text, '') || ':' || NEW.log_date::text)
  );

  -- Only enforce cap on dates that have approved TIMED hourly leave overlapping the shift
  v_leave_hours := public.get_approved_leave_hours_in_shift(NEW.tenant_id, NEW.user_id, NEW.log_date);
  IF COALESCE(v_leave_hours, 0) <= 0 THEN
    NEW.hours_cap_flagged := false;
    NEW.hours_cap_flag_reason := NULL;
    RETURN NEW;
  END IF;

  SELECT sw.shift_hours INTO v_shift_hours
  FROM public.get_user_shift_window(NEW.tenant_id, NEW.user_id, NEW.log_date) sw;

  SELECT COALESCE(NULLIF(s.value, '')::numeric, 60)
    INTO v_break_minutes
  FROM public.system_settings s
  WHERE s.tenant_id = NEW.tenant_id AND s.key = 'default_break_minutes'
  LIMIT 1;
  IF v_break_minutes IS NULL THEN
    v_break_minutes := 60;
  END IF;

  v_work_hours := GREATEST(0, ROUND((COALESCE(v_shift_hours, 9) - GREATEST(0, v_break_minutes) / 60.0)::numeric, 2));
  v_max_regular := GREATEST(0, ROUND((v_work_hours - v_leave_hours)::numeric, 2));

  -- Overtime logs may exceed the cap ONLY if user has overtime_enabled = true
  IF COALESCE(NEW.is_overtime, false) = true THEN
    SELECT COALESCE(u.overtime_enabled, false) INTO v_overtime_enabled
    FROM public.users u
    WHERE u.id = NEW.user_id AND u.tenant_id = NEW.tenant_id;

    IF NOT v_overtime_enabled THEN
      RAISE EXCEPTION 'Overtime logging is not enabled for your account.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Sum all OTHER regular (non-overtime) draft + submitted logs for this date
  SELECT COALESCE(SUM(dl.hours), 0)
    INTO v_other_regular
  FROM public.daily_logs dl
  WHERE dl.tenant_id = NEW.tenant_id
    AND dl.user_id = NEW.user_id
    AND dl.log_date = NEW.log_date
    AND dl.id IS DISTINCT FROM NEW.id
    AND COALESCE(dl.is_overtime, false) = false;

  v_new_total := v_other_regular + COALESCE(NEW.hours, 0);

  IF v_new_total > v_max_regular THEN
    -- On UPDATE of a draft that is strictly reducing hours (helping resolve a late-approval over-cap), allow!
    IF TG_OP = 'UPDATE'
       AND NEW.status = 'draft'
       AND NEW.hours < OLD.hours
    THEN
      NEW.hours_cap_flagged := true;
      NEW.hours_cap_flag_reason := format(
        'Regular logs (%.2fh) exceed the %.2fh cap after %.2fh approved hourly leave.',
        v_new_total, v_max_regular, v_leave_hours
      );
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Regular work logs (%.2fh) exceed the %.2fh daily cap for % (%.2fh work hours minus %.2fh approved hourly leave). Reduce regular hours or log excess as overtime if permitted.',
      v_new_total, v_max_regular, NEW.log_date, v_work_hours, v_leave_hours
      USING ERRCODE = 'P0001';
  END IF;

  NEW.hours_cap_flagged := false;
  NEW.hours_cap_flag_reason := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_daily_logs_hours_cap(
  p_tenant_id uuid,
  p_user_id uuid,
  p_date date
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shift_hours numeric(5,2);
  v_break_minutes numeric := 60;
  v_work_hours numeric(5,2);
  v_leave_hours numeric(5,2);
  v_max_regular numeric(5,2);
  v_total_regular numeric(6,2);
BEGIN
  v_leave_hours := public.get_approved_leave_hours_in_shift(p_tenant_id, p_user_id, p_date);

  IF COALESCE(v_leave_hours, 0) <= 0 THEN
    UPDATE public.daily_logs
    SET hours_cap_flagged = false,
        hours_cap_flag_reason = NULL
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND log_date = p_date
      AND hours_cap_flagged = true;
    RETURN;
  END IF;

  SELECT sw.shift_hours INTO v_shift_hours
  FROM public.get_user_shift_window(p_tenant_id, p_user_id, p_date) sw;

  SELECT COALESCE(NULLIF(s.value, '')::numeric, 60)
    INTO v_break_minutes
  FROM public.system_settings s
  WHERE s.tenant_id = p_tenant_id AND s.key = 'default_break_minutes'
  LIMIT 1;
  IF v_break_minutes IS NULL THEN
    v_break_minutes := 60;
  END IF;

  v_work_hours := GREATEST(0, ROUND((COALESCE(v_shift_hours, 9) - GREATEST(0, v_break_minutes) / 60.0)::numeric, 2));
  v_max_regular := GREATEST(0, ROUND((v_work_hours - v_leave_hours)::numeric, 2));

  SELECT COALESCE(SUM(hours), 0) INTO v_total_regular
  FROM public.daily_logs
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND log_date = p_date
    AND COALESCE(is_overtime, false) = false;

  IF v_total_regular > v_max_regular THEN
    UPDATE public.daily_logs
    SET hours_cap_flagged = true,
        hours_cap_flag_reason = format(
          'Regular logs (%.2fh) exceed the %.2fh cap after %.2fh approved hourly leave.',
          v_total_regular, v_max_regular, v_leave_hours
        )
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND log_date = p_date
      AND COALESCE(is_overtime, false) = false;
  ELSE
    UPDATE public.daily_logs
    SET hours_cap_flagged = false,
        hours_cap_flag_reason = NULL
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND log_date = p_date
      AND hours_cap_flagged = true;
  END IF;
END;
$$;
