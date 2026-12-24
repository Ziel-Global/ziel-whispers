# Ziel Log System — Database Schema & Relational Architecture

## Schema Overview
The database layer is hosted on PostgreSQL (Supabase 14+), featuring **Multi-Tenant Row Level Security (RLS)** across all production tables, database-level constraint enforcement, automated audit triggers, dynamic `pg_cron` jobs, and high-performance RPC functions.

All platform tables are strictly scoped to a tenant via `tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE` (with the exception of global platform governance registries `tenants` and `platform_roles`). Cross-tenant data access is mathematically blocked at the database engine level via `AS RESTRICTIVE` RLS policies evaluated using `public.current_tenant_id()`.

The schema comprises **58 relational tables** grouped into 12 functional domains:
0. **Multi-Tenancy & Platform Governance**: `tenants`, `tenant_branding`, `platform_roles`
1. **User Identity & Access**: `users`, `departments`, `login_attempts`, `system_settings`, `audit_logs`
2. **Attendance & Time Tracking**: `attendance`, `auto_clockout_acks`, `remote_work_requests`, `holidays`, `late_deduction_periods`, `late_waivers`, `late_deductions`
3. **Daily Work Logs & Standups**: `daily_logs`, `daily_standups`, `missed_logs`, `task_timer_sessions`
4. **Leave Management**: `leave_requests`, `leave_balances`, `leave_types`
5. **Project Engine**: `projects`, `project_settings`, `project_settings_kv`, `project_roles`, `project_members`, `project_phases`, `sprints`, `sprint_snapshots`, `project_health_snapshots`, `project_status_updates`
6. **Task Execution & Workflow Engine**: `workflow_templates`, `workflow_statuses`, `workflow_transitions`, `task_types`, `tasks`, `task_collaborators`, `task_dependencies`, `task_comments`, `task_blockers`, `task_status_history`, `task_schedule_snapshots`
7. **Automation Engine**: `automation_rules`, `automation_rule_runs`
8. **Client Portal**: `clients`, `client_action_items`, `client_action_item_messages`, `client_portal_messages`
9. **Skill Metrics**: `skills`, `employee_skills`, `project_skill_requirements`, `skill_evaluations`
10. **Communications**: `announcements`, `announcement_reads`, `notifications`
11. **Legacy / Compatibility**: `goals`, `goal_resources`

---

## 1. Complete Table Definitions & Column Specifications

### `tenants`
Master tenant workspace directory.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`): Unique workspace identifier.
- `name` (text, NOT NULL): Organization display name.
- `slug` (text, NOT NULL, UNIQUE): URL-friendly workspace identifier.
- `status` (`tenant_status`, NOT NULL, DEFAULT `'active'`): Status: `'active'`, `'suspended'`, `'trial'`, `'archived'`.
- `feature_mode` (text, NOT NULL, DEFAULT `'all'`): Allowed values: `'all'`, `'attendance_only'`. Controlled exclusively by Platform SSAs.
- `arabic_enabled` (boolean, NOT NULL, DEFAULT `false`): Enables Arabic (RTL) UI language for this workspace. Controlled exclusively by Platform SSAs.
- `french_enabled` (boolean, NOT NULL, DEFAULT `false`): Enables French UI language for this workspace. Controlled exclusively by Platform SSAs.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `tenant_branding`
Tenant-specific white-label identity and CSS custom color tokens.
- `tenant_id` (uuid, PK, FK -> `tenants.id` ON DELETE CASCADE).
- `app_name` (text, NOT NULL, DEFAULT `'Ziel Whispers'`).
- `logo_url` (text, nullable): Public URL in `tenant-assets/<tenant_id>/...`.
- `favicon_url` (text, nullable): Custom favicon asset URL.
- `primary_color` (text, NOT NULL, DEFAULT `'17 84% 52%'`): HSL brand color string.
- `secondary_color` (text, NOT NULL, DEFAULT `'40 8% 96%'`): HSL secondary accent color string.
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `platform_roles`
Super Super Admin (SSA) platform authority registry.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `user_id` (uuid, NOT NULL, UNIQUE, FK -> `auth.users.id` ON DELETE CASCADE).
- `role` (`platform_role_type`, NOT NULL): Allowed values: `'Master_SSA'`, `'Provisioning_SSA'`, `'Support_SSA'`.
- `granted_by` (uuid, nullable, FK -> `auth.users.id`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `users`
Master employee, manager, administrator, and client account directory.
- `id` (uuid, PK): Maps 1:1 with Supabase Auth `auth.users.id`.
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE): Multi-tenant workspace isolation key.
- `full_name` (text, NOT NULL): Employee full legal/display name.
- `email` (text, NOT NULL, UNIQUE): System login email.
- `role` (text, NOT NULL): Allowed values: `'admin'`, `'hr_manager'`, `'project_manager'`, `'employee'`, `'client'`, `'client member'`.
- `department` (text, NOT NULL): Department name (e.g., Engineering, Design, HR, Marketing, Operations, Finance, SQA, Management, Sales, Other).
- `designation` (text, NOT NULL): Professional role title.
- `employment_type` (text, NOT NULL, DEFAULT `'full-time'`): Work arrangement: `'full-time'`, `'part-time'`, `'contract'`.
- `reports_to` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL): Direct reporting manager in organizational hierarchy.
- `is_department_head` (boolean, NOT NULL, DEFAULT `false`): Flags department heads for departmental analytics & approvals.
- `status` (text, NOT NULL, DEFAULT `'active'`): Status flag (`'active'`, `'inactive'`).
- `must_change_password` (boolean, NOT NULL, DEFAULT `false`): Flag forcing password update on next login.
- `working_days` (numeric, NOT NULL, DEFAULT `5`): Work week schedule: `5` (Mon–Fri) or `6` (Mon–Sat).
- `working_days_of_week` (integer[], NOT NULL, DEFAULT `'{1,2,3,4,5}'`): Explicit ISO/JS weekday schedule (`0` = Sun .. `6` = Sat) normalized by `trg_05_normalize_user_working_days`.
- `translations` (jsonb, NOT NULL, DEFAULT `'{}'::jsonb`): Multilingual field translations (`full_name`, `designation`).
- `join_date` (date, nullable): Formal employment commencement date.
- `left_at` (date, nullable): Formal departure date for employee attrition analytics.
- `exit_reason` (text, nullable): Reason for termination or resignation.
- `restrict_logs` (boolean, NOT NULL, DEFAULT `true`): When `true`, user must log against an assigned task ("Other" task option is disabled). When `false`, user may select "Other" task.
- `task_timer_enabled` (boolean, NOT NULL, DEFAULT `true`): Per-user Admin logging mode toggle for eligible roles (`employee`, `project_manager`, `hr_manager`): `true` = **Task Based Logs** (timer-only, locked duration, assigned tasks/projects only), `false` = **Manual Logged Hours** (editable Hours + Minutes without timer UI).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`): Record creation timestamp.
- `created_by` (uuid, nullable, FK -> `users.id`): Creator user ID.
- `avatar_url` (text, nullable): Storage path or external URL for user avatar.
- `phone` (text, nullable): Employee contact telephone number.
- `shift_start` (text, nullable): Custom shift start in `HH:mm` format (PKT).
- `shift_end` (text, nullable): Custom shift end in `HH:mm` format (PKT).
- `has_custom_shift` (boolean, NOT NULL, DEFAULT `false`): Enables user-specific shift times over global defaults.
- `is_night_shift` (boolean, NOT NULL, DEFAULT `false`): Indicates overnight shift spanning across midnight PKT.
- `overtime_enabled` (boolean, NOT NULL, DEFAULT `false`): Grants permission to record billable overtime past regular shift allocation.
- `remote_access` (boolean, NOT NULL, DEFAULT `false`): Allows remote clock-in within specified date bounds.
- `remote_access_from` (date, nullable): Beginning of remote clock-in eligibility.
- `remote_access_to` (date, nullable): End of remote clock-in eligibility.
- `remote_access_bulk` (boolean, nullable): Flag indicating remote access was granted via global administrative broadcast.
- `log_edit_days` (integer, nullable): Custom grace window for editing historical logs (overrides system default).
- `is_oversight` (boolean, NOT NULL, DEFAULT `false`): Flags high-visibility team members for special managerial tracking.
- `client_id` (uuid, nullable, FK -> `clients.id` ON DELETE SET NULL): Link for external client member accounts.

