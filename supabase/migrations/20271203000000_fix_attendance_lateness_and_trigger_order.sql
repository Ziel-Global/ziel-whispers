-- Migration: Fix Attendance Lateness, Trigger Order, Holidays, hours_late, Multi-Session & Recalculation
-- ------------------------------------------------------------------------------------------------------
-- Fixes:
--   1. Rename trg_set_tenant_id -> trg_00_set_tenant_id on all multi-tenant tables so tenant_id is
--      always populated BEFORE any other BEFORE INSERT trigger runs.
--   2. Skip lateness on tenant holidays (public.holidays matched by tenant_id + date, including
--      night shifts starting on that date).
--   3. Alter public.attendance.hours_late from integer to numeric(5,2) without data loss.
--   4. Ensure only the earliest attendance session of the day can be marked late (clear stale late
--      marks on later sessions when an earlier session is inserted or clock_in/date is edited).
--   5. Recalculate lateness automatically when:
--        - attendance.date or attendance.clock_in changes (or a session is inserted/deleted)
--        - users.shift_start, shift_end, has_custom_shift, or working_days changes
--        - system_settings default_shift_start, default_shift_end, or late_grace_minutes changes
--        - holidays are inserted, updated, or deleted for a tenant
--        - approved timed hourly leave start_date (or user/status) is edited (recalculates OLD date too)
--
-- Note: Does NOT bulk-edit existing attendance rows.

-- ============================================================================
-- 1. ENSURE tenant_id IS ALWAYS SET FIRST ON INSERT (ALL MULTI-TENANT TABLES)
-- ============================================================================

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'tenant_id'
      AND c.is_nullable = 'NO'
      AND t.table_type = 'BASE TABLE'
      AND c.table_name NOT IN ('tenant_branding')
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_set_tenant_id ON public.%I', r.table_name);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_00_set_tenant_id ON public.%I', r.table_name);
    EXECUTE format(
      'CREATE TRIGGER trg_00_set_tenant_id BEFORE INSERT ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id_on_insert()',
      r.table_name
    );
  END LOOP;
END $$;

-- ============================================================================
-- 2. CHANGE public.attendance.hours_late FROM integer TO numeric(5,2)
-- ============================================================================

ALTER TABLE public.attendance
  ALTER COLUMN hours_late TYPE numeric(5,2)
  USING COALESCE(hours_late, 0)::numeric(5,2);

ALTER TABLE public.attendance
  ALTER COLUMN hours_late SET DEFAULT 0;

