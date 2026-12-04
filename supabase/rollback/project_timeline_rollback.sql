-- ROLLBACK for the Project Timeline SQL files. Run manually in the SQL Editor ONLY if you want to undo.
-- Not in /migrations on purpose, so nothing ever applies it automatically.
-- Run PART A to undo file 2. Run PART B only if you also want to undo file 1 (read the warning).

-- ═══ PART A — undo 20271201040000_schedule_health_and_progress_sync.sql ═══════

-- A1. Progress trigger off
DROP TRIGGER IF EXISTS trg_sync_task_progress_with_status ON public.tasks;
DROP FUNCTION IF EXISTS public.sync_task_progress_with_status();

-- A2. Health function back to the old rules (exact copy of the live dev version before the change)
CREATE OR REPLACE FUNCTION public.compute_project_health(p_project_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_snapshot_date DATE := CURRENT_DATE;
  v_tasks_total INT; v_tasks_complete INT; v_tasks_overdue INT;
  v_planned NUMERIC; v_logged NUMERIC; v_open_blockers INT;
  v_variance NUMERIC; v_health TEXT;
  v_critical_blocker_count INT;
  v_oldest_blocker_days INT;
  v_phase_past_due BOOLEAN;
  v_at_risk_variance NUMERIC;
  v_delayed_variance NUMERIC;
  v_blocker_warning INT;
  v_critical_blocker_warning INT;
BEGIN
  SELECT
    COALESCE(ps.at_risk_variance_percent, 10),
    COALESCE(ps.delayed_variance_percent, 25),
    COALESCE(ps.blocker_warning_days, 5),
    COALESCE(ps.critical_blocker_warning_days, 2)
  INTO v_at_risk_variance, v_delayed_variance, v_blocker_warning, v_critical_blocker_warning
  FROM project_settings ps WHERE ps.project_id = p_project_id;

  IF v_at_risk_variance IS NULL THEN v_at_risk_variance := 10; END IF;
  IF v_delayed_variance IS NULL THEN v_delayed_variance := 25; END IF;
  IF v_blocker_warning IS NULL THEN v_blocker_warning := 5; END IF;
  IF v_critical_blocker_warning IS NULL THEN v_critical_blocker_warning := 2; END IF;

  SELECT COUNT(*) INTO v_tasks_total FROM tasks WHERE project_id = p_project_id;

  SELECT COUNT(*) INTO v_tasks_complete
  FROM tasks t JOIN workflow_statuses ws ON ws.id = t.status_id
  WHERE t.project_id = p_project_id AND ws.category = 'done';

  SELECT COUNT(*) INTO v_tasks_overdue
  FROM tasks t JOIN workflow_statuses ws ON ws.id = t.status_id
  WHERE t.project_id = p_project_id AND t.due_date < v_snapshot_date AND ws.category != 'done';

  SELECT COALESCE(SUM(estimated_hours), 0) INTO v_planned
  FROM tasks WHERE project_id = p_project_id AND estimated_hours IS NOT NULL;

  SELECT COALESCE(SUM(dl.hours), 0) INTO v_logged
  FROM daily_logs dl WHERE dl.project_id = p_project_id AND dl.status = 'submitted';

  SELECT COUNT(*) INTO v_open_blockers
  FROM task_blockers WHERE project_id = p_project_id AND status = 'open';

  SELECT COUNT(*) INTO v_critical_blocker_count
  FROM task_blockers tb
  JOIN task_schedule_snapshots tss ON tss.task_id = tb.task_id AND tss.is_critical = true
  WHERE tb.project_id = p_project_id AND tb.status = 'open';

  SELECT COALESCE(MAX(v_snapshot_date - tb.raised_at::DATE), 999) INTO v_oldest_blocker_days
  FROM task_blockers tb WHERE tb.project_id = p_project_id AND tb.status = 'open';

  SELECT EXISTS (
    SELECT 1 FROM project_phases pp
    WHERE pp.project_id = p_project_id AND pp.due_date < v_snapshot_date
    AND (SELECT COUNT(*) FROM tasks t WHERE t.phase_id = pp.id) > 0
    AND (SELECT COUNT(*) FROM tasks t JOIN workflow_statuses ws ON ws.id = t.status_id
         WHERE t.phase_id = pp.id AND ws.category = 'done') * 100.0
        / NULLIF((SELECT COUNT(*) FROM tasks t WHERE t.phase_id = pp.id), 0) < 50
  ) INTO v_phase_past_due;

  v_variance := CASE WHEN v_planned > 0 THEN ((v_planned - v_logged) / v_planned) * 100 ELSE 0 END;

  -- Health status using per-project thresholds
  IF v_tasks_overdue = 0 AND v_open_blockers = 0 AND v_critical_blocker_count = 0
     AND v_variance <= v_at_risk_variance THEN
    v_health := 'on_track';
  ELSIF v_variance > v_delayed_variance OR v_phase_past_due
        OR v_oldest_blocker_days > v_blocker_warning
        OR (v_critical_blocker_count > 0 AND v_oldest_blocker_days > v_critical_blocker_warning) THEN
    v_health := 'delayed';
  ELSE
    v_health := 'at_risk';
  END IF;

  INSERT INTO project_health_snapshots
    (project_id, snapshot_date, health_status, planned_hours, logged_hours,
     tasks_total, tasks_complete, tasks_overdue, open_blockers)
  VALUES
    (p_project_id, v_snapshot_date, v_health, v_planned, v_logged,
     v_tasks_total, v_tasks_complete, v_tasks_overdue, v_open_blockers)
  ON CONFLICT (project_id, snapshot_date) DO UPDATE SET
    health_status = EXCLUDED.health_status,
    planned_hours = EXCLUDED.planned_hours,
    logged_hours = EXCLUDED.logged_hours,
    tasks_total = EXCLUDED.tasks_total,
    tasks_complete = EXCLUDED.tasks_complete,
    tasks_overdue = EXCLUDED.tasks_overdue,
    open_blockers = EXCLUDED.open_blockers;
END;
$function$;

-- ═══ PART B — undo 20271201030000_task_start_date_and_progress.sql ═══════════
-- ⚠ WARNING: deletes every Start date and progress value people have entered.
-- ⚠ The app code now saves start_date/progress — only run this if the timeline code is also removed,
--   otherwise creating/editing tasks will fail.
-- Uncomment to run:
-- ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_progress_range;
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS progress;
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS start_date;