---

### `departments`
Per-tenant dynamic department catalog managed by Admins in Settings → Global Settings.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, DEFAULT `current_tenant_id()`, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL, CHECK 1–100 chars): Department name (case-insensitive unique per tenant).
- `translations` (jsonb, NOT NULL, DEFAULT `'{}'::jsonb`): Localized department names (`{"name": {"ar": "...", "fr": "..."}}`).
- `created_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `attendance`
Clock-in, clock-out, geofence audit, and shift completion records.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`): Unique attendance session record.
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE): Employee ID.
- `date` (date, NOT NULL): Calendar date in PKT (`YYYY-MM-DD`).
- `clock_in` (timestamptz, nullable): Exact clock-in timestamp with timezone.
- `clock_out` (timestamptz, nullable): Exact clock-out timestamp with timezone.
- `work_mode` (text, NOT NULL): Working environment: `'onsite'` or `'remote'`.
- `notes` (text, nullable): Employee optional shift notes.
- `is_late` (boolean, NOT NULL, DEFAULT `false`): Computed late arrival flag (true when arrival exceeds shift start + grace period).
- `minutes_late` (integer, NOT NULL, DEFAULT `0`): Total minutes from effective shift start to clock-in when late (includes the grace period; `0` when on time).
- `hours_late` (numeric(5,2), NOT NULL, DEFAULT `0`): Lateness converted to fractional hours (`ROUND(minutes_late / 60.0, 2)`).
- `auto_clocked_out` (boolean, NOT NULL, DEFAULT `false`): True if closed by automated midnight cleanup cron.
- `auto_clockout_notes` (text, nullable): System notes appended upon auto clock-out.
- `edited_by` (uuid, nullable, FK -> `users.id`): Last administrative editor ID.
- `log_reminder_time` (timestamptz, nullable): Calculated reminder time (15 mins prior to shift end).
- `log_reminder_sent` (boolean, NOT NULL, DEFAULT `false`): Delivery indicator for shift-end reminder.
- `translations` (jsonb, NOT NULL, DEFAULT `'{}'::jsonb`): Localized attendance `notes`.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`): Creation timestamp.

---

### `late_deduction_periods`
Per-tenant on/off history for automated late-arrival leave deductions (an open row with `disabled_on IS NULL` means the feature is currently active).
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `enabled_on` (date, NOT NULL): PKT start date from which late minutes count.
- `enabled_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `disabled_on` (date, nullable): PKT date when turned off (`NULL` while active).
- `disabled_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `late_waivers`
Audit history of waived and unwaived late arrivals (at most one active waiver where `unwaived_at IS NULL` per attendance row).
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `attendance_id` (uuid, NOT NULL, FK -> `attendance.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `attendance_date` (date, NOT NULL).
- `minutes_waived` (integer, NOT NULL).
- `reason` (text, NOT NULL): Allowed values: `'rain'`, `'traffic'`, `'other'`.
- `note` (text, nullable): Supporting note.
- `waived_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `waived_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `unwaived_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `unwaived_at` (timestamptz, nullable).
- `unwaive_reason` (text, nullable).

---

### `late_deductions`
Individual leave-day deductions triggered by cumulative late arrival minutes within a leave year.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `leave_year` (integer, NOT NULL): Leave year start (e.g., `2026` = June 1, 2026 – May 31, 2027).
- `day_length_minutes` (integer, NOT NULL, CHECK `> 0`): Frozen working-day length at deduction time.
- `is_uncovered` (boolean, NOT NULL, DEFAULT `false`): True when balance was `0` (flagged for HR instead of negative balance).
- `status` (text, NOT NULL, DEFAULT `'active'`): Allowed values: `'active'`, `'reversed'`.
- `reversal_kind` (text, nullable): Allowed values: `'auto'`, `'manual'`.
- `reversal_reason` (text, nullable).
- `reversed_by` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `reversed_at` (timestamptz, nullable).
- `deducted_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `holidays`
Official company and public holidays used for attendance and work day calculations.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `date` (date, NOT NULL): Date of holiday.
- `name` (text, NOT NULL): Holiday title (e.g., "Pakistan Day", "Eid-ul-Fitr").
- `region` (text, NOT NULL, DEFAULT `'PK'`): Country/region code.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(date, region)`.

---

### `auto_clockout_acks`
User acknowledgment of automated midnight clock-outs.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `attendance_id` (uuid, NOT NULL, FK -> `attendance.id` ON DELETE CASCADE).
- `acknowledged_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `daily_logs`
Hour-attributed daily work records and task progression submissions.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `project_id` (uuid, nullable, FK -> `projects.id` ON DELETE SET NULL): Nullable for miscellaneous work.
- `task_id` (uuid, nullable, FK -> `tasks.id` ON DELETE SET NULL): Associated task execution unit.
- `category` (text, NOT NULL): Log category (e.g., `development`, `meeting`, `bug_fix`, `code_review`, `testing`).
- `hours` (numeric(6,4), NOT NULL): Duration worked in exact minute-precision decimal hours (min 1 minute, max 24.0; displayed platform-wide as `1h 20m` / `8h`).
- `description` (text, NOT NULL): Narrative of activities completed (minimum 20 characters).
- `log_date` (date, NOT NULL): Date work occurred in PKT.
- `status` (text, NOT NULL, DEFAULT `'draft'`): Workflow state: `'draft'`, `'submitted'`.
- `is_late` (boolean, NOT NULL, DEFAULT `false`): Submission deadline breach indicator.
- `is_overtime` (boolean, NOT NULL, DEFAULT `false`): Hours exceeding regular shift allocation.
- `status_id` (uuid, nullable, FK -> `workflow_statuses.id`): Status of task at time of logging.
- `hours_status_id` (uuid, nullable, FK -> `workflow_statuses.id`): Explicit status to which logged hours are credited.
- `declared_transition_to` (uuid, nullable, FK -> `workflow_statuses.id`): Requested destination status.
- `declared_outcome_status_id` (uuid, nullable, FK -> `workflow_statuses.id`): Alias for requested transition.
- `admin_comment` (text, nullable): Administrative oversight notes.
- `admin_flagged` (boolean, NOT NULL, DEFAULT `false`): Flagged for audit review.
- `is_locked` (boolean, NOT NULL, DEFAULT `false`): Locked against further edits.
- `is_missed` (boolean, NOT NULL, DEFAULT `false`): Backfilled from a missed log reminder.
- `submitted_at` (timestamptz, nullable): Timestamp of final submission.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `daily_standups`
Standup participation tracking independent of work logs.
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `date` (date, NOT NULL): PKT calendar date.
- `is_done` (boolean, NOT NULL, DEFAULT `true`): Completion flag.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Primary Key*: Composite `(user_id, date)`.