-- ============================================================================
-- 3. UPDATE calculate_late_clockin() (HOLIDAYS, DATE UPDATES, NUMERIC hours_late)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.calculate_late_clockin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grace_minutes integer := 15;
  v_effective_start timestamptz;
  v_total_late_minutes integer;
  v_day_of_week integer;
  v_existing_count integer;
  v_working_days integer := 5;
  v_is_holiday boolean := false;
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.clock_in IS NOT DISTINCT FROM NEW.clock_in
     AND OLD.date IS NOT DISTINCT FROM NEW.date
  THEN
    RETURN NEW;
  END IF;

  IF NEW.clock_in IS NULL THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  -- Only apply lateness to the earliest clock-in of the day
  SELECT count(*) INTO v_existing_count
  FROM public.attendance a
  WHERE a.tenant_id = NEW.tenant_id
    AND a.user_id = NEW.user_id
    AND a.date = NEW.date
    AND a.id IS DISTINCT FROM NEW.id
    AND a.clock_in IS NOT NULL
    AND (
      a.clock_in < NEW.clock_in
      OR (a.clock_in = NEW.clock_in AND a.id < NEW.id)
    );

  IF v_existing_count > 0 THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  -- Skip non-working days (Sunday always; Saturday when working_days = 5)
  SELECT COALESCE(u.working_days, 5)::integer INTO v_working_days
  FROM public.users u
  WHERE u.id = NEW.user_id AND u.tenant_id = NEW.tenant_id;

  v_day_of_week := EXTRACT(ISODOW FROM NEW.date);
  IF v_day_of_week = 7 OR (v_day_of_week = 6 AND v_working_days = 5) THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  -- Skip tenant holidays (matched by tenant_id and shift start date, including night shifts)
  SELECT EXISTS (
    SELECT 1
    FROM public.holidays h
    WHERE h.tenant_id = NEW.tenant_id
      AND h.date = NEW.date
  ) INTO v_is_holiday;

  IF v_is_holiday THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  SELECT s.value::integer INTO v_grace_minutes
  FROM public.system_settings s
  WHERE s.tenant_id = NEW.tenant_id AND s.key = 'late_grace_minutes'
  LIMIT 1;
  IF v_grace_minutes IS NULL THEN
    v_grace_minutes := 15;
  END IF;

  v_effective_start := public.compute_effective_shift_start(NEW.tenant_id, NEW.user_id, NEW.date);
  IF v_effective_start IS NULL THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  v_total_late_minutes := FLOOR(EXTRACT(EPOCH FROM (NEW.clock_in - v_effective_start)) / 60.0)::integer;

  IF v_total_late_minutes > v_grace_minutes THEN
    NEW.is_late := true;
    NEW.minutes_late := v_total_late_minutes;
    NEW.hours_late := ROUND((v_total_late_minutes / 60.0)::numeric, 2);
  ELSE
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
  END IF;

  RETURN NEW;
END;
$$;

-- Fire BEFORE INSERT or UPDATE OF clock_in, date (after trg_00_set_tenant_id)
DROP TRIGGER IF EXISTS trg_calculate_late_clockin ON public.attendance;
CREATE TRIGGER trg_calculate_late_clockin
  BEFORE INSERT OR UPDATE OF clock_in, date ON public.attendance
  FOR EACH ROW
  EXECUTE FUNCTION public.calculate_late_clockin();

