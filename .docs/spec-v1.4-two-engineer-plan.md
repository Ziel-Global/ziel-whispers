# Ziel One (v1.4) — Two-Engineer Implementation & Task Plan

**Reference:** [spec-v1.4-comparison.md](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/spec-v1.4-comparison.md)  
**Team Allocation:** 2 Engineers working in parallel (**Engineer 1: Backend, Database & Authoritative Engine** | **Engineer 2: Frontend Portals, UX Recovery, Reporting UI & E2E QA**)  
**Total Effort:** **54–74.5 eng-days** split evenly (~27–37 eng-days per engineer)  
**Target Calendar Timeline:** **6–8 weeks** (4 two-week sprints, with Week 1 Day 1–2 contract lock so Engineer 2 works unblocked against typed API contracts)

---

## Shared Day 1–2 Kickoff (Both Engineers Together — 1 Day)

Before splitting into parallel tracks, both engineers align on:
1. **Product Policy Sign-Off (Spec 2.1 & 12.1):** Confirm defaults (9h planned, 12h continuous cap, 5m grace, auto-submit ON, optional approval OFF, manual/backdated logs OFF, Breaks ON/OFF).
2. **Legacy Data Inventory (Spec 9 & 12.10):** Run read-only SQL audit on open `attendance`, unlogged `task_timer_sessions`, duplicate open attendance rows, and unlinked `daily_logs`.
3. **API & Error Contract Freeze (Spec 12.4 & 12.7):** Freeze TypeScript request/response DTOs and machine error codes (`NO_ACTIVE_ATTENDANCE`, `PENDING_LOG`, `TIMER_ALREADY_RUNNING`, `ON_BREAK`, `SESSION_CLOSING`, `SESSION_EXPIRED`, `LOG_DEADLINE_EXPIRED`, `EXTENSION_LIMIT`, `CONFIRM_REQUIRED`, `STALE_STATE`, `IDEMPOTENCY_CONFLICT`, `TASK_UNAVAILABLE`) in `src/lib/api/` so Engineer 2 can build UI and mocks immediately.

---

# PART 1 — Engineer 1: Backend, Database, Authoritative Engine & Ops

**Focus:** Schema migrations, RLS/permissions, PostgreSQL transactional RPCs, Edge Functions, server-authoritative UTC clocks, employee locks, idempotency, cutoff/grace schedulers, reconciliation engine, reporting RPCs, and deterministic backend tests.  
**Total Estimated Effort:** **27.5–37.5 eng-days**

### Task List — Engineer 1

