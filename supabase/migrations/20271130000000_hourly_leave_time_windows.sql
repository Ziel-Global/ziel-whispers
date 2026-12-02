-- Migration: Hourly Leave Time Windows, Auto Clock-Out, Daily Hours Cap, & Lateness Recalculation
-- ---------------------------------------------------------------------------------------------
-- 1. Schema updates:
--    - leave_requests: change hours to numeric(4,2), add start_time & end_time (TIME)
--    - attendance: add clockout_reason, clockout_leave_request_id, leave_overlap_flagged, leave_overlap_notes
--    - daily_logs: add hours_cap_flagged, hours_cap_flag_reason
-- 2. Time-window & shift helpers (Asia/Karachi server time, multi-tenant safe)
-- 3. Leave request validation & overlap prevention trigger (15-min steps, overnight, back-to-back allowed, legacy safe)
-- 4. Updated clock-in & daily log blockers (start <= now < end, admin corrections preserved)
-- 5. Daily regular hours cap enforcement trigger (draft + submitted, overtime allowed, late-approval flagging)
-- 6. Server-side hourly leave auto clock-out function + every-minute pg_cron job (idempotent, tenant-safe)
-- 7. Lateness calculation & recalculation on leave approval/edit/cancellation (joins back-to-back leaves)
-- 8. Server time RPC (get_server_time_pkt) & updated get_dashboard_team_today (PKT default date, window-aware)

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

-- Allow fractional hours (15-minute steps: 0.25, 0.50, 0.75, etc.)
ALTER TABLE public.leave_requests
  ALTER COLUMN hours TYPE numeric(4,2) USING hours::numeric(4,2);

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS start_time time NULL,
  ADD COLUMN IF NOT EXISTS end_time time NULL;

-- Separate hourly leave auto clock-out from forgot-to-clock-out compliance flow
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS clockout_reason text NULL,
  ADD COLUMN IF NOT EXISTS clockout_leave_request_id uuid NULL REFERENCES public.leave_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS leave_overlap_flagged boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS leave_overlap_notes text NULL;

-- Flagging for daily logs exceeding cap due to late-approved hourly leave
ALTER TABLE public.daily_logs
  ADD COLUMN IF NOT EXISTS hours_cap_flagged boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hours_cap_flag_reason text NULL;

