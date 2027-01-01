-- ============================================================================
-- Query 2: Seed Test Scenarios for Task Based Logs & Manual Logged Hours
-- Target Employee: qa.logtester@zielglobal.com (Password: Test@12345)
-- Tenant: Ziel Default Workspace (00000000-0000-0000-0000-000000000001)
-- ============================================================================
-- Prepares a permanent QA employee + 4 dedicated test tasks + active sprint +
-- today's open clock-in + deliberate missed-yesterday state (to verify the
-- vanishing-draft fix on both Resume and Finish!).
--
-- Clear Supabase SQL Editor (Ctrl+A -> Backspace), paste this entire script,
-- and click Run.
-- ============================================================================

DO $pw_setup$
DECLARE
  v_tenant_id     UUID := '00000000-0000-0000-0000-000000000001';
  v_admin_id      UUID := '56de939f-317b-40fd-95ba-eb09bfee8afb'; -- Basil Fawwad
  v_qa_emp_id     UUID := 'e4f66dad-e32b-4a52-a9f0-e3269aced1b4'; -- qa.logtester@zielglobal.com
  v_proj_apex     UUID := '8093c817-b9b2-42c5-b001-afb39632fc78'; -- [SEED] Apex Banking Portal
  v_st_todo       UUID := '5b5c1479-136b-4f3d-9db2-204ac4b85ffc'; -- Backlog
  v_st_prog       UUID := '7f6b7f3a-a844-4125-9b8b-ede30085e446'; -- In Progress
  v_today_pkt     DATE := (now() AT TIME ZONE 'Asia/Karachi')::date;

  v_phase_id      UUID;
  v_sprint_id     UUID;
  v_task_id       UUID;
