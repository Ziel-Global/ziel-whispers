-- ============================================================================
-- Rollback for Chunk 5 (E1-T04): Flexible Clock-In, Split Shifts & Self-Extension
-- ============================================================================

DROP FUNCTION IF EXISTS public.extend_attendance_session(UUID, INTEGER, INTEGER, TIMESTAMPTZ, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.clock_in_session(TEXT, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT);