-- ============================================================================
-- 4. UPDATE recalculate_attendance_lateness() (HOLIDAYS + CLEAR LATER SESSIONS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_attendance_lateness(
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
  v_first_att record;
  v_working_days integer := 5;
  v_day_of_week integer;
  v_is_holiday boolean := false;
  v_grace_minutes integer := 15;
  v_effective_start timestamptz;
  v_total_late_minutes integer;
  v_is_late boolean := false;
  v_minutes_late integer := 0;
  v_hours_late numeric(5,2) := 0;
BEGIN
  IF p_tenant_id IS NULL OR p_user_id IS NULL OR p_date IS NULL THEN
    RETURN;
  END IF;

  SELECT a.id, a.clock_in
    INTO v_first_att
  FROM public.attendance a
  WHERE a.tenant_id = p_tenant_id
    AND a.user_id = p_user_id
    AND a.date = p_date
    AND a.clock_in IS NOT NULL
  ORDER BY a.clock_in ASC, a.id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    -- Clear any stray late flags on rows without clock_in for this day
    UPDATE public.attendance
    SET is_late = false,
        minutes_late = 0,
        hours_late = 0
    WHERE tenant_id = p_tenant_id
      AND user_id = p_user_id
      AND date = p_date
      AND (is_late IS DISTINCT FROM false OR minutes_late IS DISTINCT FROM 0 OR hours_late IS DISTINCT FROM 0);
    RETURN;
  END IF;

  SELECT COALESCE(u.working_days, 5)::integer INTO v_working_days
  FROM public.users u
  WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id;

  v_day_of_week := EXTRACT(ISODOW FROM p_date);

  SELECT EXISTS (
    SELECT 1
    FROM public.holidays h
    WHERE h.tenant_id = p_tenant_id
      AND h.date = p_date
  ) INTO v_is_holiday;

  IF NOT (v_day_of_week = 7 OR (v_day_of_week = 6 AND v_working_days = 5)) AND NOT v_is_holiday THEN
    SELECT s.value::integer INTO v_grace_minutes
    FROM public.system_settings s
    WHERE s.tenant_id = p_tenant_id AND s.key = 'late_grace_minutes'
    LIMIT 1;
    IF v_grace_minutes IS NULL THEN
      v_grace_minutes := 15;
    END IF;

    v_effective_start := public.compute_effective_shift_start(p_tenant_id, p_user_id, p_date);
    IF v_effective_start IS NOT NULL THEN
      v_total_late_minutes := FLOOR(EXTRACT(EPOCH FROM (v_first_att.clock_in - v_effective_start)) / 60.0)::integer;
      IF v_total_late_minutes > v_grace_minutes THEN
        v_is_late := true;
        v_minutes_late := v_total_late_minutes;
        v_hours_late := ROUND((v_total_late_minutes / 60.0)::numeric, 2);
      END IF;
    END IF;
  END IF;

  -- Update earliest session if values changed
  UPDATE public.attendance
  SET is_late = v_is_late,
      minutes_late = v_minutes_late,
      hours_late = v_hours_late
  WHERE id = v_first_att.id
    AND tenant_id = p_tenant_id
    AND (
      is_late IS DISTINCT FROM v_is_late
      OR minutes_late IS DISTINCT FROM v_minutes_late
      OR hours_late IS DISTINCT FROM v_hours_late
    );

  -- Clear any stale late marks on all non-earliest sessions for the same user + date
  UPDATE public.attendance
  SET is_late = false,
      minutes_late = 0,
      hours_late = 0
  WHERE tenant_id = p_tenant_id
    AND user_id = p_user_id
    AND date = p_date
    AND id <> v_first_att.id
    AND (
      is_late IS DISTINCT FROM false
      OR minutes_late IS DISTINCT FROM 0
      OR hours_late IS DISTINCT FROM 0
    );
END;
$$;

-- ============================================================================
-- 5. AFTER TRIGGER ON attendance FOR MULTI-SESSION ORDERING & DATE CHANGES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.on_attendance_after_change_recalc_lateness()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.date);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.date);
    RETURN NEW;
  END IF;

  -- UPDATE OF clock_in, date
  IF OLD.date IS DISTINCT FROM NEW.date THEN
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.date);
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.date);
  ELSIF OLD.clock_in IS DISTINCT FROM NEW.clock_in THEN
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.date);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_attendance_lateness_after ON public.attendance;
CREATE TRIGGER trg_recalculate_attendance_lateness_after
  AFTER INSERT OR UPDATE OF clock_in, date OR DELETE ON public.attendance
  FOR EACH ROW
  EXECUTE FUNCTION public.on_attendance_after_change_recalc_lateness();

-- ============================================================================
-- 6. RECALCULATE LATENESS WHEN SHIFT, WORKING DAYS, SETTINGS, OR HOLIDAYS CHANGE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.on_user_shift_or_working_days_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
BEGIN
  IF OLD.shift_start IS NOT DISTINCT FROM NEW.shift_start
     AND OLD.shift_end IS NOT DISTINCT FROM NEW.shift_end
     AND OLD.has_custom_shift IS NOT DISTINCT FROM NEW.has_custom_shift
     AND OLD.working_days IS NOT DISTINCT FROM NEW.working_days
  THEN
    RETURN NEW;
  END IF;

  FOR v_rec IN
    SELECT DISTINCT a.date
    FROM public.attendance a
    WHERE a.tenant_id = NEW.tenant_id
      AND a.user_id = NEW.id
      AND a.clock_in IS NOT NULL
  LOOP
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.id, v_rec.date);
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_lateness_on_user_shift_change ON public.users;
CREATE TRIGGER trg_recalculate_lateness_on_user_shift_change
  AFTER UPDATE OF shift_start, shift_end, has_custom_shift, working_days ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.on_user_shift_or_working_days_change();