| Task ID | Task Title | Spec / Work-Item Coverage | Key Files / DB Objects | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **E1-T01** | **Legacy Data Audit & Core Schema Migrations** | Sec. 3, 12.2, 12.10 | New SQL migrations: `working_policies`, `working_policy_assignments`, `attendance` lifecycle/cutoff columns + unique open index, `attendance_breaks`, `task_continuations`, `logging_obligations`, `reconciliation_cases`, `daily_logs` (`exact_seconds`, `source`, `timer_session_id`, `attendance_id`, `revision`, `voided`), `operation_ledger`, `outbox_events` | Kickoff | **3–4 days** |
| **E1-T02** | **Server Authority, Employee Lock, Idempotency & Error Contract Core** | Sec. 3.2, 12.3, 12.7 | Shared PL/pgSQL helpers: `_acquire_employee_lock`, `_check_idempotency` (`IDEMPOTENCY_CONFLICT`), `_record_audit_event` (before/after JSONB), `_enqueue_outbox`, `_enforce_employee_expiry` (lazy cutoff & grace-expiry engine), `_server_now()` (clock-overrideable for tests) | E1-T01 | **3–4 days** |
| **E1-T03** | **Working Policy Resolution & IANA Timezone Engine** | Sec. 2.1, 4, 12.1, A04–A06 | Policy precedence resolver (`employee override > group > org default`), conflict blocker when 2 groups conflict, IANA timezone validation, snapshot on clock-in, remove hardcoded `+05:00` PKT across RPCs/Edge Functions | E1-T01 | **2–3 days** |
| **E1-T04** | **Attendance Commands: Flexible Clock-In, Split Shifts & Self-Extension** | Sec. 4, 4.2, 12.4, E05–E06, D01–D03, D28–D29 | Transactional RPCs + `api-attendance` endpoints: `clock_in_session` (server UTC, declared end clamped to `max_end_at`, allows non-overlapping split sessions), `extend_attendance_session` (no overtime/approval, atomic version bump, reschedule reminders) | E1-T02, E1-T03 | **2–3 days** |
| **E1-T05** | **Early Clock-Out (`CLOSING` Grace), Breaks & Sign-Out Safe Pause** | Sec. 6.1, 12.4, 12.5, E09–E10, D04–D13, D24–D27 | RPCs + `api-attendance`: `preview_clock_out`, `confirm_clock_out` (`CONFIRM_REQUIRED`, freezes attendance+timer+break at server instant → `CLOSING` + `logging_deadline_at`), `close_with_missed_log`, `start_break`, `end_break`, `safe_pause_on_signout` | E1-T04 | **3–4 days** |
| **E1-T06** | **Authoritative Task Timer Commands & Exact-Second Precision** | Sec. 5.1–5.4, 12.4, E11–E14, D14–D19, B18, B71 | Refactor `start_task_timer`, `pause_task_timer`, `stop_task_timer`, `resume_task_timer`, `switch_task_timer`, `finish_paused_task_timer` to link `attendance_id`, enforce expiry first, remove 1-min floor, silently close `0s` stops, check interval overlaps, use `version` & idempotency | E1-T02, E1-T04 | **2.5–3.5 days** |
| **E1-T07** | **Atomic Quick-Log, Draft Voiding, Separate `Submit All` & `Submit & Clock Out`** | Sec. 6, 12.4, E15–E18, A08, B72–B86, D31–D32 | Refactor `api-logs` & DB RPCs: single-transaction `save_timer_draft` (exact seconds, 10–2,000 char trim/sanitize, deadline check, lock task/date/duration), `void_draft` (restores `PENDING_LOG`, blocks if timer running), atomic all-or-nothing `submit_drafts` (**no auto-clockout!**), `submit_and_clock_out`, separate `complete_task` retryable command, server-side block on ordinary manual/backdated logs + configurable categories table | E1-T05, E1-T06 | **3–4 days** |
| **E1-T08** | **Mid-Timer Revocation Triggers (Reassign, Archive, Cancel, Offboard)** | Sec. 5.4, 12.3, A18, B87–B95 | DB triggers/RPCs safely stopping active timers at revocation instant, preserving captured time, creating review/missed cases if offboarded, and emitting employee notifications on: `tasks.assigned_to` change, `task_collaborators` delete, task/project archive/cancel, `users.status = 'inactive'` | E1-T06 | **1.5–2 days** |
| **E1-T09** | **Cutoff & Grace-Expiry Scheduler + Auto-Submit Drafts + Outbox Worker** | Sec. 7, 12.6, A07, A25, D20–D21, D38, S01–S07 | Replace midnight-only `auto-clockout` & day-based `detect-missed-logs` with ≥1-min recovery job calling shared `_enforce_employee_expiry`: closes at exact `confirmed_end_at`/`max_end_at`, transitions `ACTIVE → CLOSING → CLOSED`, converts overdue `PENDING_LOG → MISSED_LOG`, auto-submits valid drafts (`actor = SYSTEM`), creates `reconciliation_cases`, dispatches outbox notifications & 30/10/5m + 5/15m reminders, exposes overdue-cutoff (>2m) ops health endpoint | E1-T05, E1-T07 | **3–4 days** |
| **E1-T10** | **Management Reconciliation Engine, Admin Early Termination & Attendance Correction** | Sec. 8, 12.4, 12.8, A10, A14–A17, D33–D37 | RPCs + Edge endpoints: `submit_exception_explanation` (employee read-only + evidence), `review_reconciliation_case` (Confirm / Reduce / Reject / Escalate; validates bounds inside raw segment & net attendance, no overlaps, blocks self-approval, fallback to admin if manager absent/inactive, creates versioned `ADMIN_RECONCILED` effective record, keeps raw `MISSED_LOG` in compliance history), `admin_terminate_attendance`, `admin_correct_attendance` (retains originals + mandatory reason/evidence + overlap revalidation), SLA escalation cron (1d remind / 3d escalate) | E1-T09 | **3–4 days** |
| **E1-T11** | **Scoped RBAC / RLS Hardening & Audit Event Expansion** | Sec. 9, A23–A24 | Restrict `project_manager` / `hr_manager` reads & reconciliation to authorized teams/projects only; restrict raw correction, policy edits, export, and audit access; ensure every timer/session/extension/cutoff/missed/reconciliation/policy mutation writes immutable `audit_logs` with before/after revisions | E1-T10 | **1.5–2 days** |
| **E1-T12** | **Canonical Reporting RPCs (Sec. 12.9) & Deterministic Backend Test Suite (`D01`–`D40`)** | Sec. 12.9, 12.10, A19–A22, D01–D40 | SQL reporting RPCs computing exact integer seconds split at local midnight: Gross Attendance, Net Attendance, Captured Task Time, Pending/Missed Unverified, Draft/Submitted/Approved/Reconciled Work, Unallocated Net Attendance (flag negative integrity), Timely Log Compliance (`N/A` on 0 denominator), Closure Reason counts, Team vs. Individual Effort; build server-clock-controlled automated API/DB test suite covering `D01`–`D40` & concurrency races | E1-T10, E1-T11 | **3–4 days** |

