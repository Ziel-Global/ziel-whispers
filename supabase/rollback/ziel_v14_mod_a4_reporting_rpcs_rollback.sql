-- ============================================================================
-- Rollback for Chunk 9B (E1-T12): Canonical Reporting RPCs & Ops Monitoring
-- ============================================================================

DROP FUNCTION IF EXISTS public.get_ops_monitoring_summary();
DROP FUNCTION IF EXISTS public.report_project_effort(DATE, DATE, UUID);
DROP FUNCTION IF EXISTS public.report_compliance_and_exceptions(DATE, DATE, TEXT);
DROP FUNCTION IF EXISTS public.report_attendance_vs_work(DATE, DATE, TEXT, UUID);
DROP FUNCTION IF EXISTS public._split_interval_by_local_date(TIMESTAMPTZ, TIMESTAMPTZ, TEXT);