-- Helpful indexes for multi-tenant hourly leave queries & cron job
CREATE INDEX IF NOT EXISTS idx_leave_requests_tenant_user_status_dates
  ON public.leave_requests (tenant_id, user_id, status, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_attendance_open_sessions_tenant_user
  ON public.attendance (tenant_id, user_id, clock_in)
  WHERE clock_out IS NULL AND clock_in IS NOT NULL;

-- ============================================================================
-- 2. SERVER TIME & WINDOW HELPERS (Asia/Karachi)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_server_time_pkt()
RETURNS TABLE (
  server_now timestamptz,
  pkt_date date,
  pkt_time time
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    now() AS server_now,
    (now() AT TIME ZONE 'Asia/Karachi')::date AS pkt_date,
    (now() AT TIME ZONE 'Asia/Karachi')::time AS pkt_time;
$$;

REVOKE ALL ON FUNCTION public.get_server_time_pkt() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_server_time_pkt() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_leave_window_tstz(
  p_start_date date,
  p_start_time time,
  p_end_time time
)
RETURNS TABLE (
  win_start timestamptz,
  win_end timestamptz
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_end_date date;
BEGIN
  IF p_start_date IS NULL OR p_start_time IS NULL OR p_end_time IS NULL THEN
    RETURN;
  END IF;

  -- Overnight window when end_time <= start_time rolls over to start_date + 1
  IF p_end_time > p_start_time THEN
    v_end_date := p_start_date;
  ELSE
    v_end_date := p_start_date + 1;
  END IF;

  win_start := (p_start_date + p_start_time) AT TIME ZONE 'Asia/Karachi';
  win_end := (v_end_date + p_end_time) AT TIME ZONE 'Asia/Karachi';
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_shift_window(
  p_tenant_id uuid,
  p_user_id uuid,
  p_date date
)
RETURNS TABLE (
  shift_start_ts timestamptz,
  shift_end_ts timestamptz,
  shift_hours numeric(5,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_custom boolean;
  v_shift_start time;
  v_shift_end time;
  v_end_date date;
BEGIN
  SELECT u.has_custom_shift, u.shift_start::time, u.shift_end::time
    INTO v_has_custom, v_shift_start, v_shift_end
  FROM public.users u
  WHERE u.id = p_user_id
    AND u.tenant_id = p_tenant_id;

  IF NOT COALESCE(v_has_custom, false) OR v_shift_start IS NULL THEN
    SELECT s.value::time INTO v_shift_start
    FROM public.system_settings s
    WHERE s.tenant_id = p_tenant_id AND s.key = 'default_shift_start'
    LIMIT 1;
    IF v_shift_start IS NULL THEN
      v_shift_start := '09:00'::time;
    END IF;
  END IF;

  IF NOT COALESCE(v_has_custom, false) OR v_shift_end IS NULL THEN
    SELECT s.value::time INTO v_shift_end
    FROM public.system_settings s
    WHERE s.tenant_id = p_tenant_id AND s.key = 'default_shift_end'
    LIMIT 1;
    IF v_shift_end IS NULL THEN
      v_shift_end := '18:00'::time;
    END IF;
  END IF;

  IF v_shift_end > v_shift_start THEN
    v_end_date := p_date;
  ELSE
    v_end_date := p_date + 1;
  END IF;

  shift_start_ts := (p_date + v_shift_start) AT TIME ZONE 'Asia/Karachi';
  shift_end_ts := (v_end_date + v_shift_end) AT TIME ZONE 'Asia/Karachi';
  shift_hours := ROUND((EXTRACT(EPOCH FROM (shift_end_ts - shift_start_ts)) / 3600.0)::numeric, 2);
  RETURN NEXT;
END;
$$;

-- Returns total approved timed hourly leave hours overlapping the employee's shift on p_date.
-- Legacy hourly records (start_time IS NULL OR end_time IS NULL) are intentionally ignored.
CREATE OR REPLACE FUNCTION public.get_approved_leave_hours_in_shift(
  p_tenant_id uuid,
  p_user_id uuid,
  p_date date
)
RETURNS numeric(5,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shift_start timestamptz;
  v_shift_end timestamptz;
  v_shift_hours numeric(5,2);
  v_overlap_secs numeric := 0;
  v_rec record;
  v_ov_start timestamptz;
  v_ov_end timestamptz;
BEGIN
  SELECT sw.shift_start_ts, sw.shift_end_ts, sw.shift_hours
    INTO v_shift_start, v_shift_end, v_shift_hours
  FROM public.get_user_shift_window(p_tenant_id, p_user_id, p_date) sw;

  IF v_shift_start IS NULL OR v_shift_end IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    SELECT w.win_start, w.win_end
    FROM public.leave_requests lr
    CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
    WHERE lr.tenant_id = p_tenant_id
      AND lr.user_id = p_user_id
      AND lr.status = 'approved'
      AND lr.start_time IS NOT NULL
      AND lr.end_time IS NOT NULL
      AND lr.start_date BETWEEN (p_date - 1) AND (p_date + 1)
  LOOP
    v_ov_start := GREATEST(v_shift_start, v_rec.win_start);
    v_ov_end := LEAST(v_shift_end, v_rec.win_end);
    IF v_ov_end > v_ov_start THEN
      v_overlap_secs := v_overlap_secs + EXTRACT(EPOCH FROM (v_ov_end - v_ov_start));
    END IF;
  END LOOP;

  RETURN LEAST(v_shift_hours, ROUND((v_overlap_secs / 3600.0)::numeric, 2));
END;
$$;

-- ============================================================================
-- 3. LEAVE REQUEST VALIDATION & OVERLAP PREVENTION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_leave_request_times_and_overlap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_hourly boolean;
  v_is_legacy_update boolean := false;
  v_start_mins integer;
  v_end_mins integer;
  v_dur_mins integer;
  v_new_range tstzrange;
  v_conflict_exists boolean := false;
BEGIN
  -- Detect legacy hourly leave update (no times before and no times after)
  IF TG_OP = 'UPDATE'
     AND OLD.hours IS NOT NULL
     AND OLD.start_time IS NULL
     AND OLD.end_time IS NULL
     AND NEW.start_time IS NULL
     AND NEW.end_time IS NULL
  THEN
    v_is_legacy_update := true;
  END IF;

  v_is_hourly := (NEW.start_time IS NOT NULL OR NEW.end_time IS NOT NULL OR NEW.hours IS NOT NULL);

  IF v_is_hourly AND NOT v_is_legacy_update THEN
    -- New hourly requests (or edits setting times) require both start_time and end_time
    IF NEW.start_time IS NULL OR NEW.end_time IS NULL THEN
      RAISE EXCEPTION 'Hourly leave requires both start_time and end_time.'
        USING ERRCODE = 'P0001';
    END IF;

    -- Hourly leave applies to a single start date (end_date = start_date even if overnight)
    IF NEW.end_date IS DISTINCT FROM NEW.start_date THEN
      RAISE EXCEPTION 'Hourly leave must use a single date (start_date = end_date; use start date if overnight).'
        USING ERRCODE = 'P0001';
    END IF;

    -- Enforce exact 15-minute steps with zero seconds
    IF EXTRACT(SECOND FROM NEW.start_time) <> 0
       OR (EXTRACT(MINUTE FROM NEW.start_time)::integer % 15) <> 0
       OR EXTRACT(SECOND FROM NEW.end_time) <> 0
       OR (EXTRACT(MINUTE FROM NEW.end_time)::integer % 15) <> 0
    THEN
      RAISE EXCEPTION 'Hourly leave start and end times must be in 15-minute increments.'
        USING ERRCODE = 'P0001';
    END IF;

    IF NEW.start_time = NEW.end_time THEN
      RAISE EXCEPTION 'Hourly leave end time must differ from start time.'
        USING ERRCODE = 'P0001';
    END IF;

    -- System calculates duration automatically (supports overnight windows)
    v_start_mins := EXTRACT(HOUR FROM NEW.start_time)::integer * 60 + EXTRACT(MINUTE FROM NEW.start_time)::integer;
    v_end_mins := EXTRACT(HOUR FROM NEW.end_time)::integer * 60 + EXTRACT(MINUTE FROM NEW.end_time)::integer;
    IF v_end_mins > v_start_mins THEN
      v_dur_mins := v_end_mins - v_start_mins;
    ELSE
      v_dur_mins := (1440 - v_start_mins) + v_end_mins;
    END IF;

    NEW.hours := ROUND((v_dur_mins / 60.0)::numeric, 2);
    NEW.days_count := 0;
  END IF;

  -- Overlap check for pending or approved requests (serialized per tenant + user)
  IF NEW.status IN ('pending', 'approved') AND NOT v_is_legacy_update THEN
    PERFORM pg_advisory_xact_lock(
      hashtext('leave_overlap:' || COALESCE(NEW.tenant_id::text, '') || ':' || COALESCE(NEW.user_id::text, ''))
    );

    IF NEW.start_time IS NOT NULL AND NEW.end_time IS NOT NULL THEN
      SELECT tstzrange(w.win_start, w.win_end, '[)')
        INTO v_new_range
      FROM public.get_leave_window_tstz(NEW.start_date, NEW.start_time, NEW.end_time) w;
    ELSE
      -- Full-day leave spans [start_date 00:00 PKT, (end_date + 1) 00:00 PKT)
      v_new_range := tstzrange(
        (NEW.start_date::timestamp) AT TIME ZONE 'Asia/Karachi',
        ((NEW.end_date + 1)::timestamp) AT TIME ZONE 'Asia/Karachi',
        '[)'
      );
    END IF;

    -- Check against existing pending/approved full-day and timed hourly leaves
    SELECT EXISTS (
      SELECT 1
      FROM public.leave_requests lr
      WHERE lr.tenant_id = NEW.tenant_id
        AND lr.user_id = NEW.user_id
        AND lr.id IS DISTINCT FROM NEW.id
        AND lr.status IN ('pending', 'approved')
        AND (
          -- Existing full-day leave
          (
            lr.hours IS NULL
            AND tstzrange(
              (lr.start_date::timestamp) AT TIME ZONE 'Asia/Karachi',
              ((lr.end_date + 1)::timestamp) AT TIME ZONE 'Asia/Karachi',
              '[)'
            ) && v_new_range
          )
          OR
          -- Existing timed hourly leave (half-open '[)' allows back-to-back slots)
          (
            lr.start_time IS NOT NULL
            AND lr.end_time IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) ew
              WHERE tstzrange(ew.win_start, ew.win_end, '[)') && v_new_range
            )
          )
        )
    ) INTO v_conflict_exists;

    IF v_conflict_exists THEN
      RAISE EXCEPTION 'This leave request overlaps with an existing pending or approved leave.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_leave_request_times_and_overlap ON public.leave_requests;
CREATE TRIGGER trg_validate_leave_request_times_and_overlap
  BEFORE INSERT OR UPDATE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_leave_request_times_and_overlap();

-- ============================================================================
-- 4. CLOCK-IN BLOCKER (Full-day + Hourly [start, end) in PKT server time)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_clock_in_on_approved_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_privileged boolean := false;
  v_now timestamptz := now();
  v_has_full_day_leave boolean := false;
  v_hourly_leave record;
BEGIN
  -- Only enforce when a clock_in timestamp is being set (new row or transitioning from NULL)
  IF NEW.clock_in IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.clock_in IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Allow system/service-role and authorized admin/hr_manager corrections in the same tenant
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
  ) INTO v_is_privileged;

  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  -- 1. Full-day approved leave check (unchanged behavior)
  SELECT EXISTS (
    SELECT 1
    FROM public.leave_requests lr
    WHERE lr.tenant_id = NEW.tenant_id
      AND lr.user_id = NEW.user_id
      AND lr.status = 'approved'
      AND lr.hours IS NULL
      AND COALESCE(lr.days_count, 1) > 0
      AND lr.start_date <= NEW.date
      AND lr.end_date >= NEW.date
  ) INTO v_has_full_day_leave;

  IF v_has_full_day_leave THEN
    RAISE EXCEPTION 'Clock-in is not allowed on an approved full-day leave (%).', NEW.date
      USING ERRCODE = 'P0001';
  END IF;

  -- 2. Timed hourly leave check: block strictly when start <= now < end (or clock_in inside [start, end))
  -- Legacy hourly records without times (start_time IS NULL) do NOT block.
  SELECT lr.start_time, lr.end_time
    INTO v_hourly_leave
  FROM public.leave_requests lr
  CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
  WHERE lr.tenant_id = NEW.tenant_id
    AND lr.user_id = NEW.user_id
    AND lr.status = 'approved'
    AND lr.start_time IS NOT NULL
    AND lr.end_time IS NOT NULL
    AND lr.start_date BETWEEN ((v_now AT TIME ZONE 'Asia/Karachi')::date - 1)
                          AND ((v_now AT TIME ZONE 'Asia/Karachi')::date + 1)
    AND (
      (w.win_start <= v_now AND v_now < w.win_end)
      OR (w.win_start <= NEW.clock_in AND NEW.clock_in < w.win_end)
    )
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Clock-in is not allowed during your approved hourly leave (% - % PKT).',
      to_char(v_hourly_leave.start_time, 'HH24:MI'),
      to_char(v_hourly_leave.end_time, 'HH24:MI')
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 5. WORK LOG BLOCKER & DAILY REGULAR HOURS CAP ENFORCEMENT
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_daily_log_on_approved_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_user_id uuid;
  v_log_date date;
  v_is_admin_actor boolean := false;
  v_now timestamptz := now();
  v_has_full_day_leave boolean := false;
  v_hourly_leave record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_user_id := OLD.user_id;
    v_log_date := OLD.log_date;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_user_id := NEW.user_id;
    v_log_date := NEW.log_date;
  END IF;

  -- Allow system/service-role operations
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Keep authorized admin/hr_manager corrections, reviews, comments, and locking on other users' logs
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.tenant_id = v_tenant_id
      AND u.role IN ('admin', 'hr_manager')
  ) INTO v_is_admin_actor;

  IF v_is_admin_actor AND auth.uid() <> v_user_id THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Also allow admin/hr_manager updating only review/lock metadata on any log
  IF v_is_admin_actor AND TG_OP = 'UPDATE'
     AND OLD.hours IS NOT DISTINCT FROM NEW.hours
     AND OLD.log_date IS NOT DISTINCT FROM NEW.log_date
     AND OLD.status IS NOT DISTINCT FROM NEW.status
     AND OLD.description IS NOT DISTINCT FROM NEW.description
     AND OLD.project_id IS NOT DISTINCT FROM NEW.project_id
     AND OLD.task_id IS NOT DISTINCT FROM NEW.task_id
  THEN
    RETURN NEW;
  END IF;

  -- 1. Active approved timed hourly leave window blocks ALL of the user's own log actions (any log_date)
  --    strictly when start <= now < end (PKT server time).
  SELECT lr.start_time, lr.end_time
    INTO v_hourly_leave
  FROM public.leave_requests lr
  CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
  WHERE lr.tenant_id = v_tenant_id
    AND lr.user_id = v_user_id
    AND lr.status = 'approved'
    AND lr.start_time IS NOT NULL
    AND lr.end_time IS NOT NULL
    AND lr.start_date BETWEEN ((v_now AT TIME ZONE 'Asia/Karachi')::date - 1)
                          AND ((v_now AT TIME ZONE 'Asia/Karachi')::date + 1)
    AND w.win_start <= v_now
    AND v_now < w.win_end
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Work log actions are not allowed during your approved hourly leave (% - % PKT).',
      to_char(v_hourly_leave.start_time, 'HH24:MI'),
      to_char(v_hourly_leave.end_time, 'HH24:MI')
      USING ERRCODE = 'P0001';
  END IF;

  -- 2. Full-day approved leave check on INSERT or log_date change (unchanged behavior)
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.log_date IS DISTINCT FROM NEW.log_date) THEN
    IF NOT v_is_admin_actor THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.leave_requests lr
        WHERE lr.tenant_id = v_tenant_id
          AND lr.user_id = v_user_id
          AND lr.status = 'approved'
          AND lr.hours IS NULL
          AND COALESCE(lr.days_count, 1) > 0
          AND lr.start_date <= v_log_date
          AND lr.end_date >= v_log_date
      ) INTO v_has_full_day_leave;

      IF v_has_full_day_leave THEN
        RAISE EXCEPTION 'Work logs are not allowed on an approved full-day leave (%).', v_log_date
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_daily_log_on_approved_leave ON public.daily_logs;
CREATE TRIGGER trg_prevent_daily_log_on_approved_leave
  BEFORE INSERT OR UPDATE OR DELETE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_daily_log_on_approved_leave();

