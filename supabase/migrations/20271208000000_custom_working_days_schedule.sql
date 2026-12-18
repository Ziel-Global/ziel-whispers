-- Migration: Custom Per-User Working Days Schedule & Log Enforcement
-- ------------------------------------------------------------------
-- 1. Adds public.users.working_days_of_week (smallint[], 0=Sun..6=Sat).
-- 2. Automatically backfills existing users:
--      - working_days = 6 -> {1,2,3,4,5,6} (Mon-Sat)
--      - working_days = 5 (or any other/null) -> working_days = 5, {1,2,3,4,5} (Mon-Fri)
-- 3. Expands working_days to 1..7 and enforces that cardinality(working_days_of_week) = working_days.
-- 4. Adds public.is_user_working_day(tenant_id, user_id, date) helper.
-- 5. Blocks daily_logs INSERT / log_date UPDATE on non-working days for all roles (including admins/HR),
--    while keeping overtime_enabled synced (users with overtime_enabled = true may still log on off-days).
-- 6. Updates attendance lateness triggers to respect working_days_of_week.

-- ============================================================================
-- 1. ADD COLUMN & BACKFILL EXISTING USERS
-- ============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS working_days_of_week smallint[];

UPDATE public.users
SET
  working_days = CASE
    WHEN working_days = 6 THEN 6
    WHEN working_days BETWEEN 1 AND 7 AND working_days = floor(working_days)
         AND working_days_of_week IS NOT NULL
         AND cardinality(working_days_of_week) = working_days::integer
      THEN working_days
    ELSE 5
  END,
  working_days_of_week = CASE
    WHEN working_days_of_week IS NOT NULL
         AND working_days BETWEEN 1 AND 7
         AND cardinality(working_days_of_week) = working_days::integer
         AND working_days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[]
      THEN working_days_of_week
    WHEN working_days = 6
      THEN ARRAY[1,2,3,4,5,6]::smallint[]
    ELSE ARRAY[1,2,3,4,5]::smallint[]
  END;

ALTER TABLE public.users
  ALTER COLUMN working_days SET DEFAULT 5,
  ALTER COLUMN working_days SET NOT NULL,
  ALTER COLUMN working_days_of_week SET DEFAULT ARRAY[1,2,3,4,5]::smallint[],
  ALTER COLUMN working_days_of_week SET NOT NULL;

COMMENT ON COLUMN public.users.working_days IS
  'Number of assigned working days per week (1 to 7). Must match cardinality(working_days_of_week).';
COMMENT ON COLUMN public.users.working_days_of_week IS
  'Specific assigned working days of the week using PostgreSQL/JS DOW encoding: 0=Sunday .. 6=Saturday.';

-- ============================================================================
-- 2. NORMALIZATION TRIGGER & CHECK CONSTRAINTS ON public.users
-- ============================================================================

CREATE OR REPLACE FUNCTION public.normalize_and_validate_user_working_days()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean smallint[];
  v_count integer;
BEGIN
  -- Default working_days if omitted
  IF NEW.working_days IS NULL THEN
    NEW.working_days := 5;
  END IF;

  -- If working_days_of_week is omitted on INSERT, derive sensible default from working_days
  IF TG_OP = 'INSERT' AND NEW.working_days_of_week IS NULL THEN
    IF NEW.working_days = 6 THEN
      NEW.working_days_of_week := ARRAY[1,2,3,4,5,6]::smallint[];
    ELSIF NEW.working_days = 7 THEN
      NEW.working_days_of_week := ARRAY[0,1,2,3,4,5,6]::smallint[];
    ELSE
      NEW.working_days := 5;
      NEW.working_days_of_week := ARRAY[1,2,3,4,5]::smallint[];
    END IF;
  END IF;

  IF NEW.working_days < 1 OR NEW.working_days > 7 OR NEW.working_days <> floor(NEW.working_days) THEN
    RAISE EXCEPTION 'working_days must be a whole number between 1 and 7 (got %).', NEW.working_days
      USING ERRCODE = '22023';
  END IF;

  IF NEW.working_days_of_week IS NULL OR cardinality(NEW.working_days_of_week) = 0 THEN
    RAISE EXCEPTION 'working_days_of_week must contain at least one day.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (NEW.working_days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[]) THEN
    RAISE EXCEPTION 'working_days_of_week may only contain values between 0 (Sunday) and 6 (Saturday).'
      USING ERRCODE = '22023';
  END IF;

  -- Sort ascending and deduplicate
  SELECT array_agg(DISTINCT d ORDER BY d)
    INTO v_clean
  FROM unnest(NEW.working_days_of_week) AS d;

  NEW.working_days_of_week := v_clean;
  v_count := COALESCE(cardinality(v_clean), 0);

  IF v_count <> NEW.working_days::integer THEN
    RAISE EXCEPTION 'Selected working days count (%) must match working_days (%).', v_count, NEW.working_days::integer
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_05_normalize_user_working_days ON public.users;
CREATE TRIGGER trg_05_normalize_user_working_days
  BEFORE INSERT OR UPDATE OF working_days, working_days_of_week ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_and_validate_user_working_days();

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_working_days_range_check,
  DROP CONSTRAINT IF EXISTS users_working_days_of_week_valid_check;

