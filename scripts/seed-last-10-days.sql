-- ============================================================================
-- 10-Day Realistic Test Data Seed for Admin: b.fawwad@zielglobal.com
-- Tenant: Ziel Default Workspace (00000000-0000-0000-0000-000000000001)
-- ============================================================================
-- Run the ENTIRE script (Select All -> Paste -> Run) in Supabase SQL Editor.
-- Executes atomically inside a single DO $seed$ block.
-- Safe to re-run: tagged with [10D-SEED] and guarded against duplicates.
-- ============================================================================

DO $seed$
DECLARE
  v_tenant_id       UUID := '00000000-0000-0000-0000-000000000001';
  v_admin_id        UUID := '56de939f-317b-40fd-95ba-eb09bfee8afb'; -- Basil Fawwad
  v_today_pkt       DATE := (now() AT TIME ZONE 'Asia/Karachi')::date;

  -- Active Projects in Ziel Default Workspace
  v_proj_apex       UUID := '8093c817-b9b2-42c5-b001-afb39632fc78'; -- [SEED] Apex Banking Portal
  v_proj_horizon    UUID := 'e8ddd156-cc13-4fd7-a9bd-0e68aa859334'; -- [SEED] Horizon E-Commerce Migration
  v_proj_nova       UUID := '194d3100-6893-4946-9d3d-6e93522a9e59'; -- [SEED] Nova Patient App
  v_proj_medflow    UUID := 'd0000000-0000-0000-0000-000000000002'; -- MedFlow Telehealth Portal

  -- Workflow Statuses: [SEED] Standard Delivery Workflow
  v_seed_st_todo    UUID := '5b5c1479-136b-4f3d-9db2-204ac4b85ffc'; -- Backlog
  v_seed_st_prog    UUID := '7f6b7f3a-a844-4125-9b8b-ede30085e446'; -- In Progress
  v_seed_st_qa      UUID := '030458a1-448e-47bf-b738-205c2e2c83f9'; -- In Review / QA
  v_seed_st_done    UUID := '94897af3-c7b8-4fd9-971e-6839ca05348e'; -- Done

  -- Workflow Statuses: Standard Agile Delivery
  v_std_st_prog     UUID := 'b0000000-0000-0000-0000-000000000002'; -- In Progress

  -- Active Team Members
  v_emp_ali         UUID := '896995ac-c95f-47d3-9864-4a1e6f7af584'; -- [SEED] Ali Raza
  v_emp_ayesha      UUID := 'ba7b9e1c-b853-4b5a-99e4-267e65339ff7'; -- [SEED] Ayesha Noor
  v_emp_bilal       UUID := '961fb0aa-296c-4fd2-a91c-8f7a9cae2091'; -- [SEED] Bilal Ahmed
  v_emp_usman       UUID := 'a6a16281-2f1b-4237-9d3e-ef24004fef9f'; -- [SEED] Usman Malik
  v_pm_sara         UUID := '4305f13a-b1b3-42e5-abfb-bbf67cde3f36'; -- [SEED] Sara Khan
  v_hr_hina         UUID := 'c095409f-564f-41ea-8764-db0ee7e2a97c'; -- [SEED] Hina Tariq
  v_emp_hashir      UUID := 'af374181-d7da-4096-8e0c-2502c17100ad'; -- Hashir Ameer
  v_emp_waqar       UUID := '085a4266-aac4-4c96-925b-79c8d052b432'; -- Muhammad Waqar Abid

  -- Phase IDs
  v_ph_apex_1       UUID;
  v_ph_apex_2       UUID;
  v_ph_hor_1        UUID;
  v_ph_nova_1       UUID;
  v_ph_med_1        UUID;

  -- Sprint IDs
  v_sp_apex_prev    UUID;
  v_sp_apex_curr    UUID;
  v_sp_hor_curr     UUID;
  v_sp_nova_curr    UUID;
  v_sp_med_curr     UUID;

  -- Task IDs
  v_t_apex_1        UUID;
  v_t_apex_2        UUID;
  v_t_apex_3        UUID;
  v_t_apex_4        UUID;
  v_t_hor_1         UUID;
  v_t_hor_2         UUID;
  v_t_nova_1        UUID;
  v_t_nova_2        UUID;
  v_t_med_1         UUID;
  v_t_med_2         UUID;

  -- Loop variables
  v_day             DATE;
  v_emp             RECORD;
  v_has_leave       BOOLEAN;
  v_is_workday      BOOLEAN;
  v_late_mins       INTEGER;
  v_clock_in_ts     TIMESTAMPTZ;
  v_clock_out_ts    TIMESTAMPTZ;
  v_log_id          UUID;
  v_draft_log_id    UUID;
  v_day_offset      INTEGER;