---

### `missed_logs`
System-generated alerts for employees with missing work logs.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `date` (date, NOT NULL): Date of missing log.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `resolved_at` (timestamptz, nullable): When the user resolved the missed log.

---

### `task_timer_sessions`
Server-anchored live task time-tracking sessions for employees and managers (`employee`, `project_manager`, `hr_manager` only; excludes `admin`, `client`, `client member`, and Platform SSAs).
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, DEFAULT `current_tenant_id()`, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `work_date` (date, NOT NULL): PKT calendar date when session started.
- `status` (text, NOT NULL, CHECK `IN ('running', 'paused', 'completed', 'logged')`).
- `is_resumable` (boolean, NOT NULL, DEFAULT `false`): True when a paused session was logged so the task remains resumable (`Resume` / `Finish`) until resumed or closed via `finish_paused_task_timer`.
- `started_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `last_resumed_at` (timestamptz, nullable): Anchor timestamp while `status = 'running'`.
- `ended_at` (timestamptz, nullable): Finalization timestamp when completed/logged.
- `accumulated_seconds` (integer, NOT NULL, DEFAULT `0`, CHECK `>= 0`).
- `daily_log_id` (uuid, nullable, FK -> `daily_logs.id` ON DELETE SET NULL): Linked draft/submitted daily log (deleting an unsubmitted draft restores the session back to `paused`/`completed`).
- `logged_hours` (numeric(6,4), nullable): Server-derived exact minute-precision hours recorded when marked logged (nearest minute, 1m floor, 24h cap).
- `logged_at` (timestamptz, nullable).
- `pause_reason` (text, nullable, CHECK `IN ('manual', 'clock_out', 'auto_clock_out', 'feature_disabled', 'task_completed')`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Partial Index*: `(user_id) WHERE status IN ('running', 'paused', 'completed')` (`uq_task_timer_single_active_per_user` — enforces strictly one active or pending-log timer per user).

---

### `leave_requests`
Employee leave and absence applications.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `leave_type_id` (uuid, NOT NULL, FK -> `leave_types.id`).
- `start_date` (date, NOT NULL): Initial absence date.
- `end_date` (date, NOT NULL): Concluding absence date.
- `days_count` (numeric(4,1), NOT NULL): Total full days calculated.
- `hours` (numeric(4,1), nullable): Specific duration for hourly leave requests.
- `reason` (text, NOT NULL): Justification provided by applicant.
- `status` (text, NOT NULL, DEFAULT `'pending'`): Status: `'pending'`, `'approved'`, `'rejected'`, `'cancelled'`.
- `reviewed_by` (uuid, nullable, FK -> `users.id`): Reviewing manager/admin ID.
- `reviewed_at` (timestamptz, nullable): Decision timestamp.
- `admin_comment` (text, nullable): Administrative rationale or conditions.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `leave_balances`
Allocated vs. consumed employee leave entitlements.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `leave_type_id` (uuid, NOT NULL, FK -> `leave_types.id`).
- `year` (integer, NOT NULL): Leave year starting year (e.g. 2026 for 2026-06-01 to 2027-05-31).
- `allocated` (numeric(4,1), NOT NULL, DEFAULT `0`): Annual allowance.
- `used` (numeric(4,1), NOT NULL, DEFAULT `0`): Cumulative consumed days.
- *Unique Constraint*: `(user_id, leave_type_id, year)`.

---

### `leave_types`
Catalogue of leave categories and standard allocations.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Category title (Sick, Casual, Annual, Hourly).
- `days_allowed` (integer, NOT NULL, DEFAULT `12`): Base default quota.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(tenant_id, name)`.