-- Daily Regular Hours Cap Trigger (fires on INSERT or UPDATE of daily_logs)
CREATE OR REPLACE FUNCTION public.enforce_daily_log_hours_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin_review boolean := false;
  v_shift_hours numeric(5,2);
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

  v_max_regular := GREATEST(0, COALESCE(v_shift_hours, 9) - v_leave_hours);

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

    RAISE EXCEPTION 'Regular work logs (%.2fh) exceed the %.2fh daily cap for % (%.2fh shift minus %.2fh approved hourly leave). Reduce regular hours or log excess as overtime if permitted.',
      v_new_total, v_max_regular, NEW.log_date, v_shift_hours, v_leave_hours
      USING ERRCODE = 'P0001';
  END IF;

  -- Within cap: clear any previous cap flag on this row
  NEW.hours_cap_flagged := false;
  NEW.hours_cap_flag_reason := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_daily_log_hours_cap ON public.daily_logs;
CREATE TRIGGER trg_enforce_daily_log_hours_cap
  BEFORE INSERT OR UPDATE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_daily_log_hours_cap();

-- ============================================================================
-- 6. LATENESS CALCULATION & RECALCULATION (Joins back-to-back leaves)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_effective_shift_start(
  p_tenant_id uuid,
  p_user_id uuid,
  p_date date
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_start timestamptz;
  v_rec record;
BEGIN
  SELECT sw.shift_start_ts INTO v_effective_start
  FROM public.get_user_shift_window(p_tenant_id, p_user_id, p_date) sw;

  IF v_effective_start IS NULL THEN
    RETURN NULL;
  END IF;

  -- Chain approved timed hourly leaves covering shift start (including back-to-back leaves)
  FOR v_rec IN
    SELECT w.win_start, w.win_end
    FROM public.leave_requests lr
    CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
    WHERE lr.tenant_id = p_tenant_id
      AND lr.user_id = p_user_id
      AND lr.status = 'approved'
      AND lr.start_time IS NOT NULL
      AND lr.end_time IS NOT NULL
      AND lr.start_date BETWEEN (p_date - 1) AND (p_date + 1)
    ORDER BY w.win_start ASC
  LOOP
    IF v_rec.win_start <= v_effective_start AND v_rec.win_end > v_effective_start THEN
      v_effective_start := v_rec.win_end;
    END IF;
  END LOOP;

  RETURN v_effective_start;
END;
$$;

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
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.clock_in IS NOT DISTINCT FROM NEW.clock_in THEN
    RETURN NEW;
  END IF;

  IF NEW.clock_in IS NULL THEN
    RETURN NEW;
  END IF;

  -- Only apply lateness to the first clock-in of the day (returning after hourly leave is never marked late)
  SELECT count(*) INTO v_existing_count
  FROM public.attendance a
  WHERE a.tenant_id = NEW.tenant_id
    AND a.user_id = NEW.user_id
    AND a.date = NEW.date
    AND a.id IS DISTINCT FROM NEW.id
    AND a.clock_in IS NOT NULL
    AND a.clock_in < NEW.clock_in;

  IF v_existing_count > 0 THEN
    NEW.is_late := false;
    NEW.minutes_late := 0;
    NEW.hours_late := 0;
    RETURN NEW;
  END IF;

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

  SELECT s.value::integer INTO v_grace_minutes
  FROM public.system_settings s
  WHERE s.tenant_id = NEW.tenant_id AND s.key = 'late_grace_minutes'
  LIMIT 1;
  IF v_grace_minutes IS NULL THEN
    v_grace_minutes := 15;
  END IF;

  v_effective_start := public.compute_effective_shift_start(NEW.tenant_id, NEW.user_id, NEW.date);
  IF v_effective_start IS NULL THEN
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

-- Recalculates lateness for a user's first attendance session on p_date without creating/altering waivers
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
  v_grace_minutes integer := 15;
  v_effective_start timestamptz;
  v_total_late_minutes integer;
  v_is_late boolean := false;
  v_minutes_late integer := 0;
  v_hours_late numeric := 0;
BEGIN
  SELECT a.id, a.clock_in
    INTO v_first_att
  FROM public.attendance a
  WHERE a.tenant_id = p_tenant_id
    AND a.user_id = p_user_id
    AND a.date = p_date
    AND a.clock_in IS NOT NULL
  ORDER BY a.clock_in ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(u.working_days, 5)::integer INTO v_working_days
  FROM public.users u
  WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id;

  v_day_of_week := EXTRACT(ISODOW FROM p_date);
  IF NOT (v_day_of_week = 7 OR (v_day_of_week = 6 AND v_working_days = 5)) THEN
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
    AND tenant_id = p_tenant_id;
END;
$$;

-- ============================================================================
-- 7. AUTO CLOCK-OUT FOR APPROVED HOURLY LEAVES (Idempotent, Tenant-Safe)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.process_hourly_leave_attendance_single(
  p_leave_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lr record;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_now timestamptz := now();
  v_approved_at timestamptz;
  v_att record;
  v_clock_out_ts timestamptz;
  v_updated_count integer := 0;
BEGIN
  SELECT * INTO v_lr
  FROM public.leave_requests
  WHERE id = p_leave_id
    AND status = 'approved'
    AND start_time IS NOT NULL
    AND end_time IS NOT NULL;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT w.win_start, w.win_end INTO v_win_start, v_win_end
  FROM public.get_leave_window_tstz(v_lr.start_date, v_lr.start_time, v_lr.end_time) w;

  IF v_win_start IS NULL OR v_now < v_win_start THEN
    -- Leave window has not started yet
    RETURN 0;
  END IF;

  v_approved_at := COALESCE(v_lr.reviewed_at, v_lr.created_at);

  -- Case A: Approved AFTER the hourly leave window already ended -> DO NOT alter attendance; flag overlap
  IF v_approved_at >= v_win_end THEN
    UPDATE public.attendance a
    SET leave_overlap_flagged = true,
        leave_overlap_notes = format(
          'Late-approved hourly leave (%s - %s PKT on %s) overlapped this attendance session.',
          to_char(v_lr.start_time, 'HH24:MI'),
          to_char(v_lr.end_time, 'HH24:MI'),
          v_lr.start_date::text
        )
    WHERE a.tenant_id = v_lr.tenant_id
      AND a.user_id = v_lr.user_id
      AND a.clock_in IS NOT NULL
      AND a.clock_in < v_win_end
      AND COALESCE(a.clock_out, v_now) > v_win_start
      AND a.leave_overlap_flagged = false;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
    RETURN v_updated_count;
  END IF;

  -- Case B: Approved before leave ended -> auto clock-out any open session that started before win_end
  -- Sets clock_out = GREATEST(win_start, clock_in):
  --   - Clocked in before leave start -> exact leave start (even if job ran late)
  --   - Approved during window after clock-in -> later of leave start or clock-in
  FOR v_att IN
    SELECT a.id, a.clock_in, a.date
    FROM public.attendance a
    WHERE a.tenant_id = v_lr.tenant_id
      AND a.user_id = v_lr.user_id
      AND a.clock_in IS NOT NULL
      AND a.clock_out IS NULL
      AND a.clock_in < v_win_end
    FOR UPDATE SKIP LOCKED
  LOOP
    v_clock_out_ts := GREATEST(v_win_start, v_att.clock_in);

    UPDATE public.attendance
    SET clock_out = v_clock_out_ts,
        auto_clocked_out = false,
        clockout_reason = 'hourly_leave',
        clockout_leave_request_id = v_lr.id,
        notes = CASE
          WHEN notes IS NULL OR trim(notes) = '' THEN
            format('Auto clocked out for approved hourly leave (%s - %s PKT).',
              to_char(v_lr.start_time, 'HH24:MI'), to_char(v_lr.end_time, 'HH24:MI'))
          ELSE
            notes || E'\n' || format('Auto clocked out for approved hourly leave (%s - %s PKT).',
              to_char(v_lr.start_time, 'HH24:MI'), to_char(v_lr.end_time, 'HH24:MI'))
        END
    WHERE id = v_att.id
      AND tenant_id = v_lr.tenant_id
      AND clock_out IS NULL;

    IF FOUND THEN
      v_updated_count := v_updated_count + 1;

      INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
      VALUES (
        v_lr.tenant_id,
        NULL,
        'attendance.hourly_leave_clockout',
        'attendance',
        v_att.id::text,
        jsonb_build_object(
          'user_id', v_lr.user_id,
          'leave_request_id', v_lr.id,
          'clock_out_recorded', v_clock_out_ts,
          'leave_start', v_win_start,
          'leave_end', v_win_end,
          'attendance_date', v_att.date
        )
      );
    END IF;
  END LOOP;

  RETURN v_updated_count;
END;
$$;

-- Scheduled server-side job (safe to rerun, NEVER uses current_tenant_id())
CREATE OR REPLACE FUNCTION public.auto_clockout_for_hourly_leaves()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today_pkt date := (now() AT TIME ZONE 'Asia/Karachi')::date;
  v_rec record;
  v_total integer := 0;
BEGIN
  -- Scan approved timed hourly leaves from the last 2 days through today (catches overnight & delayed runs)
  FOR v_rec IN
    SELECT lr.id
    FROM public.leave_requests lr
    CROSS JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w
    WHERE lr.status = 'approved'
      AND lr.start_time IS NOT NULL
      AND lr.end_time IS NOT NULL
      AND lr.start_date BETWEEN (v_today_pkt - 2) AND v_today_pkt
      AND w.win_start <= now()
      AND EXISTS (
        SELECT 1
        FROM public.attendance a
        WHERE a.tenant_id = lr.tenant_id
          AND a.user_id = lr.user_id
          AND a.clock_in IS NOT NULL
          AND a.clock_out IS NULL
          AND a.clock_in < w.win_end
      )
  LOOP
    v_total := v_total + public.process_hourly_leave_attendance_single(v_rec.id);
  END LOOP;

  RETURN v_total;
END;
$$;

-- Flag or clear over-cap daily logs when hourly leave is approved/edited/cancelled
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

  v_max_regular := GREATEST(0, COALESCE(v_shift_hours, 9) - v_leave_hours);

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

-- Trigger on leave_requests to immediately handle attendance clock-out/flagging, lateness, and log cap flags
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

  -- On INSERT or UPDATE
  IF NEW.status = 'approved' AND NEW.start_time IS NOT NULL AND NEW.end_time IS NOT NULL THEN
    PERFORM public.process_hourly_leave_attendance_single(NEW.id);
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.start_date);
    PERFORM public.recalculate_attendance_lateness(NEW.tenant_id, NEW.user_id, NEW.start_date + 1);
    PERFORM public.reconcile_daily_logs_hours_cap(NEW.tenant_id, NEW.user_id, NEW.start_date);
    PERFORM public.reconcile_daily_logs_hours_cap(NEW.tenant_id, NEW.user_id, NEW.start_date + 1);
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND OLD.start_time IS NOT NULL AND OLD.end_time IS NOT NULL THEN
    -- Transitioned away from approved (cancelled/rejected) or edited
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date);
    PERFORM public.recalculate_attendance_lateness(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
    PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date);
    PERFORM public.reconcile_daily_logs_hours_cap(OLD.tenant_id, OLD.user_id, OLD.start_date + 1);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_leave_request_after_change ON public.leave_requests;
