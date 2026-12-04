-- Migration: Fix UUID type mismatch in process_hourly_leave_attendance_single()
-- ------------------------------------------------------------------------------
-- `public.audit_logs.target_id` is a `uuid` column, but
-- `process_hourly_leave_attendance_single()` (20271130000000) cast `v_att.id::text`,
-- causing hourly-leave auto clock-out to fail on insert into `audit_logs`.
-- This migration recreates the function passing `v_att.id` directly as `uuid`.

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
        v_att.id,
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