### Engineer 1 Definition of Done (Part 1)
- Zero client timestamps, elapsed durations, or dates accepted by any attendance, timer, or log mutation endpoint.
- Every state change executes inside one atomic PostgreSQL transaction with employee-level lock, idempotency key check, expiry enforcement, audit event, and outbox insert.
- All 40 deterministic P0 scenarios (`D01`–`D40`) pass at the API + PostgreSQL assertion level (row counts, exact seconds, states, audit uniqueness, outbox entries).

---

# PART 2 — Engineer 2: Frontend Portals (Employee & Admin), UX Recovery, Reporting UI & E2E QA

**Focus:** Shared session state & offline/idempotency client, Employee Portal (`E01`–`E22`), Admin Portal (`A01`–`A25`), Reporting & Export UI, and Playwright E2E / multi-device acceptance suite.  
**Total Estimated Effort:** **26.5–37 eng-days**

### Task List — Engineer 2

| Task ID | Task Title | Spec / Work-Item Coverage | Key Files / Components | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **E2-T01** | **Global Session Provider, Idempotency Client & Offline/Stale Recovery Layer** | Sec. 9, 12.7, E22 | New `src/contexts/WorkSessionContext.tsx` + `src/lib/api/` typed wrappers: auto-generates per-click `Idempotency-Key`, tracks `revision`, fetches on load/focus/reconnect + 30s poll, clamps live timer display to `confirmed_end_at`/`max_end_at`, freezes buttons on in-flight/offline, retries same key safely on unknown outcome, renders structured Sec. 12.7 inline errors | Kickoff (mocks → live E1-T02) | **2.5–3 days** |
| **E2-T02** | **Employee Dashboard Redesign: Attendance, Active Task, Work Stats & Next Actions** | E01, E02, E03, E04 | Update `EmployeeDashboardHero.tsx`, `EmployeeDailyStrip.tsx`, `EmployeeDashboard.tsx`: show clock-in, active duration, `confirmed_end_at`, `max_end_at`, informational reference shift, independent Start/End attendance controls; dedicated Active Task card; separated daily stats (attendance, confirmed work, pending/missed unverified, drafts, unallocated); actionable Next Action cards (pending recovery, drafts, read-only missed exceptions) | E2-T01 (live: E1-T04) | **2.5–3.5 days** |
| **E2-T03** | **My Attendance: Flexible Clock-In, Split Shifts, Self-Extension & Breaks** | E05, E06, E07, E08, E10 | Update `MyAttendance.tsx`, `TodayAttendanceCard.tsx`, `AttendanceCalendarCard.tsx`: declared expected end on clock-in + policy/timezone display; unlock multiple non-overlapping split sessions per day; add **Continue Working** self-extension modal (+30m/+60m/custom within cap, zero overtime copy); Start/End Break controls; upgraded session history & calendar day detail showing initial/confirmed/effective ends, closure reason, split blocks excluding gaps, and pending/missed states | E2-T01 (live: E1-T04, E1-T05) | **3–4 days** |
| **E2-T04** | **Early Clock-Out Modal Flow (`CLOSING` Grace) & Sign-Out Guard** | Sec. 6.1, 12.5, E09, E22 | Unhide Clock Out across all modes; build two-stage `ClockOutFlowModal.tsx` (running task prompt: `Pause & Add Log` / `Stop & Add Log` / `Cancel`; pending logs prompt; drafts summary; `CLOSING` grace countdown + recovery; secondary destructive `"Close with missed log"` with warning); add Sign-Out guard modal in `AuthContext.tsx` / `PortalAccountMenu.tsx` / `TopBar.tsx` (`Clock Out & Log`, `Cancel`, `Sign Out Now`) | E2-T01 (live: E1-T05) | **2.5–3.5 days** |
| **E2-T05** | **My Projects Timer Controls, `Stop` vs. `Complete Task` & `Pause, Log & Switch`** | Sec. 5.3–5.4, E11, E12, E13, E14 | Update `TaskTimerControl.tsx`, `ActiveTimersPopover.tsx`, `EmployeeProjectsTableView.tsx`, `ProjectDetail.tsx`: clarify `Stop` (timer-only) vs. standalone `Complete Task` (retryable status command); replace conflict toast with **Pause, Log & Switch** flow (stop A → quick-log A → start B, handle B unavailable gracefully); separate confirmed vs. unverified prior duration on multi-day resume; show inline disabled reasons | E2-T01 (live: E1-T06) | **2.5–3.5 days** |
| **E2-T06** | **Quick-Log Modal, Persistent Pending Banner & Daily Review (`Submit All` vs. `Submit & Clock Out`)** | Sec. 6, E15, E16, E17, E18 | Build `QuickLogModal.tsx` (replaces forced navigation on Pause/Stop/Clock-Out/Switch: locked project/task/work date/exact duration, valid active category, 10–2,000 char description, optional separate task status step); build global persistent `PendingLogBanner.tsx` across all routes with recovery CTA + deadline countdown; refactor `LogSubmit.tsx` & `LogSubmitModals.tsx` (group by work date/project/task with segment drill-down, separate `Submit All` and `Submit & Clock Out`, controlled draft voiding, disable ordinary manual/backdated UI & replace `MissingLogAlert` redirect) | E2-T01, E2-T04 (live: E1-T07) | **3–4 days** |
| **E2-T07** | **Employee Missed-Log Exception Detail, Correction Request Tab & Session-Closing Notifications** | E19, E20, E21 | Build `MissedLogDetailDrawer.tsx` (read-only original task/date/cutoff/unverified capture/review status + explanation/evidence form); add **Work-Log / Attendance Exceptions** tab in `MyLeave.tsx` (`Pending Review / Resolved / Rejected` + manager decision); upgrade `EmployeeNotificationBell.tsx` & `Notifications.tsx` with actionable session-closing cards (`Extend Session`, `Pause/Stop & Log`, `Clock Out`) | E2-T01 (live: E1-T09, E1-T10) | **2–3 days** |
| **E2-T08** | **Admin Settings: Working Policies, Session Controls, End-of-Session & Log Rules** | A04, A05, A06, A07, A08 | Upgrade `Settings.tsx`, `LogRulesTab.tsx`, `EmployeeAccessControlsTab.tsx`: org/group/employee policy manager with precedence & conflict warning; planned duration, max continuous cap, extension increments, IANA timezone + sample clock-in effective-end preview; reminder timings, grace window (0–15m), auto-submit toggle; configurable/retirable categories & optional approval toggle (remove rigid overtime/backdate controls) | E2-T01 (live: E1-T03, E1-T07) | **2.5–3.5 days** |
| **E2-T09** | **Admin Dashboard, Team Activity Live Monitoring & Task Supervision Updates** | A01, A02, A03, A18 | Update `Dashboard.tsx`, `DashboardView.tsx`, `TeamActivity.tsx`, `useTeamActivityData.ts`, `TaskActivityDrawer.tsx`: display `CLOSING` / `On Break` / auto-closure counts; surface running timers, pending obligations, missed-log backlog, drafts, submitted & reconciled totals separately (unverified ≠ confirmed); show `confirmed_end_at`, cutoff-clamped elapsed, last server sync, and individual vs. team effort on tasks | E2-T01 (live: E1-T06, E1-T12) | **2–3 days** |
| **E2-T10** | **Admin Attendance & Logs Management: Session Detail, Audited Corrections & Drill-Down** | A09, A10, A11, A12, A13 | Update `AttendanceAdmin.tsx` & `LogsAdmin.tsx`: add date-range filters, grouped/expandable split & overnight blocks, closure reasons, `AttendanceSessionDetailDrawer.tsx` (extension history, breaks, linked segments, early termination action); update `AttendanceAdmin` correction dialog (mandatory reason/evidence, original values preserved); update `LogsAdmin` filters (draft/submitted/approved/rejected/reconciled/source) & `LogDetailDrawer.tsx` (immutable raw segment + audit timeline; remove direct raw-duration edit/delete) | E2-T01 (live: E1-T07, E1-T10) | **2.5–3.5 days** |
| **E2-T11** | **Admin Exceptions Module: Pending Monitor, Missed-Log Queue & Reconciliation Review UI** | A14, A15, A16, A17 | Build new Admin Exceptions workspace: **Pending Monitoring** tab (live current-session obligations + reminder action) & **Missed Logs Queue** tab (filters by employee/team/project/date/reason/state/age); build `ReconciliationDetailDrawer.tsx` (Confirm Supported / Reduce-Adjust / Reject / Escalate with mandatory reason/evidence, before/after preview, overlap errors, immutable raw capture, audit trail, no bulk silent approve) | E2-T01 (live: E1-T10) | **3–4 days** |
| **E2-T12** | **Reports, Exports, Audit Log Filters & Ops System Monitoring UI** | A19, A20, A21, A22, A24, A25 | Update `Reports.tsx`, `reportDefinitions.ts`, `exportEngine.ts`: Attendance vs. Work report, Compliance & Exceptions report (timely-log compliance, auto-cutoffs, forgotten clock-outs), Project Effort exact-second report, enriched CSV/PDF/XLSX exports (session IDs, source, status, timezone, units); expand `AuditLog.tsx` filters for new events; add Ops Monitoring panel (overdue cutoffs >2m, failed outbox retries, unassigned exceptions) | E2-T01 (live: E1-T09, E1-T11, E1-T12) | **2.5–3.5 days** |
| **E2-T13** | **Playwright E2E & Multi-Device Acceptance Test Suite (UI + Cross-Portal)** | Appendices A, B, C, D (`H01–H30`, `B01–B105`, `S01–S37`, `D01–D40` UI verification) | Build deterministic Playwright test suites covering: Employee happy flows (`H01`–`H30`), negative/offline/stale-tab/two-browser concurrency (`B01`–`B105`), early clock-out / split / overnight / extension (`S01`–`S37`), and end-to-end cross-portal flows (employee forgets timer → cutoff → admin queue → manager reconciles → reports update; 10:15 clock-in → 19:15 → extend to 20:00) | E2-T02–E2-T12 + E1-T12 | **3–4 days** |

