-- Migration: Clean Up Orphaned Late-Penalty DB Functions Left Over After 20271127000000
-- -------------------------------------------------------------------------------------
-- Migration 20271127000000 reverted the old late arrival penalty & waiver columns/RPCs,
-- but left behind two orphaned functions that reference dropped columns/functions:
--   - public.get_user_late_summary(uuid, integer)
--   - public.trg_fn_sync_late_deductions()
--
-- Does NOT touch any existing data, audit_logs, or notifications.

DROP FUNCTION IF EXISTS public.get_user_late_summary(uuid, integer);
DROP FUNCTION IF EXISTS public.trg_fn_sync_late_deductions();