BEGIN
  -- Set admin JWT claims for this transaction so triggers calling auth.uid()
  -- and public.current_tenant_id() (e.g. record_task_status_history) resolve cleanly.
  PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text,
    true
  );

  -- --------------------------------------------------------------------------
  -- 1. PROJECT PHASES
  -- --------------------------------------------------------------------------
  SELECT id INTO v_ph_apex_1 FROM public.project_phases
  WHERE project_id = v_proj_apex AND title = '[10D-SEED] Phase 1: Core Ledger & Auth' LIMIT 1;
  IF v_ph_apex_1 IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_apex, '[10D-SEED] Phase 1: Core Ledger & Auth', v_today_pkt - 3, 10)
    RETURNING id INTO v_ph_apex_1;
  END IF;

  SELECT id INTO v_ph_apex_2 FROM public.project_phases
  WHERE project_id = v_proj_apex AND title = '[10D-SEED] Phase 2: Reporting & Payments' LIMIT 1;
  IF v_ph_apex_2 IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_apex, '[10D-SEED] Phase 2: Reporting & Payments', v_today_pkt + 14, 11)
    RETURNING id INTO v_ph_apex_2;
  END IF;

  SELECT id INTO v_ph_hor_1 FROM public.project_phases
  WHERE project_id = v_proj_horizon AND title = '[10D-SEED] Phase 1: Checkout & Catalog Cutover' LIMIT 1;
  IF v_ph_hor_1 IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_horizon, '[10D-SEED] Phase 1: Checkout & Catalog Cutover', v_today_pkt + 10, 10)
    RETURNING id INTO v_ph_hor_1;
  END IF;

  SELECT id INTO v_ph_nova_1 FROM public.project_phases
  WHERE project_id = v_proj_nova AND title = '[10D-SEED] Phase 1: Patient Portal & Compliance' LIMIT 1;
  IF v_ph_nova_1 IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_nova, '[10D-SEED] Phase 1: Patient Portal & Compliance', v_today_pkt + 12, 10)
    RETURNING id INTO v_ph_nova_1;
  END IF;

  SELECT id INTO v_ph_med_1 FROM public.project_phases
  WHERE project_id = v_proj_medflow AND title = '[10D-SEED] Phase 1: Video Consult & Billing' LIMIT 1;
  IF v_ph_med_1 IS NULL THEN
    INSERT INTO public.project_phases (tenant_id, project_id, title, due_date, sort_order)
    VALUES (v_tenant_id, v_proj_medflow, '[10D-SEED] Phase 1: Video Consult & Billing', v_today_pkt + 14, 10)
    RETURNING id INTO v_ph_med_1;
  END IF;

  -- --------------------------------------------------------------------------
  -- 2. SPRINTS (each linked to its project's phase_id)
  -- --------------------------------------------------------------------------
  SELECT id INTO v_sp_apex_prev FROM public.sprints
  WHERE project_id = v_proj_apex AND name = '[10D-SEED] Apex Sprint 11 (Completed)' LIMIT 1;
  IF v_sp_apex_prev IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_1, '[10D-SEED] Apex Sprint 11 (Completed)', v_today_pkt - 14, v_today_pkt - 5, 'completed')
    RETURNING id INTO v_sp_apex_prev;
  END IF;

  SELECT id INTO v_sp_apex_curr FROM public.sprints
  WHERE project_id = v_proj_apex AND name = '[10D-SEED] Apex Sprint 12 (Active)' LIMIT 1;
  IF v_sp_apex_curr IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_2, '[10D-SEED] Apex Sprint 12 (Active)', v_today_pkt - 4, v_today_pkt + 9, 'active')
    RETURNING id INTO v_sp_apex_curr;
  END IF;

  SELECT id INTO v_sp_hor_curr FROM public.sprints
  WHERE project_id = v_proj_horizon AND name = '[10D-SEED] Horizon Sprint 8 (Active)' LIMIT 1;
  IF v_sp_hor_curr IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_horizon, v_ph_hor_1, '[10D-SEED] Horizon Sprint 8 (Active)', v_today_pkt - 6, v_today_pkt + 7, 'active')
    RETURNING id INTO v_sp_hor_curr;
  END IF;

  SELECT id INTO v_sp_nova_curr FROM public.sprints
  WHERE project_id = v_proj_nova AND name = '[10D-SEED] Nova Sprint 6 (Active)' LIMIT 1;
  IF v_sp_nova_curr IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_nova, v_ph_nova_1, '[10D-SEED] Nova Sprint 6 (Active)', v_today_pkt - 5, v_today_pkt + 8, 'active')
    RETURNING id INTO v_sp_nova_curr;
  END IF;

  SELECT id INTO v_sp_med_curr FROM public.sprints
  WHERE project_id = v_proj_medflow AND name = '[10D-SEED] MedFlow Sprint 4 (Active)' LIMIT 1;
  IF v_sp_med_curr IS NULL THEN
    INSERT INTO public.sprints (tenant_id, project_id, phase_id, name, start_date, end_date, status)
    VALUES (v_tenant_id, v_proj_medflow, v_ph_med_1, '[10D-SEED] MedFlow Sprint 4 (Active)', v_today_pkt - 7, v_today_pkt + 6, 'active')
    RETURNING id INTO v_sp_med_curr;
  END IF;

  -- --------------------------------------------------------------------------
  -- 3. PROJECT MEMBERSHIPS
  -- --------------------------------------------------------------------------
  INSERT INTO public.project_members (tenant_id, project_id, user_id, allocation_percentage)
  SELECT v_tenant_id, m.proj_id, m.uid, m.alloc
  FROM (VALUES
    (v_proj_apex,    v_emp_ali,    80),
    (v_proj_apex,    v_emp_ayesha, 50),
    (v_proj_apex,    v_pm_sara,    50),
    (v_proj_apex,    v_emp_hashir, 80),
    (v_proj_horizon, v_emp_usman,  80),
    (v_proj_horizon, v_emp_bilal,  60),
    (v_proj_nova,    v_emp_ayesha, 50),
    (v_proj_nova,    v_emp_bilal,  40),
    (v_proj_medflow, v_emp_waqar,  100),
    (v_proj_medflow, v_pm_sara,    50),
    (v_proj_medflow, v_hr_hina,    30)
  ) AS m(proj_id, uid, alloc)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.project_members pm
    WHERE pm.project_id = m.proj_id
      AND pm.user_id = m.uid
      AND pm.removed_at IS NULL
  );

  -- --------------------------------------------------------------------------
  -- 4. TASKS
  -- --------------------------------------------------------------------------
  SELECT id INTO v_t_apex_1 FROM public.tasks WHERE project_id = v_proj_apex AND title = '[10D-SEED] Settlement Batch Reconciliation API' LIMIT 1;
  IF v_t_apex_1 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_2, v_sp_apex_curr,
      '[10D-SEED] Settlement Batch Reconciliation API',
      'Implement idempotent settlement batch reconciliation endpoint with retry telemetry and audit entries.',
      v_emp_ali, v_admin_id, 'high', 'in_progress', v_seed_st_prog, 24, v_today_pkt - 8, v_today_pkt + 4, true)
    RETURNING id INTO v_t_apex_1;
  END IF;

  SELECT id INTO v_t_apex_2 FROM public.tasks WHERE project_id = v_proj_apex AND title = '[10D-SEED] Account Statement Export UI' LIMIT 1;
  IF v_t_apex_2 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_2, v_sp_apex_curr,
      '[10D-SEED] Account Statement Export UI',
      'Build PDF/CSV export modal and date-range picker for customer banking statements.',
      v_emp_hashir, v_admin_id, 'medium', 'in_progress', v_seed_st_prog, 16, v_today_pkt - 6, v_today_pkt + 5, true)
    RETURNING id INTO v_t_apex_2;
  END IF;

  SELECT id INTO v_t_apex_3 FROM public.tasks WHERE project_id = v_proj_apex AND title = '[10D-SEED] OAuth2 Token Rotation Hardening' LIMIT 1;
  IF v_t_apex_3 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, completed_at, progress, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_1, v_sp_apex_prev,
      '[10D-SEED] OAuth2 Token Rotation Hardening',
      'Completed refresh-token rotation with replay detection for Apex mobile and web clients.',
      v_emp_ali, v_admin_id, 'high', 'completed', v_seed_st_done, 18, v_today_pkt - 12, v_today_pkt - 5, now() - interval '5 days', 100, true)
    RETURNING id INTO v_t_apex_3;
  END IF;

  SELECT id INTO v_t_apex_4 FROM public.tasks WHERE project_id = v_proj_apex AND title = '[10D-SEED] Backlog: Wire Transfer Limits Config' LIMIT 1;
  IF v_t_apex_4 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_apex, v_ph_apex_2, NULL,
      '[10D-SEED] Backlog: Wire Transfer Limits Config',
      'Backlog task assigned to Ali Raza outside the active sprint for testing Task Based Logs edge cases.',
      v_emp_ali, v_admin_id, 'low', 'todo', v_seed_st_todo, 8, v_today_pkt, v_today_pkt + 12, false)
    RETURNING id INTO v_t_apex_4;
  END IF;

  SELECT id INTO v_t_hor_1 FROM public.tasks WHERE project_id = v_proj_horizon AND title = '[10D-SEED] Inventory Delta Sync Worker' LIMIT 1;
  IF v_t_hor_1 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_horizon, v_ph_hor_1, v_sp_hor_curr,
      '[10D-SEED] Inventory Delta Sync Worker',
      'Background sync pipeline reconciling ERP stock deltas against storefront SKUs every 5 minutes.',
      v_emp_usman, v_admin_id, 'high', 'in_progress', v_seed_st_prog, 28, v_today_pkt - 9, v_today_pkt + 3, true)
    RETURNING id INTO v_t_hor_1;
  END IF;

  SELECT id INTO v_t_hor_2 FROM public.tasks WHERE project_id = v_proj_horizon AND title = '[10D-SEED] Checkout Regression Playwright Suite' LIMIT 1;
  IF v_t_hor_2 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_horizon, v_ph_hor_1, v_sp_hor_curr,
      '[10D-SEED] Checkout Regression Playwright Suite',
      'Automated E2E verification for promo codes, multi-currency tax rules, and split shipments.',
      v_emp_bilal, v_admin_id, 'medium', 'in_progress', v_seed_st_qa, 16, v_today_pkt - 7, v_today_pkt + 4, true)
    RETURNING id INTO v_t_hor_2;
  END IF;

  SELECT id INTO v_t_nova_1 FROM public.tasks WHERE project_id = v_proj_nova AND title = '[10D-SEED] Patient Intake Accessibility Redesign' LIMIT 1;
  IF v_t_nova_1 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_nova, v_ph_nova_1, v_sp_nova_curr,
      '[10D-SEED] Patient Intake Accessibility Redesign',
      'WCAG 2.1 AA form contrast, RTL layout polish, and mobile step indicator components.',
      v_emp_ayesha, v_admin_id, 'high', 'in_progress', v_seed_st_prog, 20, v_today_pkt - 8, v_today_pkt + 5, true)
    RETURNING id INTO v_t_nova_1;
  END IF;

  SELECT id INTO v_t_nova_2 FROM public.tasks WHERE project_id = v_proj_nova AND title = '[10D-SEED] HIPAA Audit Log Verification' LIMIT 1;
  IF v_t_nova_2 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_nova, v_ph_nova_1, v_sp_nova_curr,
      '[10D-SEED] HIPAA Audit Log Verification',
      'Verify field-level access logs and tamper-evident export checksums across patient endpoints.',
      v_emp_bilal, v_admin_id, 'high', 'in_progress', v_seed_st_qa, 14, v_today_pkt - 6, v_today_pkt + 6, true)
    RETURNING id INTO v_t_nova_2;
  END IF;

  SELECT id INTO v_t_med_1 FROM public.tasks WHERE project_id = v_proj_medflow AND title = '[10D-SEED] WebRTC Consultation Signaling Service' LIMIT 1;
  IF v_t_med_1 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_medflow, v_ph_med_1, v_sp_med_curr,
      '[10D-SEED] WebRTC Consultation Signaling Service',
      'Implement ICE candidate relay, room expiry cleanup, and reconnection telemetry.',
      v_emp_waqar, v_admin_id, 'high', 'in_progress', v_std_st_prog, 30, v_today_pkt - 9, v_today_pkt + 5, true)
    RETURNING id INTO v_t_med_1;
  END IF;

  SELECT id INTO v_t_med_2 FROM public.tasks WHERE project_id = v_proj_medflow AND title = '[10D-SEED] Sprint Release Coordination & UAT Sign-off' LIMIT 1;
  IF v_t_med_2 IS NULL THEN
    INSERT INTO public.tasks (tenant_id, project_id, phase_id, sprint_id, title, description, assigned_to, created_by, priority, status, status_id, estimated_hours, start_date, due_date, client_visible)
    VALUES (v_tenant_id, v_proj_medflow, v_ph_med_1, v_sp_med_curr,
      '[10D-SEED] Sprint Release Coordination & UAT Sign-off',
      'Coordinate stakeholder demos, UAT defect triage, and release readiness checklist.',
      v_pm_sara, v_admin_id, 'medium', 'in_progress', v_std_st_prog, 16, v_today_pkt - 8, v_today_pkt + 4, true)
    RETURNING id INTO v_t_med_2;
  END IF;

  -- --------------------------------------------------------------------------
  -- 5, 6, 7, 8. LAST 10 DAYS: ATTENDANCE + STANDUPS + DAILY LOGS + TIMER SESSIONS
  -- --------------------------------------------------------------------------
  FOR v_emp IN
    SELECT * FROM (VALUES
      (v_emp_ali,    v_proj_apex,    v_t_apex_1, v_seed_st_prog, 'development', 'onsite'),
      (v_emp_ayesha, v_proj_nova,    v_t_nova_1, v_seed_st_prog, 'designing',   'remote'),
      (v_emp_bilal,  v_proj_horizon, v_t_hor_2,  v_seed_st_qa,   'testing',     'onsite'),
      (v_emp_usman,  v_proj_horizon, v_t_hor_1,  v_seed_st_prog, 'development', 'onsite'),
      (v_pm_sara,    v_proj_medflow, v_t_med_2,  v_std_st_prog,  'meeting',     'onsite'),
      (v_emp_hashir, v_proj_apex,    v_t_apex_2, v_seed_st_prog, 'development', 'onsite'),
      (v_emp_waqar,  v_proj_medflow, v_t_med_1,  v_std_st_prog,  'development', 'remote')
    ) AS e(user_id, proj_id, task_id, status_id, category, work_mode)
  LOOP
    FOR v_day_offset IN REVERSE 9..0 LOOP
      v_day := v_today_pkt - v_day_offset;

      v_is_workday := public.is_user_working_day(v_tenant_id, v_emp.user_id, v_day);
      IF NOT COALESCE(v_is_workday, false) THEN
        CONTINUE;
      END IF;

      -- Skip if employee has an approved leave overlapping this day
      SELECT EXISTS (
        SELECT 1
        FROM public.leave_requests lr
        WHERE lr.tenant_id = v_tenant_id
          AND lr.user_id = v_emp.user_id
          AND lr.status = 'approved'
          AND v_day BETWEEN lr.start_date AND lr.end_date
      ) INTO v_has_leave;

      IF v_has_leave THEN
        CONTINUE;
      END IF;

      -- Deterministic slight lateness on every 3rd past day
      v_late_mins := CASE WHEN (v_day_offset % 3 = 0 AND v_day_offset > 0) THEN 22 ELSE 0 END;
      v_clock_in_ts  := ((v_day::text || ' 10:00:00+05')::timestamptz) + make_interval(mins => v_late_mins);
      v_clock_out_ts := ((v_day::text || ' 19:00:00+05')::timestamptz) + make_interval(mins => v_late_mins);

      -- 5. Attendance (today stays open/clocked-in so timers can be tested live)
      IF NOT EXISTS (
        SELECT 1 FROM public.attendance a
        WHERE a.tenant_id = v_tenant_id
          AND a.user_id = v_emp.user_id
          AND a.date = v_day
      ) THEN
        INSERT INTO public.attendance (
          tenant_id, user_id, date, clock_in, clock_out,
          work_mode, is_late, minutes_late, hours_late, notes
        )
        VALUES (
          v_tenant_id,
          v_emp.user_id,
          v_day,
          v_clock_in_ts,
          CASE WHEN v_day_offset = 0 THEN NULL ELSE v_clock_out_ts END,
          v_emp.work_mode,
          (v_late_mins > 15),
          CASE WHEN v_late_mins > 15 THEN v_late_mins ELSE 0 END,
          CASE WHEN v_late_mins > 15 THEN ROUND((v_late_mins / 60.0)::numeric, 2) ELSE 0 END,
          '[10D-SEED] Seeded attendance record'
        );
      END IF;

      -- 6. Daily Standups
      INSERT INTO public.daily_standups (tenant_id, user_id, date, is_done)
      VALUES (v_tenant_id, v_emp.user_id, v_day, true)
      ON CONFLICT (user_id, date) DO NOTHING;

      -- 7 & 8. Daily Logs + Linked Task Timer Sessions
      IF v_day_offset > 0 THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.daily_logs dl
          WHERE dl.tenant_id = v_tenant_id
            AND dl.user_id = v_emp.user_id
            AND dl.log_date = v_day
        ) THEN
          -- Morning segment: 4h (14400s)
          INSERT INTO public.daily_logs (
            tenant_id, user_id, project_id, task_id, status_id, hours_status_id,
            category, hours, description, log_date, status, is_late, is_overtime, submitted_at
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_emp.status_id, v_emp.status_id,
            v_emp.category, 4.0000,
            '[10D-SEED] Morning focus block: implemented core changes, unit coverage, and peer review fixes for ' || to_char(v_day, 'YYYY-MM-DD') || '.',
            v_day, 'submitted', false, false, v_clock_out_ts - interval '5 minutes'
          )
          RETURNING id INTO v_log_id;

          INSERT INTO public.task_timer_sessions (
            tenant_id, user_id, project_id, task_id, work_date, status, is_resumable,
            started_at, last_resumed_at, ended_at, accumulated_seconds,
            daily_log_id, logged_hours, logged_at, pause_reason
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_day, 'logged', false,
            v_clock_in_ts + interval '15 minutes', NULL, v_clock_in_ts + interval '4 hours 15 minutes', 14400,
            v_log_id, 4.0000, v_clock_in_ts + interval '4 hours 16 minutes', 'manual'
          );

          -- Afternoon segment: 3.5h (12600s)
          INSERT INTO public.daily_logs (
            tenant_id, user_id, project_id, task_id, status_id, hours_status_id,
            category, hours, description, log_date, status, is_late, is_overtime, submitted_at
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_emp.status_id, v_emp.status_id,
            CASE WHEN v_emp.category = 'meeting' THEN 'documentation' ELSE 'code_review' END,
            3.5000,
            '[10D-SEED] Afternoon execution block: verified integration flows, updated documentation, and synced with team on ' || to_char(v_day, 'YYYY-MM-DD') || '.',
            v_day, 'submitted', false, false, v_clock_out_ts - interval '2 minutes'
          )
          RETURNING id INTO v_log_id;

          INSERT INTO public.task_timer_sessions (
            tenant_id, user_id, project_id, task_id, work_date, status, is_resumable,
            started_at, last_resumed_at, ended_at, accumulated_seconds,
            daily_log_id, logged_hours, logged_at, pause_reason
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_day, 'logged', false,
            v_clock_in_ts + interval '5 hours', NULL, v_clock_in_ts + interval '8 hours 30 minutes', 12600,
            v_log_id, 3.5000, v_clock_in_ts + interval '8 hours 31 minutes', NULL
          );
        END IF;

      -- Today: paused-and-logged draft (45m = 2700s) for Ali Raza and Hashir Ameer
      ELSIF v_emp.user_id IN (v_emp_ali, v_emp_hashir) THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.daily_logs dl
          WHERE dl.tenant_id = v_tenant_id
            AND dl.user_id = v_emp.user_id
            AND dl.log_date = v_day
        ) AND NOT EXISTS (
          SELECT 1 FROM public.task_timer_sessions ts
          WHERE ts.tenant_id = v_tenant_id
            AND ts.user_id = v_emp.user_id
            AND ts.status IN ('running', 'paused', 'completed')
        ) THEN
          INSERT INTO public.daily_logs (
            tenant_id, user_id, project_id, task_id, status_id, hours_status_id,
            category, hours, description, log_date, status, is_late, is_overtime
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_emp.status_id, v_emp.status_id,
            v_emp.category, 0.7500,
            '[10D-SEED] Today first paused segment (45m) - ready to test Resume continuation and Finish behavior.',
            v_day, 'draft', false, false
          )
          RETURNING id INTO v_draft_log_id;

          INSERT INTO public.task_timer_sessions (
            tenant_id, user_id, project_id, task_id, work_date, status, is_resumable,
            started_at, last_resumed_at, ended_at, accumulated_seconds,
            daily_log_id, logged_hours, logged_at, pause_reason
          )
          VALUES (
            v_tenant_id, v_emp.user_id, v_emp.proj_id, v_emp.task_id, v_day, 'logged', true,
            now() - interval '60 minutes', NULL, now() - interval '15 minutes', 2700,
            v_draft_log_id, 0.7500, now() - interval '14 minutes', 'manual'
          );
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END $seed$;

-- ============================================================================
-- OPTIONAL CLEANUP QUERY (uncomment to remove all [10D-SEED] records cleanly)
-- ============================================================================
-- DELETE FROM public.task_timer_sessions WHERE daily_log_id IN (SELECT id FROM public.daily_logs WHERE description LIKE '[10D-SEED]%');
-- DELETE FROM public.daily_logs WHERE description LIKE '[10D-SEED]%';
-- DELETE FROM public.attendance WHERE notes = '[10D-SEED] Seeded attendance record';
-- DELETE FROM public.tasks WHERE title LIKE '[10D-SEED]%';
-- DELETE FROM public.sprints WHERE name LIKE '[10D-SEED]%';
-- DELETE FROM public.project_phases WHERE title LIKE '[10D-SEED]%';