### Engineer 2 Definition of Done (Part 2)
- Every Employee Portal (`E01`–`E22`) and Admin Portal (`A01`–`A25`) work item is mapped to live backend endpoints with consistent status badges across both portals.
- No timer visually exceeds `confirmed_end_at`/`max_end_at`, no unsaved log falsely confirms success when offline, and mobile/desktop layouts expose active timer & recovery banners without clipping.
- End-to-end cross-portal demos and Playwright UI/concurrency suites pass with DB/API parity assertions.

---

## Parallel Sprint Schedule (6–8 Weeks Calendar Time)

| Sprint | Engineer 1 (Part 1 — Backend & Engine) | Engineer 2 (Part 2 — Frontend & E2E) | Integration Milestone |
| :--- | :--- | :--- | :--- |
| **Sprint 1 (Weeks 1–2)** | Kickoff + **E1-T01** (Schema), **E1-T02** (Core Lock/Idempotency/Expiry), **E1-T03** (Policies & IANA TZ), **E1-T04** (Clock-In/Split/Extend) | Kickoff + **E2-T01** (Session Context & Idempotency Client), **E2-T02** (Employee Dashboard), **E2-T03** (My Attendance, Split, Extend, Breaks) | Flexible attendance, split shifts & self-extension working end-to-end |
| **Sprint 2 (Weeks 3–4)** | **E1-T05** (Early Clock-Out/Breaks/Sign-Out), **E1-T06** (Timer Commands & Exact Seconds), **E1-T07** (Quick-Log/Void/Submit All vs. Submit & Clock Out), **E1-T08** (Revocation Triggers) | **E2-T04** (Clock-Out Flow & Sign-Out Guard), **E2-T05** (Project Timers, Switch, Complete Task), **E2-T06** (Quick-Log Modal, Pending Banner, Daily Review) | Full live workday loop (Start/Pause/Switch/Quick-Log/Submit/Early Clock-Out) integrated |
| **Sprint 3 (Weeks 5–6)** | **E1-T09** (Cutoff/Grace Scheduler, Auto-Submit, Outbox), **E1-T10** (Reconciliation Engine, Admin Corrections), **E1-T11** (Scoped RBAC & Audit) | **E2-T07** (Employee Missed Detail/Requests/Reminders), **E2-T08** (Admin Policy & Session Settings), **E2-T10** (Admin Attendance & Logs Detail), **E2-T11** (Admin Exceptions & Reconciliation UI) | End-to-end cutoff → missed log → next-day clock-in → manager reconciliation loop live |
| **Sprint 4 (Weeks 7–8)** | **E1-T12** (Sec. 12.9 Reporting RPCs + Deterministic `D01`–`D40` Backend Suite) + Bug fixes & Migration Dry-Run | **E2-T09** (Admin Dashboard & Team Activity), **E2-T12** (Reports, Exports, Audit, Ops Monitor), **E2-T13** (Playwright E2E & Multi-Device Suite) + Release Gate | All 212 scenarios verified, legacy migration tested, feature-flag canary rollout ready |

