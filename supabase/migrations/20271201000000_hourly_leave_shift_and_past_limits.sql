-- Migration: Enforce Hourly Leave Past-Time & Employee Shift Boundaries in Database
-- ---------------------------------------------------------------------------------
-- Enforces on INSERT and on UPDATE when date/times change:
--   1. Hourly leave start_time cannot be in the past (server time in Asia/Karachi).
--   2. Hourly leave [win_start, win_end) must fall strictly within the employee's
--      shift window for start_date (custom shift or tenant default, including overnight).
--   3. Preserves approval, rejection, cancellation, legacy records without times,
--      and authorized admin/HR corrections.
--   4. Scoped strictly by tenant_id and user_id.

CREATE OR REPLACE FUNCTION public.enforce_hourly_leave_shift_and_past_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_legacy_update boolean := false;
  v_is_privileged_admin boolean := false;
  v_shift_start_ts timestamptz;
  v_shift_end_ts timestamptz;
  v_shift_start_time time;
  v_is_overnight_shift boolean := false;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_now timestamptz := now();
BEGIN
  -- 1. Only applies to timed hourly leave requests
  IF NEW.start_time IS NULL OR NEW.end_time IS NULL THEN
    RETURN NEW;
  END IF;

  -- 2. Legacy records without times remain updatable
  IF TG_OP = 'UPDATE'
     AND OLD.start_time IS NULL
     AND OLD.end_time IS NULL
     AND NEW.start_time IS NULL
     AND NEW.end_time IS NULL
  THEN
    v_is_legacy_update := true;
  END IF;
  IF v_is_legacy_update THEN
    RETURN NEW;
  END IF;

  -- 3. On UPDATE, only enforce when date or times are actually being changed.
  --    Approvals, rejections, cancellations, and admin comments after the time passed MUST still work.
  IF TG_OP = 'UPDATE'
     AND OLD.start_date IS NOT DISTINCT FROM NEW.start_date
     AND OLD.end_date IS NOT DISTINCT FROM NEW.end_date
     AND OLD.start_time IS NOT DISTINCT FROM NEW.start_time
     AND OLD.end_time IS NOT DISTINCT FROM NEW.end_time
  THEN
    RETURN NEW;
  END IF;

  -- 4. Keep service-role / system operations and authorized same-tenant admin/HR corrections
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.tenant_id = NEW.tenant_id
      AND u.role IN ('admin', 'hr_manager')
      AND auth.uid() <> NEW.user_id
  ) INTO v_is_privileged_admin;

  IF v_is_privileged_admin THEN
    RETURN NEW;
  END IF;

  -- 5. Resolve employee's shift window for NEW.start_date (custom shift or tenant default)
  SELECT sw.shift_start_ts, sw.shift_end_ts
    INTO v_shift_start_ts, v_shift_end_ts
  FROM public.get_user_shift_window(NEW.tenant_id, NEW.user_id, NEW.start_date) sw;

  IF v_shift_start_ts IS NULL OR v_shift_end_ts IS NULL THEN
    RAISE EXCEPTION 'Unable to resolve employee shift window for %.', NEW.start_date
      USING ERRCODE = 'P0001';
  END IF;

  v_shift_start_time := (v_shift_start_ts AT TIME ZONE 'Asia/Karachi')::time;
  v_is_overnight_shift := ((v_shift_end_ts AT TIME ZONE 'Asia/Karachi')::date > NEW.start_date);

  -- 6. Resolve exact PKT window for the hourly leave, handling post-midnight slots on overnight shifts
  IF v_is_overnight_shift AND NEW.start_time < v_shift_start_time THEN
    v_win_start := ((NEW.start_date + 1) + NEW.start_time) AT TIME ZONE 'Asia/Karachi';
    v_win_end := ((NEW.start_date + 1) + NEW.end_time) AT TIME ZONE 'Asia/Karachi';
  ELSE
    SELECT w.win_start, w.win_end
      INTO v_win_start, v_win_end
    FROM public.get_leave_window_tstz(NEW.start_date, NEW.start_time, NEW.end_time) w;
  END IF;

  IF v_win_start IS NULL OR v_win_end IS NULL OR v_win_end <= v_win_start THEN
    RAISE EXCEPTION 'Hourly leave end time must be after start time.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 7. Enforce shift boundaries
  IF v_win_start < v_shift_start_ts OR v_win_end > v_shift_end_ts THEN
    RAISE EXCEPTION 'Hourly leave must be within your shift hours (% - % PKT).',
      to_char(v_shift_start_ts AT TIME ZONE 'Asia/Karachi', 'HH24:MI'),
      to_char(v_shift_end_ts AT TIME ZONE 'Asia/Karachi', 'HH24:MI')
      USING ERRCODE = 'P0001';
  END IF;

  -- 8. Enforce no past hourly leave (server time in PKT)
  IF v_win_start < v_now THEN
    RAISE EXCEPTION 'Cannot request hourly leave for a time that has already passed.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_hourly_leave_shift_and_past_limits ON public.leave_requests;
CREATE TRIGGER trg_enforce_hourly_leave_shift_and_past_limits
  BEFORE INSERT OR UPDATE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_hourly_leave_shift_and_past_limits();
