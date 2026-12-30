-- ============================================================================
-- Rollback for Chunk 6 (E1-T05): Clock-Out Grace Window, Breaks & Sign-Out Safe Pause
-- ============================================================================

DROP FUNCTION IF EXISTS public.safe_pause_on_signout(TEXT);
DROP FUNCTION IF EXISTS public.end_break(UUID, TEXT);
DROP FUNCTION IF EXISTS public.start_break(UUID, INTEGER, TEXT);
DROP FUNCTION IF EXISTS public.close_with_missed_log(UUID, INTEGER, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.confirm_clock_out(UUID, INTEGER, TEXT, BOOLEAN, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.preview_clock_out(UUID);
