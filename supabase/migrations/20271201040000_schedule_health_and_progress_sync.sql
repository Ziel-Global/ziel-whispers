-- Project Timeline spec (Project-Timeline-Dev-Note.md)
-- (2.9 Urgent priority removed on purpose: task priority stays high/medium/low.)
--   2.6  Project health is calculated from the schedule (daily record = project_health_snapshots)
--   2.4  Task progress never contradicts status
--
-- Run manually in the Supabase SQL Editor (no db push). Safe to run more than once.

-- ── 2.6 Health ──────────────────────────────────────────────────────────────
-- Delayed   : more than half of the open tasks are overdue
-- At Risk   : at least one task is overdue or has a dependency conflict
-- On Track  : none of the above
-- Not assessed: no task has a due date → no snapshot is written for that day
--               (the app shows "Not Assessed"; existing trend charts never see a new value).
-- Dependency conflict: a not-done task starts before the next working day after a
-- not-done prerequisite's due date (Fri due → Mon start is fine). Weekends only, like the app.
-- Same signature and same snapshot columns as before, so every reader keeps working.
CREATE OR REPLACE FUNCTION public.compute_project_health(p_project_id UUID)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_snapshot_date DATE := CURRENT_DATE;
  v_tasks_total INT; v_tasks_complete INT; v_tasks_overdue INT; v_scheduled INT; v_conflicts INT;
  v_planned NUMERIC; v_logged NUMERIC; v_open_blockers INT;
  v_open INT; v_health TEXT;
BEGIN
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE ws.category = 'done'),
    COUNT(*) FILTER (WHERE t.due_date < v_snapshot_date AND COALESCE(ws.category, '') <> 'done'),
    COUNT(*) FILTER (WHERE t.due_date IS NOT NULL)
  INTO v_tasks_total, v_tasks_complete, v_tasks_overdue, v_scheduled
  FROM tasks t
  LEFT JOIN workflow_statuses ws ON ws.id = t.status_id
  WHERE t.project_id = p_project_id;

  IF v_scheduled = 0 THEN
    RETURN; -- Not assessed
  END IF;

  SELECT COUNT(DISTINCT t.id) INTO v_conflicts
  FROM tasks t
  JOIN task_dependencies d ON d.task_id = t.id AND d.dependency_type = 'finish_to_start'
  JOIN tasks p ON p.id = d.depends_on_task_id
  LEFT JOIN workflow_statuses ts ON ts.id = t.status_id
  LEFT JOIN workflow_statuses ps ON ps.id = p.status_id
  WHERE t.project_id = p_project_id
    AND COALESCE(ts.category, '') <> 'done'
    AND COALESCE(ps.category, '') <> 'done'
    AND t.start_date IS NOT NULL
    AND p.due_date IS NOT NULL
    AND t.start_date < p.due_date + CASE EXTRACT(ISODOW FROM p.due_date) WHEN 5 THEN 3 WHEN 6 THEN 2 ELSE 1 END;

  SELECT COALESCE(SUM(estimated_hours), 0) INTO v_planned
  FROM tasks WHERE project_id = p_project_id AND estimated_hours IS NOT NULL;

  SELECT COALESCE(SUM(dl.hours), 0) INTO v_logged
  FROM daily_logs dl WHERE dl.project_id = p_project_id AND dl.status = 'submitted';

  SELECT COUNT(*) INTO v_open_blockers
  FROM task_blockers WHERE project_id = p_project_id AND status = 'open';

  v_open := v_tasks_total - v_tasks_complete;
  v_health := CASE
    WHEN v_open > 0 AND v_tasks_overdue * 2 > v_open THEN 'delayed'
    WHEN v_tasks_overdue > 0 OR v_conflicts > 0 THEN 'at_risk'
    ELSE 'on_track'
  END;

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
$$;

-- ── 2.4 Progress follows status ─────────────────────────────────────────────
-- Finished status → progress 100. Moved back from finished → progress capped at 90.
-- BEFORE trigger, only changes NEW.progress (a column only the timeline uses). No other side effects.
CREATE OR REPLACE FUNCTION public.sync_task_progress_with_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_new_done BOOLEAN;
  v_old_done BOOLEAN := FALSE;
BEGIN
  SELECT category = 'done' INTO v_new_done FROM workflow_statuses WHERE id = NEW.status_id;
  IF TG_OP = 'UPDATE' THEN
    SELECT category = 'done' INTO v_old_done FROM workflow_statuses WHERE id = OLD.status_id;
  END IF;

  IF COALESCE(v_new_done, FALSE) THEN
    NEW.progress := 100;
  ELSIF COALESCE(v_old_done, FALSE) THEN
    NEW.progress := LEAST(NEW.progress, 90);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_task_progress_with_status ON public.tasks;
CREATE TRIGGER trg_sync_task_progress_with_status
  BEFORE INSERT OR UPDATE OF status_id ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_task_progress_with_status();