---

# Module-Based Implementation Breakdown (Using Updated Team Estimates)

All **24 implementation tasks (`E1-T01`–`E1-T12`, `E2-T01`–`E2-T12`) + Testing** grouped into **7 vertical delivery modules** so Engineer 1 and Engineer 2 implement, integrate, and ship module-by-module in lockstep.

### Module Summary Overview

| Module | Module Name | Eng 1 Tasks (Days) | Eng 2 Tasks (Days) | Module Total | Execution Order / Dependency |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **M1** | **Core Platform Foundation, Schema & Policies** | `E1-T01`, `T02`, `T03` (**3d**) | `E2-T01`, `T08` (**3d**) | **6d** | First (unlocks all modules) |
| **M2** | **Flexible Attendance, Split Shifts, Self-Extension, Early Clock-Out & Breaks** | `E1-T04`, `T05` (**3d**) | `E2-T02`, `T03`, `T04` (**4d**) | **7d** | After M1 |
| **M3** | **Task Timers, Task Switching & Mid-Timer Lifecycle Safeguards** | `E1-T06`, `T08` (**3d**) | `E2-T05` (**1d**) | **4d** | After M1 + `E1-T04` |
| **M4** | **Immediate Work Logs, Quick-Log, Drafts & Submission** | `E1-T07` (**2d**) | `E2-T06` (**2d**) | **4d** | After M2 (`E1-T05`) + M3 (`E1-T06`) |
| **M5** | **Auto-Cutoff Scheduler, Grace Expiry, Missed Logs & Management Reconciliation** | `E1-T09`, `T10` (**4d**) | `E2-T07`, `T10`, `T11` (**4d**) | **8d** | After M2 + M4 |
| **M6** | **Live Monitoring, Canonical Reporting, Scoped RBAC, Audit & Ops** | `E1-T11`, `T12` (**3d**) | `E2-T09`, `T12` (**3d**) | **6d** | After M3 + M5 |
| **M7** | **End-to-End QA, 212-Scenario Acceptance Testing & Release Gate** | Shared (**4d**) | Shared (**4d**) | **8d** | Final gate (incremental + full pass) |
| | **GRAND TOTAL (24 Tasks + Testing)** | **18 eng-days** *(+4d QA)* | **17 eng-days** *(+4d QA)* | **43 eng-days** | **~21.5–22 calendar days (2 devs)** |

