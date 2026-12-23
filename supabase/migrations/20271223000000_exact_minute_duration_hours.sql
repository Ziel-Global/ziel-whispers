-- ============================================================================
-- Exact Minute-Precision Work Log Durations (1h 20m support)
-- ----------------------------------------------------------------------------
-- Widens `daily_logs.hours` and `task_timer_sessions.logged_hours` from
-- NUMERIC(4,2) to NUMERIC(6,4) so minute-exact durations (e.g., 1h 20m =
-- 1.3333h, 1m = 0.0167h) store and sum without 2-decimal truncation drift.
-- Also ensures any legacy `hours >= 0.25` check constraint is relaxed to
-- allow logs down to 1 minute (`hours > 0 AND hours <= 24`).
-- ============================================================================

-- 1. Widen daily_logs.hours to NUMERIC(6,4)
ALTER TABLE public.daily_logs
  ALTER COLUMN hours TYPE NUMERIC(6,4);

-- 2. Widen task_timer_sessions.logged_hours to NUMERIC(6,4)
ALTER TABLE public.task_timer_sessions
  ALTER COLUMN logged_hours TYPE NUMERIC(6,4);

-- 2b. Widen tasks.estimated_hours to NUMERIC(8,4) for exact minute estimates (e.g. 1h 20m = 1.3333h)
ALTER TABLE public.tasks
  ALTER COLUMN estimated_hours TYPE NUMERIC(8,4);

-- 3. Drop any legacy CHECK constraint on daily_logs.hours that enforces >= 0.25
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.daily_logs'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%hours%'
      AND pg_get_constraintdef(oid) LIKE '%0.25%'
  LOOP
    EXECUTE format('ALTER TABLE public.daily_logs DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

-- 4. Enforce clean positive duration range (1 minute up to 24 hours)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.daily_logs'::regclass
      AND conname = 'daily_logs_hours_positive_range_check'
  ) THEN
    ALTER TABLE public.daily_logs
      ADD CONSTRAINT daily_logs_hours_positive_range_check
      CHECK (hours > 0 AND hours <= 24);
  END IF;
END;
$$;