CREATE TRIGGER trg_on_leave_request_after_change
  AFTER INSERT OR UPDATE OR DELETE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.on_leave_request_after_change();

-- Schedule every-minute pg_cron job for hourly leave auto clock-out
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('hourly-leave-auto-clockout');
    EXCEPTION WHEN OTHERS THEN
    END;

    PERFORM cron.schedule(
      'hourly-leave-auto-clockout',
      '* * * * *',
      'SELECT public.auto_clockout_for_hourly_leaves();'
    );
  END IF;
END $$;

-- ============================================================================
-- 8. UPDATED get_dashboard_team_today (PKT Default Date, Window-Aware Hourly)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_dashboard_team_today(p_date date DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  full_name text,
  designation text,
  avatar_url text,
  role text,
  is_on_leave boolean,
  is_on_leave_from date,
  is_on_leave_to date,
  work_mode text,
  clock_in timestamptz,
  clock_out timestamptz,
  on_leave text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT
      COALESCE(p_date, (now() AT TIME ZONE 'Asia/Karachi')::date) AS target_date,
      (now() AT TIME ZONE 'Asia/Karachi')::date AS pkt_today,
      now() AS server_now
  ),
  user_attendance AS (
    SELECT DISTINCT ON (a.user_id)
      a.user_id,
      a.work_mode,
      a.clock_in,
      a.clock_out
    FROM public.attendance a
    CROSS JOIN params p
    WHERE a.date = p.target_date
      AND (a.tenant_id = public.current_tenant_id() OR public.platform_role() IS NOT NULL)
    ORDER BY a.user_id,
             (a.clock_out IS NULL AND a.clock_in IS NOT NULL) DESC,
             a.clock_in DESC NULLS LAST
  ),
  user_leaves AS (
    SELECT DISTINCT ON (lr.user_id)
      lr.user_id,
      CASE
        WHEN lr.start_time IS NOT NULL AND lr.end_time IS NOT NULL THEN
          format('Hourly Leave (%s - %s)', to_char(lr.start_time, 'HH24:MI'), to_char(lr.end_time, 'HH24:MI'))
        ELSE
          COALESCE(lt.name, 'On Leave')
      END AS leave_name
    FROM public.leave_requests lr
    CROSS JOIN params p
    LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
    LEFT JOIN LATERAL public.get_leave_window_tstz(lr.start_date, lr.start_time, lr.end_time) w ON (lr.start_time IS NOT NULL AND lr.end_time IS NOT NULL)
    WHERE lr.status = 'approved'
      AND (lr.tenant_id = public.current_tenant_id() OR public.platform_role() IS NOT NULL)
      AND (
        -- Full-day leave
        (lr.hours IS NULL AND COALESCE(lr.days_count, 1) > 0 AND p.target_date BETWEEN lr.start_date AND lr.end_date)
        OR
        -- Timed hourly leave: ONLY show as "On Leave" during its active window [start, end)
        (
          lr.start_time IS NOT NULL
          AND lr.end_time IS NOT NULL
          AND p.target_date = p.pkt_today
          AND w.win_start <= p.server_now
          AND p.server_now < w.win_end
        )
      )
    ORDER BY lr.user_id, (lr.hours IS NULL) DESC, lr.created_at DESC
  )
  SELECT
    u.id,
    u.full_name,
    u.designation,
    u.avatar_url,
    u.role,
    u.is_on_leave,
    u.is_on_leave_from,
    u.is_on_leave_to,
    ua.work_mode,
    ua.clock_in,
    ua.clock_out,
    COALESCE(
      ul.leave_name,
      CASE
        WHEN u.is_on_leave = true
         AND (u.is_on_leave_from IS NULL OR u.is_on_leave_from <= p.target_date)
         AND (u.is_on_leave_to IS NULL OR u.is_on_leave_to >= p.target_date)
        THEN 'On Leave'
        ELSE NULL
      END
    ) AS on_leave
  FROM public.users u
  CROSS JOIN params p
  LEFT JOIN user_attendance ua ON ua.user_id = u.id
  LEFT JOIN user_leaves ul ON ul.user_id = u.id
  WHERE (u.tenant_id = public.current_tenant_id() OR public.platform_role() IS NOT NULL)
    AND u.status = 'active'
    AND u.role = 'employee'
  ORDER BY u.full_name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_team_today(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_team_today(date) TO authenticated;