CREATE OR REPLACE FUNCTION public.on_shift_setting_change_recalc_lateness()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
BEGIN
  IF NEW.key NOT IN ('default_shift_start', 'default_shift_end', 'late_grace_minutes') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.value IS NOT DISTINCT FROM NEW.value THEN
    RETURN NEW;
  END IF;

  FOR v_rec IN
    SELECT DISTINCT a.user_id, a.date
    FROM public.attendance a
    JOIN public.users u
      ON u.id = a.user_id
     AND u.tenant_id = a.tenant_id
    WHERE a.tenant_id = NEW.tenant_id
      AND a.clock_in IS NOT NULL
      AND (
        NEW.key = 'late_grace_minutes'
        OR COALESCE(u.has_custom_shift, false) = false
      )
  LOOP
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, v_rec.user_id, v_rec.date);
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_lateness_on_shift_setting_change ON public.system_settings;
CREATE TRIGGER trg_recalculate_lateness_on_shift_setting_change
  AFTER INSERT OR UPDATE OF value ON public.system_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.on_shift_setting_change_recalc_lateness();

CREATE OR REPLACE FUNCTION public.on_holiday_change_recalc_lateness()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.date IS DISTINCT FROM NEW.date) THEN
    FOR v_rec IN
      SELECT DISTINCT a.user_id
      FROM public.attendance a
      WHERE a.tenant_id = OLD.tenant_id
        AND a.date = OLD.date
        AND a.clock_in IS NOT NULL
    LOOP
      PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, v_rec.user_id, OLD.date);
    END LOOP;
  END IF;

  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.date IS DISTINCT FROM NEW.date) THEN
    FOR v_rec IN
      SELECT DISTINCT a.user_id
      FROM public.attendance a
      WHERE a.tenant_id = NEW.tenant_id
        AND a.date = NEW.date
        AND a.clock_in IS NOT NULL
    LOOP
      PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, v_rec.user_id, NEW.date);
    END LOOP;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_lateness_on_holiday_change ON public.holidays;
CREATE TRIGGER trg_recalculate_lateness_on_holiday_change
  AFTER INSERT OR UPDATE OF date OR DELETE ON public.holidays
  FOR EACH ROW
  EXECUTE FUNCTION public.on_holiday_change_recalc_lateness();

-- ============================================================================
-- 7. FIX on_leave_request_after_change() TO ALSO RECALCULATE OLD.start_date
-- ============================================================================

CREATE OR REPLACE FUNCTION public.on_leave_request_after_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.start_time IS NOT NULL AND OLD.end_time IS NOT NULL THEN
      PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date);
      PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
      PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date);
      PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
    END IF;
    RETURN OLD;
  END IF;

  -- If an approved timed hourly leave was moved (start_date/user changed) or unapproved,
  -- recalculate the OLD date(s) as well.
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'approved'
     AND OLD.start_time IS NOT NULL
     AND OLD.end_time IS NOT NULL
     AND (
       NEW.status IS DISTINCT FROM 'approved'
       OR OLD.start_date IS DISTINCT FROM NEW.start_date
       OR OLD.user_id IS DISTINCT FROM NEW.user_id
       OR NEW.start_time IS NULL
       OR NEW.end_time IS NULL
     )
  THEN
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date);
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
    PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date);
    PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
  END IF;

  -- On INSERT or UPDATE where NEW is an approved timed hourly leave
  IF NEW.status = 'approved' AND NEW.start_time IS NOT NULL AND NEW.end_time IS NOT NULL THEN
    PERFORM public.process_hourly_leave_attendance_single(NEW.id);
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.start_date);
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.start_date + 1);
    PERFORM public.reconcile_daily_logs_hours_cap(NEW.tenant_id, NEW.user_id, NEW.start_date);
    PERFORM public.reconcile_daily_logs_hours_cap(NEW.tenant_id, NEW.user_id, NEW.start_date + 1);
  END IF;

  RETURN NEW;
END;
$$;