> **Note on Sheet Total:** Summing the updated `Est. Time` values across all rows equals **43 eng-days** (`Eng 1 = 18d` + `Eng 2 = 17d` + `Testing = 8d`). With 2 engineers running modules in parallel, calendar duration is **~22 working days (~4.5 weeks)**.

---

### Module 1 — Core Platform Foundation, Schema & Policies (`6d`: Eng 1 `3d` | Eng 2 `3d`)
*Establishes the canonical schema, server-authoritative transaction core, idempotency/offline layer, and policy configuration.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T01** | Legacy Data Audit & Core Schema Migrations | Sec. 3, 12.2, 12.10 | Kickoff | **1d** |
| Engineer 1 | **E1-T02** | Server Authority, Employee Lock, Idempotency & Error Contract Core | Sec. 3.2, 12.3, 12.7 | E1-T01 | **1d** |
| Engineer 1 | **E1-T03** | Working Policy Resolution & IANA Timezone Engine | Sec. 2.1, 4, 12.1, A04–A06 | E1-T01 | **1d** |
| Engineer 2 | **E2-T01** | Global Session Provider, Idempotency Client & Offline/Stale Recovery Layer | Sec. 9, 12.7, E22 | Kickoff (live: E1-T02) | **1d** |
| Engineer 2 | **E2-T08** | Admin Settings: Working Policies, Session Controls, End-of-Session & Log Rules | A04–A08 | E2-T01 (live: E1-T03, E1-T07) | **2d** |