---

### `remote_work_requests`
Formal Work-From-Home (WFH) applications.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `date` (date, NOT NULL): Requested remote date.
- `reason` (text, NOT NULL): Justification.
- `status` (text, NOT NULL, DEFAULT `'pending'`): Status: `'pending'`, `'approved'`, `'rejected'`.
- `reviewed_by` (uuid, nullable, FK -> `users.id`).
- `reviewed_at` (timestamptz, nullable).
- `admin_comment` (text, nullable).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `projects`
Central project entity, organizational container, and delivery budget definition.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Project name.
- `description` (text, nullable): Project summary and objectives.
- `client_id` (uuid, nullable, FK -> `clients.id` ON DELETE SET NULL): Sponsoring client.
- `status` (text, NOT NULL, DEFAULT `'active'`): Lifecycle: `'active'`, `'on_hold'`, `'completed'`, `'archived'`.
- `workflow_template_id` (uuid, nullable, FK -> `workflow_templates.id`): Active workflow blueprint.
- `start_date` (date, nullable): Project launch date.
- `end_date` (date, nullable): Target completion date.
- `baseline_end_date` (date, nullable): Initial baseline schedule target for schedule variance analysis.
- `is_billable` (boolean, NOT NULL, DEFAULT `true`): Billing indicator for financial and workforce analytics.
- `billing_type` (text, NOT NULL, DEFAULT `'t_and_m'` CHECK `(billing_type IN ('fixed', 't_and_m', 'retainer', 'internal'))`): Billing model.
- `budget_hours` (numeric(10,2), nullable): Total allocated effort budget in hours.
- `document_link` (text, nullable): External specification or document repository link.
- `status_note` (text, nullable): High-level executive milestone status summary.
- `client_visible` (boolean, NOT NULL, DEFAULT `false`): Toggles client portal accessibility.
- `created_by` (uuid, nullable, FK -> `users.id`): Project creator.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `project_settings` & `project_settings_kv`
Dynamic key-value configuration store scoping features per project.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, nullable, FK -> `projects.id` ON DELETE CASCADE): Null indicates organization default.
- `key` (text, NOT NULL): Setting identifier (e.g. `structure.phases.enabled`, `task.subtask.max_depth`).
- `value` (jsonb / text, NOT NULL): Configuration value.
- *Unique Constraint*: `(project_id, key)`.

---

### `project_roles`
Configurable project-level member roles (e.g. Tech Lead, Product Owner, Senior Developer).
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Role name.
- `permissions` (jsonb, NOT NULL, DEFAULT `'[]'::jsonb`): Granular permission flags.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `project_members`
Association between users, projects, allocations, and specific project roles.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `project_role_id` (uuid, nullable, FK -> `project_roles.id` ON DELETE SET NULL).
- `allocation_percentage` (numeric(5,2), NOT NULL, DEFAULT `100.00`): Employee staffing capacity percentage on project.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `removed_at` (timestamptz, nullable): Soft deletion marker.
- *Unique Constraint*: `(project_id, user_id)` where `removed_at IS NULL`.

---

### `project_phases`
Ordered developmental or delivery stages within a project.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Phase title.
- `sort_order` (integer, NOT NULL, DEFAULT `0`): Sequential ordering.
- `start_date` (date, nullable): Planned phase start.
- `end_date` (date, nullable): Planned phase finish.
- `status` (text, NOT NULL, DEFAULT `'planned'`): Status: `'planned'`, `'active'`, `'completed'`.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `sprints`
Time-boxed agile execution iterations.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `phase_id` (uuid, nullable, FK -> `project_phases.id` ON DELETE SET NULL): Optional nesting in a Phase.
- `name` (text, NOT NULL): Sprint title (e.g. "Sprint 24").
- `start_date` (date, NOT NULL): Iteration start date.
- `end_date` (date, NOT NULL): Iteration conclusion date.
- `status` (text, NOT NULL, DEFAULT `'planned'`): Status: `'planned'`, `'active'`, `'completed'`.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `sprint_snapshots`
Historical point-in-time metrics captured upon sprint completion.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `sprint_id` (uuid, NOT NULL, FK -> `sprints.id` ON DELETE CASCADE).
- `total_tasks` (integer, NOT NULL).
- `completed_tasks` (integer, NOT NULL).
- `total_hours_logged` (numeric(8,2), NOT NULL).
- `snapshot_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `workflow_templates`
Reusable workflow models defining the state progression of tasks.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Template name (e.g. "Standard Development", "Design Sprint").
- `description` (text, nullable): Scope and methodology summary.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(tenant_id, name)`.

---

