-- Rollback for migrations/20271221000000_daily_capacity_limits.sql
-- Removes the triggers and functions that migration added. No existing function was modified,
-- so nothing needs restoring. leave_requests / remote_work_requests rows are NOT touched.

DROP TRIGGER IF EXISTS trg_zz_daily_capacity ON public.leave_requests;
DROP TRIGGER IF EXISTS trg_zz_daily_capacity ON public.remote_work_requests;

DROP FUNCTION IF EXISTS public.trg_fn_enforce_daily_capacity();
DROP FUNCTION IF EXISTS public.get_capacity_full_dates(text, date, date, uuid);
DROP FUNCTION IF EXISTS public._capacity_full_dates(uuid, text, date, date, uuid);

-- Optional: remove the admin settings too (otherwise they just sit unused).
-- DELETE FROM public.system_settings
-- WHERE key IN ('leave_capacity_enabled', 'leave_capacity_max', 'remote_capacity_enabled', 'remote_capacity_max');