**Module 1 Exit Criteria:** Migrations applied cleanly; org/group/user working policies configurable in Admin Settings with IANA TZ & effective-end preview; frontend `WorkSessionContext` wired to idempotency & error contract.

---

### Module 2 — Flexible Attendance, Split Shifts, Self-Extension, Early Clock-Out & Breaks (`7d`: Eng 1 `3d` | Eng 2 `4d`)
*Delivers the complete employee attendance lifecycle independent of work logs and overtime approvals.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T04** | Attendance Commands: Flexible Clock-In, Split Shifts & Self-Extension | Sec. 4, 4.2, 12.4, E05–E06, D01–D03, D28–D29 | E1-T02, E1-T03 | **2d** |
| Engineer 1 | **E1-T05** | Early Clock-Out (`CLOSING` Grace), Breaks & Sign-Out Safe Pause | Sec. 6.1, 12.4, 12.5, E09–E10, D04–D13, D24–D27 | E1-T04 | **1d** |
| Engineer 2 | **E2-T02** | Employee Dashboard Redesign: Attendance, Active Task, Work Stats & Next Actions | E01–E04 | E2-T01 (live: E1-T04) | **2d** |
| Engineer 2 | **E2-T03** | My Attendance: Flexible Clock-In, Split Shifts, Self-Extension & Breaks | E05–E08, E10 | E2-T01 (live: E1-T04, E1-T05) | **1d** |
| Engineer 2 | **E2-T04** | Early Clock-Out Modal Flow (`CLOSING` Grace) & Sign-Out Guard | Sec. 6.1, 12.5, E09, E22 | E2-T01 (live: E1-T05) | **1d** |

**Module 2 Exit Criteria:** Employees can clock in flexibly with declared end, run split shifts, self-extend within cap (no approval/overtime), take breaks, see early clock-out prompts entering `CLOSING`, and get warned before Sign Out.

---

### Module 3 — Task Timers, Task Switching & Mid-Timer Lifecycle Safeguards (`4d`: Eng 1 `3d` | Eng 2 `1d`)
*Upgrades the existing single-task timer to exact-second precision, attendance linkage, guided switching, and revocation safety.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T06** | Authoritative Task Timer Commands & Exact-Second Precision | Sec. 5.1–5.4, 12.4, E11–E14, D14–D19, B18, B71 | E1-T02, E1-T04 | **2d** |
| Engineer 1 | **E1-T08** | Mid-Timer Revocation Triggers (Reassign, Archive, Cancel, Offboard) | Sec. 5.4, 12.3, A18, B87–B95 | E1-T06 | **1d** |
| Engineer 2 | **E2-T05** | My Projects Timer Controls, `Stop` vs. `Complete Task` & `Pause, Log & Switch` | Sec. 5.3–5.4, E11–E14 | E2-T01 (live: E1-T06) | **1d** |

**Module 3 Exit Criteria:** Timers track exact seconds (no 1m floor, silent `0s` stop), link to `attendance_id`, enforce expiry on read/write, support `Pause, Log & Switch` & separate `Complete Task`, and auto-freeze safely on reassignment/archive/offboarding.

---

### Module 4 — Immediate Work Logs, Quick-Log, Drafts & Submission (`4d`: Eng 1 `2d` | Eng 2 `2d`)
*Enforces immediate logging, decouples log submission from clock-out, and removes routine manual/backdated logging.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T07** | Atomic Quick-Log, Draft Voiding, Separate `Submit All` & `Submit & Clock Out` | Sec. 6, 12.4, E15–E18, A08, B72–B86, D31–D32 | E1-T05, E1-T06 | **2d** |
| Engineer 2 | **E2-T06** | Quick-Log Modal, Persistent Pending Banner & Daily Review (`Submit All` vs. `Submit & Clock Out`) | Sec. 6, E15–E18 | E2-T01, E2-T04 (live: E1-T07) | **2d** |