### `workflow_statuses`
Statuses defining stages within a workflow template.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `workflow_template_id` (uuid, NOT NULL, FK -> `workflow_templates.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Status title (e.g., Backlog, In Development, Code Review, Quality Assurance, Done).
- `category` (text, NOT NULL): High-level category: `'todo'`, `'in_progress'`, `'done'`.
- `color` (text, NOT NULL, DEFAULT `'bg-gray-100 text-gray-800'`): UI badge styling.
- `sort_order` (integer, NOT NULL, DEFAULT `0`): Column display order.
- `is_initial` (boolean, NOT NULL, DEFAULT `false`): Target status on task creation.
- `retired` (boolean, NOT NULL, DEFAULT `false`): Soft retirement flag preventing future transitions while preserving historical tasks.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `workflow_transitions`
Directed graphs defining valid movements between workflow statuses.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `workflow_template_id` (uuid, NOT NULL, FK -> `workflow_templates.id` ON DELETE CASCADE).
- `from_status_id` (uuid, nullable, FK -> `workflow_statuses.id` ON DELETE CASCADE): Source status (null represents creation).
- `to_status_id` (uuid, NOT NULL, FK -> `workflow_statuses.id` ON DELETE CASCADE): Target status.
- `allowed_role_ids` (text[] / uuid[], nullable): Array of `project_roles.id` authorized to execute transition.

---

### `task_types`
Project-defined classifications for execution units (e.g. Story, Bug, Spike, Task).
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Classification title.
- `icon` (text, nullable): Visual icon identifier.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `tasks`
The universal work unit within the platform.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `task_type_id` (uuid, nullable, FK -> `task_types.id` ON DELETE SET NULL).
- `title` (text, NOT NULL): Task headline.
- `description` (text, nullable): Detailed task brief.
- `status_id` (uuid, NOT NULL, FK -> `workflow_statuses.id`): Active workflow state.
- `assigned_to` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL): Primary responsible assignee.
- `priority` (text, NOT NULL, DEFAULT `'medium'`): Priority: `'low'`, `'medium'`, `'high'`.
- `phase_id` (uuid, nullable, FK -> `project_phases.id` ON DELETE SET NULL): Linked structural phase.
- `sprint_id` (uuid, nullable, FK -> `sprints.id` ON DELETE SET NULL): Linked iteration.
- `parent_id` (uuid, nullable, FK -> `tasks.id` ON DELETE CASCADE): Parent task for direct subtasks.
- `require_subtasks_done` (boolean, NOT NULL, DEFAULT `false`): Gate blocking completion if child subtasks are open.
- `estimated_hours` (numeric(8,4), nullable): Planned effort in exact minute-precision hours (displayed as `1h 20m` / `8h`).
- `due_date` (date, nullable): Target delivery date.
- `started_at` (timestamptz, nullable): Timestamp when work first began on this task (cycle time calculation).
- `completed_at` (timestamptz, nullable): Automatically synchronized timestamp of terminal status entry.
- `is_flagged` (boolean, NOT NULL, DEFAULT `false`): Synced boolean indicating active blockers.
- `client_visible` (boolean, NOT NULL, DEFAULT `true`): Visibility toggle for client portal.
- `version` (integer, NOT NULL, DEFAULT `1`): Optimistic concurrency locking counter.
- `created_by` (uuid, nullable, FK -> `users.id`): Task author.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `task_collaborators`
Secondary team contributors attached to a task alongside the primary assignee.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `added_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(task_id, user_id)`.

---

### `task_dependencies`
Predecessor and successor constraints between tasks.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE): Dependent task.
- `depends_on_task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE): Prerequisite task.
- `dependency_type` (text, NOT NULL, DEFAULT `'finish_to_start'`): Dependency rule.
- *Check Constraint*: `task_id != depends_on_task_id`.
- *Unique Constraint*: `(task_id, depends_on_task_id)`.

---

