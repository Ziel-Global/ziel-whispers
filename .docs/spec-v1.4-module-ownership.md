# Ziel One (v1.4) — Conflict-Free Parallel Module Split (2 Developers)

**Goal:** Divide all **24 tasks + Testing** into product modules (**Settings/Policies**, **Attendance**, **Dashboards**, **Reports/Audit**, **Projects/Tasks**, **Work Logs**, **Exceptions/Reconciliation**) so **Developer A** and **Developer B** work in parallel on **disjoint files, Edge Functions, migrations, and pages** with **zero merge conflicts**, mapped directly to the **Ziel One v1.4 Specification** sections and strict task dependency hierarchy.

---

## Step 0: Foundation PR — Owned by Developer A (Merge to `main` First)

Developer A builds and merges **one complete Foundation PR** into `main` before Developer B starts. Once merged, Developer B runs `git pull origin main`, branches off, and works independently with **zero merge conflicts**:

| Owner | Task ID | Task Title | Spec v1.4 Sections | Depends On | Why It Goes in the Foundation PR |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Dev A | **E1-T01** | Legacy Data Audit & Core Schema Migrations (`*_00_core_schema.sql`) | **Sec. 3, 3.1, 3.2, 9** *(migration)*, **12.2, 12.10** | `None (Start Here)` | Creates **all** new tables & columns once upfront so both devs code against the exact same database structure. |
| Dev A | **E1-T02** | Core DB Helpers (`*_01_core_helpers.sql`) | **Sec. 2, 3.2, 12.3, 12.4** *(GET current state)*, **12.7** | `E1-T01` | Creates `_acquire_employee_lock`, `_check_idempotency`, `_record_audit_event`, `_enqueue_outbox`, `_server_now()`, plus thin cross-module internal signatures (`_internal_freeze_active_timer`, `_internal_close_attendance`). |
| Dev A | **E2-T01** | Global Session Provider, Contracts & Layout Slots (`WorkSessionContext.tsx`, `sessionContracts.ts`, `App.tsx`, `EmployeePortalTopBar.tsx` slots) | **Sec. 9, 10.1** *(E22)*, **10.3, 12.3** *(#7)*, **12.7** | `E1-T02` | Freezes all TypeScript DTOs, error codes, routes, and modal trigger hooks (`openQuickLog`, `openClockOutFlow`) so neither dev edits `App.tsx` or `TopBar` during parallel work. |

> **Handoff Point:** Developer A merges the Foundation PR (`E1-T01 → E1-T02 → E2-T01`) into `main`. Developer B pulls from `main`, and both developers proceed in parallel on **100% file-isolated module lanes**.

---

## Developer A — Foundation + Settings, Attendance, Dashboards & Reports

Developer A owns **full-stack (DB RPCs + Edge Functions + UI)** for all Settings/Policies, Attendance, Dashboard, and Reporting modules.

### Module A1 — Settings & Working Policies
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T03** | Working Policy Resolution & IANA Timezone Engine (incl. `work_log_categories` CRUD) | **Sec. 2.1, 3, 4, 10.2** *(A04–A08)*, **12.1**, **App. C** *(S23)* | `E1-T01`, `E1-T02` | `supabase/migrations/*_mod_a1_policies.sql`, `supabase/functions/api-settings/index.ts` |
| **E2-T08** | Admin Settings: Working Policies, Session Controls, End-of-Session & Log Rules | **Sec. 2.1, 10.2** *(A04–A08)*, **12.1** | `E2-T01`, `E1-T03` | `src/pages/Settings.tsx`, `src/components/settings/*`, `src/components/employee/tabs/EmployeeAccessControlsTab.tsx`, `src/lib/api/settings.ts` |

### Module A2 — Attendance *(Employee + Admin)*
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T04** | Attendance Commands: Flexible Clock-In, Split Shifts & Self-Extension | **Sec. 2, 4, 4.1, 4.2, 7.4, 12.4** *(Clock In, Extend Session)*, **App. C** *(S09–S11, S14–S15, S18–S19, S26–S29, S31–S32)*, **App. D** *(D01–D03, D20, D28–D29)* | `E1-T02`, `E1-T03` | `supabase/migrations/*_mod_a2_attendance.sql`, `supabase/functions/api-attendance/index.ts` |
| **E1-T05** | Early Clock-Out (`CLOSING` Grace), Breaks & Sign-Out Safe Pause | **Sec. 6.1, 12.1** *(Breaks)*, **12.4** *(Start/End Break, Clock Out)*, **12.5**, **App. B.3** *(B22–B33)*, **App. C** *(S13, S33–S37)*, **App. D** *(D04–D13, D18–D19, D24–D27)* | `E1-T04` | `supabase/migrations/*_mod_a2_attendance_clockout.sql`, `supabase/functions/api-attendance/index.ts` |
| **E2-T03** | My Attendance: Flexible Clock-In, Split Shifts, Self-Extension & Breaks | **Sec. 4, 4.1, 4.2, 10.1** *(E05–E08, E10)*, **12.1, 12.5** | `E2-T01`, `E1-T04`, `E1-T05` | `src/pages/MyAttendance.tsx`, `src/components/employee/attendance/*`, `src/lib/attendance.ts`, `src/lib/api/attendance.ts` |
| **E2-T04** | Early Clock-Out Modal Flow (`CLOSING` Grace) & Sign-Out Guard | **Sec. 6.1, 9, 10.1** *(E09, E22)*, **12.5** | `E2-T01`, `E1-T05` | `src/components/attendance/ClockOutFlowModal.tsx`, `src/contexts/AuthContext.tsx`, `src/components/portal/PortalAccountMenu.tsx` |
| **E2-T10a** | Admin Attendance Management: Daily List, Split/Overnight Blocks, Session Detail Drawer & Audited Correction | **Sec. 4, 4.1, 10.2** *(A09–A11)*, **12.4** *(Admin early termination)*, **App. B.3** *(B34)* | `E2-T01`, `E1-T04`, `E1-T05` | `src/pages/AttendanceAdmin.tsx`, `src/components/attendance/AttendanceSessionDetailDrawer.tsx` |

### Module A3 — Dashboards & Live Team Activity
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E2-T02** | Employee Dashboard Redesign: Attendance, Active Task, Work Stats & Next Actions | **Sec. 4.1, 9, 10.1** *(E01–E04)*, **10.3, 12.7** | `E2-T01`, `E1-T04`, `E1-T05` | `src/components/employee/dashboard/*`, `src/hooks/useEmployeeDashboardData.ts` |
| **E2-T09** | Admin Dashboard & Team Activity Live Monitoring Updates | **Sec. 8, 9, 10.2** *(A01–A03, A18)*, **10.3, 12.9**, **App. A** *(H29)* | `E2-T01`, `E1-T04` *(live metrics wire with `E1-T12`)* | `src/pages/Dashboard.tsx`, `src/components/admin/DashboardView.tsx`, `src/pages/TeamActivity.tsx`, `src/hooks/useTeamActivityData.ts`, `src/components/team-activity/*` |

### Module A4 — Reports, Audit & Scoped RBAC
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T11** | Scoped RBAC / RLS Hardening & Audit Event Expansion | **Sec. 2.1** *(Review access)*, **3, 9** *(security)*, **10.2** *(A23–A24)*, **12.3** *(#1, #6)*, **12.8** *(#4)*, **App. B.10** *(B98–B100)* | `E1-T03`, `E1-T05` | `supabase/migrations/*_mod_a4_rbac_audit.sql` |
| **E1-T12** | Canonical Reporting RPCs (Sec. 12.9) & Deterministic Backend Test Suite (`D01`–`D40`) | **Sec. 8, 10.2** *(A19–A22)*, **12.9, 12.10**, **App. B.10** *(B96–B105)*, **App. D** *(D01–D40)* | `E1-T05`, `E1-T11` | `supabase/migrations/*_mod_a4_reporting_rpcs.sql`, `supabase/functions/api-analytics/index.ts`, `tests/deterministic-backend/*` |
| **E2-T12** | Reports, Exports, Audit Log Filters & Ops System Monitoring UI | **Sec. 8, 9** *(observability)*, **10.2** *(A19–A22, A24–A25)*, **12.9, 12.10** | `E2-T01`, `E1-T11`, `E1-T12` | `src/pages/Reports.tsx`, `src/lib/reports/*`, `src/lib/exportEngine.ts`, `src/pages/AuditLog.tsx`, `src/components/audit/*`, `src/components/ops/*`, `src/lib/api/analytics.ts` |

---

## Developer B — Projects/Tasks, Work Logs & Exceptions/Reconciliation *(Starts After Foundation Merge)*

Developer B pulls `main` once the Foundation PR is merged and owns **full-stack (DB RPCs + Edge Functions + UI)** for all Projects/Tasks (Timers), Work Logs, Cutoff Scheduler, and Exceptions/Reconciliation modules.

### Module B1 — Projects & Tasks *(Timers, Switching & Revocation)*
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T06** | Authoritative Task Timer Commands & Exact-Second Precision | **Sec. 3.1, 3.2, 5, 5.1–5.3, 12.2, 12.4** *(Start/Resume, Pause/Stop, Switch A to B)*, **App. A** *(H01–H16, H18–H20, H30)*, **App. B.2** *(B18–B19)*, **B.4** *(B35–B43)*, **B.6** *(B57–B62)*, **B.7** *(B66–B71)*, **App. D** *(D14–D19, D30)* | `Foundation PR` (`E1-T01`, `E1-T02`) | `supabase/migrations/*_mod_b1_timers.sql`, `supabase/functions/api-logs/index.ts` *(timer routes)* |
| **E1-T08** | Mid-Timer Revocation Triggers (Reassign, Archive, Cancel, Offboard) | **Sec. 5.4, 10.2** *(A18)*, **12.3** *(multi-employee revocation)*, **12.4** *(Complete project task, Admin early termination)*, **App. B.1** *(B11)*, **B.9** *(B87–B95)* | `E1-T06` | `supabase/migrations/*_mod_b1_revocation_triggers.sql`, `supabase/functions/api-tasks/index.ts` |
| **E2-T05** | My Projects Timer Controls, `Stop` vs. `Complete Task` & `Pause, Log & Switch` | **Sec. 5.1–5.4, 9, 10.1** *(E11–E14)*, **10.3, 12.4** *(Switch A to B, Complete project task)* | `Foundation PR` (`E2-T01`), `E1-T06`, `E1-T08` | `src/pages/ProjectDetail.tsx`, `src/components/employee/projects/*`, `src/components/task-timer/*`, `src/hooks/useTaskTimers.ts`, `src/lib/taskTimer.ts`, `src/lib/api/tasks.ts` |

### Module B2 — Work Logs *(Quick-Log, Drafts, Submit & Logs Admin)*
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T07** | Atomic Quick-Log, Draft Voiding, Separate `Submit All` & `Submit & Clock Out` | **Sec. 2, 2.1, 6, 10.2** *(A08)*, **12.1** *(Work log validation, Submission, Optional approval)*, **12.4** *(Save/Edit quick log, Delete draft, Submit All, Submit & Clock Out, Complete project task)*, **App. A** *(H17, H21–H22, H24–H27)*, **App. B.1** *(B01–B10)*, **B.8** *(B72–B86)*, **App. C** *(S22, S24–S25)*, **App. D** *(D10, D12, D22–D23, D31–D32)* | `E1-T06` | `supabase/migrations/*_mod_b2_work_logs.sql`, `supabase/functions/api-logs/index.ts` *(drafts/submit/admin routes)* |
| **E2-T06** | Quick-Log Modal, Persistent Pending Banner & Daily Review (`Submit All` vs. `Submit & Clock Out`) | **Sec. 6, 9, 10.1** *(E15–E18)*, **10.3, 12.4** *(Cancel log / navigate away, Delete draft, Submit All)*, **12.7** | `Foundation PR` (`E2-T01`), `E1-T07` | `src/pages/LogSubmit.tsx`, `src/pages/MyLogs.tsx`, `src/hooks/useLogSubmitData.ts`, `src/components/log-submit/*`, `src/components/employee/logs/*`, `src/lib/api/logs.ts` |
| **E2-T10b** | Admin Logs Management: Filters (`draft/submitted/reconciled/source`) & Immutable `LogDetailDrawer` | **Sec. 6, 8, 10.2** *(A12–A13)*, **10.3** | `Foundation PR` (`E2-T01`), `E1-T07` | `src/pages/LogsAdmin.tsx`, `src/components/logs-admin/*` |

### Module B3 — Exceptions, Missed Logs, Cutoff Scheduler & Reconciliation
| Task ID | Task Title | Spec v1.4 Sections | Depends On | Exclusive Files / Backend Owned |
| :--- | :--- | :--- | :--- | :--- |
| **E1-T09** | Cutoff & Grace-Expiry Scheduler + Auto-Submit Drafts + Outbox Worker | **Sec. 2.1, 7, 7.1–7.4, 9** *(observability)*, **10.2** *(A07, A25)*, **12.1** *(Reminders & closure grace)*, **12.3** *(#4, #6)*, **12.6**, **App. B.2** *(B12–B17, B20–B21)*, **App. C** *(S01–S08, S12, S16–S17, S21, S30)*, **App. D** *(D07–D09, D20–D21, D38)* | `E1-T06`, `E1-T07` | `supabase/migrations/*_mod_b3_cutoff_engine.sql`, `supabase/functions/auto-clockout/index.ts`, `detect-missed-logs/index.ts`, `send-log-reminder/index.ts` |
| **E1-T10** | Management Reconciliation Engine, Admin Early Termination & Attendance Correction RPCs | **Sec. 7.3, 8, 10.2** *(A10, A14–A17)*, **12.1** *(Reporting & review)*, **12.2** *(Review case, Log & review outcome)*, **12.4** *(Admin early termination, Employee exception request, Admin review decision)*, **12.8**, **App. A** *(H28)*, **App. C** *(S20)*, **App. D** *(D33–D37)* | `E1-T09` | `supabase/migrations/*_mod_b3_reconciliation.sql`, `supabase/functions/api-reconciliation/index.ts` *(new)* |
| **E2-T07** | Employee Missed-Log Exception Detail, Correction Request Tab & Session-Closing Notifications | **Sec. 7.1, 7.2** *(#6)*, **8, 10.1** *(E19–E21)*, **12.8** *(#1, #6)* | `Foundation PR` (`E2-T01`), `E1-T09`, `E1-T10` | `src/pages/MyLeave.tsx`, `src/pages/Notifications.tsx`, `src/components/portal/EmployeeNotificationBell.tsx`, `src/components/exceptions/MissedLogDetailDrawer.tsx` |
| **E2-T11** | Admin Exceptions Module: Pending Monitor, Missed-Log Queue & Reconciliation Review UI | **Sec. 8, 10.2** *(A14–A17)*, **10.3, 12.8** | `Foundation PR` (`E2-T01`), `E1-T10` | `src/pages/ExceptionsAdmin.tsx` *(new)*, `src/components/exceptions/*`, `src/lib/api/reconciliation.ts` *(new)* |

---

## Step 3: Shared Final Testing Phase *(Both Developers After Module Merges)*

| Owner | Task ID | Task Title | Spec v1.4 Sections | Depends On | Scope |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Dev A + Dev B** | **Testing** | Full 212-Scenario Acceptance Testing & Release Gate | **Sec. 10.3, 11, 11.1, 12.10**, **App. A** *(H01–H30)*, **App. B** *(B01–B105)*, **App. C** *(S01–S37)*, **App. D** *(D01–D40)* | All Dev A Modules (`A1–A4`) + All Dev B Modules (`B1–B3`) | Full cross-portal integration, server-clock deterministic assertions, multi-device concurrency, offline recovery, legacy migration dry-run |

---

## Strict Implementation Hierarchy

```mermaid
flowchart TD
    F["Step 0 — Foundation PR (Dev A) - E1-T01, E1-T02, E2-T01 - Merge to main"]
    F --> A1["Dev A · Module A1: Settings & Policies (E1-T03 -> E2-T08)"]
    A1 --> A2["Dev A · Module A2: Attendance (E1-T04 -> E1-T05 -> E2-T03, E2-T04, E2-T10a)"]
    A2 --> A3["Dev A · Module A3: Dashboards & Team Activity (E2-T02, E2-T09)"]
    A2 --> A4["Dev A · Module A4: Reports, Audit & RBAC (E1-T11 -> E1-T12 -> E2-T12)"]

    F -->|"Dev B pulls main"| B1["Dev B · Module B1: Projects & Task Timers (E1-T06 -> E1-T08 -> E2-T05)"]
    B1 --> B2["Dev B · Module B2: Work Logs (E1-T07 -> E2-T06, E2-T10b)"]
    B2 --> B3["Dev B · Module B3: Cutoff & Reconciliation (E1-T09 -> E1-T10 -> E2-T07, E2-T11)"]

    A3 --> QA["Step 3 — Shared Testing & Release Gate (All 212 Scenarios, App. A-D)"]
    A4 --> QA
    B3 --> QA
```

---

## Zero-Conflict File Ownership Matrix

| Layer | Developer A Exclusive Zone | Developer B Exclusive Zone | Shared *(Frozen in Foundation PR Only)* |
| :--- | :--- | :--- | :--- |
| **Product Modules** | **Settings/Policies**, **Attendance**, **Dashboards**, **Reports & Audit** | **Projects/Tasks (Timers)**, **Work Logs**, **Exceptions & Reconciliation** | Core Schema + `WorkSessionContext` |
| **SQL Migrations** | `*_mod_a1_*`, `*_mod_a2_*`, `*_mod_a4_*` | `*_mod_b1_*`, `*_mod_b2_*`, `*_mod_b3_*` | `*_00_core_schema.sql`, `*_01_core_helpers.sql` |
| **Edge Functions** | `api-settings`, `api-attendance`, `api-analytics` | `api-tasks`, `api-logs`, `api-reconciliation`, `auto-clockout`, `detect-missed-logs`, `send-log-reminder` | `_shared/*` |
| **Pages** | `Settings`, `MyAttendance`, `AttendanceAdmin`, `Dashboard`, `TeamActivity`, `Reports`, `AuditLog` | `ProjectDetail`, `Projects`, `LogSubmit`, `MyLogs`, `LogsAdmin`, `MyLeave`, `Notifications`, `ExceptionsAdmin` | `App.tsx` |
| **Cross-Module Hooks** | Calls `openQuickLog()` & `_internal_freeze_active_timer()` via Foundation contract | Implements `QuickLogModal` & `_internal_freeze_active_timer()`; calls `_internal_close_attendance()` via Foundation contract | `WorkSessionContext.tsx`, `sessionContracts.ts` |