BEGIN
  -- Impersonate admin JWT claims for this transaction so triggers resolving
  -- auth.uid() / public.current_tenant_id() work cleanly in SQL Editor.
  PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text,
    true
  );

  -- 1. Activate & configure permanent QA Log Tester profile
  --    join_date & created_at are set 14 days ago so yesterday counts as a
  --    missed working day (directly testing the vanishing-draft missedDate bug).
  UPDATE public.users
  SET full_name = 'QA Log Tester',
      designation = 'QA Automation Tester',
      department = 'Engineering',
      employment_type = 'full-time',
      role = 'employee',
      status = 'active',
      must_change_password = false,
      task_timer_enabled = true,
      restrict_logs = true,
      overtime_enabled = false,
      working_days = 5,
      working_days_of_week = ARRAY[1,2,3,4,5]::smallint[],
      shift_start = '10:00:00',
      shift_end = '19:00:00',
      join_date = v_today_pkt - 14,
      created_at = now() - interval '14 days'
  WHERE id = v_qa_emp_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'QA Log Tester user (%) not found in public.users.', v_qa_emp_id;
  END IF;

  -- 2. Ensure active project membership on [SEED] Apex Banking Portal
  IF NOT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = v_proj_apex
      AND user_id = v_qa_emp_id
      AND removed_at IS NULL
  ) THEN
    INSERT INTO public.project_members (tenant_id, project_id, user_id, allocation_percentage)
    VALUES (v_tenant_id, v_proj_apex, v_qa_emp_id, 100);
  END IF;

  -- 3. Ensure an active phase & active sprint covering today on Apex Banking Portal
  SELECT id INTO v_phase_id
  FROM public.project_phases
  WHERE project_id = v_proj_apex
    AND title = '[10D-SEED] Phase 2: Reporting & Payments'
  LIMIT 1;

  IF v_phase_id IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_apex, '[10D-SEED] Phase 2: Reporting & Payments', v_today_pkt + 14, 11)
    RETURNING id INTO v_phase_id;
  END IF;

  SELECT id INTO v_sprint_id
  FROM public.sprints
  WHERE project_id = v_proj_apex
    AND status = 'active'
  ORDER BY start_date DESC
  LIMIT 1;

  IF v_sprint_id IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_apex, v_phase_id, '[PW-LOG] Active QA Sprint', v_today_pkt - 3, v_today_pkt + 10, 'active')
    RETURNING id INTO v_sprint_id;
  ELSE
    SELECT phase_id INTO v_phase_id FROM public.sprints WHERE id = v_sprint_id;
  END IF;

  -- 4. Reset any prior test timer sessions & logs for QA Log Tester for a clean run
  DELETE FROM public.task_timer_sessions
  WHERE tenant_id = v_tenant_id AND user_id = v_qa_emp_id;

  DELETE FROM public.daily_logs
  WHERE tenant_id = v_tenant_id AND user_id = v_qa_emp_id;

  -- 5. Seed 4 dedicated test tasks (idempotent upsert by title)
  -- Task 1: Multi Pause/Resume (3x) + Finish after Pause + Draft Edit/Delete
  SELECT id INTO v_task_id FROM public.tasks
  WHERE project_id = v_proj_apex AND assigned_to = v_qa_emp_id
    AND title = '[PW-LOG] 1. Multi Pause/Resume Task' LIMIT 1;
  IF v_task_id IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_phase_id, v_sprint_id,
      '[PW-LOG] 1. Multi Pause/Resume Task',
      'Scenario task for testing 3x Pause/Resume seamless continuation, Finish after Pause, and draft preservation.',
      v_qa_emp_id, v_admin_id, 'high', 'in_progress', v_st_prog, 2, v_today_pkt - 2, v_today_pkt + 5, false);
  ELSE
    UPDATE public.tasks
    SET status = 'in_progress', status_id = v_st_prog, estimated_hours = 2, completed_at = NULL, phase_id = v_phase_id, sprint_id = v_sprint_id
    WHERE id = v_task_id;
  END IF;

  -- Task 2: Single-Task Lock, Pending-Log Lockout, and Finish While Running
  SELECT id INTO v_task_id FROM public.tasks
  WHERE project_id = v_proj_apex AND assigned_to = v_qa_emp_id
    AND title = '[PW-LOG] 2. Finish & Single-Task Lock Task' LIMIT 1;
  IF v_task_id IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_phase_id, v_sprint_id,
      '[PW-LOG] 2. Finish & Single-Task Lock Task',
      'Scenario task for testing single-task enforcement, Pending Log Required dialog, and Finish while running.',
      v_qa_emp_id, v_admin_id, 'medium', 'in_progress', v_st_prog, 3, v_today_pkt - 2, v_today_pkt + 5, false);
  ELSE
    UPDATE public.tasks
    SET status = 'in_progress', status_id = v_st_prog, estimated_hours = 3, completed_at = NULL, phase_id = v_phase_id, sprint_id = v_sprint_id
    WHERE id = v_task_id;
  END IF;

  -- Task 3: Live Admin Estimated Hours Increase (2h -> 5h while timer running)
  SELECT id INTO v_task_id FROM public.tasks
  WHERE project_id = v_proj_apex AND assigned_to = v_qa_emp_id
    AND title = '[PW-LOG] 3. Live Estimate Update Task' LIMIT 1;
  IF v_task_id IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_phase_id, v_sprint_id,
      '[PW-LOG] 3. Live Estimate Update Task',
      'Scenario task for verifying live estimated_hours updates inside Timer modal, Active Timers popover, Task Detail, and Log Submit.',
      v_qa_emp_id, v_admin_id, 'high', 'in_progress', v_st_prog, 2, v_today_pkt - 1, v_today_pkt + 6, false);
  ELSE
    UPDATE public.tasks
    SET status = 'in_progress', status_id = v_st_prog, estimated_hours = 2, completed_at = NULL, phase_id = v_phase_id, sprint_id = v_sprint_id
    WHERE id = v_task_id;
  END IF;

  -- Task 4: Backlog task outside active sprint (verifies sprint filter fix on /logs/submit)
  SELECT id INTO v_task_id FROM public.tasks
  WHERE project_id = v_proj_apex AND assigned_to = v_qa_emp_id
    AND title = '[PW-LOG] 4. Backlog Outside Sprint Task' LIMIT 1;
  IF v_task_id IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_phase_id, NULL,
      '[PW-LOG] 4. Backlog Outside Sprint Task',
      'Scenario task in Backlog outside the active sprint to verify timer pre-fill renders cleanly without false amber warning.',
      v_qa_emp_id, v_admin_id, 'low', 'todo', v_st_todo, 4, v_today_pkt, v_today_pkt + 10, false);
  ELSE
    UPDATE public.tasks
    SET status = 'todo', status_id = v_st_todo, estimated_hours = 4, completed_at = NULL, phase_id = v_phase_id, sprint_id = NULL
    WHERE id = v_task_id;
  END IF;

  -- 6. Ensure open attendance (clocked in) for today so task timers can start immediately
  DELETE FROM public.attendance
  WHERE tenant_id = v_tenant_id AND user_id = v_qa_emp_id AND date = v_today_pkt;

  INSERT INTO public.attendance (
    tenant_id, user_id, date, clock_in, clock_out,
    work_mode, is_late, minutes_late, hours_late, notes
  )
  VALUES (
    v_tenant_id, v_qa_emp_id, v_today_pkt,
    ((v_today_pkt::text || ' 10:00:00+05')::timestamptz), NULL,
    'onsite', false, 0, 0, '[PW-LOG] Open attendance for Playwright timer testing'
  );

  INSERT INTO public.daily_standups (tenant_id, user_id, date, is_done)
  VALUES (v_tenant_id, v_qa_emp_id, v_today_pkt, true)
  ON CONFLICT (user_id, date) DO NOTHING;
END $pw_setup$;