### `task_blockers`
Impediments obstructing progress on a task.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `reason` (text, NOT NULL): Narrative description of impediment.
- `status` (text, NOT NULL, DEFAULT `'open'`): Status: `'open'`, `'resolved'`.
- `created_by` (uuid, NOT NULL, FK -> `users.id`).
- `resolved_by` (uuid, nullable, FK -> `users.id`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `resolved_at` (timestamptz, nullable).

---

### `task_comments`
Discussion thread and historical remarks on a task.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `author_id` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL).
- `author_type` (text, NOT NULL, DEFAULT `'user'`): Author classification: `'user'`, `'client'`, `'system'`.
- `body` (text, NOT NULL): Comment content.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `task_status_history`
Immutable audit log recording every task workflow status change.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `from_status_id` (uuid, nullable, FK -> `workflow_statuses.id`).
- `to_status_id` (uuid, nullable, FK -> `workflow_statuses.id`).
- `changed_by` (uuid, nullable, FK -> `users.id`).
- `changed_by_type` (text, NOT NULL, DEFAULT `'manual'`): Attribution: `'manual'`, `'system'`, `'automation'`, `'admin_override'`.
- `assigned_to_at_change` (uuid, nullable, FK -> `users.id`): Assignee snapshot at transition instant.
- `source` (text, NOT NULL, DEFAULT `'manual'`): Source channel.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `task_schedule_snapshots`
Analytical snapshots of task timeline variance for critical path analysis.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `task_id` (uuid, NOT NULL, FK -> `tasks.id` ON DELETE CASCADE).
- `planned_start` (date, nullable).
- `planned_end` (date, nullable).
- `actual_start` (date, nullable).
- `actual_end` (date, nullable).
- `snapshot_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `project_health_snapshots`
Calculated overall project health scores and trend indicators.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `health_score` (numeric(5,2), NOT NULL): 0–100 health composite.
- `schedule_variance_days` (integer, NOT NULL, DEFAULT `0`).
- `open_blockers_count` (integer, NOT NULL, DEFAULT `0`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `project_status_updates`
Formal project milestone summaries published to team and clients.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `author_id` (uuid, NOT NULL, FK -> `users.id`).
- `title` (text, NOT NULL): Summary headline.
- `body` (text, NOT NULL): Status report narrative.
- `overall_status` (text, NOT NULL, DEFAULT `'on_track'`): `'on_track'`, `'at_risk'`, `'delayed'`.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `automation_rules`
Declarative triggers, conditions, and actions for project workflow automation.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Rule title.
- `description` (text, NOT NULL): Intended automation behavior.
- `status` (text, NOT NULL, DEFAULT `'draft'`): `'draft'`, `'enabled'`, `'disabled'`.
- `trigger_type` (text, NOT NULL): Trigger: `'status_change'`, `'task_created'`, `'task_blocked'`, `'blocker_resolved'`, `'scheduled'`.
- `conditions` (jsonb, NOT NULL, DEFAULT `'[]'::jsonb`): Criteria array.
- `actions` (jsonb, NOT NULL, DEFAULT `'[]'::jsonb`): Execution payload array.
- `allow_triggering_other_rules` (boolean, NOT NULL, DEFAULT `false`): Enables recursive rule chaining.
- `priority` (integer, NOT NULL, DEFAULT `0`): Sequential priority weighting.
- `created_by` (uuid, nullable, FK -> `users.id`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `automation_rule_runs`
Audit and execution results for automated rule triggers.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `automation_rule_id` (uuid, NOT NULL, FK -> `automation_rules.id` ON DELETE CASCADE).
- `entity_type` (text, NOT NULL): Target entity type (e.g. `'task'`, `'blocker'`).
- `entity_id` (uuid, nullable): Target primary key.
- `root_event_id` (uuid, NOT NULL): Correlating root identifier for chain depth management.
- `result` (text, NOT NULL): Outcome: `'success'`, `'failed'`, `'skipped'`, `'condition_not_met'`.
- `error_message` (text, nullable): Failure diagnostic string.
- `triggered_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `clients`
External customer organizations.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Organization name.
- `industry` (text, nullable): Industry vertical.
- `contact_name` (text, nullable): Key representative.
- `contact_email` (text, nullable): Representative email.
- `contact_phone` (text, nullable): Phone / location field.
- `status` (text, NOT NULL, DEFAULT `'active'`): `'active'`, `'archived'`.
- `notes` (text, nullable): Internal administrative commentary.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `client_action_items`
Deliverable requests or decisions assigned to client representatives.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `title` (text, NOT NULL): Action item title.
- `description` (text, nullable): Detailed request specifications.
- `status` (text, NOT NULL, DEFAULT `'pending'`): Status: `'pending'`, `'completed'`, `'cancelled'`.
- `priority` (text, NOT NULL, DEFAULT `'medium'`): Priority rating.
- `assigned_to` (uuid, nullable, FK -> `users.id`): Targeted client member or manager.
- `blocker_id` (uuid, nullable, FK -> `task_blockers.id` ON DELETE SET NULL): Linked internal task blocker.
- `due_date` (date, nullable): Target resolution date.
- `created_by` (uuid, NOT NULL, FK -> `users.id`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- `completed_at` (timestamptz, nullable).

---

### `client_action_item_messages`
Discussion thread on individual client action items.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `action_item_id` (uuid, NOT NULL, FK -> `client_action_items.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id`).
- `message` (text, NOT NULL): Comment content.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `client_portal_messages`
Global client-team communication channel for a project.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id`).
- `message` (text, NOT NULL): Bulletin message text.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `skills`
Master registry of organizational competencies.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `name` (text, NOT NULL): Skill title (e.g. "React", "PostgreSQL", "UI Design").
- `category` (text, NOT NULL): Classification: `'Technical'`, `'Soft Skill'`, `'Domain'`, `'Tools'`.
- `description` (text, nullable): Proficiency description.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(tenant_id, name)`.

---

### `employee_skills`
Employee assessed capabilities and proficiency levels.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `skill_id` (uuid, NOT NULL, FK -> `skills.id` ON DELETE CASCADE).
- `proficiency_level` (integer, NOT NULL CHECK (`proficiency_level BETWEEN 1 AND 5`)): 1=Beginner to 5=Master.
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(user_id, skill_id)`.

---

### `project_skill_requirements`
Minimum competencies required for staffing a project.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `project_id` (uuid, NOT NULL, FK -> `projects.id` ON DELETE CASCADE).
- `skill_id` (uuid, NOT NULL, FK -> `skills.id` ON DELETE CASCADE).
- `required_proficiency_level` (integer, NOT NULL CHECK (`required_proficiency_level BETWEEN 1 AND 5`)).
- `weight` (numeric(3,2), NOT NULL, DEFAULT `1.0`): Importance factor.
- *Unique Constraint*: `(project_id, skill_id)`.

---

### `skill_evaluations`
Managerial and peer evaluation history for skill proficiency calibration.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE): Evaluated member.
- `skill_id` (uuid, NOT NULL, FK -> `skills.id` ON DELETE CASCADE): Target competency.
- `evaluator_id` (uuid, NOT NULL, FK -> `users.id`): Scoring manager/evaluator.
- `score` (integer, NOT NULL CHECK (`score BETWEEN 1 AND 5`)): Calibrated level.
- `comments` (text, nullable): Qualitative feedback.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `announcements` & `announcement_reads`
Company-wide and role-targeted broadcast communications.
- `announcements`: `id` (uuid, PK), `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE), `title` (text), `body` (text), `priority` (`'normal'`, `'high'`, `'urgent'`), `audience` (`'all'`, `'engineering'`, etc.), `publish_at` (timestamptz), `created_by` (uuid, FK -> `users.id`), `created_at` (timestamptz).
- `announcement_reads`: `id` (uuid, PK), `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE), `announcement_id` (uuid, FK -> `announcements.id` ON DELETE CASCADE), `user_id` (uuid, FK -> `users.id` ON DELETE CASCADE), `read_at` (timestamptz), `dismissed` (boolean).

---

### `notifications`
In-app user notification inbox.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `user_id` (uuid, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
- `type` (text, NOT NULL): Notification classification.
- `channel` (text, NOT NULL, DEFAULT `'in_app'`).
- `metadata` (jsonb, NOT NULL, DEFAULT `'{}'::jsonb`): Title, message, project link, etc.
- `read` (boolean, NOT NULL, DEFAULT `false`).
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `audit_logs`
Centralized compliance and governance event trail.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `actor_id` (uuid, nullable, FK -> `users.id` ON DELETE SET NULL): Author of action.
- `action` (text, NOT NULL): Domain event key (e.g. `'attendance.clocked_in'`, `'log.bulk_submitted'`, `'user.created'`).
- `target_entity` (text, NOT NULL): Affected table name.
- `target_id` (text, nullable): Target primary key string.
- `metadata` (jsonb, nullable): Detailed contextual state delta.
- `created_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `system_settings`
Global organizational runtime parameters.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `tenant_id` (uuid, NOT NULL, FK -> `tenants.id` ON DELETE CASCADE).
- `key` (text, NOT NULL): Configuration identifier (e.g. `default_shift_start`, `default_shift_end`, `default_break_minutes`).
- `value` (text, NOT NULL): Serialized parameter value.
- `updated_by` (uuid, nullable, FK -> `users.id`).
- `updated_at` (timestamptz, NOT NULL, DEFAULT `now()`).
- *Unique Constraint*: `(tenant_id, key)`.

---

### `login_attempts`
Authentication attempt tracker for brute-force mitigation.
- `id` (uuid, PK, DEFAULT `gen_random_uuid()`).
- `email` (text, NOT NULL).
- `ip_address` (text, nullable).
- `successful` (boolean, NOT NULL).
- `attempted_at` (timestamptz, NOT NULL, DEFAULT `now()`).

---

### `goals` & `goal_resources` *(Deprecated / Maintained for Schema Integrity)*
Predecessor planning structures superseded by `project_phases`, `sprints`, and `tasks`.

---

