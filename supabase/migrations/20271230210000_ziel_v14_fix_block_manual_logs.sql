-- ============================================================================
-- Ziel One (v1.4) — No hand-typed logs (E1-T07, Sec. 2, 6, 12.1, B73, S22)
-- ----------------------------------------------------------------------------
-- Depends On: 20271230200000 (edit_draft_log). Run it only after api-logs is
-- deployed: the older api-logs writes drafts straight to the table.
--
-- Nobody can insert or change their own log directly. The log commands
-- (save_quick_log, switch_task_timer, edit_draft_log, submit_work_logs) still
-- can, and managers can still add a log for someone else.
-- RESTRICTIVE rules are added on top, so the existing rules stay as they are.
-- ============================================================================

DROP POLICY IF EXISTS "no_direct_insert_of_own_logs" ON public.daily_logs;
CREATE POLICY "no_direct_insert_of_own_logs"
  ON public.daily_logs AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (user_id <> auth.uid());

DROP POLICY IF EXISTS "no_direct_update_of_own_logs" ON public.daily_logs;
CREATE POLICY "no_direct_update_of_own_logs"
  ON public.daily_logs AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (user_id <> auth.uid())
  WITH CHECK (user_id <> auth.uid());
