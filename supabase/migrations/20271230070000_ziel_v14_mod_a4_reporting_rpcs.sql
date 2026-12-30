-- ============================================================================
-- Ziel One — Chunk 9 (E1-T12): Canonical Exact-Second Reporting RPCs & Ops
-- Monitoring Summary
-- ----------------------------------------------------------------------------
-- Implements local-midnight interval splitting in IANA time zones, exact
-- integer-second aggregation, N/A (NULL) compliance on zero denominator,
-- negative unallocated integrity flags, and overdue-cutoff ops health checks.
-- Depends On: Chunk 1–7, Chunk 9A (E1-T11)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Pure Helper: Split [p_start, p_end) Across Local Midnight Boundaries
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._split_interval_by_local_date(
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ,
  p_tz TEXT DEFAULT 'Asia/Karachi'
)
RETURNS TABLE (
  local_date DATE,
  seconds INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz TEXT := COALESCE(NULLIF(btrim(p_tz), ''), 'Asia/Karachi');
  v_cur TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_cur_date DATE;
  v_next_midnight TIMESTAMPTZ;
  v_seg_end TIMESTAMPTZ;
  v_secs INTEGER;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
    v_tz := 'Asia/Karachi';
  END IF;

  v_cur := date_trunc('second', p_start);
  v_end := date_trunc('second', p_end);

  WHILE v_cur < v_end LOOP
    v_cur_date := (v_cur AT TIME ZONE v_tz)::date;
    v_next_midnight := ((v_cur_date + 1)::timestamp AT TIME ZONE v_tz);

    -- Safety guard against any pathological DST edge
    IF v_next_midnight <= v_cur THEN
      v_next_midnight := v_cur + interval '1 day';
    END IF;

    v_seg_end := LEAST(v_end, v_next_midnight);
    v_secs := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_seg_end - v_cur)))::INTEGER);

    IF v_secs > 0 THEN
      local_date := v_cur_date;
      seconds := v_secs;
      RETURN NEXT;
    END IF;

    v_cur := v_seg_end;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public._split_interval_by_local_date(TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._split_interval_by_local_date(TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Canonical Report 1: Attendance vs. Work (Exact Seconds + Local Midnight Split)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_attendance_vs_work(
  p_from DATE,
  p_to DATE,
  p_department TEXT DEFAULT NULL,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_now TIMESTAMPTZ := public._server_now();
  v_rows JSONB := '[]'::jsonb;
  v_totals JSONB := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Manager or administrator access required for reports.');
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Valid from and to dates are required (from <= to).');
  END IF;

  WITH scoped_users AS (
    SELECT u.id, u.full_name, u.department, u.designation, u.role
    FROM public.users u
    WHERE u.tenant_id = v_tenant_id
      AND u.role IN ('employee', 'hr_manager', 'project_manager')
      AND (p_user_id IS NULL OR u.id = p_user_id)
      AND (NULLIF(btrim(COALESCE(p_department, '')), '') IS NULL OR lower(btrim(COALESCE(u.department, ''))) = lower(btrim(p_department)))
      AND public._can_supervise_employee(v_actor_id, u.id)
  ),
  att_segments AS (
    SELECT
      a.user_id,
      a.id AS attendance_id,
      a.iana_timezone,
      a.closure_reason,
      s.local_date,
      s.seconds
    FROM public.attendance a
    JOIN scoped_users su ON su.id = a.user_id
    CROSS JOIN LATERAL public._split_interval_by_local_date(
      a.clock_in,
      COALESCE(
        a.effective_end_at,
        a.clock_out,
        LEAST(v_now, COALESCE(a.confirmed_end_at, v_now), COALESCE(a.max_end_at, v_now))
      ),
      COALESCE(a.iana_timezone, 'Asia/Karachi')
    ) s
    WHERE a.tenant_id = v_tenant_id
      AND a.clock_in IS NOT NULL
      AND a.date >= (p_from - 2)
      AND a.date <= (p_to + 1)
      AND s.local_date BETWEEN p_from AND p_to
  ),
  att_by_day AS (
    SELECT
      user_id,
      local_date,
      SUM(seconds)::INTEGER AS gross_attendance_seconds,
      COUNT(DISTINCT attendance_id)::INTEGER AS session_count,
      MAX(iana_timezone) AS iana_timezone,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'AUTO_CUTOFF')::INTEGER AS auto_cutoff_sessions,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'EXCEPTION_CLOSURE')::INTEGER AS exception_closure_sessions,
      COUNT(DISTINCT attendance_id) FILTER (WHERE closure_reason = 'ADMIN_TERMINATION')::INTEGER AS admin_terminated_sessions
    FROM att_segments
    GROUP BY user_id, local_date
  ),
  brk_by_day AS (
    SELECT
      b.user_id,
      s.local_date,
      SUM(s.seconds)::INTEGER AS break_seconds
    FROM public.attendance_breaks b
    JOIN scoped_users su ON su.id = b.user_id
    JOIN public.attendance a ON a.id = b.attendance_id
    CROSS JOIN LATERAL public._split_interval_by_local_date(
      b.start_at,
      COALESCE(b.end_at, LEAST(v_now, COALESCE(a.effective_end_at, a.confirmed_end_at, a.max_end_at, v_now))),
      COALESCE(a.iana_timezone, 'Asia/Karachi')
    ) s
    WHERE b.tenant_id = v_tenant_id
      AND a.date >= (p_from - 2)
      AND a.date <= (p_to + 1)
      AND s.local_date BETWEEN p_from AND p_to
    GROUP BY b.user_id, s.local_date
  ),
  ext_by_day AS (
    SELECT
      a.user_id,
      a.date AS local_date,
      COUNT(*)::INTEGER AS extension_count
    FROM public.attendance_extensions ae
    JOIN public.attendance a ON a.id = ae.attendance_id
    JOIN scoped_users su ON su.id = a.user_id
    WHERE ae.tenant_id = v_tenant_id
      AND a.date BETWEEN p_from AND p_to
    GROUP BY a.user_id, a.date
  ),
  logs_by_day AS (
    SELECT
      dl.user_id,
      dl.log_date AS local_date,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'draft'), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'submitted' AND dl.source <> 'ADMIN_RECONCILED'), 0)::INTEGER AS submitted_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status = 'approved' AND dl.source <> 'ADMIN_RECONCILED'), 0)::INTEGER AS approved_seconds,
      COALESCE(SUM(COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER)) FILTER (WHERE dl.status IN ('submitted', 'approved') AND dl.source = 'ADMIN_RECONCILED'), 0)::INTEGER AS reconciled_seconds
    FROM public.daily_logs dl
    JOIN scoped_users su ON su.id = dl.user_id
    WHERE dl.tenant_id = v_tenant_id
      AND dl.voided_at IS NULL
      AND dl.status IN ('draft', 'submitted', 'approved')
      AND dl.log_date BETWEEN p_from AND p_to
    GROUP BY dl.user_id, dl.log_date
  ),
  obs_by_day AS (
    SELECT
      lo.user_id,
      lo.original_work_date AS local_date,
      COALESCE(SUM(lo.captured_seconds) FILTER (WHERE lo.status = 'PENDING_LOG'), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(lo.captured_seconds) FILTER (WHERE lo.status = 'MISSED_LOG'), 0)::INTEGER AS missed_unverified_seconds,
      COALESCE(SUM(lo.captured_seconds), 0)::INTEGER AS captured_obligation_seconds
    FROM public.logging_obligations lo
    JOIN scoped_users su ON su.id = lo.user_id
    WHERE lo.tenant_id = v_tenant_id
      AND lo.original_work_date BETWEEN p_from AND p_to
    GROUP BY lo.user_id, lo.original_work_date
  ),
  all_keys AS (
    SELECT user_id, local_date FROM att_by_day
    UNION
    SELECT user_id, local_date FROM logs_by_day
    UNION
    SELECT user_id, local_date FROM obs_by_day
  ),
  combined AS (
    SELECT
      k.user_id,
      su.full_name,
      su.department,
      k.local_date,
      COALESCE(a.iana_timezone, 'Asia/Karachi') AS iana_timezone,
      COALESCE(a.session_count, 0) AS session_count,
      COALESCE(e.extension_count, 0) AS extension_count,
      COALESCE(a.gross_attendance_seconds, 0) AS gross_attendance_seconds,
      COALESCE(b.break_seconds, 0) AS break_seconds,
      GREATEST(0, COALESCE(a.gross_attendance_seconds, 0) - COALESCE(b.break_seconds, 0)) AS net_attendance_seconds,
      COALESCE(l.draft_seconds, 0) AS draft_seconds,
      COALESCE(l.submitted_seconds, 0) AS submitted_seconds,
      COALESCE(l.approved_seconds, 0) AS approved_seconds,
      COALESCE(l.reconciled_seconds, 0) AS reconciled_seconds,
      (COALESCE(l.submitted_seconds, 0) + COALESCE(l.approved_seconds, 0) + COALESCE(l.reconciled_seconds, 0)) AS confirmed_work_seconds,
      COALESCE(o.pending_unverified_seconds, 0) AS pending_unverified_seconds,
      COALESCE(o.missed_unverified_seconds, 0) AS missed_unverified_seconds,
      COALESCE(a.auto_cutoff_sessions, 0) AS auto_cutoff_sessions,
      COALESCE(a.exception_closure_sessions, 0) AS exception_closure_sessions,
      COALESCE(a.admin_terminated_sessions, 0) AS admin_terminated_sessions
    FROM all_keys k
    JOIN scoped_users su ON su.id = k.user_id
    LEFT JOIN att_by_day a ON a.user_id = k.user_id AND a.local_date = k.local_date
    LEFT JOIN brk_by_day b ON b.user_id = k.user_id AND b.local_date = k.local_date
    LEFT JOIN ext_by_day e ON e.user_id = k.user_id AND e.local_date = k.local_date
    LEFT JOIN logs_by_day l ON l.user_id = k.user_id AND l.local_date = k.local_date
    LEFT JOIN obs_by_day o ON o.user_id = k.user_id AND o.local_date = k.local_date
  ),
  final_rows AS (
    SELECT
      c.*,
      (c.net_attendance_seconds - (c.confirmed_work_seconds + c.draft_seconds + c.pending_unverified_seconds + c.missed_unverified_seconds)) AS unallocated_net_seconds,
      ((c.net_attendance_seconds - (c.confirmed_work_seconds + c.draft_seconds + c.pending_unverified_seconds + c.missed_unverified_seconds)) < 0) AS unallocated_integrity_flag
    FROM combined c
  )
  SELECT
    COALESCE(
      jsonb_agg(
        to_jsonb(fr)
        ORDER BY fr.local_date DESC, fr.full_name ASC
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'row_count', COUNT(*),
      'gross_attendance_seconds', COALESCE(SUM(fr.gross_attendance_seconds), 0),
      'break_seconds', COALESCE(SUM(fr.break_seconds), 0),
      'net_attendance_seconds', COALESCE(SUM(fr.net_attendance_seconds), 0),
      'confirmed_work_seconds', COALESCE(SUM(fr.confirmed_work_seconds), 0),
      'submitted_seconds', COALESCE(SUM(fr.submitted_seconds), 0),
      'approved_seconds', COALESCE(SUM(fr.approved_seconds), 0),
      'reconciled_seconds', COALESCE(SUM(fr.reconciled_seconds), 0),
      'draft_seconds', COALESCE(SUM(fr.draft_seconds), 0),
      'pending_unverified_seconds', COALESCE(SUM(fr.pending_unverified_seconds), 0),
      'missed_unverified_seconds', COALESCE(SUM(fr.missed_unverified_seconds), 0),
      'unallocated_net_seconds', COALESCE(SUM(fr.unallocated_net_seconds), 0),
      'integrity_anomaly_rows', COUNT(*) FILTER (WHERE fr.unallocated_integrity_flag)
    )
  INTO v_rows, v_totals
  FROM final_rows fr;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'units', 'exact_seconds',
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_attendance_vs_work(DATE, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_attendance_vs_work(DATE, DATE, TEXT, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Canonical Report 2: Compliance & Exceptions (N/A on Zero Denominator)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_compliance_and_exceptions(
  p_from DATE,
  p_to DATE,
  p_department TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_rows JSONB := '[]'::jsonb;
  v_totals JSONB := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Manager or administrator access required for reports.');
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Valid from and to dates are required (from <= to).');
  END IF;

  WITH scoped_users AS (
    SELECT u.id, u.full_name, u.department
    FROM public.users u
    WHERE u.tenant_id = v_tenant_id
      AND u.role IN ('employee', 'hr_manager', 'project_manager')
      AND (NULLIF(btrim(COALESCE(p_department, '')), '') IS NULL OR lower(btrim(COALESCE(u.department, ''))) = lower(btrim(p_department)))
      AND public._can_supervise_employee(v_actor_id, u.id)
  ),
  att_stats AS (
    SELECT
      a.user_id,
      COUNT(*)::INTEGER AS total_sessions,
      COUNT(*) FILTER (WHERE a.closure_reason = 'EXPLICIT_CLOCK_OUT')::INTEGER AS explicit_clock_outs,
      COUNT(*) FILTER (WHERE a.closure_reason = 'AUTO_CUTOFF')::INTEGER AS auto_cutoffs,
      COUNT(*) FILTER (WHERE a.closure_reason = 'EXCEPTION_CLOSURE')::INTEGER AS exception_closures,
      COUNT(*) FILTER (WHERE a.closure_reason = 'ADMIN_TERMINATION')::INTEGER AS admin_terminations,
      COUNT(*) FILTER (WHERE a.original_clock_in IS NOT NULL OR a.original_clock_out IS NOT NULL OR a.correction_reason IS NOT NULL)::INTEGER AS corrected_sessions
    FROM public.attendance a
    JOIN scoped_users su ON su.id = a.user_id
    WHERE a.tenant_id = v_tenant_id
      AND a.date BETWEEN p_from AND p_to
    GROUP BY a.user_id
  ),
  ext_stats AS (
    SELECT
      a.user_id,
      COUNT(*)::INTEGER AS extension_count
    FROM public.attendance_extensions ae
    JOIN public.attendance a ON a.id = ae.attendance_id
    JOIN scoped_users su ON su.id = a.user_id
    WHERE ae.tenant_id = v_tenant_id
      AND a.date BETWEEN p_from AND p_to
    GROUP BY a.user_id
  ),
  ob_stats AS (
    SELECT
      lo.user_id,
      COUNT(*)::INTEGER AS total_obligations,
      COUNT(*) FILTER (WHERE lo.status = 'DRAFT_SAVED')::INTEGER AS timely_logged_count,
      COUNT(*) FILTER (WHERE lo.status = 'PENDING_LOG')::INTEGER AS pending_now_count,
      COUNT(*) FILTER (WHERE lo.status = 'MISSED_LOG')::INTEGER AS missed_log_count,
      COUNT(*) FILTER (WHERE lo.status = 'RECONCILED')::INTEGER AS reconciled_count,
      COUNT(*) FILTER (WHERE lo.status = 'RECONCILED' AND lo.reconciled_outcome = 'ACCEPTED')::INTEGER AS reconciled_accepted_count,
      COUNT(*) FILTER (WHERE lo.status = 'RECONCILED' AND lo.reconciled_outcome = 'ADJUSTED')::INTEGER AS reconciled_adjusted_count,
      COUNT(*) FILTER (WHERE lo.status = 'RECONCILED' AND lo.reconciled_outcome = 'REJECTED')::INTEGER AS reconciled_rejected_count
    FROM public.logging_obligations lo
    JOIN scoped_users su ON su.id = lo.user_id
    WHERE lo.tenant_id = v_tenant_id
      AND lo.original_work_date BETWEEN p_from AND p_to
    GROUP BY lo.user_id
  ),
  case_stats AS (
    SELECT
      rc.user_id,
      COUNT(*) FILTER (WHERE rc.review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED'))::INTEGER AS open_cases_count,
      COUNT(*) FILTER (WHERE rc.review_state = 'ESCALATED')::INTEGER AS escalated_cases_count
    FROM public.reconciliation_cases rc
    JOIN scoped_users su ON su.id = rc.user_id
    WHERE rc.tenant_id = v_tenant_id
      AND rc.original_work_date BETWEEN p_from AND p_to
    GROUP BY rc.user_id
  ),
  per_user AS (
    SELECT
      su.id AS user_id,
      su.full_name,
      su.department,
      COALESCE(a.total_sessions, 0) AS total_sessions,
      COALESCE(a.explicit_clock_outs, 0) AS explicit_clock_outs,
      COALESCE(a.auto_cutoffs, 0) AS auto_cutoffs,
      COALESCE(a.exception_closures, 0) AS exception_closures,
      COALESCE(a.admin_terminations, 0) AS admin_terminations,
      COALESCE(a.corrected_sessions, 0) AS corrected_sessions,
      COALESCE(e.extension_count, 0) AS extension_count,
      COALESCE(o.total_obligations, 0) AS total_obligations,
      COALESCE(o.timely_logged_count, 0) AS timely_logged_count,
      COALESCE(o.pending_now_count, 0) AS pending_now_count,
      COALESCE(o.missed_log_count, 0) AS missed_log_count,
      COALESCE(o.reconciled_count, 0) AS reconciled_count,
      COALESCE(o.reconciled_accepted_count, 0) AS reconciled_accepted_count,
      COALESCE(o.reconciled_adjusted_count, 0) AS reconciled_adjusted_count,
      COALESCE(o.reconciled_rejected_count, 0) AS reconciled_rejected_count,
      COALESCE(c.open_cases_count, 0) AS open_cases_count,
      COALESCE(c.escalated_cases_count, 0) AS escalated_cases_count,
      -- Timely Log Compliance: strictly NULL (N/A) when denominator is 0
      CASE
        WHEN COALESCE(o.total_obligations, 0) = 0 THEN NULL
        ELSE ROUND((COALESCE(o.timely_logged_count, 0)::NUMERIC / o.total_obligations::NUMERIC) * 100.0, 1)
      END AS timely_compliance_pct
    FROM scoped_users su
    LEFT JOIN att_stats a ON a.user_id = su.id
    LEFT JOIN ext_stats e ON e.user_id = su.id
    LEFT JOIN ob_stats o ON o.user_id = su.id
    LEFT JOIN case_stats c ON c.user_id = su.id
    WHERE COALESCE(a.total_sessions, 0) > 0
       OR COALESCE(o.total_obligations, 0) > 0
       OR COALESCE(c.open_cases_count, 0) > 0
  )
  SELECT
    COALESCE(jsonb_agg(to_jsonb(pu) ORDER BY pu.missed_log_count DESC, pu.auto_cutoffs DESC, pu.full_name ASC), '[]'::jsonb),
    jsonb_build_object(
      'employee_count', COUNT(*),
      'total_sessions', COALESCE(SUM(pu.total_sessions), 0),
      'auto_cutoffs', COALESCE(SUM(pu.auto_cutoffs), 0),
      'exception_closures', COALESCE(SUM(pu.exception_closures), 0),
      'admin_terminations', COALESCE(SUM(pu.admin_terminations), 0),
      'corrected_sessions', COALESCE(SUM(pu.corrected_sessions), 0),
      'extension_count', COALESCE(SUM(pu.extension_count), 0),
      'total_obligations', COALESCE(SUM(pu.total_obligations), 0),
      'timely_logged_count', COALESCE(SUM(pu.timely_logged_count), 0),
      'missed_log_count', COALESCE(SUM(pu.missed_log_count), 0),
      'reconciled_count', COALESCE(SUM(pu.reconciled_count), 0),
      'open_cases_count', COALESCE(SUM(pu.open_cases_count), 0),
      'escalated_cases_count', COALESCE(SUM(pu.escalated_cases_count), 0),
      'timely_compliance_pct', CASE
        WHEN COALESCE(SUM(pu.total_obligations), 0) = 0 THEN NULL
        ELSE ROUND((COALESCE(SUM(pu.timely_logged_count), 0)::NUMERIC / SUM(pu.total_obligations)::NUMERIC) * 100.0, 1)
      END
    )
  INTO v_rows, v_totals
  FROM per_user pu;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_compliance_and_exceptions(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_compliance_and_exceptions(DATE, DATE, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Canonical Report 3: Project Effort (Exact Seconds + Team vs. Individual)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_project_effort(
  p_from DATE,
  p_to DATE,
  p_project_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_rows JSONB := '[]'::jsonb;
  v_totals JSONB := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager', 'project_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Manager or administrator access required for reports.');
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    PERFORM public._raise_domain_error('CONFIGURATION_ERROR', 'Valid from and to dates are required (from <= to).');
  END IF;

  WITH scoped_logs AS (
    SELECT
      dl.project_id,
      dl.user_id,
      COALESCE(dl.exact_seconds, ROUND(COALESCE(dl.hours, 0) * 3600)::INTEGER) AS secs,
      dl.status,
      dl.source
    FROM public.daily_logs dl
    WHERE dl.tenant_id = v_tenant_id
      AND dl.voided_at IS NULL
      AND dl.log_date BETWEEN p_from AND p_to
      AND dl.status IN ('draft', 'submitted', 'approved')
      AND (p_project_id IS NULL OR dl.project_id = p_project_id)
      AND public._can_supervise_employee(v_actor_id, dl.user_id)
  ),
  scoped_obs AS (
    SELECT
      lo.project_id,
      lo.user_id,
      lo.captured_seconds AS secs,
      lo.status
    FROM public.logging_obligations lo
    WHERE lo.tenant_id = v_tenant_id
      AND lo.original_work_date BETWEEN p_from AND p_to
      AND lo.status IN ('PENDING_LOG', 'MISSED_LOG')
      AND (p_project_id IS NULL OR lo.project_id = p_project_id)
      AND public._can_supervise_employee(v_actor_id, lo.user_id)
  ),
  per_proj_user AS (
    SELECT
      project_id,
      user_id,
      COALESCE(SUM(confirmed_secs), 0)::INTEGER AS confirmed_seconds,
      COALESCE(SUM(reconciled_secs), 0)::INTEGER AS reconciled_seconds,
      COALESCE(SUM(draft_secs), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(pending_secs), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(missed_secs), 0)::INTEGER AS missed_unverified_seconds
    FROM (
      SELECT
        project_id,
        user_id,
        CASE WHEN status IN ('submitted', 'approved') THEN secs ELSE 0 END AS confirmed_secs,
        CASE WHEN status IN ('submitted', 'approved') AND source = 'ADMIN_RECONCILED' THEN secs ELSE 0 END AS reconciled_secs,
        CASE WHEN status = 'draft' THEN secs ELSE 0 END AS draft_secs,
        0 AS pending_secs,
        0 AS missed_secs
      FROM scoped_logs
      UNION ALL
      SELECT
        project_id,
        user_id,
        0,
        0,
        0,
        CASE WHEN status = 'PENDING_LOG' THEN secs ELSE 0 END,
        CASE WHEN status = 'MISSED_LOG' THEN secs ELSE 0 END
      FROM scoped_obs
    ) u
    GROUP BY project_id, user_id
  ),
  per_project AS (
    SELECT
      p.id AS project_id,
      p.name AS project_name,
      COALESCE(cl.name, 'Internal') AS client_name,
      COUNT(DISTINCT ppu.user_id)::INTEGER AS contributor_count,
      COALESCE(SUM(ppu.confirmed_seconds), 0)::INTEGER AS confirmed_seconds,
      COALESCE(SUM(ppu.reconciled_seconds), 0)::INTEGER AS reconciled_seconds,
      COALESCE(SUM(ppu.draft_seconds), 0)::INTEGER AS draft_seconds,
      COALESCE(SUM(ppu.pending_unverified_seconds), 0)::INTEGER AS pending_unverified_seconds,
      COALESCE(SUM(ppu.missed_unverified_seconds), 0)::INTEGER AS missed_unverified_seconds,
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'user_id', ppu.user_id,
            'full_name', usr.full_name,
            'department', usr.department,
            'confirmed_seconds', ppu.confirmed_seconds,
            'reconciled_seconds', ppu.reconciled_seconds,
            'draft_seconds', ppu.draft_seconds,
            'pending_unverified_seconds', ppu.pending_unverified_seconds,
            'missed_unverified_seconds', ppu.missed_unverified_seconds
          )
          ORDER BY ppu.confirmed_seconds DESC, usr.full_name ASC
        ),
        '[]'::jsonb
      ) AS contributors
    FROM per_proj_user ppu
    JOIN public.projects p ON p.id = ppu.project_id
    LEFT JOIN public.clients cl ON cl.id = p.client_id
    JOIN public.users usr ON usr.id = ppu.user_id
    GROUP BY p.id, p.name, cl.name
  )
  SELECT
    COALESCE(jsonb_agg(to_jsonb(pp) ORDER BY pp.confirmed_seconds DESC, pp.project_name ASC), '[]'::jsonb),
    jsonb_build_object(
      'project_count', COUNT(*),
      'confirmed_seconds', COALESCE(SUM(pp.confirmed_seconds), 0),
      'reconciled_seconds', COALESCE(SUM(pp.reconciled_seconds), 0),
      'draft_seconds', COALESCE(SUM(pp.draft_seconds), 0),
      'pending_unverified_seconds', COALESCE(SUM(pp.pending_unverified_seconds), 0),
      'missed_unverified_seconds', COALESCE(SUM(pp.missed_unverified_seconds), 0)
    )
  INTO v_rows, v_totals
  FROM per_project pp;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'units', 'exact_seconds',
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_project_effort(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_project_effort(DATE, DATE, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Operational System Monitoring Summary (Overdue Cutoffs >2m, Outbox, Orphans)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_ops_monitoring_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_tenant_id UUID := public.current_tenant_id();
  v_actor public.users;
  v_now TIMESTAMPTZ := public._server_now();
  v_overdue_cutoffs JSONB := '[]'::jsonb;
  v_overdue_cutoffs_count INTEGER := 0;
  v_overdue_closing_count INTEGER := 0;
  v_failed_outbox_count INTEGER := 0;
  v_pending_outbox_count INTEGER := 0;
  v_recent_failed_outbox JSONB := '[]'::jsonb;
  v_unassigned_exceptions_count INTEGER := 0;
  v_policy_conflicts JSONB := '[]'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR v_tenant_id IS NULL OR public.platform_role() IS NOT NULL THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Authentication required.');
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND tenant_id = v_tenant_id AND status = 'active';

  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'hr_manager') THEN
    PERFORM public._raise_domain_error('FORBIDDEN', 'Administrator or HR access required for operational monitoring.');
  END IF;

  -- Active sessions whose cutoff passed more than 2 minutes ago
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'attendance_id', a.id,
          'user_id', a.user_id,
          'full_name', u.full_name,
          'clock_in', a.clock_in,
          'cutoff_at', LEAST(COALESCE(a.confirmed_end_at, a.max_end_at), COALESCE(a.max_end_at, a.confirmed_end_at)),
          'overdue_seconds', FLOOR(EXTRACT(EPOCH FROM (v_now - LEAST(COALESCE(a.confirmed_end_at, a.max_end_at), COALESCE(a.max_end_at, a.confirmed_end_at)))))::INTEGER
        )
        ORDER BY LEAST(COALESCE(a.confirmed_end_at, a.max_end_at), COALESCE(a.max_end_at, a.confirmed_end_at)) ASC
      ),
      '[]'::jsonb
    ),
    COUNT(*)
  INTO v_overdue_cutoffs, v_overdue_cutoffs_count
  FROM public.attendance a
  JOIN public.users u ON u.id = a.user_id
  WHERE a.tenant_id = v_tenant_id
    AND a.status = 'ACTIVE'
    AND COALESCE(a.confirmed_end_at, a.max_end_at) IS NOT NULL
    AND LEAST(COALESCE(a.confirmed_end_at, a.max_end_at), COALESCE(a.max_end_at, a.confirmed_end_at)) < (v_now - interval '2 minutes');

  -- Closing sessions whose logging deadline passed more than 2 minutes ago
  SELECT COUNT(*) INTO v_overdue_closing_count
  FROM public.attendance a
  WHERE a.tenant_id = v_tenant_id
    AND a.status = 'CLOSING'
    AND a.logging_deadline_at IS NOT NULL
    AND a.logging_deadline_at < (v_now - interval '2 minutes');

  -- Outbox queue health
  SELECT
    COUNT(*) FILTER (WHERE status = 'FAILED'),
    COUNT(*) FILTER (WHERE status IN ('PENDING', 'PROCESSING'))
  INTO v_failed_outbox_count, v_pending_outbox_count
  FROM public.outbox_events
  WHERE tenant_id = v_tenant_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', oe.id,
        'event_type', oe.event_type,
        'status', oe.status,
        'attempts', oe.attempts,
        'last_error', oe.last_error,
        'created_at', oe.created_at
      )
      ORDER BY oe.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_recent_failed_outbox
  FROM (
    SELECT id, event_type, status, attempts, last_error, created_at
    FROM public.outbox_events
    WHERE tenant_id = v_tenant_id
      AND status = 'FAILED'
    ORDER BY created_at DESC
    LIMIT 15
  ) oe;

  -- Unassigned active reconciliation cases
  SELECT COUNT(*) INTO v_unassigned_exceptions_count
  FROM public.reconciliation_cases
  WHERE tenant_id = v_tenant_id
    AND review_state IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
    AND assigned_reviewer_id IS NULL;

  -- Department policy conflicts
  SELECT COALESCE(jsonb_agg(dept ORDER BY dept), '[]'::jsonb)
  INTO v_policy_conflicts
  FROM (
    SELECT lower(btrim(wpa.target_department)) AS dept
    FROM public.working_policy_assignments wpa
    JOIN public.working_policies wp
      ON wp.id = wpa.policy_id
     AND wp.is_active = true
    WHERE wpa.tenant_id = v_tenant_id
      AND wpa.target_type = 'group'
      AND NULLIF(btrim(COALESCE(wpa.target_department, '')), '') IS NOT NULL
    GROUP BY lower(btrim(wpa.target_department))
    HAVING COUNT(DISTINCT wpa.policy_id) > 1
  ) conflicts;

  RETURN jsonb_build_object(
    'server_now', v_now,
    'healthy', (
      v_overdue_cutoffs_count = 0
      AND v_overdue_closing_count = 0
      AND v_failed_outbox_count = 0
      AND v_unassigned_exceptions_count = 0
      AND jsonb_array_length(v_policy_conflicts) = 0
    ),
    'overdue_cutoffs_count', v_overdue_cutoffs_count,
    'overdue_cutoffs', v_overdue_cutoffs,
    'overdue_closing_count', v_overdue_closing_count,
    'failed_outbox_count', v_failed_outbox_count,
    'pending_outbox_count', v_pending_outbox_count,
    'recent_failed_outbox', v_recent_failed_outbox,
    'unassigned_exceptions_count', v_unassigned_exceptions_count,
    'policy_conflict_departments', v_policy_conflicts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ops_monitoring_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ops_monitoring_summary() TO authenticated;
