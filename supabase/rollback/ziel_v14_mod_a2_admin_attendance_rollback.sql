-- ============================================================================
-- Rollback for Chunk 7 (E2-T10a): Admin Attendance Termination & Corrections
-- ============================================================================

DROP FUNCTION IF EXISTS public.admin_correct_attendance(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, JSONB, TEXT, TEXT, INTEGER, TEXT);
DROP FUNCTION IF EXISTS public.admin_terminate_attendance(UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT);