ALTER TABLE public.users
  ADD CONSTRAINT users_working_days_range_check
    CHECK (working_days >= 1 AND working_days <= 7 AND working_days = floor(working_days)),
  ADD CONSTRAINT users_working_days_of_week_valid_check
    CHECK (
      working_days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[]
      AND cardinality(working_days_of_week) = working_days::integer
    );

-- ============================================================================
-- 3. HELPER FUNCTION: public.is_user_working_day()
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_user_working_day(
  p_tenant_id uuid,
  p_user_id uuid,
  p_date date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days smallint[];
  v_dow smallint;
BEGIN
  IF p_user_id IS NULL OR p_date IS NULL THEN
    RETURN true;
  END IF;

  SELECT u.working_days_of_week
    INTO v_days
  FROM public.users u
  WHERE u.id = p_user_id
    AND (p_tenant_id IS NULL OR u.tenant_id = p_tenant_id)
  LIMIT 1;

  IF v_days IS NULL OR cardinality(v_days) = 0 THEN
    v_days := ARRAY[1,2,3,4,5]::smallint[];
  END IF;

  v_dow := EXTRACT(DOW FROM p_date)::smallint;
  RETURN v_dow = ANY(v_days);
END;
$$;

-- ============================================================================
-- 4. ENFORCE NON-WORKING DAY LOG RESTRICTION ON public.daily_logs
-- ============================================================================
-- Blocks INSERT and log_date UPDATE on non-working days for ALL roles (including
-- admins and HR), unless the target user has overtime_enabled = true.

CREATE OR REPLACE FUNCTION public.prevent_daily_log_on_non_working_day()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_working_days_of_week smallint[];
  v_overtime_enabled boolean := false;
  v_dow smallint;
BEGIN
  -- On UPDATE, only enforce if log_date or user_id is actually changing
  IF TG_OP = 'UPDATE'
     AND OLD.log_date IS NOT DISTINCT FROM NEW.log_date
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
  THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS NULL OR NEW.log_date IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT u.working_days_of_week, COALESCE(u.overtime_enabled, false)
    INTO v_working_days_of_week, v_overtime_enabled
  FROM public.users u
  WHERE u.id = NEW.user_id
  LIMIT 1;

  -- Keep Overtime Enabled synced with the custom working-days schedule
  IF v_overtime_enabled THEN
    RETURN NEW;
  END IF;

  IF v_working_days_of_week IS NULL OR cardinality(v_working_days_of_week) = 0 THEN
    v_working_days_of_week := ARRAY[1,2,3,4,5]::smallint[];
  END IF;

  v_dow := EXTRACT(DOW FROM NEW.log_date)::smallint;

  IF NOT (v_dow = ANY(v_working_days_of_week)) THEN
    RAISE EXCEPTION 'Cannot add work logs on a non-working day (%).', NEW.log_date
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_daily_log_on_non_working_day ON public.daily_logs;
CREATE TRIGGER trg_prevent_daily_log_on_non_working_day
  BEFORE INSERT OR UPDATE OF log_date, user_id ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_daily_log_on_non_working_day();

-- ============================================================================
-- 5. UPDATE ATTENDANCE LATENESS TRIGGERS TO USE working_days_of_week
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
  v_existing_count integer;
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

  -- Skip non-working days based on user's assigned working_days_of_week
  IF NOT public.is_user_working_day(NEW.tenant_id, NEW.user_id, NEW.date) THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

  -- Skip tenant holidays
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

  SELECT EXISTS (
    SELECT 1
    FROM public.holidays h
    WHERE h.tenant_id = p_tenant_id
      AND h.date = p_date
  ) INTO v_is_holiday;

  IF public.is_user_working_day(p_tenant_id, p_user_id, p_date) AND NOT v_is_holiday THEN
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
     AND OLD.working_days_of_week IS NOT DISTINCT FROM NEW.working_days_of_week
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
  AFTER UPDATE OF shift_start, shift_end, has_custom_shift, working_days, working_days_of_week ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.on_user_shift_or_working_days_change();