### Multilingual Content Support (`translations` JSONB)
Added by `20271219000000_multilingual_content_translations.sql`, the following **25 tables** include `translations JSONB NOT NULL DEFAULT '{}'::jsonb` storing per-field language maps (`{"<field>": {"ar": "...", "fr": "..."}}`) while existing text columns hold the English default:
- **Master Content (Group A)**: `announcements`, `projects`, `project_phases`, `sprints`, `tasks`, `client_action_items`, `workflow_templates`, `workflow_statuses`, `departments`, `holidays`, `leave_types`, `clients`, `skills`, `task_types`.
- **Operational & Profile (Group B)**: `daily_logs`, `leave_requests`, `remote_work_requests`, `attendance`, `late_attendance_waivers` (if present), `task_comments`, `project_status_updates`, `task_blockers`, `client_action_item_messages`, `client_portal_messages`, `users`.

---

## 2. Stored Procedures & Database RPC Functions

| Function Name | Return Type | Key Parameters | Purpose |
|---|---|---|---|
| `declare_stage_outcome` | `void` | `p_task_id`, `p_to_status_id`, `p_changed_by_type` | Validates workflow transition, verifies blockers/dependencies, and advances task status. |
| `change_task_status` | `void` | `p_task_id`, `p_new_status_id`, `p_changed_by_type` | Direct status advancement RPC with validation and audit attribution. |
| `create_task_for_other_log` | `uuid` | `p_title`, `p_project_id`, `p_assigned_to`, `p_status_id` | Atomic RPC creating a task for "Other" daily log submissions and auto-transitioning to active/in-progress. |
| `run_automation_rules` | `void` | `p_project_id`, `p_trigger_type`, `p_entity_type`, `p_entity_id`, `p_root_event_id` | Core execution engine for automation triggers with 5-hop recursive loop protection. |
| `run_scheduled_automations` | `void` | *None* | Invoked every 15 mins by pg_cron to evaluate time-based automation rules. |
| `resolve_blocker_cascade` | `void` | `p_blocker_id`, `p_resolved_by_user_id` | Closes blocker, checks for sibling blockers, unflags task if clear, and completes linked action items. |
| `get_dashboard_team_today` | `TABLE(...)` | *None* | High-performance RPC returning today's team attendance, clock-in state, and daily log submission status. |
| `get_project_members` | `TABLE(...)` | `p_project_id` | Retrieves active project members with profiles, roles, and allocation percentages. |
| `get_project_task_logged_hours` | `numeric` | `p_task_id` | Computes cumulative hours logged on a specific task across all daily logs. |
| `compute_critical_path` | `jsonb` | `p_project_id` | Analyzes task finish-to-start dependencies and schedule variances to find critical path tasks. |
| `compute_project_health` | `numeric` | `p_project_id` | Aggregates schedule delay, open blockers, and completion velocity into 0–100 score. |
| `compute_all_critical_paths` | `void` | *None* | Nightly cron procedure running critical path calculations across all active projects. |
| `compute_all_project_health` | `void` | *None* | Nightly cron procedure recalculating health snapshots across all active projects. |
| `compute_all_active_sprint_snapshots` | `void` | *None* | Scheduled aggregation generating historical velocity and burndown snapshots. |
| `unassign_incomplete_tasks_on_sprint_complete` | `void` | `p_sprint_id` | Automatically unassigns and returns incomplete tasks to backlog upon sprint completion. |
| `get_admin_manager_ids` | `TABLE(id uuid)` | *None* | Returns list of all active administrator and manager IDs for notifications. |
| `get_hr_admin_ids` | `TABLE(id uuid)` | *None* | Returns list of HR managers and administrators for leave/attendance notifications. |
| `get_project_notification_admin_ids` | `TABLE(id uuid)` | `p_project_id` | Resolves target recipients for project milestone broadcasts and alerts. |
| `cleanup_expired_remote_access` | `void` | *None* | Nightly cron to revoke bulk and individual remote access windows that have passed. |
| `delete_user_complete` | `void` | `p_user_id` | Comprehensive cascade removal of a user across all operational tables. |
| `get_my_role` | `text` | *None* | RLS helper returning current authenticated user's role from `public.users`. |
| `is_project_member` | `boolean` | `p_project_id` | RLS helper checking whether current user is active on a project. |
| `current_tenant_id` | `uuid` | *None* | Fast cached RLS helper returning caller's active tenant UUID (NULL if workspace is suspended). |
| `user_tenant_id` | `uuid` | *None* | Returns raw tenant UUID regardless of suspension for UI guards. |
| `platform_role` | `platform_role_type` | *None* | Returns caller's platform role (`Master_SSA`, `Provisioning_SSA`, `Support_SSA`, or NULL). |
| `is_ssa` | `boolean` | *None* | Boolean flag indicating whether caller is a Super Super Admin. |
| `bootstrap_first_master_ssa` | `boolean` | `p_user_id` | One-time bootstrap function allowing root platform owner to claim Master SSA. |
| `provision_tenant_workspace` | `uuid` | `p_tenant_name`, `p_tenant_slug`, `p_admin_user_id`, `p_admin_email`, `p_admin_full_name`, `p_primary_color`, `p_secondary_color`, `p_logo_url` | Atomic RPC provisioning tenant, branding, admin account, system settings, and default leave types. |
| `set_tenant_status` | `boolean` | `p_tenant_id`, `p_status` | Master SSA procedure to switch tenant status (`active`, `suspended`, `trial`, `archived`) with audit log. |
| `set_tenant_feature_mode` | `boolean` | `p_tenant_id`, `p_feature_mode` | Verified Platform SSA RPC toggling tenant feature mode (`all` vs. `attendance_only`) with audit log. |
| `set_tenant_arabic_enabled` | `boolean` | `p_tenant_id`, `p_enabled` | Verified Platform SSA RPC toggling `tenants.arabic_enabled` with audit log. |
| `set_tenant_french_enabled` | `boolean` | `p_tenant_id`, `p_enabled` | Verified Platform SSA RPC toggling `tenants.french_enabled` with audit log. |
| `assign_platform_role` | `boolean` | `p_user_id`, `p_role` | Master SSA procedure to delegate platform roles. |
| `revoke_platform_role` | `boolean` | `p_user_id` | Master SSA procedure to revoke platform roles. |
| `get_tenants_overview` | `TABLE(...)` | *None* | Telemetry procedure returning all tenants, `feature_mode`, `arabic_enabled`, `french_enabled`, seat statistics, and admin contacts. |
| `review_leave_request` | `jsonb` | `p_request_id`, `p_decision`, `p_admin_comment` | Shared atomic RPC for HR/Admin leave approval/rejection, balance update, and audit logging. |
| `delete_leave_request` | `boolean` | `p_request_id` | Safely removes eligible leave requests with tenant & permission validation. |
| `is_user_working_day` | `boolean` | `p_user_id`, `p_date` | Evaluates whether a date is a scheduled working day for a user per `working_days_of_week`. |
| `get_tenant_working_day_minutes` | `integer` | `p_tenant_id`, `p_user_id` | Resolves gross working-day length in minutes from effective shift rules. |
| `recalculate_attendance_lateness` | `void` | `p_user_id`, `p_from_date` | Recomputes `is_late` / `minutes_late` after shift or working-day schedule changes. |
| `set_late_deduction_enabled` | `boolean` | `p_enabled` | Admin RPC opening or closing the tenant's `late_deduction_periods` window. |
| `waive_late_attendance` | `uuid` | `p_attendance_id`, `p_reason`, `p_note` | Records a late arrival waiver and triggers idempotent late-deduction recount. |
| `unwaive_late_attendance` | `boolean` | `p_attendance_id`, `p_reason` | Revokes an active late arrival waiver and triggers idempotent late-deduction recount. |
| `reverse_late_deduction` | `boolean` | `p_deduction_id`, `p_reason` | Manually reverses an active late deduction while preserving its consumed minutes. |
| `rename_department` | `void` | `p_department_id`, `p_new_name` | Atomically renames a tenant department and updates referencing `users.department` values. |
| `start_task_timer` | `task_timer_sessions` | `p_task_id` | Starts a server-anchored timer session after verifying eligible role, `task_timer_enabled`, open clock-in, assignment/collaborator, and non-`done` task. |
| `pause_task_timer` | `task_timer_sessions` | `p_session_id` | Pauses a running timer session and accumulates server-calculated elapsed seconds. |
| `resume_task_timer` | `task_timer_sessions` | `p_session_id` | Resumes a paused timer session after re-verifying clock-in, eligibility, and non-`done` task status. |
| `complete_task_timer` | `task_timer_sessions` | `p_session_id` | Finalizes a running/paused timer session as `completed` without mutating `tasks.status_id`. |
| `mark_task_timer_session_logged` | `task_timer_sessions` | `p_session_id`, `p_daily_log_id`, `p_logged_hours` | Links a paused/completed timer session to a saved `daily_logs` row and archives it as `logged`. |