**Module 4 Exit Criteria:** Quick-log modal opens immediately on Pause/Stop/Clock-Out/Switch; persistent banner enforces recovery; drafts void cleanly within deadline; `Submit All` keeps attendance `ACTIVE`; ordinary backdated/manual entry is blocked in UI & API.

---

### Module 5 — Auto-Cutoff Scheduler, Grace Expiry, Missed Logs & Management Reconciliation (`8d`: Eng 1 `4d` | Eng 2 `4d`)
*Closes the end-of-session and missed-log loop across background workers, employee notices, and admin review queues.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T09** | Cutoff & Grace-Expiry Scheduler + Auto-Submit Drafts + Outbox Worker | Sec. 7, 12.6, A07, A25, D20–D21, D38, S01–S07 | E1-T05, E1-T07 | **2d** |
| Engineer 1 | **E1-T10** | Management Reconciliation Engine, Admin Early Termination & Attendance Correction | Sec. 8, 12.4, 12.8, A10, A14–A17, D33–D37 | E1-T09 | **2d** |
| Engineer 2 | **E2-T07** | Employee Missed-Log Exception Detail, Correction Request Tab & Session-Closing Notifications | E19–E21 | E2-T01 (live: E1-T09, E1-T10) | **1d** |
| Engineer 2 | **E2-T10** | Admin Attendance & Logs Management: Session Detail, Audited Corrections & Drill-Down | A09–A13 | E2-T01 (live: E1-T07, E1-T10) | **1d** |
| Engineer 2 | **E2-T11** | Admin Exceptions Module: Pending Monitor, Missed-Log Queue & Reconciliation Review UI | A14–A17 | E2-T01 (live: E1-T10) | **2d** |

**Module 5 Exit Criteria:** Sessions auto-cutoff at exact boundary (never midnight inflation), grace expiry creates `MISSED_LOG` + review case & auto-submits valid drafts (`SYSTEM`), employees see read-only exception & can clock in next day, managers reconcile with versioned `ADMIN_RECONCILED` records & audit trail.

---

### Module 6 — Live Monitoring, Canonical Reporting, Scoped RBAC, Audit & Ops (`6d`: Eng 1 `3d` | Eng 2 `3d`)
*Locks down permissions, delivers exact-second Section 12.9 metrics, updates live monitoring, and adds ops observability.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 | **E1-T11** | Scoped RBAC / RLS Hardening & Audit Event Expansion | Sec. 9, A23–A24 | E1-T10 | **1d** |
| Engineer 1 | **E1-T12** | Canonical Reporting RPCs (Sec. 12.9) & Deterministic Backend Test Suite (`D01`–`D40`) | Sec. 12.9, 12.10, A19–A22, D01–D40 | E1-T10, E1-T11 | **2d** |
| Engineer 2 | **E2-T09** | Admin Dashboard, Team Activity Live Monitoring & Task Supervision Updates | A01–A03, A18 | E2-T01 (live: E1-T06, E1-T12) | **1d** |
| Engineer 2 | **E2-T12** | Reports, Exports, Audit Log Filters & Ops System Monitoring UI | A19–A22, A24–A25 | E2-T01 (live: E1-T09, E1-T11, E1-T12) | **2d** |

**Module 6 Exit Criteria:** PM/HR scoped to assigned teams/projects; gross/net attendance, unverified pending/missed, unallocated attendance, and timely-log compliance reconcile across UI & exports; ops dashboard alerts on >2m overdue cutoffs and failed outbox retries.

---

### Module 7 — End-to-End QA, 212-Scenario Acceptance Testing & Release Gate (`8d`: Shared)
*Deterministic release-gate verification across all happy, negative, shift, and P0 deterministic scenarios.*

| Owner | Task ID | Task Title | Spec Coverage | Depends On | Est. Time |
| :--- | :--- | :--- | :--- | :--- | :---: |
| Engineer 1 & Engineer 2 | **Testing** | Full Acceptance Testing (`H01–H30`, `B01–B105`, `S01–S37`, `D01–D40`), Multi-Device Concurrency, Offline Recovery & Migration Dry-Run | Appendices A, B, C, D + Sec. 11.1 & 12.10 | M1–M6 | **8d** *(4d each)* |

**Module 7 Exit Criteria:** All 212 scenarios verified with DB/API/exact-second/audit/outbox assertions; cross-portal end-to-end flows demonstrated; rollback & canary release validated.