---

## 3. Database Triggers & Automated Guardrails

1. `trg_sync_task_completed_at`:
   - Synchronizes `tasks.completed_at` with status changes: sets `completed_at = NOW()` when entering a status with `category = 'done'`, and resets `completed_at = NULL` if moved back to `todo` or `in_progress`.
2. `trg_prevent_clock_in_on_approved_leave`:
   - Evaluates clock-in attempts against approved full-day leave requests (`hours IS NULL` and `days_count > 0`). Blocks clock-in with error `P0001` if an approved full-day leave exists for that calendar date.
3. `trg_prevent_daily_log_on_approved_leave`:
   - Blocks daily work log creation or submission on dates where the employee has an approved full-day leave.
4. `trg_validate_task_parent`:
   - Prevents recursive parent assignments (`parent_id != id`).
   - Limits subtask nesting to **max depth 1** (subtasks cannot have subtasks).
   - Enforces cross-project integrity: child task must belong to the exact same `project_id` as the parent.
5. `trg_block_parent_done_with_open_subtasks`:
   - Prevents advancing a parent task to a `done` category status if `require_subtasks_done = true` and open child tasks remain.
6. `trg_sync_task_is_flagged`:
   - Automatically maintains `tasks.is_flagged = true` when open blockers exist in `task_blockers` and unflags when all blockers are resolved.
7. `trg_record_task_status_history`:
   - Automatically records an audit log entry in `task_status_history` on any mutation to `tasks.status_id`, capturing previous status, new status, assignee snapshot, and author attribution.
8. `trg_calculate_late_clockin`:
   - Evaluates clock-in timestamp in PKT against shift start + grace minutes, populating `is_late` and `minutes_late`.
9. `trg_set_tenant_id`:
   - Automatically populates `tenant_id` on table inserts from the caller's active session tenant context if omitted.
10. `trg_auto_update_sprint_status`:
    - Automatically updates sprint status (`planned`, `active`, `completed`) when date thresholds pass.
11. `trg_prevent_dependency_cycle`:
    - Validates task finish-to-start dependencies to guarantee an acyclic graph (prevents circular dependencies).
12. `trg_run_automation_on_status_change`:
    - Fires declarative automation rules whenever a task transitions workflow statuses.
13. `trg_prevent_ssa_project_membership`:
    - Enforces platform boundary isolation by preventing Super Super Admin platform accounts from being assigned as tenant project members.
14. `trg_05_normalize_user_working_days`:
    - Validates and normalizes `users.working_days_of_week` and synchronizes `users.working_days` count on insert/update.
15. `trg_prevent_daily_log_on_non_working_day`:
    - Blocks daily work log submissions on dates that are not scheduled working days for the employee.
16. `trg_recalculate_lateness_on_user_shift_change`:
    - Recalculates attendance lateness whenever a user's shift times or `working_days_of_week` are updated.
17. `trg_zz_late_recount_on_user_shift` & `trg_zz_late_recount_on_default_shift`:
    - Trigger idempotent `_late_recount` recalculation for active late-arrival deduction periods when user or global default shift settings change.
18. `trg_auto_pause_task_timers_on_clock_out`:
    - Automatically pauses all `running` `task_timer_sessions` for a user when `attendance.clock_out` transitions from `NULL` to a timestamp (covers manual, log-submit, and midnight auto clock-out).
19. `trg_auto_pause_task_timers_on_disable`:
    - Automatically pauses all `running` `task_timer_sessions` for a user when an Admin switches `users.task_timer_enabled` from `true` to `false`.
20. `trg_auto_pause_task_timers_on_task_done`:
    - Automatically pauses any `running` `task_timer_sessions` on a task when `tasks.status_id` moves into a `done` workflow category.
